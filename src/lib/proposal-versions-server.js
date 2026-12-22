/**
 * Proposal revision versions (#239): database side. Works with any Prisma-like client
 * (tests pass an in-memory fake).
 */
import {
  diffProposalSnapshots,
  pendingRevision,
  proposalSnapshot,
  sortVersions,
  versionStatusForDecision,
} from './proposal-versions.js';
import { itemStatuses, itemsForVersion, revisionItems } from './revision-items.js';
import { formAnswersForSnapshot } from './forms/proposal-server.js';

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
 * Resubmissions are not blocked on written responses any more (#264): the edits are
 * the response, and each requested change is tracked from them. Kept so callers that
 * still ask get "nothing missing".
 */
export async function checkResubmission() {
  return null;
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

  // Answers to the institution's forms (#254) go into the snapshot as text.
  const formAnswers = await formAnswersForSnapshot(client, proposal).catch(() => null);
  const current = formAnswers ? { ...proposal, formAnswers } : proposal;
  const snapshot = proposalSnapshot(current);
  let changes = null;
  let responses = null;
  if (last) {
    changes = diffProposalSnapshots(last.snapshot || {}, snapshot);
    // Each requested change with its status from the edits, and any note (#264).
    const items = revisionItems(last.decision || {});
    if (items.length) responses = itemsForVersion(itemStatuses(items, last.snapshot || {}, current), proposal.revisionResponses || {});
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
export async function closeVersionWithDecision(client, proposalId, { decision, requirements = '', items = null, comments = '', reason = '', byId = null, byName = '' } = {}) {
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
        // Requested changes tied to proposal fields (#264); null for untagged text.
        items: items || null,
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
