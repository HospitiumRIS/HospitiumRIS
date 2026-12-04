/**
 * Ethics protocol versioning. Pure: no database, shared by the API and the pages.
 *
 * A protocol (EthicsApplication) holds versions (EthicsProtocolVersion). Numbering:
 *   - first submission v1.0
 *   - resubmission after a revision request, or a minor amendment: +0.1   (v1.1)
 *   - major amendment: next whole number                                (v2.0)
 *   - renewal: same number as the version in force, tagged R1, R2        (v2.0 · R1)
 * External clearances follow the same rules (EXTERNAL v1.0, renewal letters R1,
 * amendment approval letters v2.0).
 *
 * The approved version stays in force until a newer content version is approved.
 */

const DAY = 24 * 60 * 60 * 1000;

export const VERSION_KINDS = [
  'INITIAL', 'REVISION', 'AMENDMENT_MINOR', 'AMENDMENT_MAJOR', 'RENEWAL',
  'EXTERNAL', 'EXTERNAL_RENEWAL', 'EXTERNAL_AMENDMENT',
];

export const KIND_LABELS = {
  INITIAL: 'First submission',
  REVISION: 'Revised resubmission',
  AMENDMENT_MINOR: 'Minor amendment',
  AMENDMENT_MAJOR: 'Major amendment',
  RENEWAL: 'Renewal',
  EXTERNAL: 'External clearance',
  EXTERNAL_RENEWAL: 'External renewal letter',
  EXTERNAL_AMENDMENT: 'External amendment letter',
};

export const VERSION_STATUS_LABELS = {
  DRAFT: 'Draft',
  IN_REVIEW: 'In review',
  AWAITING_VERIFICATION: 'Awaiting verification',
  RETURNED: 'Returned for revision',
  APPROVED: 'Approved',
  REJECTED: 'Not approved',
  WITHDRAWN: 'Withdrawn',
};

export const OPEN_STATUSES = ['IN_REVIEW', 'AWAITING_VERIFICATION'];

/** Review routes the institution configures, one per type of change. */
export const ROUTE_KEYS = ['INITIAL', 'REVISION', 'AMENDMENT_MINOR', 'AMENDMENT_MAJOR', 'RENEWAL', 'EXTERNAL'];
export const ROUTE_LABELS = {
  INITIAL: 'First submission',
  REVISION: 'Revised resubmission',
  AMENDMENT_MINOR: 'Minor amendment',
  AMENDMENT_MAJOR: 'Major amendment',
  RENEWAL: 'Renewal',
  EXTERNAL: 'External clearance (verification)',
};
export const ROLE_OPTIONS = ['Research office', 'Assigned reviewers', 'Head of Ethics', 'Ethics Board', 'ERC Secretariat', 'Head of department'];
export const MAX_STAGES = 8;

/**
 * What kind of work a stage is, which decides who acts on it (#218):
 *   SCREENING     the research office checks the submission
 *   REVIEW        the assigned Ethics Reviewers; passes when every active assignment is submitted
 *   BOARD         the Head of Ethics records the Ethics Board's verdict
 *   VERIFICATION  the research office verifies an external clearance
 */
export const STAGE_TYPES = ['SCREENING', 'REVIEW', 'BOARD', 'VERIFICATION'];
export const STAGE_TYPE_LABELS = {
  SCREENING: 'Research office screening',
  REVIEW: 'Assigned reviewers',
  BOARD: 'Ethics Board verdict',
  VERIFICATION: 'Research office verification',
};
/** The approver label shown for each type. */
export const STAGE_TYPE_ROLES = {
  SCREENING: 'Research office',
  REVIEW: 'Assigned reviewers',
  BOARD: 'Head of Ethics',
  VERIFICATION: 'Research office',
};

const BOARD_ROLES = ['erc chair', 'full committee', 'head of ethics', 'ethics board', 'chair', 'committee'];

