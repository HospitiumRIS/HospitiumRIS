import { recordSubmittedVersion } from './proposal-versions-server.js';

const IN_REVIEW_STATUSES = ['SUBMITTED', 'UNDER_REVIEW'];

/** Pipeline owner for proposals that have no institution. */
export const UNASSIGNED_PIPELINE_INSTITUTION = 'default';

const DEFAULT_STAGES = [
  {
    name: 'Administrative Review',
    description: 'Completeness, eligibility, and administrative checks',
    stageType: 'ADMINISTRATIVE_REVIEW',
    order: 1,
    isRequired: true,
  },
  {
    name: 'Scientific Review',
    description: 'Scientific quality and methodology review',
    stageType: 'SCIENTIFIC_REVIEW',
    order: 2,
    isRequired: true,
  },
  {
    name: 'Final Decision',
    description: 'Institutional decision on the proposal',
    stageType: 'CUSTOM',
    order: 3,
    isRequired: true,
  },
];

/**
 * Review pipeline for one institution.
 *
 * Tenant isolation: a proposal is only ever routed to a pipeline owned by its own
 * institution. (Previously the first active pipeline on the platform was used, so one
 * institution's pipeline collected every institution's submissions.) When the
 * institution has no pipeline yet, a default one is created for it. Proposals with no
 * institution (researcher not linked to one) use the shared 'default' pipeline, which
 * no institution portal treats as its own.
 */
export async function resolveReviewPipeline(client, institutionId) {
  const ownerId = institutionId || UNASSIGNED_PIPELINE_INSTITUTION;
  let pipeline = await client.proposalReviewPipeline.findFirst({
    where: { isActive: true, institutionId: ownerId },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    include: { stages: { orderBy: { order: 'asc' } } },
  });

  if (!pipeline) {
    pipeline = await client.proposalReviewPipeline.create({
      data: {
        institutionId: ownerId,
        name: 'Standard Proposal Review',
        description: 'Default review pipeline for submitted proposals',
        isActive: true,
        isDefault: true,
        stages: { create: DEFAULT_STAGES },
      },
      include: { stages: { orderBy: { order: 'asc' } } },
    });
    return pipeline;
  }

  if (!pipeline.stages?.length) {
    await client.proposalReviewStage.createMany({
      data: DEFAULT_STAGES.map((stage) => ({ ...stage, pipelineId: pipeline.id })),
    });
    pipeline = await client.proposalReviewPipeline.findUnique({
      where: { id: pipeline.id },
      include: { stages: { orderBy: { order: 'asc' } } },
    });
  }

  return pipeline;
}


/**
 * Institution a proposal belongs to: the value recorded at creation, else the creator's
 * institution, else the institution of the user whose ORCID is the PI. Null if unknown.
 */
export async function proposalInstitutionId(client, proposal) {
  if (!proposal) return null;
  if (proposal.institutionId) return proposal.institutionId;
  const creator = proposal.createdBy;
  if (creator?.secondaryInstitutionId || creator?.institution?.id) {
    return creator.secondaryInstitutionId || creator.institution.id;
  }
  const orcid = String(proposal.principalInvestigatorOrcid || '').match(/\d{4}-\d{4}-\d{4}-\d{3}[\dX]/i)?.[0];
  if (!orcid) return null;
  const pi = await client.user.findFirst({
    where: { orcidId: { in: [orcid, `https://orcid.org/${orcid}`] } },
    select: { secondaryInstitutionId: true, institution: { select: { id: true } } },
  });
  return pi?.secondaryInstitutionId || pi?.institution?.id || null;
}

/**
 * Put a proposal into its review pipeline, or move it along when it is (re)submitted.
 *
 * status: the status asked for. SUBMITTED / UNDER_REVIEW mean "this is a submission";
 *   readers pass the proposal's own status and nothing changes.
 * previousStatus: the status before the caller saved it. Callers that have already
 *   written the new status (the PUT route) pass it, so a resubmission after a revision
 *   request still reopens the deferred stage and becomes a new version.
 * userId: who submitted, recorded on the version (#239).
 */
