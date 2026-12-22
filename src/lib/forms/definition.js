/**
 * Custom forms (#252): the form definition, one schema for the builder, the renderer
 * and the server. Pure (no React, no Prisma) so node:test can load it.
 *
 * definition = {
 *   schemaVersion: 1,
 *   sections: [{
 *     id, title, description,
 *     repeat: { enabled, min, max, itemLabel }   // the whole section repeats
 *     fields: [field]
 *   }]
 * }
 * field = {
 *   key,            // stable: made once, never derived from the label
 *   type,           // FIELD_TYPES
 *   label, help, placeholder, required, defaultValue,
 *   visibility,     // 'researcher' | 'office' (filled in by the research office)
 *   sensitive,      // true: left out of response views and exports without view_sensitive_form_data (#255)
 *   options,        // choice fields: [{ id, label }]
 *   config,         // type settings (see FIELD_TYPES[type].config)
 *   fields,         // type 'group' only: its sub-fields (no nested groups)
 * }
 */

export const SCHEMA_VERSION = 1;
export const MAX_FIELDS = 100;
export const MAX_OPTIONS = 30;
export const MAX_SECTIONS = 30;
export const MAX_ROWS = 200;

export const PURPOSES = {
  PROPOSAL: 'Project proposals',
  ETHICS: 'Ethics applications',
  UPLOAD: 'Proposal uploads',
  STANDALONE: 'Standalone form',
};

export const STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'];

/**
 * Field types: label, group in the palette, whether it collects an answer, and the
 * settings it accepts with their defaults.
 */
export const FIELD_TYPES = {
  short_text: { label: 'Short text', group: 'Text', config: { minLength: null, maxLength: 250, pattern: '' } },
  long_text: { label: 'Long text', group: 'Text', config: { minLength: null, maxLength: 5000 } },
  rich_text: { label: 'Rich text', group: 'Text', config: { maxLength: 20000 } },
  email: { label: 'Email', group: 'Text', config: {} },
  phone: { label: 'Phone', group: 'Text', config: {} },
  url: { label: 'Web address', group: 'Text', config: {} },
  number: { label: 'Number', group: 'Numbers and dates', config: { min: null, max: null, decimals: 0, unit: '' } },
  currency: { label: 'Amount of money', group: 'Numbers and dates', config: { min: null, max: null, currency: 'KES' } },
  date: { label: 'Date', group: 'Numbers and dates', config: { min: '', max: '' } },
  date_range: { label: 'Date range', group: 'Numbers and dates', config: {} },
  rating: { label: 'Rating or scale', group: 'Numbers and dates', config: { scale: 5, lowLabel: '', highLabel: '' } },
  // Read-only: worked out from other fields (#253, src/lib/forms/logic.js)
  calculated: { label: 'Calculated', group: 'Numbers and dates', config: { operation: 'sum', inputs: [], table: '', column: '', decimals: 2, prefix: '', suffix: '' } },
  single_choice: { label: 'Single choice', group: 'Choices', choices: true, config: { display: 'radio' } },
  multi_choice: { label: 'Multiple choice', group: 'Choices', choices: true, config: { minSelected: null, maxSelected: null } },
  yes_no: { label: 'Yes / No', group: 'Choices', config: {} },
  declaration: { label: 'Declaration', group: 'Choices', config: { statement: 'I confirm that the information given is correct.' } },
  file: { label: 'File upload', group: 'People and files', config: { accept: ['pdf', 'docx'], maxSizeMb: 10, multiple: false } },
  person: { label: 'Person', group: 'People and files', config: {} },
  department: { label: 'Department', group: 'People and files', config: {} },
  group: { label: 'Repeating table', group: 'Layout', config: { minRows: 0, maxRows: 20, addLabel: 'Add row' } },
  heading: { label: 'Heading', group: 'Layout', display: true, config: { text: 'Heading' } },
  paragraph: { label: 'Paragraph', group: 'Layout', display: true, config: { text: '' } },
  link: { label: 'Link', group: 'Layout', display: true, config: { text: '', url: '' } },
};

