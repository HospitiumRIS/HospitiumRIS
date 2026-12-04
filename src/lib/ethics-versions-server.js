/**
 * Database side of ethics protocol versioning (see ethics-versions.js for the rules).
 */
import { resolveEthicsApplicationTenantId } from './tenant.js';
import {
  applicationUpdateForOutcome,
  applyDecision,
  buildStages,
  inForceVersion,
  isContentVersion,
  KIND_LABELS,
  nextVersionNumber,
  normalizeWorkflow,
  snapshotFromApplication,
  sortVersions,
  versionLabel,
} from './ethics-versions.js';

export const isExternalApplication = (app) => app?.source === 'EXTERNAL_CERTIFICATE'
  || (Array.isArray(app?.documents) && app.documents.some((d) => d?.type === 'Ethics Clearance Certificate' || d?.source === 'EXTERNAL_CERTIFICATE'));

/** The institution's routes and policies, defaults filled in. */
export async function getWorkflowForInstitution(prisma, institutionId) {
  if (!institutionId) return normalizeWorkflow();
  const row = await prisma.ethicsWorkflowConfig.findUnique({ where: { institutionId } }).catch(() => null);
  return normalizeWorkflow(row || {});
}

export async function getWorkflowForApplication(prisma, app) {
  const institutionId = await resolveEthicsApplicationTenantId(prisma, app).catch(() => null);
  return getWorkflowForInstitution(prisma, institutionId);
}

export async function loadVersions(prisma, applicationId) {
  const rows = await prisma.ethicsProtocolVersion.findMany({ where: { ethicsApplicationId: applicationId }, orderBy: { createdAt: 'asc' } });
  return sortVersions(rows);
}

const LEGACY_STATUS = {
  SUBMITTED: 'IN_REVIEW', UNDER_REVIEW: 'IN_REVIEW', APPROVED: 'APPROVED', CONDITIONAL_APPROVAL: 'APPROVED', EXPIRED: 'APPROVED',
  REVISION_REQUESTED: 'RETURNED', REJECTED: 'REJECTED', WITHDRAWN: 'WITHDRAWN',
};

/**
 * Applications submitted before versioning (or by an older code path) get a v1.0 that
 * mirrors their current status, so every non-draft protocol has at least one version.
 */
export async function ensureVersions(prisma, app, workflow = null) {
  const existing = await loadVersions(prisma, app.id);
  if (existing.length || !app.status || app.status === 'DRAFT') return existing;
  const external = isExternalApplication(app);
  const status = LEGACY_STATUS[app.status] || 'IN_REVIEW';
  const wf = workflow || (await getWorkflowForApplication(prisma, app));
  let stages = buildStages(wf.routes, external ? 'EXTERNAL' : 'INITIAL');
  if (status !== 'IN_REVIEW') {
    stages = stages.map((s, i) => ({ ...s, state: status === 'APPROVED' ? 'DONE' : i === stages.length - 1 ? (status === 'RETURNED' ? 'RETURNED' : status === 'REJECTED' ? 'REJECTED' : 'PENDING') : 'DONE' }));
  }
  const created = await prisma.ethicsProtocolVersion.create({
    data: {
      ethicsApplicationId: app.id,
      versionMajor: 1,
      versionMinor: 0,
      renewalSeq: 0,
      kind: external ? 'EXTERNAL' : 'INITIAL',
      status,
      snapshot: snapshotFromApplication(app, { external }),
      documents: Array.isArray(app.documents) ? app.documents : [],
      stages,
      currentStage: Math.max(0, stages.findIndex((s) => s.state === 'CURRENT')),
      validTo: status === 'APPROVED' ? app.expiryDate || null : null,
      submittedById: app.userId,
      submittedAt: app.submittedDate || app.createdAt || new Date(),
      decidedAt: ['APPROVED', 'RETURNED', 'REJECTED'].includes(status) ? app.approvalDate || app.reviewDate || new Date() : null,
    },
  });
  if (app.id) {
    await prisma.ethicsReview.updateMany({ where: { ethicsApplicationId: app.id, versionId: null }, data: { versionId: created.id } }).catch(() => {});
  }
  return [created];
}

