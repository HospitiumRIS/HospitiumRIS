/**
 * Custom forms on project proposals (#254, part 2): database side. Rules live in
 * proposal.js. Works with any Prisma-like client (tests pass an in-memory fake).
 */
import { normalizeDefinition } from './definition.js';
import { answerError } from './answers.js';
import { diffDefinitions } from './versions.js';
import {
  PROPOSAL_PURPOSES, applicableForms, followsLiveVersion, formAnswersText, keepOfficeFields, legacyToAnswers, legacyToDefinition,
  pendingFileFields, prepareResponse, proposalFacts, responseFiles, settleFiles, withoutOfficeFields,
} from './proposal.js';
import { normalizeQuestions } from '../proposal-questions.js';

export const LEGACY_FORM_NAME = 'Proposal questions';
const SUBJECT = 'PROPOSAL';

/**
 * Carry an institution's #228 questions over to a published form, once. The form is
 * placed on both routes, like the questions were. The question list on the settings
 * row is left as it was; questionsFormId marks it as carried over. Returns the form id
 * (or null when the institution had no questions).
 */
export async function ensureLegacyQuestionsForm(prisma, institutionId, { userId = null } = {}) {
  if (!institutionId || !prisma?.proposalFormConfig || !prisma?.form) return null;
  const config = await prisma.proposalFormConfig.findUnique({ where: { institutionId } }).catch(() => null);
  if (!config) return null;
  if (config.questionsFormId) return config.questionsFormId;
  const questions = normalizeQuestions(config.questions);
  if (!questions.length) return null;

  const definition = legacyToDefinition(questions, { title: 'Questions' });
  const by = userId || config.updatedById || null;
  try {
    return await prisma.$transaction(async (tx) => {
      const form = await tx.form.create({
        data: {
          institutionId,
          name: LEGACY_FORM_NAME,
          description: 'Your institution\'s questions on every proposal, carried over from the Proposal form page.',
          purpose: 'PROPOSAL',
          status: 'PUBLISHED',
          draft: definition,
          placement: { routes: ['FORM', 'UPLOAD'], fundingSources: [], departments: [] },
          createdById: by,
          updatedById: by,
          versions: {
            create: {
              version: 1,
              definition,
              publishedById: by,
              changes: diffDefinitions(null, definition),
              note: 'Carried over from the questions on the Proposal form page.',
            },
          },
        },
      });
      // Only one request carries the questions over; any other rolls back.
      const claimed = await tx.proposalFormConfig.updateMany({ where: { institutionId, questionsFormId: null }, data: { questionsFormId: form.id } });
      if (!claimed.count) throw Object.assign(new Error('already carried over'), { code: 'ALREADY' });
      return form.id;
    });
  } catch (err) {
    if (err?.code !== 'ALREADY') throw err;
    const again = await prisma.proposalFormConfig.findUnique({ where: { institutionId } });
    return again?.questionsFormId || null;
  }
}

/**
 * The forms a proposal can be asked, for the browser and the server.
 * Drafts (and new proposals): every published proposal form with its live version,
 * answers carried over from the proposal's response (or its #228 answers). Submitted
 * proposals: the forms they answered, each at its own version (locked).
 * The caller filters with applicableForms(forms, facts): placement depends on what is
 * filled in (funding source, departments).
 * @returns [{ formId, name, description, version, formVersionId, definition, placement, answers, locked }]
 */
