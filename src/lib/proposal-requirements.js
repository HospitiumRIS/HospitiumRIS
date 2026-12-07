/**
 * What a full-form proposal needs before it can be submitted for review (#246).
 * One list for the form (step chips, progress, Review step, submit button) and the
 * server (PUT with a submit status, POST /submit). Drafts may be saved with anything
 * missing. Uploaded proposals (#229) have their own short-form rules.
 *
 * Pure, for node:test.
 */

/** Plain text of a rich-text value (the editor stores HTML). */
export function plainText(v) {
  return String(v ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const wordCount = (v) => {
  const t = plainText(v);
  return t ? t.split(' ').length : 0;
};

const hasText = (v) => plainText(v).length > 0;
const hasItems = (v) => Array.isArray(v) && v.some((x) => String(x ?? '').trim());
const validDate = (v) => v && !Number.isNaN(new Date(v).getTime());

/**
 * Required fields, in form order. step: 0-based step of the full form; field: the
 * id of the input to focus in the form.
 */
export const PROPOSAL_REQUIREMENTS = [
  { key: 'title', label: 'Project title', step: 0, check: (p) => hasText(p.title) },
  { key: 'principalInvestigator', label: 'Principal investigator', step: 0, check: (p) => hasText(p.principalInvestigator) && p.principalInvestigator !== 'Current User' },
  { key: 'departments', label: 'At least one department', step: 0, check: (p) => hasItems(p.departments) },
  { key: 'startDate', label: 'Start date', step: 0, check: (p) => validDate(p.startDate) },
  {
    key: 'endDate',
    label: 'End date after the start date',
    step: 0,
    check: (p) => validDate(p.endDate) && (!validDate(p.startDate) || new Date(p.endDate).getTime() > new Date(p.startDate).getTime()),
  },
  { key: 'researchAreas', label: 'At least one research area', step: 1, check: (p) => hasItems(p.researchAreas) },
  { key: 'researchObjectives', label: 'Research objectives', step: 1, check: (p) => hasText(p.researchObjectives) },
  { key: 'methodology', label: 'Research methods', step: 1, check: (p) => hasText(p.methodology) },
  { key: 'abstract', label: 'Abstract', step: 1, check: (p) => hasText(p.abstract) },
  { key: 'fundingSource', label: 'Funding source', step: 3, check: (p) => hasText(p.fundingSource) },
  // Ethics position (#247): linked, not applied yet, or not required (with a reason).
  { key: 'ethics', label: 'Ethics approval: link it, or say it is not applied yet or not required', step: 4, check: (p) => ethicsStated(p) },
  // Only asked when the study is declared not to need ethics review.
  { key: 'ethicsExemptionReason', label: 'Why ethics review is not required', step: 4, applies: (p) => ethicsStatus(p) === 'NOT_REQUIRED', check: (p) => hasText(p.ethicsExemptionReason) },
];

/** The ethics position a proposal states (#247), from its link or its own field. */
export function ethicsStatus(p = {}) {
  if (p.linkedEthicsApplicationId) return 'LINKED';
  const s = String(p.ethicsApprovalStatus || '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('not required') || s.includes('exempt')) return 'NOT_REQUIRED';
  if (s === 'pending' || s.includes('not applied')) return 'PENDING';
  return 'LINKED'; // Approved / Submitted: written when an application is linked
}

const ethicsStated = (p) => {
  // A form that chose "link" but has not linked anything yet is not done.
  if (p.ethicsChoice === 'link' && !p.linkedEthicsApplicationId) return false;
  return Boolean(ethicsStatus(p));
};

/** Requirements that are not met: [{ key, label, step }]. */
const applicable = (p) => PROPOSAL_REQUIREMENTS.filter((r) => !r.applies || r.applies(p));

export function missingRequirements(proposal = {}) {
  const p = proposal || {};
  return applicable(p).filter((r) => !r.check(p)).map(({ key, label, step }) => ({ key, label, step }));
}

/** Missing requirements grouped by step: { [step]: [...] }. */
export function missingByStep(proposal = {}) {
  const out = {};
  for (const m of missingRequirements(proposal)) (out[m.step] ||= []).push(m);
  return out;
}

/** Share of requirements met, 0–100 (what "% complete" shows). */
export function completionPercent(proposal = {}) {
  const total = applicable(proposal || {}).length;
  return Math.round(((total - missingRequirements(proposal).length) / total) * 100);
}

/** Steps that have requirements (others are optional). */
export const STEPS_WITH_REQUIREMENTS = [...new Set(PROPOSAL_REQUIREMENTS.map((r) => r.step))];

/** The server's answer when a submission is incomplete; null when complete. */
export function submissionError(proposal = {}) {
  const missing = missingRequirements(proposal);
  if (!missing.length) return null;
  return {
    error: `Complete the proposal before submitting. Missing: ${missing.map((m) => m.label.toLowerCase()).join(', ')}.`,
    missingFields: missing,
  };
}

