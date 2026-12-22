/**
 * Custom forms on project proposals (#254, part 2). Pure: no database, no React.
 *
 * A published form placed on proposals (see versions.js, placement) is answered as one
 * response per proposal, tied to the version it was answered on:
 *   - drafts follow the live version (answers carried over by field key);
 *   - once submitted, a response keeps its version, so publishing v2 never changes
 *     what a proposal answered on v1 shows.
 *
 * The institution questions of #228 become a form ("Proposal questions"). The
 * converters here map those questions to fields and their answers to the new keys.
 */
import { FILE_TYPES, SCHEMA_VERSION, isInput, normalizeDefinition } from './definition.js';
import { checkAnswers } from './answers.js';
import { evaluateForm, pruneHidden } from './logic.js';
import { appliesToProposal } from './versions.js';
import { formatCalculated } from './format.js';

/** Purposes whose published forms are asked on proposals. */
export const PROPOSAL_PURPOSES = ['PROPOSAL', 'UPLOAD'];

/** The proposal facts that placement filters and show/hide rules look at. */
export function proposalFacts(p = {}) {
  const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => String(x || '').trim()).filter(Boolean);
  return {
    fundingSource: String(p.fundingSource || '').trim(),
    researchArea: list(p.researchAreas),
    submissionRoute: p.submissionRoute === 'UPLOAD' ? 'UPLOAD' : 'FORM',
    department: list(p.departments),
  };
}

/** Placement filters in the shape appliesToProposal expects. */
const placementSubject = (facts) => ({ submissionRoute: facts.submissionRoute, fundingSource: facts.fundingSource, departments: facts.department });

/**
 * The forms asked on a proposal now.
 * forms: [{ formId, placement, locked, ... }] as the server lists them. A locked form
 * (the proposal was submitted with it) is always kept; the others follow the placement.
 */
export function applicableForms(forms = [], facts = {}) {
  return forms.filter((f) => f.locked || appliesToProposal(f.placement, placementSubject(facts)));
}

/** A drafts-only status: anything else keeps the versions it was submitted with. */
export const followsLiveVersion = (status) => !status || status === 'DRAFT';

/* ------------------------------------------------------------- #228 questions */

const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

/** Field keys for #228 questions: stable for the same question set (q_ + its id). */
export function legacyKeys(questions = []) {
  const taken = new Set();
  const out = {};
  for (const q of questions) {
    let base = `q_${slug(q.id) || 'question'}`.slice(0, 34);
    if (!/^[a-z]/.test(base)) base = `q_${base}`;
    let key = base;
    let n = 2;
    while (taken.has(key) || key.length < 3) key = `${base}_${n++}`;
    taken.add(key);
    out[q.id] = { key, followUpKey: `${key}_more`.slice(0, 40) };
  }
  return out;
}

const optionId = (i) => `o_${i + 1}`;

/** The #228 questions as a form definition: one section, a field per question. */
export function legacyToDefinition(questions = [], { title = 'Questions' } = {}) {
  const keys = legacyKeys(questions);
  const fields = [];
  for (const q of questions) {
    const { key, followUpKey } = keys[q.id];
    const base = { key, label: q.label, help: q.help || '', placeholder: '', required: Boolean(q.required), defaultValue: null, visibility: 'researcher', showIf: null };
    switch (q.type) {
      case 'long': fields.push({ ...base, type: 'long_text', config: { minLength: null, maxLength: 10000 } }); break;
      case 'number': fields.push({ ...base, type: 'number', config: { min: null, max: null, decimals: 6, unit: '' } }); break;
      case 'date': fields.push({ ...base, type: 'date', config: { min: '', max: '' } }); break;
      case 'select':
        fields.push({ ...base, type: 'single_choice', options: (q.options || []).map((label, i) => ({ id: optionId(i), label })), config: { display: 'dropdown' } });
        break;
      case 'yesno':
        fields.push({ ...base, type: 'yes_no', config: {} });
        if (q.followUp?.label) {
          fields.push({
            key: followUpKey, type: 'long_text', label: q.followUp.label, help: '', placeholder: '', required: Boolean(q.followUp.required), defaultValue: null, visibility: 'researcher',
            showIf: { match: 'all', conditions: [{ source: 'field', key, op: 'equals', value: true }] },
            config: { minLength: null, maxLength: 5000 },
          });
        }
        break;
      case 'file': fields.push({ ...base, type: 'file', config: { accept: [...FILE_TYPES], maxSizeMb: 25, multiple: false } }); break;
      default: fields.push({ ...base, type: 'short_text', config: { minLength: null, maxLength: 500, pattern: '' } });
    }
  }
  return normalizeDefinition({ schemaVersion: SCHEMA_VERSION, sections: [{ id: 's_questions', title, description: '', repeat: { enabled: false, min: 1, max: 10, itemLabel: '' }, showIf: null, fields }] });
}