export async function proposalFormsFor(prisma, { institutionId, proposal = null, userId = null }) {
  if (!prisma?.form || !institutionId) return [];
  const legacyFormId = await ensureLegacyQuestionsForm(prisma, institutionId, { userId }).catch((err) => {
    console.error('Could not carry the proposal questions over to a form:', err);
    return null;
  });
  const responses = proposal?.id
    ? await prisma.formResponse.findMany({ where: { subjectType: SUBJECT, subjectId: proposal.id }, include: { formVersion: true, form: true } })
    : [];
  const byForm = new Map(responses.map((r) => [r.formId, r]));

  if (proposal?.id && !followsLiveVersion(proposal.status)) {
    return responses.map((r) => ({
      formId: r.formId,
      name: r.form.name,
      description: r.form.description || '',
      version: r.version,
      formVersionId: r.formVersionId,
      definition: normalizeDefinition(r.formVersion.definition),
      placement: r.form.placement || {},
      answers: r.answers || {},
      locked: true,
    }));
  }

  const forms = await prisma.form.findMany({
    where: { institutionId, status: 'PUBLISHED', purpose: { in: PROPOSAL_PURPOSES } },
    include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
    orderBy: { createdAt: 'asc' },
  });
  let legacyQuestions = null;
  const out = [];
  for (const form of forms) {
    const live = form.versions?.[0];
    if (!live) continue;
    let answers = byForm.get(form.id)?.answers || null;
    if (!answers && form.id === legacyFormId && proposal?.customAnswers && typeof proposal.customAnswers === 'object') {
      if (!legacyQuestions) {
        const config = await prisma.proposalFormConfig.findUnique({ where: { institutionId } });
        legacyQuestions = normalizeQuestions(config?.questions);
      }
      answers = legacyToAnswers(legacyQuestions, proposal.customAnswers);
    }
    out.push({
      formId: form.id,
      name: form.name,
      description: form.description || '',
      version: live.version,
      formVersionId: live.id,
      definition: normalizeDefinition(live.definition),
      placement: form.placement || {},
      answers: answers || {},
      locked: false,
    });
  }
  return out;
}

/** The facts after this save: what the request changes, over what is stored. */
export function factsAfterSave(proposal = null, body = {}) {
  const has = (k) => body && Object.prototype.hasOwnProperty.call(body, k);
  return proposalFacts({
    fundingSource: has('fundingSource') ? body.fundingSource : proposal?.fundingSource,
    departments: has('departments') ? body.departments : proposal?.departments,
    researchAreas: has('researchAreas') ? body.researchAreas : proposal?.researchAreas,
    submissionRoute: proposal ? proposal.submissionRoute : body.submissionRoute,
  });
}

/**
 * Before saving a proposal: work out the answers to store for each form it is asked,
 * and when submitting, check them. Nothing is written here.
 *
 * body.formAnswers: { [formId]: answers } (absent: answers stay as they are). A file
 * chosen in the browser arrives as `formFile_<token>` with { pending: token } in place.
 * @returns { errors: [{ formId, name, count, errors }] | null, plan: [...], facts }
 */
export async function checkProposalForms(prisma, { proposal = null, institutionId, submitting = false, body = {}, formData = null, userId = null }) {
  const hasInput = Boolean(body?.formAnswers && typeof body.formAnswers === 'object');
  const facts = factsAfterSave(proposal, body);
  if (!hasInput && !submitting) return { errors: null, plan: [], facts };
  const forms = applicableForms(await proposalFormsFor(prisma, { institutionId, proposal, userId }), facts);

  const problems = [];
  const plan = [];
  for (const form of forms) {
    // The researcher's answers; the research office's own fields keep their stored values.
    const input = hasInput && body.formAnswers[form.formId] && typeof body.formAnswers[form.formId] === 'object'
      ? keepOfficeFields(form.definition, form.answers, body.formAnswers[form.formId])
      : form.answers;
    // Files chosen in this request: their type and size are checked now.
    const files = {};
    const pending = {};
    for (const [token, { field, path }] of Object.entries(pendingFileFields(form.definition, input))) {
      const file = formData?.get?.(`formFile_${token}`);
      if (!file || typeof file !== 'object' || !file.size) continue;
      const bad = answerError({ ...field, required: false }, [file]);
      if (bad) {
        problems.push({ formId: form.formId, name: form.name, count: 1, errors: { [path]: bad }, fileError: `${field.label}: ${bad}` });
        continue;
      }
      files[token] = file;
      pending[token] = { fileName: `pending_${token}`, originalName: file.name, size: file.size };
    }
    const forCheck = settleFiles(form.definition, input, { previous: form.answers, uploaded: pending });
    const checked = prepareResponse(form.definition, forCheck, { facts, submitting });
    if (checked.errors) problems.push({ formId: form.formId, name: form.name, count: Object.keys(checked.errors).length, errors: checked.errors });
    plan.push({ form, input, files });
  }
  return { errors: problems.length ? problems : null, plan, facts };
}

