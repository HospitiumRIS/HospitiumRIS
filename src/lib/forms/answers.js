/**
 * Custom forms (#252): checking answers against a form definition. The same rules in
 * the browser (test mode now, filling in later) and on the server (when responses are
 * saved, #255). Pure.
 *
 * answers = {
 *   [fieldKey]: value,                              // ordinary fields
 *   [tableKey]: [{ [subKey]: value }],              // repeating table rows
 *   [sectionId]: [{ [fieldKey]: value, ... }],      // a repeating section's entries
 * }
 */
import { FIELD_TYPES, isInput } from './definition.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const URL_RE = /^https?:\/\/[^\s.]+\.\S+$/i;
const PHONE = /^\+?[0-9][0-9 ()-]{6,19}$/;
const ORCID = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const stripTags = (s) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

/** Is the answer empty for this type? */
export function isEmpty(type, v) {
  if (v === null || v === undefined) return true;
  if (type === 'rich_text') return !stripTags(v);
  if (type === 'yes_no') return typeof v !== 'boolean';
  if (type === 'declaration') return v !== true;
  if (type === 'date_range') return !v?.start && !v?.end;
  if (type === 'person') return !String(v?.name || '').trim();
  if (Array.isArray(v)) return v.length === 0;
  return String(v).trim() === '';
}

/** The problem with one answer, or null. */
export function answerError(field, v) {
  const type = field.type;
  const c = field.config || {};
  if (isEmpty(type, v)) return field.required ? (type === 'declaration' ? 'Please confirm this.' : 'This is required.') : null;
  switch (type) {
    case 'short_text':
    case 'long_text': {
      const s = String(v);
      if (c.minLength != null && s.length < c.minLength) return `Use at least ${c.minLength} characters.`;
      if (c.maxLength != null && s.length > c.maxLength) return `Use at most ${c.maxLength} characters.`;
      if (type === 'short_text' && c.pattern) {
        try { if (!new RegExp(`^(?:${c.pattern})$`).test(s)) return 'This is not in the expected format.'; } catch { /* checked in the builder */ }
      }
      return null;
    }
    case 'rich_text':
      return c.maxLength != null && stripTags(v).length > c.maxLength ? `Use at most ${c.maxLength} characters.` : null;
    case 'email': return EMAIL.test(String(v).trim()) ? null : 'Enter an email address.';
    case 'url': return URL_RE.test(String(v).trim()) ? null : 'Enter a full web address (https://…).';
    case 'phone': return PHONE.test(String(v).trim()) ? null : 'Enter a phone number.';
    case 'number':
    case 'currency': {
      const n = Number(v);
      if (Number.isNaN(n)) return 'Enter a number.';
      const decimals = type === 'currency' ? 2 : (c.decimals ?? 0);
      const places = (String(v).split('.')[1] || '').length;
      if (places > decimals) return decimals ? `Use at most ${decimals} decimal places.` : 'Enter a whole number.';
      if (c.min != null && n < c.min) return `The minimum is ${c.min}.`;
      if (c.max != null && n > c.max) return `The maximum is ${c.max}.`;
      return null;
    }
    case 'date':
      if (!DATE.test(String(v))) return 'Enter a date.';
      if (c.min && v < c.min) return `Choose ${c.min} or later.`;
      if (c.max && v > c.max) return `Choose ${c.max} or earlier.`;
      return null;
    case 'date_range':
      if (!DATE.test(v?.start || '') || !DATE.test(v?.end || '')) return 'Enter both dates.';
      return v.start > v.end ? 'The end date is before the start date.' : null;
    case 'single_choice':
      return (field.options || []).some((o) => o.id === v) ? null : 'Choose one of the options.';
    case 'multi_choice': {
      const ids = new Set((field.options || []).map((o) => o.id));
      if (!Array.isArray(v) || v.some((x) => !ids.has(x))) return 'Choose from the options.';
      if (c.minSelected != null && v.length < c.minSelected) return `Choose at least ${c.minSelected}.`;
      if (c.maxSelected != null && v.length > c.maxSelected) return `Choose at most ${c.maxSelected}.`;
      return null;
    }
    case 'rating': {
      const n = Number(v);
      return Number.isInteger(n) && n >= 1 && n <= (c.scale || 5) ? null : 'Choose a rating.';
    }
    case 'file': {
      const files = Array.isArray(v) ? v : [v];
      if (!c.multiple && files.length > 1) return 'Upload one file.';
      for (const f of files) {
        const ext = String(f?.name || '').split('.').pop().toLowerCase();
        if (c.accept?.length && !c.accept.includes(ext)) return `Allowed: ${c.accept.join(', ')}.`;
        if (c.maxSizeMb && f?.size > c.maxSizeMb * 1024 * 1024) return `Each file can be up to ${c.maxSizeMb} MB.`;
      }
      return null;
    }
    case 'person':
      return v?.orcid && !ORCID.test(v.orcid) ? 'The ORCID iD should look like 0000-0002-1825-0097.' : null;
    default:
      return null;
  }
}

