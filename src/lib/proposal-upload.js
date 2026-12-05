/**
 * Proposals submitted as a document with a short form (#229). Pure: no database.
 */

export const SUBMISSION_ROUTES = ['FORM', 'UPLOAD'];
export const UPLOAD_DOCUMENT_EXTENSIONS = ['pdf', 'docx', 'doc'];
export const UPLOAD_DOCUMENT_ACCEPT = '.pdf,.docx,.doc,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword';

export const isUploadProposal = (p) => p?.submissionRoute === 'UPLOAD';

/** The route a proposal is saved with: UPLOAD only when asked for, else FORM. */
export const submissionRouteOf = (value) => (value === 'UPLOAD' ? 'UPLOAD' : 'FORM');

/** Is this route open at the institution? routes: { form, upload } */
export const routeAllowed = (routes = {}, route) => (route === 'UPLOAD' ? routes.upload !== false : routes.form !== false);

/** Is this file acceptable as the proposal document? Returns { ok, error }. */
export function checkProposalDocument(name = '', size = 0, maxBytes = 25 * 1024 * 1024) {
  const ext = String(name).toLowerCase().split('.').pop();
  if (!name || !UPLOAD_DOCUMENT_EXTENSIONS.includes(ext)) return { ok: false, error: 'Upload the proposal as a PDF or Word document.' };
  if (!size) return { ok: false, error: 'The file is empty.' };
  if (size > maxBytes) return { ok: false, error: `The file is larger than ${Math.round(maxBytes / (1024 * 1024))} MB.` };
  return { ok: true, error: null };
}

/**
 * What an uploaded proposal needs before it can be submitted. Returns { ok, errors: [{ field, message }] }.
 * p: { title, departments, startDate, endDate, proposalDocument | hasDocument }
 */
export function validateUploadSubmission(p = {}) {
  const errors = [];
  if (!p.proposalDocument && !p.hasDocument) errors.push({ field: 'document', message: 'Upload the proposal document.' });
  if (!String(p.title || '').trim()) errors.push({ field: 'title', message: 'Add the project title.' });
  if (!(Array.isArray(p.departments) ? p.departments : []).filter(Boolean).length) errors.push({ field: 'departments', message: 'Choose a department.' });
  if (!p.startDate) errors.push({ field: 'startDate', message: 'Add the start date.' });
  if (!p.endDate) errors.push({ field: 'endDate', message: 'Add the end date.' });
  if (p.startDate && p.endDate && new Date(p.endDate) < new Date(p.startDate)) errors.push({ field: 'endDate', message: 'The end date is before the start date.' });
  return { ok: errors.length === 0, errors };
}
