/**
 * Custom forms (#254): published versions and where a form is used. Pure.
 *
 * - A form is edited as a draft. Publishing freezes the draft as version N (form_versions)
 *   with a list of what changed since N-1; answers keep the version they were given on.
 * - Placement says where a published form appears, per purpose:
 *     PROPOSAL   { routes: ['FORM' | 'UPLOAD'], fundingSources: [], departments: [] }
 *                (empty lists = every funding source / department)
 *     ETHICS     { }  (an extra step on ethics applications)
 *     UPLOAD     { routes: ['UPLOAD'], … }  (kept for older forms; same as PROPOSAL)
 *     STANDALONE { opensAt, closesAt }  (its own link; dates optional)
 */
import { FIELD_TYPES, allFields, isInput, normalizeDefinition } from './definition.js';

// ---------------------------------------------------------------------------
// What changed between two definitions

const canon = (v) => JSON.stringify(v ?? null);

/** Do two definitions say the same thing? (after cleaning) */
export function sameDefinition(a, b) {
  return canon(normalizeDefinition(a)) === canon(normalizeDefinition(b));
}

const WHAT = [
  ['label', 'label'],
  ['type', 'type'],
  ['required', 'required'],
  ['help', 'help text'],
  ['visibility', 'who fills it in'],
  ['sensitive', 'sensitive'],
  ['options', 'options'],
  ['showIf', 'show/hide rule'],
  ['config', 'settings'],
  ['fields', 'columns'],
];

/**
 * The changes from one definition to the next, for the changelog:
 * { sections: { added, removed, changed }, fields: { added, removed, changed }, count, summary }
 * changed fields list what changed ('label', 'options', …). Fields are matched by key,
 * so a renamed field is "changed", never "removed and added".
 */
export function diffDefinitions(before, after) {
  const a = normalizeDefinition(before || { sections: [] });
  const b = normalizeDefinition(after || { sections: [] });

  const secA = new Map(a.sections.map((s) => [s.id, s]));
  const secB = new Map(b.sections.map((s) => [s.id, s]));
  const sections = { added: [], removed: [], changed: [] };
  b.sections.forEach((s) => { if (!secA.has(s.id)) sections.added.push({ id: s.id, title: s.title }); });
  a.sections.forEach((s) => { if (!secB.has(s.id)) sections.removed.push({ id: s.id, title: s.title }); });
  b.sections.forEach((s) => {
    const old = secA.get(s.id);
    if (!old) return;
    const what = [];
    if (old.title !== s.title) what.push('title');
    if (old.description !== s.description) what.push('description');
    if (canon(old.repeat) !== canon(s.repeat)) what.push('repeat');
    if (canon(old.showIf) !== canon(s.showIf)) what.push('show/hide rule');
    if (what.length) sections.changed.push({ id: s.id, title: s.title, was: old.title !== s.title ? old.title : undefined, what });
  });

  const fa = new Map(allFields(a).map(({ field, parent }) => [field.key, { field, parent }]));
  const fb = new Map(allFields(b).map(({ field, parent }) => [field.key, { field, parent }]));
  const name = (f) => f.label || f.config?.text || FIELD_TYPES[f.type]?.label || f.key;
  const fields = { added: [], removed: [], changed: [] };
  fb.forEach(({ field, parent }, key) => { if (!fa.has(key)) fields.added.push({ key, label: name(field), table: parent ? name(parent) : undefined }); });
  fa.forEach(({ field, parent }, key) => { if (!fb.has(key)) fields.removed.push({ key, label: name(field), table: parent ? name(parent) : undefined, answered: isInput(field.type) }); });
  fb.forEach(({ field }, key) => {
    const old = fa.get(key)?.field;
    if (!old) return;
    const what = WHAT.filter(([k]) => k !== 'fields' && canon(old[k]) !== canon(field[k])).map(([, label]) => label);
    if (what.length) fields.changed.push({ key, label: name(field), was: old.label !== field.label ? name(old) : undefined, what });
  });

  const count = sections.added.length + sections.removed.length + sections.changed.length + fields.added.length + fields.removed.length + fields.changed.length;
  const parts = [];
  if (fields.added.length) parts.push(`${fields.added.length} field${fields.added.length === 1 ? '' : 's'} added`);
  if (fields.removed.length) parts.push(`${fields.removed.length} removed`);
  if (fields.changed.length) parts.push(`${fields.changed.length} changed`);
  if (sections.added.length) parts.push(`${sections.added.length} section${sections.added.length === 1 ? '' : 's'} added`);
  if (sections.removed.length) parts.push(`${sections.removed.length} section${sections.removed.length === 1 ? '' : 's'} removed`);
  if (sections.changed.length) parts.push(`${sections.changed.length} section${sections.changed.length === 1 ? '' : 's'} changed`);
  return { sections, fields, count, summary: parts.join(', ') || 'No changes' };
}

