/**
 * Custom forms (#255): the research office's view of what a form collected. Pure.
 *
 * A row is one submitted response:
 *   { id, subjectType, subjectId, submittedAt, version, who: { name, email },
 *     record: { type, id, title } | null, definition (its own version), answers }
 * Columns are the union of every version's fields, newest first, matched by key, so a
 * field renamed in v2 is one column and a field removed in v2 still shows v1 answers.
 *
 * The table and the export use the same filterRows, so an export always matches the
 * filtered table. Fields marked sensitive are left out of both (and out of search and
 * filters) unless the user may see them.
 */
import { isInput, normalizeDefinition } from './definition.js';
import { answerText } from './proposal.js';

export const SENSITIVE_PERMISSION = 'view_sensitive_form_data';

const NUMERIC = new Set(['number', 'currency', 'rating', 'calculated']);
const CHOICE = new Set(['single_choice', 'multi_choice', 'yes_no']);
export const filterKind = (type) => (CHOICE.has(type) ? 'choice' : NUMERIC.has(type) ? 'number' : type === 'date' ? 'date' : null);

/**
 * The columns for a form's responses, from its versions' definitions (newest first).
 * @returns { fields: [{ key, label, type, field }], groups: [{ key, label, kind, columns }], hiddenSensitive }
 *   fields: answers of ordinary (non-repeating) sections; groups: tables and repeating
 *   sections, which export to a sheet of their own or flattened into one cell.
 */
export function responseColumns(definitions = [], { includeSensitive = false } = {}) {
  const fields = [];
  const groups = [];
  const seen = new Set();
  let hiddenSensitive = 0;
  const take = (f) => {
    if (seen.has(f.key)) return false;
    seen.add(f.key);
    if (f.sensitive && !includeSensitive) { hiddenSensitive += 1; return false; }
    return true;
  };
  for (const raw of definitions) {
    const def = normalizeDefinition(raw);
    for (const s of def.sections || []) {
      if (s.repeat?.enabled) {
        if (seen.has(s.id)) continue;
        seen.add(s.id);
        const cols = (s.fields || []).filter((f) => isInput(f.type) && (includeSensitive || !f.sensitive));
        hiddenSensitive += (s.fields || []).filter((f) => isInput(f.type) && f.sensitive && !includeSensitive).length;
        groups.push({ key: s.id, label: s.title || 'Entries', kind: 'section', columns: cols.map((c) => ({ key: c.key, label: c.label, type: c.type, field: c })) });
        continue;
      }
      for (const f of s.fields || []) {
        if (!isInput(f.type) || !take(f)) continue;
        if (f.type === 'group') {
          groups.push({ key: f.key, label: f.label, kind: 'table', columns: (f.fields || []).filter((c) => isInput(c.type)).map((c) => ({ key: c.key, label: c.label, type: c.type, field: c })) });
        } else {
          fields.push({ key: f.key, label: f.label, type: f.type, field: f });
        }
      }
    }
  }
  return { fields, groups, hiddenSensitive };
}

/** Fields the table can filter on, with their choices (from the newest version). */
export function filterableFields(columns) {
  return columns.fields
    .filter((c) => filterKind(c.type))
    .map((c) => ({
      key: c.key,
      label: c.label,
      kind: filterKind(c.type),
      options: c.type === 'yes_no'
        ? [{ id: 'true', label: 'Yes' }, { id: 'false', label: 'No' }]
        : CHOICE.has(c.type) ? (c.field.options || []).map((o) => ({ id: o.id, label: o.label })) : null,
    }));
}

/** A row's field as its own version defines it (labels of old choices stay right). */
const fieldIn = (row, col) => {
  for (const s of row.definition?.sections || []) for (const f of s.fields || []) if (f.key === col.key) return f;
  return col.field;
};

/** A row's answer as text, for the table, search and CSV. */
export function cellText(row, col) {
  return answerText(fieldIn(row, col), row.answers?.[col.key]);
}

/** A row's answer for a spreadsheet: numbers stay numbers. */
export function cellValue(row, col) {
  const v = row.answers?.[col.key];
  if (NUMERIC.has(col.type) && typeof v === 'number' && Number.isFinite(v)) return v;
  return cellText(row, col);
}

/** A table or repeating section's rows as text: [[cell, …], …]. */
export function groupRows(row, group) {
  const list = Array.isArray(row.answers?.[group.key]) ? row.answers[group.key] : [];
  return list.map((entry) => group.columns.map((c) => answerText(c.field, entry?.[c.key])));
}

const asList = (v) => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v]);

/**
 * Keep the rows that match every filter and the search.
 * filters: [{ key, values: [...] }] for choices (option ids, 'true'/'false'),
 *          [{ key, min, max }] for numbers and dates (inclusive; either may be empty);
 *          plus { key: '$version', values: [n] } and { key: '$submitted', min, max } (YYYY-MM-DD).
 * Filters on columns the user cannot see are ignored.
 */
