/**
 * Custom forms (#254): answers to published forms, for any place a form is used.
 * A response belongs to one form and one subject:
 *   PROPOSAL   subjectId = the proposal's id
 *   ETHICS     subjectId = the ethics application's id
 *   STANDALONE subjectId = the researcher's user id
 * and is tied to the version it was answered on. While the subject is a draft it
 * follows the live version; once submitted it keeps its version.
 * Works with any Prisma-like client (tests pass an in-memory fake).
 */
import { normalizeDefinition } from './definition.js';
import { answerError } from './answers.js';
import { keepOfficeFields, pendingFileFields, prepareResponse, responseFiles, settleFiles, withoutOfficeFields } from './proposal.js';

/** Published forms of some purposes with their live version: [{ form, live }]. */
export async function liveForms(prisma, { institutionId, purposes, where = {} }) {
  if (!prisma?.form || !institutionId) return [];
  const forms = await prisma.form.findMany({
    where: { institutionId, status: 'PUBLISHED', purpose: { in: purposes }, ...where },
    include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
    orderBy: { createdAt: 'asc' },
  });
  return forms.filter((f) => f.versions?.[0]).map((form) => ({ form, live: form.versions[0] }));
}

/** A subject's responses, with their version and form. */
export async function subjectResponses(prisma, subjectType, subjectId) {
  if (!prisma?.formResponse || !subjectId) return [];
  return prisma.formResponse.findMany({ where: { subjectType, subjectId }, include: { formVersion: true, form: true } });
}

/** One entry for the browser and the checks. */
const entry = ({ form, version, formVersionId, definition, answers, locked, submittedAt = null }) => ({
  formId: form.id,
  name: form.name,
  description: form.description || '',
  version,
  formVersionId,
  definition: normalizeDefinition(definition),
  placement: form.placement || {},
  answers: answers || {},
  locked,
  submittedAt,
});

/**
 * The forms a subject is asked.
 * follows: true while the subject is a draft (live versions, answers carried over by
 * key); false once submitted (the forms it answered, each at its own version).
 * seed(form): starting answers for a form with no response yet (e.g. #228 answers).
 */
export async function formsForSubject(prisma, { institutionId, subjectType, subjectId = null, purposes, follows = true, where = {}, seed = null }) {
  const responses = subjectId ? await subjectResponses(prisma, subjectType, subjectId) : [];
  if (!follows) {
    return responses.map((r) => entry({
      form: r.form, version: r.version, formVersionId: r.formVersionId, definition: r.formVersion.definition, answers: r.answers, locked: true, submittedAt: r.submittedAt,
    }));
  }
  const byForm = new Map(responses.map((r) => [r.formId, r]));
  const out = [];
  for (const { form, live } of await liveForms(prisma, { institutionId, purposes, where })) {
    const answers = byForm.get(form.id)?.answers || (seed ? await seed(form) : null);
    out.push(entry({ form, version: live.version, formVersionId: live.id, definition: live.definition, answers, locked: false, submittedAt: byForm.get(form.id)?.submittedAt || null }));
  }
  return out;
}

/**
 * Before saving: the answers to store for each form, and when submitting, the check.
 * formAnswers: { [formId]: answers } from the browser, or null (answers stay as they
 * are). A file chosen in the browser arrives as `formFile_<token>` with { pending }.
 * @returns { errors: [{ formId, name, count, errors, fileError? }] | null, plan }
 */
export function checkFormAnswers(forms = [], { formAnswers = null, formData = null, facts = {}, submitting = false } = {}) {
  const hasInput = Boolean(formAnswers && typeof formAnswers === 'object');
  if (!hasInput && !submitting) return { errors: null, plan: [] };
  const problems = [];
  const plan = [];
  for (const form of forms) {
    const sent = hasInput ? formAnswers[form.formId] : null;
    // The researcher's answers; the research office's own fields keep their stored values.
    const input = sent && typeof sent === 'object' ? keepOfficeFields(form.definition, form.answers, sent) : form.answers;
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
  return { errors: problems.length ? problems : null, plan };
}

/** The 400 response body for unfinished forms (or a file that is not allowed). */
export function formsErrorBody(problems = [], { what = 'submitting' } = {}) {
  const fileErrors = problems.filter((p) => p.fileError).map((p) => p.fileError);
  return {
    success: false,
    error: fileErrors.length
      ? fileErrors.join(' ')
      : `Complete your institution's forms before ${what}: ${problems.map((p) => `${p.name} (${p.count} to fix)`).join('; ')}.`,
    formErrors: Object.fromEntries(problems.map((p) => [p.formId, p.errors])),
  };
}

/**
 * Store each form's answers with the version they were given on, uploading chosen
 * files with saveFile(file, { user, subjectId, form }). When submitting, the version is
 * kept from now on (submittedAt) and, with removeOthers, draft answers to forms no
 * longer asked are removed.
 */
export async function writeFormAnswers(prisma, plan = [], { subjectType, subjectId, institutionId, facts = {}, user = null, submitting = false, removeOthers = false, saveFile }) {
  const now = new Date();
  const written = [];
  for (const { form, input, files } of plan) {
    const uploaded = {};
    for (const [token, file] of Object.entries(files || {})) uploaded[token] = await saveFile(file, { user, subjectId, form });
    const settled = settleFiles(form.definition, input, { previous: form.answers, uploaded });
    const { answers } = prepareResponse(form.definition, settled, { facts });
    written.push(await prisma.formResponse.upsert({
      where: { formId_subjectType_subjectId: { formId: form.formId, subjectType, subjectId } },
      create: {
        formId: form.formId,
        formVersionId: form.formVersionId,
        version: form.version,
        institutionId,
        subjectType,
        subjectId,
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
    }));
  }
  if (submitting && removeOthers) {
    await prisma.formResponse.deleteMany({
      where: { subjectType, subjectId, submittedAt: null, formId: { notIn: plan.map((p) => p.form.formId) } },
    });
  }
  return written;
}

/**
 * A subject's answered forms, for reading: [{ formId, name, version, publishedAt,
 * definition, answers, submittedAt }]. audience 'researcher' leaves out answers to
 * fields only the research office fills in.
 */
export async function readFormResponses(prisma, subjectType, subjectId, { audience = 'office' } = {}) {
  if (!prisma?.formResponse || !subjectId) return [];
  const rows = await prisma.formResponse.findMany({
    where: { subjectType, subjectId },
    include: { formVersion: true, form: { select: { name: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return rows.map((r) => {
    const definition = normalizeDefinition(r.formVersion.definition);
    return {
      formId: r.formId,
      name: r.form?.name || 'Form',
      version: r.version,
      publishedAt: r.formVersion.publishedAt,
      definition,
      answers: audience === 'researcher' ? withoutOfficeFields(definition, r.answers || {}) : r.answers || {},
      submittedAt: r.submittedAt,
    };
  });
}

/** Every saved file in a subject's answers (downloads check against these). */
export async function subjectFormFiles(prisma, subjectType, subjectId) {
  const responses = await readFormResponses(prisma, subjectType, subjectId);
  return responses.flatMap((r) => responseFiles(r.definition, r.answers));
}

/** For the browser: answers without research-office-only fields. */
export const forResearcher = (forms) => forms.map((f) => ({ ...f, answers: withoutOfficeFields(f.definition, f.answers) }));