/**
 * Type of a stage. Stages saved before types existed carry only a role label, so the
 * type is read from it: "Assigned reviewers" is REVIEW, a chair or committee is BOARD,
 * anything else is the research office.
 */
export function stageType(stage, routeKey = null) {
  if (STAGE_TYPES.includes(stage?.type)) return stage.type;
  const role = String(stage?.role || '').trim().toLowerCase();
  if (role === 'assigned reviewers' || role === 'reviewers') return 'REVIEW';
  if (BOARD_ROLES.includes(role)) return 'BOARD';
  return routeKey === 'EXTERNAL' ? 'VERIFICATION' : 'SCREENING';
}

const st = (type, name) => ({ name, role: STAGE_TYPE_ROLES[type], type });

export const DEFAULT_ROUTES = {
  INITIAL: [st('SCREENING', 'Screening'), st('REVIEW', 'Reviewer assessment'), st('BOARD', 'Board verdict')],
  REVISION: [st('SCREENING', 'Screening'), st('REVIEW', 'Reviewer assessment'), st('BOARD', 'Board verdict')],
  AMENDMENT_MINOR: [st('SCREENING', 'Screening'), st('BOARD', 'Board verdict')],
  AMENDMENT_MAJOR: [st('SCREENING', 'Screening'), st('REVIEW', 'Reviewer assessment'), st('BOARD', 'Board verdict')],
  RENEWAL: [st('SCREENING', 'Progress report check'), st('BOARD', 'Board verdict')],
  EXTERNAL: [st('VERIFICATION', 'Certificate verification')],
};

export const DEFAULT_POLICIES = {
  keepInForce: true, // the approved version stays in force while a change is reviewed
  oneOpenChange: true, // one amendment / renewal open at a time
  verifyExternal: true, // uploaded clearances count only once the research office verifies them
  renewalWindowDays: 60, // "renewal due" this many days before expiry
  renewalYears: 1, // how far an approved renewal (or first approval) runs
};

export const routeKeyForKind = (kind) => (String(kind || '').startsWith('EXTERNAL') ? 'EXTERNAL' : kind);

const clean = (v, max = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Merge a stored config with the defaults and drop anything invalid. */
export function normalizeWorkflow(config = {}) {
  const routesIn = config?.routes && typeof config.routes === 'object' ? config.routes : {};
  const routes = {};
  for (const key of ROUTE_KEYS) {
    const stages = Array.isArray(routesIn[key])
      ? routesIn[key].map((s) => {
        const type = stageType(s, key);
        return { name: clean(s?.name), role: clean(s?.role, 60) || STAGE_TYPE_ROLES[type], type };
      }).filter((s) => s.name).slice(0, MAX_STAGES)
      : [];
    routes[key] = stages.length ? stages : DEFAULT_ROUTES[key].map((s) => ({ ...s }));
  }
  const p = config?.policies && typeof config.policies === 'object' ? config.policies : {};
  const int = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : d);
  const bool = (v, d) => (typeof v === 'boolean' ? v : d);
  const policies = {
    keepInForce: bool(p.keepInForce, DEFAULT_POLICIES.keepInForce),
    oneOpenChange: bool(p.oneOpenChange, DEFAULT_POLICIES.oneOpenChange),
    verifyExternal: bool(p.verifyExternal, DEFAULT_POLICIES.verifyExternal),
    renewalWindowDays: int(p.renewalWindowDays, 7, 365, DEFAULT_POLICIES.renewalWindowDays),
    renewalYears: int(p.renewalYears, 1, 5, DEFAULT_POLICIES.renewalYears),
  };
  return { routes, policies };
}

/** Review stages for a new version, from the institution's route for its kind. */
export function buildStages(routes, kind) {
  const route = (routes && routes[routeKeyForKind(kind)]) || DEFAULT_ROUTES[routeKeyForKind(kind)] || DEFAULT_ROUTES.INITIAL;
  return route.map((s, i) => ({ name: s.name, role: s.role, type: stageType(s, routeKeyForKind(kind)), state: i === 0 ? 'CURRENT' : 'PENDING', decidedAt: null, decidedById: null, decidedByName: null, comment: null }));
}