/** Create a version with the next number for its kind and the institution's route. */
export async function createVersion(prisma, {
  app, versions, kind, snapshot, base = null, changes = null, justification = null, progressReport = null,
  documents = [], requestedValidTo = null, validTo = null, user, workflow, status = null, numberKind = null,
}) {
  const number = nextVersionNumber(versions, numberKind || kind);
  const open = status || (String(kind).startsWith('EXTERNAL') ? 'AWAITING_VERIFICATION' : 'IN_REVIEW');
  return prisma.ethicsProtocolVersion.create({
    data: {
      ethicsApplicationId: app.id,
      ...number,
      kind,
      status: open,
      baseVersionId: base?.id || null,
      snapshot: snapshot || {},
      changes: changes || undefined,
      justification: justification || null,
      progressReport: progressReport || undefined,
      documents: documents || [],
      stages: buildStages(workflow.routes, kind),
      currentStage: 0,
      requestedValidTo: requestedValidTo || null,
      validTo: validTo || null,
      submittedById: user?.id || null,
      submittedAt: new Date(),
    },
  });
}

const fullName = (u) => `${u?.givenName || ''} ${u?.familyName || ''}`.trim() || u?.email || 'Reviewer';

async function notifyApplicant(prisma, app, version, outcome, { board = false } = {}) {
  const label = versionLabel(version);
  const kind = KIND_LABELS[version.kind] || 'Version';
  const map = {
    APPROVED: ['ETHICS_APPROVED', `${label} approved`, `${kind} ${label} of "${app.title}" was approved${isContentVersion(version) ? ' and is now in force' : ''}.`],
    CONDITIONAL_APPROVAL: ['ETHICS_CONDITIONAL_APPROVAL', `${label} approved with conditions`, `${kind} ${label} of "${app.title}" was approved with conditions.`],
    RETURNED: ['ETHICS_REVISION_REQUESTED', `Revisions requested on ${label}`, `The committee asked for changes to ${label} of "${app.title}".`],
    REJECTED: ['ETHICS_REJECTED', `${label} not approved`, `${kind} ${label} of "${app.title}" was not approved.`],
  };
  const m = map[outcome];
  if (!m || !app.userId) return;
  if (board) {
    // The Ethics Board's verdict (#218): the letter is on the protocol page.
    const verdict = { APPROVED: 'approved', CONDITIONAL_APPROVAL: 'approved with conditions', RETURNED: 'revisions requested', REJECTED: 'not approved' }[outcome];
    m[2] = `The Ethics Board's verdict on ${label} of "${app.title}": ${verdict}. Read the board's letter on the protocol page.`;
  }
  try {
    await prisma.notification.create({
      data: {
        userId: app.userId,
        ethicsApplicationId: app.id,
        type: m[0],
        title: m[1],
        message: m[2],
        category: 'ETHICS',
        actionRequired: outcome === 'RETURNED',
        actionUrl: `/researcher/ethics/applications/view/${app.id}`,
        data: { versionId: version.id, version: label },
      },
    });
  } catch (error) {
    console.warn('Could not create ethics notification', error?.message);
  }
}

/**
 * Record a decision on the open version: advance its stage, or close it and update the
 * application (in-force fields, status, expiry). Returns { version, application, outcome }.
 */
export async function decideVersion(prisma, { app, version, versions, action, user, comment = null, conditions = null, workflow, by = null, board = false }) {
  const now = new Date();
  const { version: next, outcome } = applyDecision(version, action, { by: by || { id: user?.id, name: fullName(user) }, comment, now });
  const all = versions.map((v) => (v.id === next.id ? next : v));
  const appData = applicationUpdateForOutcome({ app, version: next, versions: all, outcome, policies: workflow.policies, conditions, now });
  if ((outcome === 'APPROVED' || outcome === 'CONDITIONAL_APPROVAL') && !isContentVersion(next) && !next.validTo) {
    next.validTo = appData.expiryDate || null;
  }
  if ((outcome === 'APPROVED' || outcome === 'CONDITIONAL_APPROVAL') && isContentVersion(next) && !next.validTo && appData.expiryDate) {
    next.validTo = appData.expiryDate;
  }
  const [savedVersion, application] = await prisma.$transaction([
    prisma.ethicsProtocolVersion.update({
      where: { id: version.id },
      data: {
        status: next.status,
        stages: next.stages,
        currentStage: next.currentStage ?? version.currentStage,
        decisionComment: next.decisionComment ?? version.decisionComment ?? null,
        decidedAt: next.decidedAt ?? null,
        validTo: next.validTo ?? null,
      },
    }),
    prisma.ethicsApplication.update({ where: { id: app.id }, data: appData }),
  ]);
  if (outcome !== 'ADVANCED') await notifyApplicant(prisma, application, savedVersion, outcome, { board });
  return { version: savedVersion, application, outcome, inForce: inForceVersion(all.map((v) => (v.id === savedVersion.id ? savedVersion : v))) };
}
