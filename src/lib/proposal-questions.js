/**
 * Institution questions on project proposals (#228). Pure: no database, no React.
 *
 * An institution's research office adds its own questions to the proposal form. Each
 * proposal keeps a snapshot of the questions it was asked (customQuestions) next to the
 * answers (customAnswers), so editing the questions later never changes a proposal that
 * was already submitted.
 *
 * Question: { id, label, help, type, required, options: [text], followUp: { label, required } | null }
 * Answers: { [questionId]: value } where value is
 *   text, long  string        number  number         date  'YYYY-MM-DD'
 *   select      one option    yesno   { value: boolean, followUp: string }
 *   file        { fileName, originalName, url, fileId, mimeType, size } (set by the server)
 */

export const QUESTION_TYPES = ['text', 'long', 'number', 'select', 'yesno', 'date', 'file'];
export const QUESTION_TYPE_LABELS = {
  text: 'Short text',
  long: 'Long text',
  number: 'Number',
  select: 'Pick from a list',
  yesno: 'Yes / No',
  date: 'Date',
  file: 'File upload',
};
export const MAX_QUESTIONS = 30;
export const MAX_OPTIONS = 30;
const LIMITS = { label: 200, help: 500, option: 120, text: 500, long: 10000, followUp: 5000 };

const str = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const block = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

/** A question id that is stable and unique within the set. */
function questionId(raw, label, taken) {
  let id = /^[a-zA-Z0-9_-]{1,60}$/.test(String(raw || '')) ? String(raw) : `q_${slug(label) || 'question'}`;
  let n = 2;
  const base = id;
  while (taken.has(id)) id = `${base}_${n++}`;
  taken.add(id);
  return id;
}

/** Clean an institution's questions: known types, trimmed text, options for lists, at most 30. */
export function normalizeQuestions(input) {
  const list = Array.isArray(input) ? input : [];
  const taken = new Set();
  const out = [];
  for (const q of list) {
    if (out.length >= MAX_QUESTIONS) break;
    const label = str(q?.label, LIMITS.label);
    if (!label) continue;
    const type = QUESTION_TYPES.includes(q?.type) ? q.type : 'text';
    const question = {
      id: questionId(q?.id, label, taken),
      label,
      help: str(q?.help, LIMITS.help),
      type,
      required: Boolean(q?.required),
      options: [],
      followUp: null,
    };
    if (type === 'select') {
      const seen = new Set();
      for (const o of Array.isArray(q?.options) ? q.options : []) {
        const t = str(o, LIMITS.option);
        if (t && !seen.has(t.toLowerCase()) && question.options.length < MAX_OPTIONS) {
          seen.add(t.toLowerCase());
          question.options.push(t);
        }
      }
    }
    if (type === 'yesno' && q?.followUp && str(q.followUp.label, LIMITS.label)) {
      question.followUp = { label: str(q.followUp.label, LIMITS.label), required: Boolean(q.followUp.required) };
    }
    out.push(question);
  }
  return out;
}

/** Problems that stop an admin saving the questions (a list with no options). */
export function questionSetErrors(questions = []) {
  const errors = [];
  for (const q of questions) {
    if (q.type === 'select' && q.options.length < 2) errors.push(`"${q.label}" needs at least two options to pick from.`);
  }
  return errors;
}

/**
 * Ways researchers may submit a proposal (#229): the 7-step form and/or a document with a
 * short form. Both are on by default; at least one always stays on.
 */
export function normalizeRoutes(input) {
  const r = input && typeof input === 'object' ? input : {};
  const form = r.form !== false;
  const upload = r.upload !== false;
  return form || upload ? { form, upload } : { form: true, upload: false };
}

/** An institution's proposal form settings, with defaults. */
export function normalizeFormConfig(row = {}) {
  return {
    questions: normalizeQuestions(row?.questions),
    routes: normalizeRoutes(row?.routes),
    // Ethics gate (#232): WARN (default) or BLOCK approval.
    ethicsGate: String(row?.ethicsGate || '').toUpperCase() === 'BLOCK' ? 'BLOCK' : 'WARN',
  };
}

/* ------------------------------------------------------------------ answers */

const isoDay = (v) => {
  if (typeof v !== 'string' && !(v instanceof Date)) return null;
  const s = v instanceof Date ? v.toISOString() : v;
  const day = s.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return Number.isNaN(new Date(`${day}T00:00:00Z`).getTime()) ? null : day;
};