/** #228 answers under the new field keys. Nothing is dropped that the old form held. */
export function legacyToAnswers(questions = [], answers = {}) {
  const keys = legacyKeys(questions);
  const out = {};
  for (const q of questions) {
    const a = answers?.[q.id];
    if (a === undefined || a === null || a === '') continue;
    const { key, followUpKey } = keys[q.id];
    switch (q.type) {
      case 'select': {
        const i = (q.options || []).indexOf(a);
        if (i >= 0) out[key] = optionId(i);
        break;
      }
      case 'yesno':
        if (typeof a?.value === 'boolean') {
          out[key] = a.value;
          if (a.followUp) out[followUpKey] = a.followUp;
        }
        break;
      case 'file':
        if (a?.fileName) out[key] = [{ ...a, name: a.originalName || a.fileName }];
        break;
      default: out[key] = a;
    }
  }
  return out;
}

/* ---------------------------------------------------------------------- files */

/** Saved file metadata as the server keeps it (never trusted from the browser). */
export function cleanSavedFile(v) {
  if (!v || typeof v !== 'object' || typeof v.fileName !== 'string' || !v.fileName) return null;
  const out = {};
  for (const k of ['fileName', 'originalName', 'url', 'fileId', 'mimeType', 'uploadedAt']) if (typeof v[k] === 'string' && v[k]) out[k] = v[k];
  if (Number.isFinite(v.size)) out.size = v.size;
  out.name = out.originalName || (typeof v.name === 'string' && v.name ? v.name.slice(0, 255) : '') || out.fileName;
  return out;
}

/** Walk every file field's value: fn(list, path, field) returns the new list. */
function mapFileValues(def, answers = {}, fn) {
  const out = JSON.parse(JSON.stringify(answers || {}, (k, v) => (typeof File !== 'undefined' && v instanceof File ? { __file: true } : v)));
  // Keep File objects (JSON drops them): copy the originals back where they were.
  const walk = (fields, src, dst, prefix) => {
    (fields || []).forEach((f) => {
      if (f.type === 'group') {
        (Array.isArray(src?.[f.key]) ? src[f.key] : []).forEach((row, i) => { if (dst?.[f.key]?.[i]) walk(f.fields, row, dst[f.key][i], `${prefix}${f.key}.${i}.`); });
      } else if (f.type === 'file' && dst && f.key in (src || {})) {
        dst[f.key] = fn(Array.isArray(src[f.key]) ? src[f.key] : src[f.key] ? [src[f.key]] : [], `${prefix}${f.key}`, f);
      }
    });
  };
  (def?.sections || []).forEach((s) => {
    if (s.repeat?.enabled) (Array.isArray(answers?.[s.id]) ? answers[s.id] : []).forEach((entry, i) => { if (out[s.id]?.[i]) walk(s.fields, entry, out[s.id][i], `${s.id}.${i}.`); });
    else walk(s.fields, answers, out, '');
  });
  return out;
}

const isBrowserFile = (v) => typeof File !== 'undefined' && v instanceof File;

/**
 * In the browser, before saving: files chosen but not uploaded yet are taken out and
 * replaced with { pending: token }. Returns { answers, files: [{ token, file }] }.
 */
export function takeOutFiles(def, answers, tokenPrefix = 'f') {
  const files = [];
  const clean = mapFileValues(def, answers, (list) => list.map((v) => {
    if (!isBrowserFile(v)) return v;
    const token = `${tokenPrefix}${files.length}`;
    files.push({ token, file: v });
    return { pending: token };
  }));
  return { answers: clean, files };
}

/**
 * On the server: file answers become saved metadata. A { pending } item takes the file
 * uploaded in this request; any other item must match a file the response already
 * holds (by fileName), so a browser cannot point an answer at someone else's file.
 */
export function settleFiles(def, answers, { previous = {}, uploaded = {} } = {}) {
  const held = new Map();
  mapFileValues(def, previous, (list) => { list.forEach((v) => { const f = cleanSavedFile(v); if (f) held.set(f.fileName, f); }); return list; });
  return mapFileValues(def, answers, (list) => list
    .map((v) => (v?.pending ? cleanSavedFile(uploaded[v.pending]) : held.get(v?.fileName) || null))
    .filter(Boolean));
}