/* ------------------------------------------------------------------ fields */

/** Protocol fields kept in each version's snapshot, in reading order. */
export const PROTOCOL_FIELDS = [
  { key: 'title', label: 'Study title', group: 'Study' },
  { key: 'principalInvestigator', label: 'Principal investigator', group: 'Study' },
  { key: 'department', label: 'Department', group: 'Study' },
  { key: 'researchType', label: 'Research type', group: 'Study' },
  { key: 'studyDuration', label: 'Study duration', group: 'Study' },
  { key: 'researchSummary', label: 'Summary', group: 'Study', rich: true },
  { key: 'researchObjectives', label: 'Objectives', group: 'Study', rich: true },
  { key: 'methodology', label: 'Methodology', group: 'Study', rich: true },
  { key: 'participantPopulation', label: 'Study population', group: 'Participants', rich: true },
  { key: 'participantCount', label: 'Sample size', group: 'Participants', type: 'int' },
  { key: 'ageRange', label: 'Age range', group: 'Participants' },
  { key: 'inclusionCriteria', label: 'Inclusion criteria', group: 'Participants', rich: true },
  { key: 'exclusionCriteria', label: 'Exclusion criteria', group: 'Participants', rich: true },
  { key: 'recruitmentMethod', label: 'Recruitment', group: 'Participants', rich: true },
  { key: 'vulnerablePopulations', label: 'Vulnerable groups involved', group: 'Participants', type: 'bool' },
  { key: 'vulnerablePopulationDesc', label: 'Vulnerable groups and safeguards', group: 'Participants', rich: true },
  { key: 'riskLevel', label: 'Risk level', group: 'Risks', type: 'risk' },
  { key: 'potentialRisks', label: 'Potential risks', group: 'Risks', rich: true },
  { key: 'riskMitigation', label: 'Mitigation', group: 'Risks', rich: true },
  { key: 'potentialBenefits', label: 'Potential benefits', group: 'Risks', rich: true },
  { key: 'riskBenefitRatio', label: 'Risk–benefit assessment', group: 'Risks', rich: true },
  { key: 'consentProcess', label: 'Consent process', group: 'Consent', rich: true },
  { key: 'consentFormAttached', label: 'Consent form attached', group: 'Consent', type: 'bool' },
  { key: 'informationSheetAttached', label: 'Information sheet attached', group: 'Consent', type: 'bool' },
  { key: 'consentWaiverRequested', label: 'Consent waiver requested', group: 'Consent', type: 'bool' },
  { key: 'consentWaiverJustification', label: 'Waiver justification', group: 'Consent', rich: true },
  { key: 'dataCollectionMethods', label: 'Data collection', group: 'Data protection', rich: true },
  { key: 'dataStorageMethods', label: 'Data storage', group: 'Data protection', rich: true },
  { key: 'dataSecurityMeasures', label: 'Security measures', group: 'Data protection', rich: true },
  { key: 'dataRetentionPeriod', label: 'Retention period', group: 'Data protection' },
  { key: 'dataAnonymization', label: 'Anonymised', group: 'Data protection', type: 'bool' },
  { key: 'dataSharingPlans', label: 'Data sharing', group: 'Data protection', rich: true },
  { key: 'committeeName', label: 'Ethics committee', group: 'Study' },
];

/** Fields kept for an external clearance. */
export const EXTERNAL_FIELDS = [
  { key: 'title', label: 'Study title' },
  { key: 'principalInvestigator', label: 'Principal investigator' },
  { key: 'committeeName', label: 'Issuing committee' },
  { key: 'referenceNumber', label: 'Certificate reference' },
  { key: 'letterReference', label: 'Letter reference' },
  { key: 'approvedScope', label: 'Approved scope' },
  { key: 'approvalDate', label: 'Approval date', type: 'date' },
  { key: 'expiryDate', label: 'Valid to', type: 'date' },
];

