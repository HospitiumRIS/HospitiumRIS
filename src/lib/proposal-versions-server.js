/**
 * Proposal revision versions (#239): database side. Works with any Prisma-like client
 * (tests pass an in-memory fake).
 */
import {
  diffProposalSnapshots,
  missingResponses,
  pairResponses,
  pendingRevision,
  proposalSnapshot,
  sortVersions,
  splitRequirements,
  versionStatusForDecision,
} from './proposal-versions.js';

export async function listVersions(client, proposalId) {
  const rows = await client.proposalVersion.findMany({ where: { proposalId }, orderBy: { versionNumber: 'asc' } });
  return sortVersions(rows || []);
}

export async function latestVersion(client, proposalId) {
  return client.proposalVersion.findFirst({ where: { proposalId }, orderBy: { versionNumber: 'desc' } });
}

/** Number of the version a review or decision made now applies to (null before any). */
export async function currentVersionNumber(client, proposalId) {
  const v = await latestVersion(client, proposalId);
  return v?.versionNumber ?? null;
}

/**
 * Check a resubmission: when the latest version asked for revisions, every requirement
 * needs a response. Returns null when fine, else { error, missing }.
 */
export async function checkResubmission(client, proposalId, responses) {
  const versions = await listVersions(client, proposalId);
  const pending = pendingRevision(versions);
  if (!pending || !pending.requirements.length) return null;
  const missing = missingResponses(pending.requirements, responses || {});
  if (!missing.length) return null;
  return {
    error: `Respond to each change the research office asked for before resubmitting (${missing.length} of ${pending.requirements.length} without a response).`,
    missing,
  };
}

/**
 * Freeze the proposal as a new version when it is (re)submitted. Idempotent: while the
 * latest version is still in review nothing is created, so a save followed by the
 * submit call makes one version, not two.
 */
export async function recordSubmittedVersion(client, proposalId, { userId = null } = {}) {
  const proposal = await client.proposal.findUnique({ where: { id: proposalId } });
  if (!proposal) return null;
  const versions = await listVersions(client, proposalId);
  const last = versions[versions.length - 1] || null;
  if (last && last.status === 'IN_REVIEW') return last;
  if (last && ['APPROVED', 'REJECTED'].includes(last.status)) return last;

  const snapshot = proposalSnapshot(proposal);
  let changes = null;
  let responses = null;
  if (last) {
    changes = diffProposalSnapshots(last.snapshot || {}, snapshot);
    const requirements = splitRequirements(last.decision?.requirements || '');
    if (requirements.length) responses = pairResponses(requirements, proposal.revisionResponses || {});
  }

  const created = await client.proposalVersion.create({
    data: {
      proposalId,
      versionNumber: (last?.versionNumber || 0) + 1,
      status: 'IN_REVIEW',
      snapshot,
      changes,
      responses,
      submittedById: userId,
      submittedAt: new Date(),
    },
  });
  if (proposal.revisionResponses) {
    await client.proposal.update({ where: { id: proposalId }, data: { revisionResponses: null } });
  }
  return created;
}

/**
 * Close the current version with a review decision. Returns the version number the
 * decision applies to (null when the proposal has no version yet).
 */
export async function closeVersionWithDecision(client, proposalId, { decision, requirements = '', comments = '', reason = '', byId = null, byName = '' } = {}) {
  const status = versionStatusForDecision(decision);
  let current = await latestVersion(client, proposalId);
  if (!current) current = await recordSubmittedVersion(client, proposalId, {});
  if (!current || !status) return current?.versionNumber ?? null;
  await client.proposalVersion.update({
    where: { id: current.id },
    data: {
      status,
      decidedAt: new Date(),
      decision: {
        decision: String(decision || '').toLowerCase(),
        requirements: requirements || '',
        comments: comments || '',
        reason: reason || '',
        byId,
        byName,
        at: new Date().toISOString(),
      },
    },
  });
  return current.versionNumber;
}
