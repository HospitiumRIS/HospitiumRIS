/**
 * Database side of institution questions on project proposals (#228).
 * Rules live in proposal-questions.js.
 */
import { saveProposalDocument } from './proposal-files.js';
import { cleanAnswers, normalizeFormConfig, questionsForProposal, validateAnswers } from './proposal-questions.js';
import { checkProposalDocument, routeAllowed, submissionRouteOf, validateUploadSubmission } from './proposal-upload.js';

/** An institution's question set ({ questions }), empty when it has none. */
export async function loadProposalFormConfig(prisma, institutionId) {
  if (!institutionId || !prisma?.proposalFormConfig) return normalizeFormConfig({});
  const row = await prisma.proposalFormConfig.findUnique({ where: { institutionId } }).catch(() => null);
  const config = normalizeFormConfig(row || {});
  // Carried over to a form (#254): new proposals and drafts answer the form instead.
  // Proposals submitted with the questions keep their own copy (customQuestions).
  if (row?.questionsFormId) return { ...config, questions: [], questionsFormId: row.questionsFormId };
  return config;
}

const SUBMIT_STATUSES = ['SUBMITTED', 'UNDER_REVIEW'];
export const isSubmitting = (status) => SUBMIT_STATUSES.includes(status);

/**
 * Work out the questions and answers to store on a proposal being created or saved.
 *
 * proposal: the row before this save (null when creating); status: the status after it.
 * body: proposalData from the request (customAnswers may be absent: answers stay as they are).
 * formData: the request's FormData; a file answer arrives as `customFile_<questionId>`.
 *
 * Returns { data, errors }. data holds customQuestions/customAnswers to write (empty when
 * nothing changes); errors is set when the proposal is being submitted with required
 * questions unanswered, in which case nothing should be saved.
 */
export async function prepareProposalAnswers(prisma, {
  proposal = null,
  institutionId,
  status,
  body = {},
  formData = null,
  user = null,
  proposalId = null,
  entityTenantId = null,
}) {
  const config = await loadProposalFormConfig(prisma, institutionId);
  const questions = questionsForProposal(proposal || { status: 'DRAFT' }, config.questions);
  const hasInput = body && Object.prototype.hasOwnProperty.call(body, 'customAnswers');
  if (!questions.length) return { data: {}, questions, answers: {}, errors: null };

  const previous = proposal?.customAnswers && typeof proposal.customAnswers === 'object' ? proposal.customAnswers : {};
  const uploaded = {};
  if (formData) {
    for (const q of questions.filter((x) => x.type === 'file')) {
      const file = formData.get(`customFile_${q.id}`);
      if (file && typeof file === 'object' && file.size) {
        // Without a proposal yet (a check before creating it) the file only counts as answered.
        uploaded[q.id] = proposalId
          ? await saveProposalDocument('other', file, { user, proposalId, entityTenantId })
          : { fileName: 'pending-upload' };
      }
    }
  }
  const input = hasInput ? body.customAnswers : previous;
  const answers = cleanAnswers(questions, { ...input, ...Object.fromEntries(Object.keys(uploaded).map((k) => [k, true])) }, { previous, uploaded });

  if (isSubmitting(status)) {
    const check = validateAnswers(questions, answers);
    if (!check.ok) return { data: {}, questions, answers, errors: check.errors };
  }
  return { data: { customQuestions: questions, customAnswers: answers }, questions, answers, errors: null };
}

/** The 400 response body for unanswered required questions. */
export const answersErrorBody = (errors) => ({
  success: false,
  error: `Answer the institution's questions before submitting: ${errors.map((e) => e.message.replace(/^(Answer|Upload): /, '')).join('; ')}.`,
  questionErrors: errors,
});

/**
 * Upload route (#229): check the request's proposal document and route before anything is
 * saved. Returns { error } (a message) or { route, file }. proposal: the row before this
 * save, or null when creating. The route of an existing proposal never changes.
 */
export async function checkUploadRoute(prisma, { proposal = null, institutionId, body = {}, formData = null, status }) {
  const config = await loadProposalFormConfig(prisma, institutionId);
  const route = proposal ? submissionRouteOf(proposal.submissionRoute) : submissionRouteOf(body.submissionRoute);
  if (!proposal && !routeAllowed(config.routes, route)) {
    return { error: route === 'UPLOAD' ? 'Your institution does not accept uploaded proposals. Use the proposal form.' : 'Your institution asks for proposals to be uploaded as a document.' };
  }
  const raw = formData?.get?.('proposalDocument');
  const file = raw && typeof raw === 'object' && raw.size ? raw : null;
  if (file && route !== 'UPLOAD') return { error: 'Only uploaded proposals have a proposal document.' };
  if (file) {
    const check = checkProposalDocument(file.name, file.size);
    if (!check.ok) return { error: check.error };
  }
  if (route === 'UPLOAD' && isSubmitting(status)) {
    const v = validateUploadSubmission({ ...body, hasDocument: Boolean(file || proposal?.proposalDocument) });
    if (!v.ok) return { error: v.errors.map((e) => e.message).join(' ') };
  }
  return { route, file };
}