/** Every saved file in a response (for downloads). */
export function responseFiles(def, answers) {
  const out = [];
  mapFileValues(def, answers, (list) => { list.forEach((v) => { const f = cleanSavedFile(v); if (f) out.push(f); }); return list; });
  return out;
}

/** The file field a { pending } token was given for, with its path. */
export function pendingFileFields(def, answers) {
  const out = {};
  mapFileValues(def, answers, (list, path, field) => { list.forEach((v) => { if (v?.pending) out[v.pending] = { field, path }; }); return list; });
  return out;
}

/* ----------------------------------------------------------- checking, saving */

/**
 * The answers to store for one form: hidden fields dropped, calculated values filled
 * in, and (when submitting) every shown required field answered.
 * @returns { answers, errors: { [path]: message } | null }
 */
export function prepareResponse(def, answers, { facts = {}, submitting = false } = {}) {
  const kept = pruneHidden(def, answers || {}, { facts });
  if (!submitting) return { answers: kept, errors: null };
  const { errors, count } = checkAnswers(def, kept, { audience: 'researcher', facts });
  return { answers: kept, errors: count ? errors : null };
}

/** One message for a 400 response: the forms with unanswered fields. */
export function formErrorsMessage(problems = []) {
  const names = problems.map((p) => `${p.name} (${p.count} to fix)`);
  return `Complete your institution's forms before submitting: ${names.join('; ')}.`;
}