export async function ensureProposalInReviewPipeline(client, proposalId, { status = 'UNDER_REVIEW', previousStatus = null, userId = null } = {}) {
  const existing = await client.proposalReviewTracking.findUnique({
    where: { proposalId },
  });

  const proposal = await client.proposal.findUnique({
    where: { id: proposalId },
    select: {
      status: true,
      institutionId: true,
      principalInvestigatorOrcid: true,
      createdBy: { select: { secondaryInstitutionId: true, institution: { select: { id: true } } } },
    },
  });
  // Only a submission (status SUBMITTED or UNDER_REVIEW asked for) moves a proposal into
  // review. Callers that only read the pipeline pass the proposal's own status; a
  // proposal waiting on revisions must stay there until the researcher resubmits.
  const submitting = IN_REVIEW_STATUSES.includes(status);
  const fromStatus = previousStatus || proposal?.status;
  const canPromote = submitting && ['DRAFT', 'SUBMITTED', 'REVISION_REQUESTED'].includes(fromStatus);
  const nextStatus = submitting ? status : 'UNDER_REVIEW';

  // Each submission is frozen as a version (no-op while the latest is still in review).
  if (submitting && proposal && !['APPROVED', 'REJECTED'].includes(proposal.status) && client.proposalVersion) {
    await recordSubmittedVersion(client, proposalId, { userId });
  }

  if (existing) {
    if (canPromote && (proposal.status !== nextStatus || fromStatus !== proposal.status)) {
      // Resubmission after a revision request: reopen the stage that was deferred.
      if (fromStatus === 'REVISION_REQUESTED' && IN_REVIEW_STATUSES.includes(nextStatus)) {
        await client.proposalStageProgress.updateMany({
          where: { trackingId: existing.id, status: 'DEFERRED' },
          data: { status: 'IN_PROGRESS', startedAt: new Date(), completedAt: null },
        });
        await client.proposalReviewTracking.update({
          where: { id: existing.id },
          data: { overallStatus: 'IN_PROGRESS', completedAt: null },
        });
      }
      if (proposal.status !== nextStatus) {
        await client.proposal.update({
          where: { id: proposalId },
          data: { status: nextStatus },
        });
      }
    }
    return existing;
  }

  // Nothing to set up for a draft or a proposal waiting on revisions unless it is being submitted.
  if (!submitting && !IN_REVIEW_STATUSES.includes(proposal?.status)) return null;

  const pipeline = await resolveReviewPipeline(client, await proposalInstitutionId(client, proposal));
  const firstStage = pipeline.stages?.[0] || null;

  const tracking = await client.proposalReviewTracking.create({
    data: {
      proposalId,
      pipelineId: pipeline.id,
      currentStageId: firstStage?.id || null,
      currentStageOrder: 1,
      overallStatus: 'IN_PROGRESS',
      startedAt: new Date(),
    },
  });

  for (const stage of pipeline.stages || []) {
    await client.proposalStageProgress.create({
      data: {
        trackingId: tracking.id,
        stageId: stage.id,
        status: stage.order === 1 ? 'IN_PROGRESS' : 'NOT_STARTED',
        startedAt: stage.order === 1 ? new Date() : null,
        assignedReviewers: stage.reviewerEmails || [],
      },
    });
  }

  if (canPromote || proposal?.status === 'UNDER_REVIEW') {
    await client.proposal.update({
      where: { id: proposalId },
      data: { status: nextStatus },
    });
  }

  return tracking;
}

const STAGE_DONE = ['APPROVED', 'APPROVED_WITH_CONTINGENCIES', 'SKIPPED', 'DISAPPROVED'];
const CLOSED_BY_DECISION = 'Closed by the final institutional decision';