export const PALETTE_GROUPS = ['Text', 'Numbers and dates', 'Choices', 'People and files', 'Layout'];
export const CURRENCIES = ['KES', 'USD', 'EUR', 'GBP', 'UGX', 'TZS', 'RWF', 'NGN', 'ZAR', 'GHS', 'ETB'];
export const FILE_TYPES = ['pdf', 'docx', 'doc', 'xlsx', 'xls', 'csv', 'pptx', 'jpg', 'png', 'zip', 'txt'];

/** Does this field type collect an answer? (headings, paragraphs and links do not) */
export const isInput = (type) => Boolean(FIELD_TYPES[type]) && !FIELD_TYPES[type].display;

// ---------------------------------------------------------------------------
// Keys

const KEY_RE = /^[a-z][a-z0-9_]{2,39}$/;

/** A new stable key: f_ + 8 random characters. Never derived from the label. */
export function newKey(prefix = 'f') {
  let r = '';
  const bytes = typeof globalThis.crypto?.getRandomValues === 'function'
    ? globalThis.crypto.getRandomValues(new Uint8Array(8))
    : Array.from({ length: 8 }, () => Math.floor(Math.random() * 256));
  for (const b of bytes) r += 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36];
  return `${prefix}_${r}`;
}

// ---------------------------------------------------------------------------
// Creating and cleaning

/** A new field of a type, with its defaults. */
export function newField(type) {
  const t = FIELD_TYPES[type];
  if (!t) throw new Error(`Unknown field type ${type}`);
  const field = {
    key: newKey(),
    type,
    label: t.display ? '' : t.label,
    help: '',
    placeholder: '',
    required: false,
    defaultValue: null,
    visibility: 'researcher',
    sensitive: false,
    showIf: null,
    config: JSON.parse(JSON.stringify(t.config)),
  };
  if (t.choices) field.options = [{ id: newKey('o'), label: 'Option 1' }, { id: newKey('o'), label: 'Option 2' }];
  if (type === 'group') field.fields = [{ ...newField('short_text'), label: 'Name' }];
  return field;
}

export function newSection(title = 'Section') {
  return { id: newKey('s'), title, description: '', repeat: { enabled: false, min: 1, max: 10, itemLabel: '' }, showIf: null, fields: [] };
}

/** An empty form: one section. */
export function emptyDefinition() {
  return { schemaVersion: SCHEMA_VERSION, sections: [newSection('Section 1')] };
}

const str = (v, max = 500) => (v === null || v === undefined ? '' : String(v).slice(0, max));
const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

function cleanConfig(type, config = {}) {
  const defaults = FIELD_TYPES[type].config;
  const out = {};
  for (const [k, d] of Object.entries(defaults)) {
    const v = config?.[k];
    if (Array.isArray(d)) out[k] = Array.isArray(v) ? v.map((x) => str(x, 40).toLowerCase().replace(/^\./, '')).filter(Boolean).slice(0, 20) : [...d];
    else if (typeof d === 'boolean') out[k] = v === undefined ? d : Boolean(v);
    else if (typeof d === 'number' || d === null) out[k] = v === undefined ? d : num(v);
    else out[k] = v === undefined || v === null ? d : str(v, k === 'text' ? 5000 : 500);
  }
  return out;
}

const RULE_OPS = ['equals', 'not_equals', 'any_of', 'contains', 'answered', 'empty', 'gt', 'lt', 'before', 'after'];
const cleanValue = (v) => {
  if (Array.isArray(v)) return v.map((x) => str(x, 200)).slice(0, MAX_OPTIONS);
  if (typeof v === 'boolean' || typeof v === 'number') return v;
  return v === null || v === undefined ? '' : str(v, 200);
};

/** A show/hide rule (#253), or null for "always shown". */
export function cleanRule(rule) {
  if (!rule || !Array.isArray(rule.conditions)) return null;
  return {
    match: rule.match === 'any' ? 'any' : 'all',
    conditions: rule.conditions.slice(0, 10).map((c) => ({
      source: c?.source === 'fact' ? 'fact' : 'field',
      key: str(c?.key, 40),
      op: RULE_OPS.includes(c?.op) ? c.op : 'equals',
      value: cleanValue(c?.value),
    })),
  };
}