/** The 400 response body for unfinished forms (or a file that is not allowed). */
export function formsErrorBody(problems = []) {
  const fileErrors = problems.filter((p) => p.fileError).map((p) => p.fileError);
  return {
    success: false,
    error: fileErrors.length
      ? fileErrors.join(' ')
      : `Complete your institution's forms before submitting: ${problems.map((p) => `${p.name} (${p.count} to fix)`).join('; ')}.`,
    formErrors: Object.fromEntries(problems.map((p) => [p.formId, p.errors])),
  };
}

/**
 * After the proposal is saved: upload the chosen files and store each form's answers
 * with the version they were given on. When submitting, the versions are kept from now
 * on (submittedAt) and draft answers to forms the proposal is no longer asked are removed.
 * saveFile(prefix, file, ctx): the proposal file store (passed in by the routes).
 */
export async function writeProposalForms(prisma, plan = [], { proposalId, institutionId, facts = {}, user = null, entityTenantId = null, submitting = false, saveFile }) {
  if (!plan.length && !submitting) return [];
  const now = new Date();
  const written = [];
  for (const { form, input, files } of plan) {
    const uploaded = {};
    for (const [token, file] of Object.entries(files || {})) {
      uploaded[token] = await saveFile('other', file, { user, proposalId, entityTenantId });
    }
    const settled = settleFiles(form.definition, input, { previous: form.answers, uploaded });
    const { answers } = prepareResponse(form.definition, settled, { facts });
    const row = await prisma.formResponse.upsert({
      where: { formId_subjectType_subjectId: { formId: form.formId, subjectType: SUBJECT, subjectId: proposalId } },
      create: {
        formId: form.formId,
        formVersionId: form.formVersionId,
        version: form.version,
        institutionId,
        subjectType: SUBJECT,
        subjectId: proposalId,
        answers,
        submittedAt: submitting ? now : null,
        createdById: user?.id || null,
        updatedById: user?.id || null,
      },
      update: {
        formVersionId: form.formVersionId,
        version: form.version,
        answers,
        updatedById: user?.id || null,
        ...(submitting ? { submittedAt: now } : {}),
      },
    });
    written.push(row);
  }
  if (submitting) {
    await prisma.formResponse.deleteMany({
      where: { subjectType: SUBJECT, subjectId: proposalId, submittedAt: null, formId: { notIn: plan.map((p) => p.form.formId) } },
    });
  }
  return written;
}

/**
 * A proposal's answered forms, for its pages: [{ formId, name, version, publishedAt,
 * definition, answers, submittedAt }]. audience 'researcher' leaves out office-only
 * fields' answers.
 */
export async function proposalFormResponses(prisma, proposalId, { audience = 'office' } = {}) {
  if (!prisma?.formResponse || !proposalId) return [];
  const rows = await prisma.formResponse.findMany({
    where: { subjectType: SUBJECT, subjectId: proposalId },
    include: { formVersion: true, form: { select: { name: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return rows.map((r) => {
    const definition = normalizeDefinition(r.formVersion.definition);
    let answers = r.answers || {};
    if (audience === 'researcher') answers = withoutOfficeFields(definition, answers);
    return {
      formId: r.formId,
      name: r.form?.name || 'Form',
      version: r.version,
      publishedAt: r.formVersion.publishedAt,
      definition,
      answers,
      submittedAt: r.submittedAt,
    };
  });
}

/** Form answers as text for a version snapshot (#239). */
export async function formAnswersForSnapshot(prisma, proposal) {
  if (!prisma?.formResponse || !proposal?.id) return null;
  const responses = await proposalFormResponses(prisma, proposal.id);
  if (!responses.length) return null;
  return formAnswersText(responses, proposalFacts(proposal));
}

/** Every file held in a proposal's form answers (downloads check against these). */
export async function proposalFormFiles(prisma, proposalId) {
  const responses = await proposalFormResponses(prisma, proposalId);
  return responses.flatMap((r) => responseFiles(r.definition, r.answers));
}