// ---------------------------------------------------------------------------
// Placement

export const ROUTES = { FORM: 'Full proposal form', UPLOAD: 'Upload form' };

const list = (v, max = 50) => (Array.isArray(v) ? [...new Set(v.map((x) => String(x || '').trim()).filter(Boolean))].slice(0, max) : []);
const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);

/** Where a form of this purpose is used, cleaned. */
export function normalizePlacement(purpose, p = {}) {
  if (purpose === 'PROPOSAL' || purpose === 'UPLOAD') {
    const routes = list(p?.routes).filter((r) => ROUTES[r]);
    return {
      routes: routes.length ? routes : purpose === 'UPLOAD' ? ['UPLOAD'] : ['FORM', 'UPLOAD'],
      fundingSources: list(p?.fundingSources),
      departments: list(p?.departments),
    };
  }
  if (purpose === 'STANDALONE') return { opensAt: date(p?.opensAt), closesAt: date(p?.closesAt) };
  return {};
}

/** Problems with a placement, or []. */
export function placementErrors(purpose, p) {
  const out = [];
  if ((purpose === 'PROPOSAL' || purpose === 'UPLOAD') && !(p?.routes || []).length) out.push('Choose at least one way of submitting a proposal.');
  if (purpose === 'STANDALONE' && p?.opensAt && p?.closesAt && p.opensAt > p.closesAt) out.push('The closing date is before the opening date.');
  return out;
}

/**
 * Does a proposal-placed form apply to this proposal?
 * proposal: { submissionRoute, fundingSource, departments }
 */
export function appliesToProposal(placement, proposal = {}) {
  const p = placement || {};
  const route = proposal.submissionRoute === 'UPLOAD' ? 'UPLOAD' : 'FORM';
  if (!(p.routes || []).includes(route)) return false;
  const lower = (s) => String(s || '').trim().toLowerCase();
  if ((p.fundingSources || []).length && !p.fundingSources.map(lower).includes(lower(proposal.fundingSource))) return false;
  if ((p.departments || []).length) {
    const depts = (proposal.departments || []).map(lower);
    if (!p.departments.some((d) => depts.includes(lower(d)))) return false;
  }
  return true;
}

/** Is a standalone form open on this day (YYYY-MM-DD)? */
export function isOpen(placement, today = new Date().toISOString().slice(0, 10)) {
  const p = placement || {};
  if (p.opensAt && today < p.opensAt) return false;
  if (p.closesAt && today > p.closesAt) return false;
  return true;
}

/** Plain words for a placement, for lists. */
export function describePlacement(purpose, p = {}) {
  if (purpose === 'PROPOSAL' || purpose === 'UPLOAD') {
    const routes = (p.routes || []).map((r) => ROUTES[r]).join(' and ') || 'nowhere';
    const filters = [
      (p.fundingSources || []).length ? `funded by ${p.fundingSources.join(' or ')}` : '',
      (p.departments || []).length ? `in ${p.departments.join(' or ')}` : '',
    ].filter(Boolean).join(', ');
    return `Proposals: ${routes}${filters ? ` (only ${filters})` : ''}`;
  }
  if (purpose === 'ETHICS') return 'Ethics applications: an extra step';
  if (purpose === 'STANDALONE') {
    if (p.opensAt && p.closesAt) return `Its own link, open ${p.opensAt} to ${p.closesAt}`;
    if (p.opensAt) return `Its own link, opens ${p.opensAt}`;
    if (p.closesAt) return `Its own link, closes ${p.closesAt}`;
    return 'Its own link';
  }
  return '';
}