export function filterRows(rows = [], columns, { filters = [], search = '' } = {}) {
  const byKey = new Map(columns.fields.map((c) => [c.key, c]));
  const active = (filters || []).filter((f) => f && (f.key === '$version' || f.key === '$submitted' || byKey.has(f.key)));
  const q = String(search || '').trim().toLowerCase();
  return rows.filter((row) => {
    for (const f of active) {
      if (f.key === '$version') {
        if (asList(f.values).length && !asList(f.values).map(Number).includes(row.version)) return false;
        continue;
      }
      if (f.key === '$submitted') {
        const d = String(row.submittedAt || '').slice(0, 10);
        if ((f.min && d < f.min) || (f.max && d > f.max)) return false;
        continue;
      }
      const col = byKey.get(f.key);
      const kind = filterKind(col.type);
      const v = row.answers?.[f.key];
      if (kind === 'choice') {
        const want = asList(f.values).map(String);
        if (!want.length) continue;
        if (!asList(v).map(String).some((x) => want.includes(x))) return false;
      } else if (kind === 'number') {
        const lo = f.min === '' || f.min === null || f.min === undefined ? null : Number(f.min);
        const hi = f.max === '' || f.max === null || f.max === undefined ? null : Number(f.max);
        if (lo === null && hi === null) continue;
        if (typeof v !== 'number' || (lo !== null && v < lo) || (hi !== null && v > hi)) return false;
      } else if (kind === 'date') {
        if (!f.min && !f.max) continue;
        if (typeof v !== 'string' || !v || (f.min && v < f.min) || (f.max && v > f.max)) return false;
      }
    }
    if (q) {
      const hay = [row.who?.name, row.who?.email, row.record?.title, ...columns.fields.map((c) => cellText(row, c)),
        ...columns.groups.flatMap((g) => groupRows(row, g).flat())].filter(Boolean).join(' \n ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

const RECORD_LABELS = { PROPOSAL: 'Proposal', ETHICS: 'Ethics application', STANDALONE: '' };
const META = [
  ['Response ID', (r) => r.id],
  ['Researcher', (r) => r.who?.name || ''],
  ['Email', (r) => r.who?.email || ''],
  ['Submitted', (r) => (r.submittedAt ? new Date(r.submittedAt).toISOString().replace('T', ' ').slice(0, 16) : '')],
  ['Form version', (r) => r.version],
  ['Linked record', (r) => (r.record ? `${RECORD_LABELS[r.subjectType] || ''}${RECORD_LABELS[r.subjectType] ? ': ' : ''}${r.record.title || ''}` : '')],
];
export const columnHeader = (c) => `${c.label} [${c.key}]`;

/**
 * The export: sheets of { name, header, rows }. One row per submission on the first
 * sheet. groups: 'sheets' puts each table / repeating section on a sheet of its own
 * (Response ID + Row + its columns); 'flatten' puts it in one cell
 * ("Item: Test kits | Cost: KES 12,000.00; …"). CSV always uses the first sheet, flattened.
 */
export function exportSheets(rows = [], columns, { groups = 'sheets', formName = 'Responses', typed = false } = {}) {
  const flatten = groups === 'flatten';
  const header = [...META.map(([h]) => h), ...columns.fields.map(columnHeader), ...(flatten ? columns.groups.map((g) => `${g.label} [${g.key}]`) : [])];
  const main = rows.map((r) => [
    ...META.map(([, get]) => get(r)),
    ...columns.fields.map((c) => (typed ? cellValue(r, c) : cellText(r, c))),
    ...(flatten ? columns.groups.map((g) => groupRows(r, g).map((cells) => g.columns.map((c, i) => (cells[i] ? `${c.label}: ${cells[i]}` : '')).filter(Boolean).join(' | ')).join('; ')) : []),
  ]);
  const used = new Set();
  const sheetName = (n) => {
    let base = String(n || 'Sheet').replace(/[\][:*?/\\]/g, ' ').trim().slice(0, 31) || 'Sheet';
    let name = base;
    let i = 2;
    while (used.has(name.toLowerCase())) { const tag = ` (${i++})`; name = `${base.slice(0, 31 - tag.length)}${tag}`; }
    used.add(name.toLowerCase());
    return name;
  };
  const sheets = [{ name: sheetName(formName), header, rows: main }];
  if (!flatten) {
    for (const g of columns.groups) {
      const out = [];
      rows.forEach((r) => groupRows(r, g).forEach((cells, i) => out.push([r.id, r.who?.name || '', i + 1, ...cells])));
      sheets.push({ name: sheetName(g.label), header: ['Response ID', 'Researcher', 'Row', ...g.columns.map(columnHeader)], rows: out });
    }
  }
  return sheets;
}

/** CSV text (with a byte-order mark so Excel reads UTF-8). Cells that a spreadsheet would run as a formula are quoted with a leading apostrophe. */
export function toCsv(sheet) {
  const cell = (v) => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `\uFEFF${[sheet.header, ...sheet.rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

/** Spreadsheet cells: the same formula guard for text cells. */
export const safeCell = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

/** May this user see sensitive answers? permissions: the account type's list. */
export function maySeeSensitive(user = {}, permissions = []) {
  if (user?.accountType === 'GLOBAL_ADMIN') return true;
  return Array.isArray(permissions) && permissions.includes(SENSITIVE_PERMISSION);
}

/** A definition and answers with sensitive fields taken out: { definition, answers, hidden }. */
export function withoutSensitive(def, answers = {}) {
  const d = normalizeDefinition(def);
  let hidden = 0;
  const strip = (fields) => (fields || []).filter((f) => { if (f.sensitive) { hidden += 1; return false; } return true; })
    .map((f) => (f.type === 'group' ? { ...f, fields: strip(f.fields) } : f));
  const keys = new Set();
  d.sections.forEach((s) => (s.fields || []).forEach((f) => { if (f.sensitive) keys.add(f.key); }));
  const definition = { ...d, sections: d.sections.map((s) => ({ ...s, fields: strip(s.fields) })) };
  const out = {};
  for (const [k, v] of Object.entries(answers || {})) {
    if (keys.has(k)) continue;
    const sec = d.sections.find((s) => s.id === k && s.repeat?.enabled);
    out[k] = sec && Array.isArray(v) ? v.map((e) => Object.fromEntries(Object.entries(e || {}).filter(([ek]) => !keys.has(ek)))) : v;
  }
  return { definition, answers: out, hidden };
}
