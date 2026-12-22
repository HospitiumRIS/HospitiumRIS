/**
 * Proposal revision versions (#239).
 *
 * Every submission of a proposal is frozen as a version: v1 at the first submission,
 * v2 at the first resubmission after a revision request, and so on. A version keeps a
 * snapshot of the proposal, the fields that changed against the version before it, the
 * researcher's response to each revision requirement, and the decision that closed it.
 *
 * Pure helpers only (no Prisma) so node:test can load them.
 */
import { plainValue } from './ethics-versions.js';

export const VERSION_STATUSES = ['IN_REVIEW', 'REVISION_REQUESTED', 'APPROVED', 'REJECTED'];
export const VERSION_STATUS_LABELS = {
  IN_REVIEW: 'In review',
  REVISION_REQUESTED: 'Revisions requested',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};
export const VERSION_STATUS_TONE = {
  IN_REVIEW: 'info',
  REVISION_REQUESTED: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
};

/**
 * Fields kept in a version snapshot, in display order.
 * type: text (may hold HTML), date, money, list (strings), people, items (milestones,
 * deliverables), files, json (answers and other structured values), doc (one file).
 */
export const PROPOSAL_VERSION_FIELDS = [
  { key: 'title', label: 'Title', type: 'text' },
  { key: 'principalInvestigator', label: 'Principal investigator', type: 'text' },
  { key: 'coInvestigators', label: 'Co-investigators', type: 'people' },
  { key: 'departments', label: 'Departments', type: 'list' },
  { key: 'startDate', label: 'Start date', type: 'date' },
  { key: 'endDate', label: 'End date', type: 'date' },
  { key: 'researchAreas', label: 'Research areas', type: 'list' },
  { key: 'abstract', label: 'Abstract', type: 'text' },
  { key: 'researchObjectives', label: 'Research objectives', type: 'text' },
  { key: 'methodology', label: 'Methodology', type: 'text' },
  { key: 'milestones', label: 'Milestones', type: 'items' },
  { key: 'deliverables', label: 'Deliverables', type: 'items' },
  { key: 'fundingSource', label: 'Funding source', type: 'text' },
  { key: 'fundingInstitution', label: 'Funding institution', type: 'text' },
  { key: 'grantNumber', label: 'Grant number', type: 'text' },
  { key: 'grantStartDate', label: 'Grant start date', type: 'date' },
  { key: 'grantEndDate', label: 'Grant end date', type: 'date' },
  { key: 'totalBudgetAmount', label: 'Total budget', type: 'money' },
  { key: 'budgetCurrency', label: 'Budget currency', type: 'text' },
  { key: 'budgetDocuments', label: 'Budget documents', type: 'files' },
  { key: 'ethicalConsiderationsOverview', label: 'Ethical considerations', type: 'text' },
  { key: 'consentProcedures', label: 'Consent procedures', type: 'text' },
  { key: 'dataSecurityMeasures', label: 'Data security measures', type: 'text' },
  { key: 'ethicsApprovalStatus', label: 'Ethics approval status', type: 'text' },
  { key: 'ethicsApprovalReference', label: 'Ethics approval reference', type: 'text' },
  { key: 'ethicsCommittee', label: 'Ethics committee', type: 'text' },
  { key: 'ethicsExemptionReason', label: 'Why ethics review is not required', type: 'text' },
  { key: 'ethicsDocuments', label: 'Ethics documents', type: 'files' },
  { key: 'dataManagementPlan', label: 'Data management plan', type: 'files' },
  { key: 'publicationRelevance', label: 'Notes on supporting files', type: 'text' },
  { key: 'impactStatement', label: 'Impact statement', type: 'text' },
  { key: 'disseminationPlan', label: 'Dissemination plan', type: 'text' },
  { key: 'proposalDocument', label: 'Proposal document', type: 'doc' },
  { key: 'customAnswers', label: "Institution questions", type: 'json' },
  // Answers to the institution's forms (#254) as "<form> · <field>": text (formAnswersText)
  { key: 'formAnswers', label: 'Institution forms', type: 'json' },
];

const FIELD_INDEX = Object.fromEntries(PROPOSAL_VERSION_FIELDS.map((f, i) => [f.key, { ...f, order: i }]));
export const versionFieldLabel = (key) => FIELD_INDEX[key]?.label || key;

const toPlain = (v) => {
  if (v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  // Prisma Decimal (and anything else with a numeric toString) becomes a number.
  if (v && typeof v === 'object' && typeof v.toFixed === 'function' && typeof v.toString === 'function') {
    const n = Number(v.toString());
    return Number.isFinite(n) ? n : v.toString();
  }
  return v;
};

/** The snapshot stored on a version: the proposal's content fields as plain JSON. */
export function proposalSnapshot(proposal = {}) {
  const out = {};
  for (const f of PROPOSAL_VERSION_FIELDS) out[f.key] = toPlain(proposal?.[f.key]) ?? null;
  // Which questions were asked goes with the answers.
  if (proposal?.customQuestions !== undefined) out.customQuestions = proposal.customQuestions ?? null;
  out.submissionRoute = proposal?.submissionRoute || 'FORM';
  return JSON.parse(JSON.stringify(out));
}

/** JSON with sorted keys, so the same value always compares equal. */
function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

const isEmpty = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0)
  || (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);