/** Fields a researcher can change in an amendment (everything but the committee). */
export const AMENDABLE_FIELDS = PROTOCOL_FIELDS.filter((f) => f.key !== 'committeeName');
/** Fields that usually make an amendment major. */
export const MAJOR_CHANGE_FIELDS = ['participantPopulation', 'participantCount', 'ageRange', 'inclusionCriteria', 'exclusionCriteria', 'vulnerablePopulations', 'riskLevel', 'potentialRisks', 'methodology', 'principalInvestigator'];

const FIELD_INDEX = Object.fromEntries([...PROTOCOL_FIELDS, ...EXTERNAL_FIELDS].map((f) => [f.key, f]));
export const fieldLabel = (key) => FIELD_INDEX[key]?.label || key;

const toIso = (v) => (v instanceof Date ? v.toISOString() : v ?? null);

/** The protocol fields of an application, as stored in a version snapshot. */
export function snapshotFromApplication(app, { external = false, extra = {} } = {}) {
  const fields = external ? EXTERNAL_FIELDS : PROTOCOL_FIELDS;
  const out = {};
  for (const f of fields) {
    if (app && app[f.key] !== undefined) out[f.key] = toIso(app[f.key]);
  }
  return { ...out, ...extra };
}

/** Application columns to write when a version's snapshot comes into force. */
export function applicationColumnsFromSnapshot(snapshot = {}) {
  const out = {};
  for (const f of PROTOCOL_FIELDS) {
    if (!(f.key in snapshot)) continue;
    const v = snapshot[f.key];
    if (f.type === 'bool') out[f.key] = Boolean(v);
    else if (f.type === 'int') out[f.key] = v === null || v === '' || v === undefined ? null : (Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : null);
    else out[f.key] = v === undefined ? null : v;
  }
  for (const k of ['title', 'principalInvestigator', 'committeeName']) {
    if (k in snapshot && !(k in out)) out[k] = snapshot[k];
  }
  return out;
}