/* ------------------------------------------------------------- reading answers */

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** One answer as text. */
export function answerText(field, v) {
  if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return '';
  const c = field.config || {};
  switch (field.type) {
    case 'single_choice': return (field.options || []).find((o) => o.id === v)?.label || '';
    case 'multi_choice': return (Array.isArray(v) ? v : []).map((id) => (field.options || []).find((o) => o.id === id)?.label).filter(Boolean).join(', ');
    case 'yes_no': return v === true ? 'Yes' : v === false ? 'No' : '';
    case 'declaration': return v === true ? 'Confirmed' : '';
    case 'currency': return `${c.currency || ''} ${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();
    case 'number': return `${v}${c.unit ? ` ${c.unit}` : ''}`;
    case 'date': return DAY.test(String(v)) ? String(v) : '';
    case 'date_range': return v?.start || v?.end ? `${v.start || '?'} to ${v.end || '?'}` : '';
    case 'rating': return `${v} of ${c.scale || 5}`;
    case 'file': return (Array.isArray(v) ? v : [v]).map((f) => f?.originalName || f?.name || f?.fileName).filter(Boolean).join(', ');
    case 'person': return [v?.name, v?.orcid ? `(ORCID ${v.orcid})` : ''].filter(Boolean).join(' ');
    case 'calculated': return formatCalculated(field, v);
    case 'rich_text': return String(v).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    default: return String(v);
  }
}

/**
 * A response for reading: sections with their rows. Tables list each row; repeating
 * sections list each entry. Hidden fields are left out; office-only fields are shown
 * only to the office.
 * @returns [{ id, title, rows: [{ path, label, text, files, table: [{ label, cells }] }] }]
 */
export function readResponse(def, answers = {}, { facts = {}, audience = 'office', includeSensitive = true } = {}) {
  const kept = pruneHidden(def, answers || {}, { facts });
  const { isHidden } = evaluateForm(def, answers || {}, { facts });
  // includeSensitive false: fields marked sensitive are left out (#255)
  const shown = (f, prefix) => isInput(f.type) && (audience !== 'researcher' || f.visibility !== 'office') && (includeSensitive || !f.sensitive) && !isHidden(`${prefix}${f.key}`);
  const rowsFor = (fields, values, prefix) => (fields || []).filter((f) => shown(f, prefix)).map((f) => {
    const v = values?.[f.key];
    const path = `${prefix}${f.key}`;
    if (f.type === 'group') {
      const cols = (f.fields || []).filter((c) => isInput(c.type) && (audience !== 'researcher' || c.visibility !== 'office') && (includeSensitive || !c.sensitive));
      const rows = Array.isArray(v) ? v : [];
      return { path, label: f.label, text: rows.length ? `${rows.length} row${rows.length === 1 ? '' : 's'}` : '', columns: cols.map((c) => c.label), table: rows.map((r) => cols.map((c) => answerText(c, r?.[c.key]))) };
    }
    return { path, label: f.label, text: answerText(f, v), files: f.type === 'file' ? (Array.isArray(v) ? v : []).map(cleanSavedFile).filter(Boolean) : null };
  });
  const out = [];
  (def?.sections || []).forEach((s) => {
    if (isHidden(s.id)) return;
    if (s.repeat?.enabled) {
      const entries = Array.isArray(kept?.[s.id]) ? kept[s.id] : null;
      if (!entries) return;
      entries.forEach((entry, i) => out.push({ id: `${s.id}.${i}`, title: `${s.title} · ${s.repeat.itemLabel || 'entry'} ${i + 1}`, rows: rowsFor(s.fields, entry, `${s.id}.${i}.`) }));
    } else {
      const rows = rowsFor(s.fields, kept, '');
      if (rows.length) out.push({ id: s.id, title: s.title, rows });
    }
  });
  return out;
}

/**
 * Form answers as flat text for the proposal's version comparison (#239):
 * { "<form> · <field>": "text" }. Labels, not keys, so the list reads as it looks.
 */
export function formAnswersText(responses = [], facts = {}) {
  const out = {};
  for (const r of responses) {
    for (const section of readResponse(r.definition, r.answers, { facts })) {
      for (const row of section.rows) {
        const label = `${r.name} · ${row.label}`;
        let text = row.text;
        if (row.table) text = row.table.map((cells) => cells.filter(Boolean).join(' | ')).join('\n');
        if (!text) continue;
        let k = label;
        let n = 2;
        while (k in out) k = `${label} (${n++})`;
        out[k] = text;
      }
    }
  }
  return out;
}

/* ------------------------------------------------------ research-office fields */

const officeKeys = (def) => {
  const keys = new Set();
  (def?.sections || []).forEach((s) => { if (!s.repeat?.enabled) (s.fields || []).forEach((f) => { if (f.visibility === 'office') keys.add(f.key); }); });
  return keys;
};

/** Answers a researcher may see: fields only the research office fills in left out. */
export function withoutOfficeFields(def, answers = {}) {
  const office = officeKeys(def);
  return Object.fromEntries(Object.entries(answers || {}).filter(([k]) => !office.has(k)));
}

/** A researcher's save: the research office's own answers are kept as they were. */
export function keepOfficeFields(def, stored = {}, input = {}) {
  const office = officeKeys(def);
  const out = Object.fromEntries(Object.entries(input || {}).filter(([k]) => !office.has(k)));
  for (const k of office) if (stored && k in stored) out[k] = stored[k];
  return out;
}

/* ------------------------------------------------------------- in the browser */

/**
 * Every form's answers ready to send: File objects (anywhere in the answers) are taken
 * out and replaced with { pending: token }; send each as formFile_<token>.
 * @returns { formAnswers, files: [{ token, file }] }
 */
export function takeOutAllFiles(formAnswers = {}) {
  const files = [];
  const walk = (v) => {
    if (isBrowserFile(v)) {
      const token = `t${files.length}`;
      files.push({ token, file: v });
      return { pending: token };
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return { formAnswers: walk(formAnswers || {}), files };
}

/** After a save: lists that held chosen files take the server's stored list instead. */
export function replaceSentFiles(current, saved) {
  if (Array.isArray(current)) {
    if (current.some(isBrowserFile)) return Array.isArray(saved) ? saved : current.filter((x) => !isBrowserFile(x));
    return current.map((x, i) => replaceSentFiles(x, Array.isArray(saved) ? saved[i] : undefined));
  }
  if (current && typeof current === 'object' && !isBrowserFile(current)) {
    return Object.fromEntries(Object.entries(current).map(([k, x]) => [k, replaceSentFiles(x, saved && typeof saved === 'object' ? saved[k] : undefined)]));
  }
  return current;
}

/** Chosen files as { name, size } so the checks (which copy answers as JSON) see them. */
export function filesAsInfo(v) {
  if (isBrowserFile(v)) return { name: v.name, size: v.size };
  if (Array.isArray(v)) return v.map(filesAsInfo);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, filesAsInfo(x)]));
  return v;
}

/** Check the forms in the browser before submitting: { [formId]: { [path]: message } }. */
export function checkFormsInBrowser(forms = [], formAnswers = {}, facts = {}) {
  const out = {};
  for (const f of forms) {
    const { errors, count } = checkAnswers(f.definition, filesAsInfo(formAnswers?.[f.formId] ?? f.answers ?? {}), { audience: 'researcher', facts });
    if (count) out[f.formId] = errors;
  }
  return out;
}