const fileName = (f) => (f && typeof f === 'object' ? f.originalName || f.fileName || f.name || f.filename || 'file' : String(f || ''));
const personName = (p) => (p && typeof p === 'object' ? [p.name || [p.givenName, p.familyName].filter(Boolean).join(' '), p.role ? `(${p.role})` : ''].filter(Boolean).join(' ') || p.email || 'Unnamed' : String(p || ''));
const itemName = (m) => (m && typeof m === 'object' ? [m.title || m.name || m.description || 'Untitled', m.dueDate || m.date ? `· due ${String(m.dueDate || m.date).slice(0, 10)}` : ''].filter(Boolean).join(' ') : String(m || ''));

/** Comparison key for one field value (ignores formatting-only differences). */
function compareKey(field, v) {
  if (isEmpty(v)) return '';
  const type = FIELD_INDEX[field]?.type;
  if (type === 'date') return String(v).slice(0, 10);
  if (type === 'money') return String(Number(v));
  if (type === 'text') return plainValue(v);
  if (type === 'files') return (Array.isArray(v) ? v : [v]).map(fileName).join('\n');
  if (type === 'doc') return fileName(v);
  // People and milestones compare by what is shown (name, role, title, date), so
  // form-only keys (ids, UI flags) never count as a change (#264).
  if (type === 'people' || type === 'items' || type === 'list') return displayValue(field, v);
  return stable(v);
}

/** Readable text of a field value, for the "what changed" list and read-only views. */
export function displayValue(field, v) {
  if (isEmpty(v)) return '';
  const type = FIELD_INDEX[field]?.type;
  switch (type) {
    case 'date': return String(v).slice(0, 10);
    case 'money': return Number(v).toLocaleString('en-US');
    case 'list': return (Array.isArray(v) ? v : [v]).join(', ');
    case 'people': return (Array.isArray(v) ? v : [v]).map(personName).join('\n');
    case 'items': return (Array.isArray(v) ? v : [v]).map(itemName).join('\n');
    case 'files': return (Array.isArray(v) ? v : [v]).map(fileName).join('\n');
    case 'doc': return fileName(v);
    case 'json':
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        return Object.entries(v).map(([k, x]) => `${k}: ${x && typeof x === 'object' ? fileName(x) : plainValue(x)}`).join('\n');
      }
      return plainValue(stable(v));
    default: return plainValue(v);
  }
}

/** Fields that differ between two snapshots: [{ field, label, from, to }] (readable text). */
export function diffProposalSnapshots(before = {}, after = {}) {
  return PROPOSAL_VERSION_FIELDS
    .filter((f) => compareKey(f.key, before?.[f.key]) !== compareKey(f.key, after?.[f.key]))
    .map((f) => ({ field: f.key, label: f.label, from: displayValue(f.key, before?.[f.key]), to: displayValue(f.key, after?.[f.key]) }));
}

/**
 * Revision requirements as separate items. The office writes them as free text; each
 * non-empty line (bullets and numbering stripped) is one requirement. A single
 * paragraph is one requirement.
 */
export function splitRequirements(text) {
  const raw = plainValue(text || '');
  if (!raw) return [];
  const lines = raw.split(/\n+/).map((l) => l.replace(/^\s*(?:[-*•–]|\(?\d+[.)]|\(?[a-z][.)])\s+/i, '').trim()).filter(Boolean);
  return lines.length ? lines : [raw];
}

/**
 * Responses keyed by requirement index ({ "0": "...", "1": "..." } or an array).
 * Returns the indexes of requirements that have no answer.
 */
export function missingResponses(requirements = [], responses = {}) {
  const get = (i) => (Array.isArray(responses) ? responses[i] : responses?.[i] ?? responses?.[String(i)]);
  return requirements.map((_, i) => i).filter((i) => !String(get(i)?.response ?? get(i) ?? '').trim());
}

/** Responses as stored on a version: [{ requirement, response }]. */
export function pairResponses(requirements = [], responses = {}) {
  const get = (i) => (Array.isArray(responses) ? responses[i] : responses?.[i] ?? responses?.[String(i)]);
  return requirements.map((requirement, i) => {
    const r = get(i);
    return { requirement, response: String(r?.response ?? r ?? '').trim() };
  });
}

/** Version status a review decision leaves the version in. */
export function versionStatusForDecision(decision) {
  const d = String(decision || '').toUpperCase();
  if (d.startsWith('APPROV')) return 'APPROVED';
  if (d.startsWith('REJECT')) return 'REJECTED';
  if (d.includes('REVISION')) return 'REVISION_REQUESTED';
  return null;
}

export const versionLabel = (v) => (v?.versionNumber ? `v${v.versionNumber}` : '');

export function sortVersions(versions = []) {
  return [...versions].sort((a, b) => (a.versionNumber || 0) - (b.versionNumber || 0));
}

/** The version a researcher must respond to: the latest, when it asked for revisions. */
export function pendingRevision(versions = []) {
  const last = sortVersions(versions).pop();
  if (!last || last.status !== 'REVISION_REQUESTED') return null;
  const requirementsText = last.decision?.requirements || '';
  return { version: last, requirements: splitRequirements(requirementsText), requirementsText };
}
