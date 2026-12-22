/**
 * Custom forms on project proposals (#254, part 2): database side. Rules live in
 * proposal.js. Works with any Prisma-like client (tests pass an in-memory fake).
 */
import { diffDefinitions } from './versions.js';
import { PROPOSAL_PURPOSES, applicableForms, followsLiveVersion, formAnswersText, legacyToAnswers, legacyToDefinition, proposalFacts } from './proposal.js';
import { checkFormAnswers, formsErrorBody, formsForSubject, readFormResponses, subjectFormFiles, writeFormAnswers } from './responses-server.js';
import { normalizeQuestions } from '../proposal-questions.js';

export { formsErrorBody };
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
  let legacyQuestions = null;
  // A draft with #228 answers sees them in the carried-over form, under the new keys.
  const seed = async (form) => {
    if (form.id !== legacyFormId || !proposal?.customAnswers || typeof proposal.customAnswers !== 'object') return null;
    if (!legacyQuestions) {
      const config = await prisma.proposalFormConfig.findUnique({ where: { institutionId } });
      legacyQuestions = normalizeQuestions(config?.questions);
    }
    return legacyToAnswers(legacyQuestions, proposal.customAnswers);
  };
  return formsForSubject(prisma, {
    institutionId,
    subjectType: SUBJECT,
    subjectId: proposal?.id || null,
    purposes: PROPOSAL_PURPOSES,
    follows: !proposal?.id || followsLiveVersion(proposal.status),
    seed,
  });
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
  return { ...checkFormAnswers(forms, { formAnswers: hasInput ? body.formAnswers : null, formData, facts, submitting }), facts };
}

/**
 * After the proposal is saved: upload the chosen files and store each form's answers
 * with the version they were given on. When submitting, the versions are kept from now
 * on (submittedAt) and draft answers to forms the proposal is no longer asked are removed.
 * saveFile(prefix, file, ctx): the proposal file store (passed in by the routes).
 */
export async function writeProposalForms(prisma, plan = [], { proposalId, institutionId, facts = {}, user = null, entityTenantId = null, submitting = false, saveFile }) {
  if (!plan.length && !submitting) return [];
  return writeFormAnswers(prisma, plan, {
    subjectType: SUBJECT,
    subjectId: proposalId,
    institutionId,
    facts,
    user,
    submitting,
    removeOthers: true,
    saveFile: (file) => saveFile('other', file, { user, proposalId, entityTenantId }),
  });
}

/**
 * A proposal's answered forms, for its pages: [{ formId, name, version, publishedAt,
 * definition, answers, submittedAt }]. audience 'researcher' leaves out office-only
 * fields' answers.
 */
export async function proposalFormResponses(prisma, proposalId, { audience = 'office' } = {}) {
  return readFormResponses(prisma, SUBJECT, proposalId, { audience });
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
  return subjectFormFiles(prisma, SUBJECT, proposalId);
}