/**
 * Keep the stage-by-stage review pipeline in step with a final decision recorded
 * through POST /api/proposals/[id]/review (or found on an already-decided proposal).
 *
 *  - approved          -> unfinished earlier stages SKIPPED, final stage APPROVED, tracking COMPLETED
 *  - rejected          -> unfinished earlier stages SKIPPED, final stage DISAPPROVED, tracking REJECTED
 *  - requires_revision -> current stage DEFERRED (reopened on resubmission)
 */
export async function syncReviewPipelineWithDecision(client, proposalId, decision, { comments = '', reason = '' } = {}) {
  const normalized = String(decision || '').toUpperCase();
  const kind = normalized.startsWith('APPROV') ? 'approved'
    : normalized.startsWith('REJECT') ? 'rejected'
      : normalized.includes('REVISION') ? 'revision'
        : null;
  if (!kind) return null;

  let tracking = await client.proposalReviewTracking.findUnique({ where: { proposalId } });
  if (!tracking) {
    // Decision made before the proposal ever entered the pipeline: create it, then close it.
    tracking = await ensureProposalInReviewPipeline(client, proposalId, { status: 'UNDER_REVIEW' });
  }

  const full = await client.proposalReviewTracking.findUnique({
    where: { id: tracking.id },
    include: {
      pipeline: { include: { stages: { orderBy: { order: 'asc' } } } },
      stageProgress: true,
    },
  });
  const stages = full?.pipeline?.stages || [];
  if (!stages.length) return full;

  const now = new Date();
  const progressByStage = new Map((full.stageProgress || []).map((row) => [row.stageId, row]));
  const getProgress = async (stage) => {
    const row = progressByStage.get(stage.id);
    if (row) return row;
    const created = await client.proposalStageProgress.create({
      data: { trackingId: full.id, stageId: stage.id, status: 'NOT_STARTED', assignedReviewers: stage.reviewerEmails || [] },
    });
    progressByStage.set(stage.id, created);
    return created;
  };

  if (kind === 'revision') {
    const current = stages.find((stage) => stage.order === full.currentStageOrder)
      || stages.find((stage) => !STAGE_DONE.includes(progressByStage.get(stage.id)?.status))
      || stages[stages.length - 1];
    const row = await getProgress(current);
    await client.proposalStageProgress.update({
      where: { id: row.id },
      data: { status: 'DEFERRED', startedAt: row.startedAt || now, completedAt: now, outcome: reason || comments || 'Revision requested' },
    });
    return client.proposalReviewTracking.update({
      where: { id: full.id },
      data: { currentStageId: current.id, currentStageOrder: current.order, overallStatus: 'IN_PROGRESS', completedAt: null },
    });
  }

  const finalStage = stages[stages.length - 1];
  for (const stage of stages) {
    const row = await getProgress(stage);
    if (stage.id === finalStage.id) {
      await client.proposalStageProgress.update({
        where: { id: row.id },
        data: {
          status: kind === 'approved' ? 'APPROVED' : 'DISAPPROVED',
          startedAt: row.startedAt || now,
          completedAt: now,
          outcome: comments || null,
          rejectionReason: kind === 'rejected' ? (reason || comments || null) : null,
        },
      });
    } else if (!STAGE_DONE.includes(row.status)) {
      await client.proposalStageProgress.update({
        where: { id: row.id },
        data: { status: 'SKIPPED', completedAt: now, outcome: CLOSED_BY_DECISION },
      });
    }
  }

  return client.proposalReviewTracking.update({
    where: { id: full.id },
    data: {
      currentStageId: finalStage.id,
      currentStageOrder: finalStage.order,
      overallStatus: kind === 'approved' ? 'COMPLETED' : 'REJECTED',
      completedAt: now,
    },
  });
}

export function isProposalInReview(status) {
  return IN_REVIEW_STATUSES.includes(status);
}