/**
 * Check every answer. audience 'researcher' skips fields only the research office fills in.
 * @returns { errors: { [path]: message }, count } — path: key, key.row.subKey,
 *          or sectionId.entry.key for repeating sections
 */
export function checkAnswers(def, answers = {}, { audience = 'researcher' } = {}) {
  const errors = {};
  const visible = (f) => audience !== 'researcher' || f.visibility !== 'office';

  const checkFields = (fields, values, prefix) => {
    fields.filter((f) => isInput(f.type) && visible(f)).forEach((f) => {
      const path = `${prefix}${f.key}`;
      const v = values?.[f.key];
      if (f.type === 'group') {
        const rows = Array.isArray(v) ? v : [];
        const c = f.config || {};
        const min = Math.max(c.minRows || 0, f.required ? 1 : 0);
        if (rows.length < min) errors[path] = min === 1 ? 'Add at least one row.' : `Add at least ${min} rows.`;
        else if (c.maxRows != null && rows.length > c.maxRows) errors[path] = `Add at most ${c.maxRows} rows.`;
        rows.forEach((row, i) => checkFields(f.fields || [], row, `${path}.${i}.`));
        return;
      }
      const e = answerError(f, v);
      if (e) errors[path] = e;
    });
  };

  (def?.sections || []).forEach((s) => {
    if (s.repeat?.enabled) {
      const entries = Array.isArray(answers?.[s.id]) ? answers[s.id] : [];
      if (entries.length < (s.repeat.min || 0)) errors[s.id] = `Add at least ${s.repeat.min} ${s.repeat.itemLabel || 'entries'}.`;
      else if (s.repeat.max && entries.length > s.repeat.max) errors[s.id] = `Add at most ${s.repeat.max}.`;
      entries.forEach((entry, i) => checkFields(s.fields || [], entry, `${s.id}.${i}.`));
    } else {
      checkFields(s.fields || [], answers, '');
    }
  });
  return { errors, count: Object.keys(errors).length };
}

/** A starting set of answers: defaults, minimum rows and entries. */
export function initialAnswers(def) {
  const blank = (fields) => {
    const out = {};
    fields.filter((f) => isInput(f.type)).forEach((f) => {
      if (f.type === 'group') out[f.key] = Array.from({ length: f.config?.minRows || 0 }, () => blank(f.fields || []));
      else if (f.defaultValue !== null && f.defaultValue !== undefined && f.defaultValue !== '') out[f.key] = f.defaultValue;
      else if (f.type === 'multi_choice' || (f.type === 'file')) out[f.key] = [];
    });
    return out;
  };
  let answers = {};
  (def?.sections || []).forEach((s) => {
    if (s.repeat?.enabled) answers[s.id] = Array.from({ length: Math.max(1, s.repeat.min || 0) }, () => blank(s.fields || []));
    else answers = { ...answers, ...blank(s.fields || []) };
  });
  return answers;
}

export { FIELD_TYPES };