/** Text of a value for comparing and for the "what changed" list (HTML stripped). */
export function plainValue(v) {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return String(v)
    .replace(/<br\s*\/?>(\n)?/gi, '\n')
    .replace(/<\/(p|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const same = (a, b) => (typeof a === 'boolean' || typeof b === 'boolean' ? Boolean(a) === Boolean(b) : plainValue(a) === plainValue(b));

/** Fields that differ between two snapshots: [{ field, label, from, to }]. */
export function diffSnapshots(before = {}, after = {}) {
  const keys = [...new Set([...Object.keys(before || {}), ...Object.keys(after || {})])];
  const order = (k) => {
    const i = [...PROTOCOL_FIELDS, ...EXTERNAL_FIELDS].findIndex((f) => f.key === k);
    return i === -1 ? 999 : i;
  };
  return keys
    .filter((k) => !same(before?.[k], after?.[k]))
    .sort((a, b) => order(a) - order(b))
    .map((k) => ({ field: k, label: fieldLabel(k), from: before?.[k] ?? null, to: after?.[k] ?? null }));
}

/* ---------------------------------------------------------------- versions */

export const isContentVersion = (v) => Boolean(v) && v.kind !== 'RENEWAL' && v.kind !== 'EXTERNAL_RENEWAL';
export const isExternalKind = (kind) => String(kind || '').startsWith('EXTERNAL');

const time = (v) => new Date(v?.submittedAt || v?.createdAt || 0).getTime();
/** Oldest first; ties broken by version number. */
export function sortVersions(versions = []) {
  return [...versions].sort((a, b) => time(a) - time(b)
    || a.versionMajor - b.versionMajor || a.versionMinor - b.versionMinor || (a.renewalSeq || 0) - (b.renewalSeq || 0));
}

export const versionNumber = (v) => (v ? `${v.versionMajor}.${v.versionMinor}` : '');
export const versionLabel = (v) => (v ? `v${versionNumber(v)}${v.renewalSeq ? ` · R${v.renewalSeq}` : ''}` : '');

/** The content version in force: the most recent approved non-renewal version. */
export function inForceVersion(versions = []) {
  const approved = sortVersions(versions).filter((v) => isContentVersion(v) && v.status === 'APPROVED');
  return approved[approved.length - 1] || null;
}

/** The most recent approved renewal (it carries the current expiry). */
export function latestRenewal(versions = []) {
  const approved = sortVersions(versions).filter((v) => !isContentVersion(v) && v.status === 'APPROVED');
  return approved[approved.length - 1] || null;
}

export const openVersion = (versions = []) => sortVersions(versions).filter((v) => OPEN_STATUSES.includes(v.status)).pop() || null;
export const latestVersion = (versions = []) => sortVersions(versions).pop() || null;
/** The latest version if the committee returned it and nothing has been resubmitted. */
export function returnedVersion(versions = []) {
  const last = latestVersion(versions);
  return last && last.status === 'RETURNED' ? last : null;
}

/** Label of the clearance in force, renewal tag included (v2.0 · R1). */
export function inForceLabel(versions = []) {
  const f = inForceVersion(versions);
  if (!f) return null;
  const r = latestRenewal(versions);
  const tag = r && time(r) > time(f) ? r.renewalSeq : 0;
  return `v${versionNumber(f)}${tag ? ` · R${tag}` : ''}`;
}

function maxNumber(versions) {
  let M = 0; let m = 0;
  for (const v of versions) {
    if (!isContentVersion(v)) continue;
    if (v.versionMajor > M || (v.versionMajor === M && v.versionMinor > m)) { M = v.versionMajor; m = v.versionMinor; }
  }
  return [M, m];
}

/** Number for the next version of a given kind: { versionMajor, versionMinor, renewalSeq }. */
export function nextVersionNumber(versions = [], kind) {
  const content = versions.filter(isContentVersion);
  if (!content.length && (kind === 'INITIAL' || kind === 'EXTERNAL' || kind === 'REVISION')) {
    return { versionMajor: 1, versionMinor: 0, renewalSeq: 0 };
  }
  if (kind === 'RENEWAL' || kind === 'EXTERNAL_RENEWAL') {
    const f = inForceVersion(versions) || content[content.length - 1];
    const approvedRenewals = versions.filter((v) => !isContentVersion(v) && v.status === 'APPROVED').length;
    return { versionMajor: f ? f.versionMajor : 1, versionMinor: f ? f.versionMinor : 0, renewalSeq: approvedRenewals + 1 };
  }
  const [M, m] = maxNumber(versions);
  if (kind === 'AMENDMENT_MAJOR' || kind === 'EXTERNAL_AMENDMENT') return { versionMajor: M + 1, versionMinor: 0, renewalSeq: 0 };
  return { versionMajor: M || 1, versionMinor: M ? m + 1 : 0, renewalSeq: 0 };
}

export const nextVersionLabel = (versions, kind) => versionLabel(nextVersionNumber(versions, kind));

/**
 * May the researcher start a new change of this kind? Returns { ok, reason }.
 * kind: AMENDMENT_MINOR | AMENDMENT_MAJOR | RENEWAL | EXTERNAL_RENEWAL | EXTERNAL_AMENDMENT
 */
export function canStartChange({ external = false, versions = [], policies = DEFAULT_POLICIES, kind }) {
  if (!kind) return { ok: false, reason: 'Choose what kind of change this is.' };
  if (external !== isExternalKind(kind)) {
    return { ok: false, reason: external ? 'Upload a new letter from the issuing committee for an external clearance.' : 'Use an amendment or renewal for a protocol reviewed here.' };
  }
  if (!inForceVersion(versions)) return { ok: false, reason: 'Only an approved protocol can be amended or renewed.' };
  if (policies.oneOpenChange) {
    const open = openVersion(versions) || returnedVersion(versions);
    if (open) return { ok: false, reason: `${versionLabel(open)} is still open. Your institution reviews one change at a time.` };
  }
  return { ok: true, reason: null };
}

/* --------------------------------------------------------------- decisions */

/** Index of the stage waiting for a decision, or -1. */
export const currentStageIndex = (version) => (Array.isArray(version?.stages) ? version.stages.findIndex((s) => s.state === 'CURRENT') : -1);

/**
 * Apply a reviewer's decision to an open version. Pure.
 * action: APPROVE | CONDITIONAL_APPROVAL | RETURN | REJECT
 * Returns { version (updated copy), finalized, outcome } where outcome is
 * ADVANCED | APPROVED | CONDITIONAL_APPROVAL | RETURNED | REJECTED.
 */
export function applyDecision(version, action, { by = {}, comment = null, now = new Date() } = {}) {
  if (!version || !OPEN_STATUSES.includes(version.status)) throw new Error('This version is not waiting for a decision.');
  const stages = (Array.isArray(version.stages) ? version.stages : []).map((s) => ({ ...s }));
  let i = stages.findIndex((s) => s.state === 'CURRENT');
  if (i === -1) {
    if (!stages.length) stages.push({ name: 'Decision', role: 'Research office', state: 'CURRENT' });
    i = stages.findIndex((s) => s.state !== 'DONE');
    if (i === -1) i = stages.length - 1;
  }
  const stamp = { decidedAt: now.toISOString(), decidedById: by.id || null, decidedByName: by.name || null, comment: comment || null };
  const isLast = i === stages.length - 1;
  const v = { ...version, stages };

  if (action === 'APPROVE' || action === 'CONDITIONAL_APPROVAL') {
    stages[i] = { ...stages[i], state: 'DONE', ...stamp };
    if (!isLast && action === 'APPROVE') {
      stages[i + 1] = { ...stages[i + 1], state: 'CURRENT' };
      v.currentStage = i + 1;
      return { version: v, finalized: false, outcome: 'ADVANCED' };
    }
    // A conditional approval ends the route at whatever stage it is given.
    for (let j = i + 1; j < stages.length; j += 1) stages[j] = { ...stages[j], state: 'DONE', ...stamp, comment: 'Closed by conditional approval' };
    v.status = 'APPROVED';
    v.decidedAt = now;
    v.currentStage = stages.length - 1;
    if (comment) v.decisionComment = comment;
    return { version: v, finalized: true, outcome: action === 'APPROVE' ? 'APPROVED' : 'CONDITIONAL_APPROVAL' };
  }
  if (action === 'RETURN' || action === 'REJECT') {
    stages[i] = { ...stages[i], state: action === 'RETURN' ? 'RETURNED' : 'REJECTED', ...stamp };
    v.status = action === 'RETURN' ? 'RETURNED' : 'REJECTED';
    v.decidedAt = now;
    v.decisionComment = comment || null;
    return { version: v, finalized: true, outcome: action === 'RETURN' ? 'RETURNED' : 'REJECTED' };
  }
  throw new Error(`Unknown decision ${action}`);
}

const addYears = (date, years) => {
  const d = new Date(date);
  d.setFullYear(d.getFullYear() + Number(years || 1));
  return d;
};

/**
 * Columns to update on the EthicsApplication after a decision closes a version.
 * `versions` must already contain the updated version.
 */
export function applicationUpdateForOutcome({ app, version, versions, outcome, policies = DEFAULT_POLICIES, conditions = null, now = new Date() }) {
  const hadForce = Boolean(inForceVersion(versions.filter((x) => x.id !== version.id)));
  const out = {};
  if (outcome === 'APPROVED' || outcome === 'CONDITIONAL_APPROVAL') {
    const conditional = outcome === 'CONDITIONAL_APPROVAL';
    if (isContentVersion(version)) {
      if (!isExternalKind(version.kind)) Object.assign(out, applicationColumnsFromSnapshot(version.snapshot || {}));
      else {
        const s = version.snapshot || {};
        if (s.title) out.title = s.title;
        if (s.committeeName) out.committeeName = s.committeeName;
      }
      out.status = conditional ? 'CONDITIONAL_APPROVAL' : 'APPROVED';
      if (conditional) { out.approvalConditions = conditions || version.decisionComment || null; out.conditionsMet = false; } else if (!hadForce) out.approvalConditions = null;
      if (isExternalKind(version.kind)) {
        // The issuing committee's approval date, not the day it was verified here.
        const issued = version.snapshot?.approvalDate ? new Date(version.snapshot.approvalDate) : null;
        if (!app.approvalDate || !hadForce) out.approvalDate = issued && !Number.isNaN(issued.getTime()) ? issued : app.approvalDate || now;
      } else if (!hadForce || !app.approvalDate) out.approvalDate = now;
      if (version.validTo) out.expiryDate = new Date(version.validTo);
      else if (!hadForce || !app.expiryDate) out.expiryDate = addYears(now, policies.renewalYears);
    } else {
      // Renewal: protocol unchanged, validity moves forward.
      out.expiryDate = new Date(version.validTo || version.requestedValidTo || addYears(app.expiryDate || now, policies.renewalYears));
      if (app.status === 'EXPIRED' || app.status === 'APPROVED' || !app.status) out.status = conditional ? 'CONDITIONAL_APPROVAL' : 'APPROVED';
    }
    out.reviewDate = now;
    return out;
  }
  if (outcome === 'RETURNED') {
    out.reviewDate = now;
    if (!hadForce) out.status = 'REVISION_REQUESTED';
    return out;
  }
  if (outcome === 'REJECTED') {
    out.reviewDate = now;
    if (!hadForce) out.status = 'REJECTED';
    return out;
  }
  if (outcome === 'ADVANCED') {
    out.reviewDate = now;
    if (!hadForce && app.status === 'SUBMITTED') out.status = 'UNDER_REVIEW';
  }
  return out;
}

/** Old EthicsReview decision values mapped to version actions. */
export const DECISION_TO_ACTION = {
  APPROVED: 'APPROVE',
  CONDITIONAL_APPROVAL: 'CONDITIONAL_APPROVAL',
  REVISION_REQUESTED: 'RETURN',
  REJECTED: 'REJECT',
};

/* ---------------------------------------------------------------- summary */

/**
 * One protocol at a glance, for lists and the protocol page.
 * Returns labels, the open/returned version, expiry and the researcher's next step.
 */
export function protocolSummary(app, versions = [], { policies = DEFAULT_POLICIES, now = new Date() } = {}) {
  const external = app?.source === 'EXTERNAL_CERTIFICATE';
  const force = inForceVersion(versions);
  const open = openVersion(versions);
  const returned = returnedVersion(versions);
  const draft = app?.status === 'DRAFT' && !versions.length;
  const expires = app?.expiryDate ? new Date(app.expiryDate) : null;
  const approvedApp = ['APPROVED', 'CONDITIONAL_APPROVAL', 'EXPIRED'].includes(app?.status);
  const hasClearance = Boolean(force) || (approvedApp && !versions.length);
  const daysLeft = hasClearance && expires ? Math.ceil((expires - now) / DAY) : null;
  const expired = daysLeft !== null && daysLeft < 0;
  const renewalDue = daysLeft !== null && daysLeft <= policies.renewalWindowDays;
  const onHold = Boolean(force && open && isContentVersion(open) && !policies.keepInForce);

  let state = 'ACTIVE';
  if (draft) state = 'DRAFT';
  else if (returned) state = 'REVISIONS_REQUESTED';
  else if (!hasClearance) state = open?.status === 'AWAITING_VERIFICATION' ? 'AWAITING_VERIFICATION' : app?.status === 'REJECTED' ? 'REJECTED' : app?.status === 'WITHDRAWN' ? 'WITHDRAWN' : 'IN_REVIEW';
  else if (expired) state = 'EXPIRED';
  else if (onHold) state = 'ON_HOLD';
  else if (renewalDue) state = 'RENEWAL_DUE';

  let nextStep = null;
  if (draft) nextStep = { key: 'continue', label: 'Continue draft' };
  else if (returned) nextStep = external ? { key: 'reupload', label: 'Upload a corrected document' } : { key: force ? 'resubmit' : 'revise', label: 'Respond to revisions' };
  else if (!open && hasClearance && renewalDue) nextStep = external ? { key: 'letter', label: 'Upload renewal letter' } : { key: 'renew', label: 'Renew clearance' };

  return {
    external,
    inForce: force,
    inForceLabel: inForceLabel(versions) || (hasClearance && !versions.length ? 'v1.0' : null),
    open,
    openLabel: open ? versionLabel(open) : null,
    returned,
    versionCount: versions.length,
    expiryDate: expires,
    daysLeft,
    expired,
    renewalDue,
    onHold,
    state,
    nextStep,
    needsAction: Boolean(nextStep),
  };
}

export const PROTOCOL_STATE_LABELS = {
  DRAFT: 'Draft',
  REVISIONS_REQUESTED: 'Revisions requested',
  IN_REVIEW: 'In review',
  AWAITING_VERIFICATION: 'Awaiting verification',
  REJECTED: 'Not approved',
  WITHDRAWN: 'Withdrawn',
  EXPIRED: 'Expired',
  ON_HOLD: 'On hold',
  RENEWAL_DUE: 'Renewal due',
  ACTIVE: 'Active',
};
export const PROTOCOL_STATE_TONES = {
  DRAFT: 'neutral', REVISIONS_REQUESTED: 'danger', IN_REVIEW: 'progress', AWAITING_VERIFICATION: 'warning',
  REJECTED: 'danger', WITHDRAWN: 'neutral', EXPIRED: 'danger', ON_HOLD: 'warning', RENEWAL_DUE: 'warning', ACTIVE: 'success',
};
export const VERSION_STATUS_TONES = {
  DRAFT: 'neutral', IN_REVIEW: 'progress', AWAITING_VERIFICATION: 'warning', RETURNED: 'danger', APPROVED: 'success', REJECTED: 'danger', WITHDRAWN: 'neutral',
};

/** Label and tone of one version inside its protocol (In force / Superseded / Renewed to ...). */
export function versionState(version, versions = []) {
  if (!version) return { label: '', tone: 'neutral' };
  if (version.status === 'APPROVED') {
    if (isContentVersion(version)) {
      return inForceVersion(versions)?.id === version.id
        ? { label: isExternalKind(version.kind) ? 'Verified · in force' : 'In force', tone: 'success' }
        : { label: 'Superseded', tone: 'neutral' };
    }
    return latestRenewal(versions)?.id === version.id ? { label: 'Current renewal', tone: 'success' } : { label: 'Renewal approved', tone: 'neutral' };
  }
  if (version.status === 'IN_REVIEW') {
    const i = currentStageIndex(version);
    const n = Array.isArray(version.stages) ? version.stages.length : 0;
    return { label: n ? `In review · stage ${i + 1} of ${n}` : 'In review', tone: 'progress' };
  }
  if (version.status === 'RETURNED') {
    return returnedVersion(versions)?.id === version.id ? { label: 'Revisions requested', tone: 'danger' } : { label: 'Returned for revision', tone: 'neutral' };
  }
  return { label: VERSION_STATUS_LABELS[version.status] || version.status, tone: VERSION_STATUS_TONES[version.status] || 'neutral' };
}
