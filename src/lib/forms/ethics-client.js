/**
 * Saving an ethics application's answers to the institution's forms (#254), in the
 * browser. Files chosen in the forms go as formFile_<token>.
 * @returns { ok, formAnswers?, formErrors?, error? }
 */
import { takeOutAllFiles } from './proposal.js';

export async function saveEthicsFormAnswers(applicationId, formAnswers = {}) {
  if (!applicationId || !formAnswers || !Object.keys(formAnswers).length) return { ok: true, formAnswers: null };
  const sent = takeOutAllFiles(formAnswers);
  const body = new FormData();
  body.append('formAnswers', JSON.stringify(sent.formAnswers));
  sent.files.forEach(({ token, file }) => body.append(`formFile_${token}`, file));
  const res = await fetch(`/api/ethics/applications/${applicationId}/forms`, { method: 'PUT', body, credentials: 'include' });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) return { ok: false, error: json.error || 'Your answers could not be saved.', formErrors: json.formErrors || null };
  return { ok: true, formAnswers: json.formAnswers || null };
}
