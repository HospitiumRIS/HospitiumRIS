/**
 * Standalone forms (#254, part 3b): a published form with its own link, for the
 * researchers of the institution (a survey, a registration, a data request), open
 * between its optional dates. Each researcher has one response per form
 * (subjectType STANDALONE, subjectId = their user id). A draft follows the live
 * version; a submitted response keeps its version and is final.
 */
import { normalizeDefinition } from './definition.js';
import { checkFormAnswers, formsErrorBody, liveForms, subjectResponses, writeFormAnswers } from './responses-server.js';
import { withoutOfficeFields } from './proposal.js';

export const STANDALONE_SUBJECT = 'STANDALONE';
const PURPOSES = ['STANDALONE'];

/** YYYY-MM-DD in Nairobi time is close enough for open and close dates; callers may pass today. */
const todayIso = () => new Date().toISOString().slice(0, 10);

/** Where a form stands for a researcher: open, not yet open, or closed. */
export function formWindow(placement = {}, today = todayIso()) {
  if (placement?.opensAt && today < placement.opensAt) return { state: 'NOT_OPEN', opensAt: placement.opensAt, closesAt: placement.closesAt || null };
  if (placement?.closesAt && today > placement.closesAt) return { state: 'CLOSED', opensAt: placement.opensAt || null, closesAt: placement.closesAt };
  return { state: 'OPEN', opensAt: placement?.opensAt || null, closesAt: placement?.closesAt || null };
}

/**
 * The institution's standalone forms for one researcher, with where they stand.
 * @returns [{ formId, name, description, version, window, response: { status, submittedAt, version } | null }]
 */
export async function standaloneFormsFor(prisma, { institutionId, userId, today = todayIso() }) {
  const forms = await liveForms(prisma, { institutionId, purposes: PURPOSES });
  const responses = userId ? await prisma.formResponse.findMany({ where: { subjectType: STANDALONE_SUBJECT, subjectId: userId, formId: { in: forms.map((f) => f.form.id) } } }) : [];
  const mine = new Map(responses.map((r) => [r.formId, r]));
  return forms.map(({ form, live }) => {
    const r = mine.get(form.id);
    return {
      formId: form.id,
      name: form.name,
      description: form.description || '',
      version: live.version,
      window: formWindow(form.placement || {}, today),
      response: r ? { status: r.submittedAt ? 'SUBMITTED' : 'DRAFT', submittedAt: r.submittedAt, version: r.version, updatedAt: r.updatedAt } : null,
    };
  });
}

/**
 * One standalone form for one researcher: the version they answer (live, or the one
 * they submitted on) and their answers. Null when the form is not a published
 * standalone form of their institution.
 */
export async function standaloneFormFor(prisma, { formId, institutionId, userId, today = todayIso() }) {
  const found = (await liveForms(prisma, { institutionId, purposes: PURPOSES, where: { id: formId } }))[0];
  if (!found) return null;
  const { form, live } = found;
  const response = (await subjectResponses(prisma, STANDALONE_SUBJECT, userId)).find((r) => r.formId === formId) || null;
  const submitted = Boolean(response?.submittedAt);
  const version = submitted ? response.formVersion : live;
  const definition = normalizeDefinition(version.definition);
  return {
    formId: form.id,
    name: form.name,
    description: form.description || '',
    version: version.version,
    formVersionId: version.id,
    definition,
    placement: form.placement || {},
    answers: withoutOfficeFields(definition, response?.answers || {}),
    storedAnswers: response?.answers || {},
    locked: submitted,
    submittedAt: response?.submittedAt || null,
    window: formWindow(form.placement || {}, today),
  };
}

/**
 * Save (or submit) a researcher's answers. Refused when the form is not open, or the
 * response was already submitted. saveFile(file, { user, form }) stores a chosen file.
 * @returns { status, body }
 */
export async function saveStandaloneResponse(prisma, { formId, institutionId, user, formAnswers, formData = null, submitting = false, saveFile, today = todayIso() }) {
  const form = await standaloneFormFor(prisma, { formId, institutionId, userId: user.id, today });
  if (!form) return { status: 404, body: { success: false, error: 'Form not found' } };
  if (form.locked) return { status: 409, body: { success: false, error: 'You have already submitted this form.' } };
  if (form.window.state === 'NOT_OPEN') return { status: 409, body: { success: false, error: `This form opens on ${form.window.opensAt}.` } };
  if (form.window.state === 'CLOSED') return { status: 409, body: { success: false, error: `This form closed on ${form.window.closesAt}.` } };

  const entry = { ...form, answers: form.storedAnswers };
  const check = checkFormAnswers([entry], { formAnswers: formAnswers ? { [formId]: formAnswers } : null, formData, facts: {}, submitting });
  if (check.errors) return { status: 400, body: formsErrorBody(check.errors, { what: submitting ? 'submitting' : 'saving' }) };
  const [row] = await writeFormAnswers(prisma, check.plan, {
    subjectType: STANDALONE_SUBJECT,
    subjectId: user.id,
    institutionId,
    user,
    submitting,
    saveFile: (file) => saveFile(file, { user, form }),
  });
  return {
    status: 200,
    body: {
      success: true,
      message: submitting ? 'Your answers have been sent.' : 'Your answers are saved.',
      answers: row ? withoutOfficeFields(form.definition, row.answers) : {},
      submittedAt: row?.submittedAt || null,
    },
  };
}

/** Submitted responses per form (any place it is used), for the forms library. */
export async function submittedCounts(prisma, formIds = []) {
  if (!prisma?.formResponse?.groupBy || !formIds.length) return new Map();
  const rows = await prisma.formResponse.groupBy({ by: ['formId'], where: { formId: { in: formIds }, submittedAt: { not: null } }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.formId, r._count._all]));
}