/** Saved file metadata as the server keeps it; anything else is dropped. */
export function cleanFileMeta(v) {
  if (!v || typeof v !== 'object' || typeof v.fileName !== 'string' || !v.fileName) return null;
  const out = {};
  for (const k of ['fileName', 'originalName', 'url', 'fileId', 'mimeType', 'uploadedAt']) if (typeof v[k] === 'string' && v[k]) out[k] = v[k];
  if (Number.isFinite(v.size)) out.size = v.size;
  return out;
}

/**
 * Keep only answers to the given questions, typed. Files are taken from `previous` (what
 * the server already holds) or `uploaded` (files saved in this request), never from the
 * browser, so a client cannot point an answer at someone else's file.
 */
export function cleanAnswers(questions = [], input = {}, { previous = {}, uploaded = {} } = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const out = {};
  for (const q of questions) {
    const v = src[q.id];
    switch (q.type) {
      case 'text': { const t = str(v, LIMITS.text); if (t) out[q.id] = t; break; }
      case 'long': { const t = block(v, LIMITS.long); if (t) out[q.id] = t; break; }
      case 'number': {
        const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
        if (Number.isFinite(n)) out[q.id] = n;
        break;
      }
      case 'date': { const d = isoDay(v); if (d) out[q.id] = d; break; }
      case 'select': { if (typeof v === 'string' && q.options.includes(v)) out[q.id] = v; break; }
      case 'yesno': {
        const raw = v && typeof v === 'object' ? v.value : v;
        const value = raw === true || raw === 'yes' || raw === 'true' ? true : raw === false || raw === 'no' || raw === 'false' ? false : null;
        if (value === null) break;
        const followUp = value && q.followUp ? block(v?.followUp, LIMITS.followUp) : '';
        out[q.id] = followUp ? { value, followUp } : { value };
        break;
      }
      case 'file': {
        const keep = v === null ? null : cleanFileMeta(uploaded[q.id]) || cleanFileMeta(previous[q.id]);
        if (keep) out[q.id] = keep;
        break;
      }
      default: break;
    }
  }
  return out;
}

const answered = (q, a) => {
  if (a === undefined || a === null || a === '') return false;
  if (q.type === 'yesno') return typeof a?.value === 'boolean';
  if (q.type === 'file') return Boolean(a?.fileName);
  return true;
};

/** Required questions without an answer. Returns { ok, errors: [{ id, message }] }. */
export function validateAnswers(questions = [], answers = {}) {
  const errors = [];
  for (const q of questions) {
    const a = answers?.[q.id];
    if (q.required && !answered(q, a)) {
      errors.push({ id: q.id, message: q.type === 'file' ? `Upload: ${q.label}` : `Answer: ${q.label}` });
    } else if (q.type === 'yesno' && a?.value === true && q.followUp?.required && !String(a.followUp || '').trim()) {
      errors.push({ id: q.id, message: `Answer: ${q.followUp.label}` });
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Which questions a proposal is asked. A proposal keeps the set it was first submitted
 * with; drafts follow the institution's current questions.
 */
export function questionsForProposal(proposal = {}, currentQuestions = []) {
  if (!proposal?.status || proposal.status === 'DRAFT') return normalizeQuestions(currentQuestions);
  // Submitted before institutions had questions: nothing was asked.
  return Array.isArray(proposal.customQuestions) ? normalizeQuestions(proposal.customQuestions) : [];
}

/** Answers as label and text, for the proposal pages. */
export function answersForDisplay(questions = [], answers = {}) {
  return normalizeQuestions(questions).map((q) => {
    const a = answers?.[q.id];
    let text = '';
    let file = null;
    let detail = '';
    if (q.type === 'yesno' && typeof a?.value === 'boolean') {
      text = a.value ? 'Yes' : 'No';
      if (a.value && a.followUp) detail = a.followUp;
    } else if (q.type === 'file') {
      file = cleanFileMeta(a);
      text = file ? file.originalName || file.fileName : '';
    } else if (q.type === 'number' && Number.isFinite(a)) {
      text = String(a);
    } else if (typeof a === 'string') {
      text = a;
    }
    return { id: q.id, label: q.label, type: q.type, required: q.required, text, detail, detailLabel: q.followUp?.label || null, file, answered: answered(q, a) };
  });
}

/** Files held in a proposal's answers (for downloads). */
export function answerFiles(answers = {}) {
  return Object.values(answers || {}).map(cleanFileMeta).filter(Boolean);
}