function cleanField(f = {}, { inGroup = false } = {}) {
  const type = FIELD_TYPES[f.type] ? f.type : 'short_text';
  const field = {
    key: str(f.key, 40),
    type,
    label: str(f.label, 300).trim(),
    help: str(f.help, 1000),
    placeholder: str(f.placeholder, 200),
    required: Boolean(f.required) && isInput(type) && type !== 'calculated',
    defaultValue: f.defaultValue ?? null,
    visibility: f.visibility === 'office' ? 'office' : 'researcher',
    sensitive: Boolean(f.sensitive) && isInput(type),
    config: cleanConfig(type, f.config),
  };
  if (FIELD_TYPES[type].choices) {
    field.options = (Array.isArray(f.options) ? f.options : []).map((o) => ({ id: str(o?.id, 40) || newKey('o'), label: str(o?.label, 200).trim() }));
  }
  if (type === 'group' && !inGroup) field.fields = (Array.isArray(f.fields) ? f.fields : []).map((s) => cleanField(s, { inGroup: true }));
  // Table columns have no rules of their own (they follow their table)
  if (!inGroup) field.showIf = cleanRule(f.showIf);
  return field;
}

/** Keep only known properties, with their types; keys and ids are kept as they are. */
export function normalizeDefinition(def) {
  const sections = Array.isArray(def?.sections) ? def.sections : [];
  return {
    schemaVersion: SCHEMA_VERSION,
    sections: sections.map((s) => ({
      id: str(s?.id, 40) || newKey('s'),
      title: str(s?.title, 200).trim(),
      description: str(s?.description, 2000),
      repeat: {
        enabled: Boolean(s?.repeat?.enabled),
        min: Math.max(0, num(s?.repeat?.min) ?? 1),
        max: Math.max(1, num(s?.repeat?.max) ?? 10),
        itemLabel: str(s?.repeat?.itemLabel, 100),
      },
      showIf: cleanRule(s?.showIf),
      fields: (Array.isArray(s?.fields) ? s.fields : []).map((f) => cleanField(f)),
    })),
  };
}

/** Every field, sub-fields included, with where it sits. */
export function allFields(def) {
  const out = [];
  (def?.sections || []).forEach((s, si) => (s.fields || []).forEach((f, fi) => {
    out.push({ field: f, section: s, si, fi, parent: null });
    (f.fields || []).forEach((sub, ci) => out.push({ field: sub, section: s, si, fi, ci, parent: f }));
  }));
  return out;
}

/** Fields that collect answers (layout blocks and the table container itself excluded). */
export const countInputFields = (def) => allFields(def).filter(({ field }) => isInput(field.type) && field.type !== 'group').length;

// ---------------------------------------------------------------------------
// Checking a definition

const where = (x) => `${x.section.title || `Section ${x.si + 1}`} → ${x.parent ? `${x.parent.label || 'table'} → ` : ''}${x.field.label || FIELD_TYPES[x.field.type]?.label || 'field'}`;

/**
 * Problems that stop a form being saved: [{ key, message }] (key: the field, if any).
 * The same list the builder shows.
 */
