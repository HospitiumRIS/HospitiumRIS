/**
 * Requested changes, tracked from the edits themselves (#264).
 *
 * When the office asks for revisions, each line of the request is an item that can be
 * tied to proposal fields. Whether an item is done is read from the proposal: a tagged
 * field that differs from the version that was sent back counts as changed. Written
 * notes are optional.
 *
 * Pure, for node:test.
 */
import { diffProposalSnapshots, proposalSnapshot, splitRequirements } from './proposal-versions.js';

/**
 * Things a requested change can be about. fields: snapshot keys (proposal-versions);
 * step: 0-based step of the full proposal form (Core, Research, Management, Funding,
 * Ethics, Data plan, Files, Review).
 */
export const REVISION_TARGETS = [
  { key: 'title', label: 'Title', step: 0, fields: ['title'], words: ['title'] },
  { key: 'team', label: 'Investigators', step: 0, fields: ['principalInvestigator', 'coInvestigators'], words: ['investigator', 'co-investigator', 'team', ' pi '] },
  { key: 'departments', label: 'Departments', step: 0, fields: ['departments'], words: ['department'] },
  { key: 'timeline', label: 'Timeline', step: 0, fields: ['startDate', 'endDate'], words: ['timeline', 'start date', 'end date', 'duration', 'schedule'] },
  { key: 'areas', label: 'Research areas', step: 1, fields: ['researchAreas'], words: ['research area', 'field of research'] },
  { key: 'objectives', label: 'Research objectives', step: 1, fields: ['researchObjectives'], words: ['objective', 'aim', 'research question', 'hypothes'] },
  { key: 'methods', label: 'Methods', step: 1, fields: ['methodology'], words: ['method', 'study design', 'sample size', 'sampling', 'analysis plan', 'statistic', 'protocol design'] },
  { key: 'abstract', label: 'Abstract', step: 1, fields: ['abstract'], words: ['abstract', 'summary'] },
  { key: 'milestones', label: 'Milestones and deliverables', step: 2, fields: ['milestones', 'deliverables'], words: ['milestone', 'deliverable', 'workplan', 'work plan', 'gantt'] },
  { key: 'budget', label: 'Funding and budget', step: 3, fields: ['fundingSource', 'fundingInstitution', 'totalBudgetAmount', 'budgetCurrency', 'budgetDocuments'], words: ['budget', 'cost', 'funding', 'funder', 'amount'] },
  { key: 'ethics', label: 'Ethics', step: 4, fields: ['ethicsApprovalStatus', 'ethicsApprovalReference', 'ethicsDocuments', 'ethicsExemptionReason'], words: ['ethic', 'irb', 'erc', 'consent'] },
  { key: 'dmp', label: 'Data management plan', step: 5, fields: ['dataManagementPlan'], words: ['data management', 'dmp', 'data sharing', 'data storage'] },
  { key: 'files', label: 'Supporting files', step: 6, fields: ['publicationRelevance'], words: ['supporting file', 'attachment', 'appendix', 'cv', 'letter of support'] },
  { key: 'document', label: 'Proposal document', step: null, fields: ['proposalDocument'], words: ['proposal document', 'upload', 'pdf', 'word document'] },
  { key: 'questions', label: 'Institution questions and forms', step: 7, fields: ['customAnswers', 'formAnswers'], words: ['institution question', 'questionnaire'] },
];

const TARGETS = Object.fromEntries(REVISION_TARGETS.map((t) => [t.key, t]));
export const revisionTarget = (key) => TARGETS[key] || null;

/** Targets a line of text is probably about (keyword match; the office can change it). */
export function suggestTargets(text = '') {
  const t = ` ${String(text).toLowerCase()} `;
  return REVISION_TARGETS.filter((target) => target.words.some((w) => t.includes(w))).map((target) => target.key);
}

/**
 * Items of a decision: decision.items when the office tagged them, else the lines of
 * the requirements text with suggested targets (older decisions).
 */
export function revisionItems(decision = {}) {
  if (Array.isArray(decision?.items) && decision.items.length) {
    return decision.items
      .map((i) => ({ text: String(i?.text || '').trim(), targets: (i?.targets || []).filter((k) => TARGETS[k]) }))
      .filter((i) => i.text);
  }
  return splitRequirements(decision?.requirements || '').map((text) => ({ text, targets: suggestTargets(text) }));
}

/** Clean items sent by the decision panel; null when none. */
export function normalizeItems(items) {
  if (!Array.isArray(items)) return null;
  const out = items
    .map((i) => ({ text: String(i?.text || '').trim().slice(0, 1000), targets: [...new Set((i?.targets || []).filter((k) => TARGETS[k]))] }))
    .filter((i) => i.text)
    .slice(0, 50);
  return out.length ? out : null;
}

/** Snapshot fields an item covers. */
export const itemFields = (item) => (item?.targets || []).flatMap((k) => TARGETS[k]?.fields || []);

/** Steps an item belongs to (for inline notes and step-chip dots). */
export const itemSteps = (item) => [...new Set((item?.targets || []).map((k) => TARGETS[k]?.step).filter((s) => s !== null && s !== undefined))];

/**
 * Status of each item against the version that was sent back.
 * @param items       revisionItems(...)
 * @param baseSnapshot the snapshot of the version that asked for revisions
 * @param current     the proposal now (form values or the saved record)
 * @returns [{ text, targets, steps, status: 'changed' | 'unchanged' | 'general', changedFields: [label] }]
 */
export function itemStatuses(items = [], baseSnapshot = {}, current = {}) {
  const changes = diffProposalSnapshots(baseSnapshot || {}, proposalSnapshot(current || {}));
  const changed = new Map(changes.map((c) => [c.field, c.label]));
  return items.map((item) => {
    const fields = itemFields(item);
    const steps = itemSteps(item);
    if (!fields.length) return { ...item, steps, status: 'general', changedFields: [] };
    const hit = fields.filter((f) => changed.has(f));
    return { ...item, steps, status: hit.length ? 'changed' : 'unchanged', changedFields: hit.map((f) => changed.get(f)) };
  });
}

/** Counts for the summary bar. */
export function itemCounts(statuses = []) {
  const tracked = statuses.filter((s) => s.status !== 'general');
  return {
    total: statuses.length,
    tracked: tracked.length,
    changed: tracked.filter((s) => s.status === 'changed').length,
    open: tracked.filter((s) => s.status === 'unchanged').length,
    general: statuses.length - tracked.length,
  };
}

/**
 * What is stored on the new version: each requested change, whether it changed, and
 * the researcher's optional note (notes keyed by item index).
 */
export function itemsForVersion(statuses = [], notes = {}) {
  const note = (i) => String((Array.isArray(notes) ? notes[i] : notes?.[i] ?? notes?.[String(i)]) ?? '').trim();
  return statuses.map((s, i) => ({
    requirement: s.text,
    targets: s.targets,
    status: s.status,
    changedFields: s.changedFields,
    response: note(i),
  }));
}