export function definitionErrors(def) {
  const errors = [];
  const add = (key, message) => errors.push({ key: key || null, message });
  const sections = def?.sections || [];
  if (!sections.length) add(null, 'Add at least one section.');
  if (sections.length > MAX_SECTIONS) add(null, `Use at most ${MAX_SECTIONS} sections.`);
  const n = countInputFields(def);
  if (n > MAX_FIELDS) add(null, `A form can have at most ${MAX_FIELDS} fields; this one has ${n}.`);

  const keys = new Set();
  sections.forEach((s, si) => {
    if (!s.title?.trim()) add(null, `Section ${si + 1} needs a title.`);
    if (s.repeat?.enabled && s.repeat.min > s.repeat.max) add(null, `${s.title || `Section ${si + 1}`}: the minimum number of entries is above the maximum.`);
    const labels = new Map();
    (s.fields || []).forEach((f) => {
      const key = f.label?.trim().toLowerCase();
      if (key && isInput(f.type)) labels.set(key, (labels.get(key) || 0) + 1);
    });
    labels.forEach((count, label) => { if (count > 1) add(null, `${s.title || `Section ${si + 1}`}: more than one field is called "${label}".`); });
  });

  allFields(def).forEach((x) => {
    const f = x.field;
    const t = FIELD_TYPES[f.type];
    if (!t) { add(f.key, `${where(x)}: unknown field type "${f.type}".`); return; }
    if (!KEY_RE.test(f.key || '')) add(f.key, `${where(x)}: the field key is missing or invalid.`);
    else if (keys.has(f.key)) add(f.key, `${where(x)}: two fields share the key ${f.key}.`);
    keys.add(f.key);
    if (isInput(f.type) && !f.label?.trim()) add(f.key, `${where(x)}: add a label.`);
    if (f.type === 'heading' && !f.config?.text?.trim()) add(f.key, `${where(x)}: the heading has no text.`);
    if (f.type === 'link' && !/^https?:\/\/\S+$/i.test(f.config?.url || '')) add(f.key, `${where(x)}: give the link a full web address (https://…).`);
    if (t.choices) {
      const opts = f.options || [];
      if (!opts.length) add(f.key, `${where(x)}: add at least one option.`);
      if (opts.length > MAX_OPTIONS) add(f.key, `${where(x)}: use at most ${MAX_OPTIONS} options.`);
      if (opts.some((o) => !o.label?.trim())) add(f.key, `${where(x)}: an option has no text.`);
      const seen = new Set();
      opts.forEach((o) => { const k = o.label?.trim().toLowerCase(); if (k && seen.has(k)) add(f.key, `${where(x)}: the option "${o.label}" appears twice.`); seen.add(k); });
      const c = f.config || {};
      if (c.minSelected != null && c.maxSelected != null && c.minSelected > c.maxSelected) add(f.key, `${where(x)}: minimum choices is above the maximum.`);
    }
    const c = f.config || {};
    if (['short_text', 'long_text'].includes(f.type) && c.minLength != null && c.maxLength != null && c.minLength > c.maxLength) add(f.key, `${where(x)}: minimum length is above the maximum.`);
    if (['number', 'currency'].includes(f.type) && c.min != null && c.max != null && c.min > c.max) add(f.key, `${where(x)}: the minimum is above the maximum.`);
    if (f.type === 'date' && c.min && c.max && c.min > c.max) add(f.key, `${where(x)}: the earliest date is after the latest.`);
    if (f.type === 'short_text' && c.pattern) { try { new RegExp(c.pattern); } catch { add(f.key, `${where(x)}: the pattern is not a valid regular expression.`); } }
    if (f.type === 'rating' && ![3, 4, 5, 7, 10].includes(Number(c.scale))) add(f.key, `${where(x)}: choose a scale of 3, 4, 5, 7 or 10.`);
    if (f.type === 'file' && (!c.accept?.length || !(c.maxSizeMb > 0) || c.maxSizeMb > 50)) add(f.key, `${where(x)}: choose the allowed file types and a size limit up to 50 MB.`);
    if (f.type === 'group') {
      if (x.parent) add(f.key, `${where(x)}: a table cannot contain another table.`);
      const subs = (f.fields || []).filter((s) => isInput(s.type));
      if (!subs.length) add(f.key, `${where(x)}: add at least one column.`);
      if ((f.fields || []).some((s) => s.type === 'group')) add(f.key, `${where(x)}: a table cannot contain another table.`);
      if (c.minRows != null && c.maxRows != null && c.minRows > c.maxRows) add(f.key, `${where(x)}: the minimum number of rows is above the maximum.`);
      if (c.maxRows > MAX_ROWS) add(f.key, `${where(x)}: at most ${MAX_ROWS} rows.`);
    }
  });
  return errors;
}

/**
 * Keys of the previous definition that are gone or changed type in the new one. Used to
 * warn before saving; renaming a label never changes a key.
 */
export function changedKeys(before, after) {
  const now = new Map(allFields(after).map(({ field }) => [field.key, field.type]));
  return allFields(before)
    .filter(({ field }) => isInput(field.type))
    .filter(({ field }) => !now.has(field.key) || now.get(field.key) !== field.type)
    .map(({ field }) => ({ key: field.key, label: field.label, removed: !now.has(field.key) }));
}
