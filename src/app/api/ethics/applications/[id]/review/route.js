import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { sessionUser } from '@/lib/review-access-server';
import { reviewerIdentity } from '@/lib/review-access';
import { decideVersion, ensureVersions, getWorkflowForApplication } from '@/lib/ethics-versions-server';
import { DECISION_TO_ACTION, STAGE_TYPE_ROLES, isExternalKind, openVersion, versionLabel } from '@/lib/ethics-versions';
import { boardStageAhead, currentStage, stageDecisionCheck, validateBoardVerdict } from '@/lib/ethics-review';
import { advanceReviewStageIfComplete, ethicsReviewFacts, loadAssignments } from '@/lib/ethics-review-server';

const DECISIONS = ['APPROVED', 'CONDITIONAL_APPROVAL', 'REJECTED', 'REVISION_REQUESTED'];
const text = (v, max = 20000) => (typeof v === 'string' ? v.slice(0, max) : null);

/**
 * POST - Record a decision on the protocol version waiting for review (#6, #218).
 * Never on one's own application; the decision maker is the signed-in user.
 *
 * The decision applies to the current stage of the open version's route (set by the
 * institution's workflow): APPROVED moves it to the next stage, or at the last stage
 * puts the version in force. REVISION_REQUESTED returns it to the researcher; the
 * version in force (if any) stays in force. Who may decide depends on the stage type
 * (see stageDecisionCheck): the research office screens and verifies; the reviewer stage
 * passes only when every assigned review is submitted; the Head of Ethics records the
 * Ethics Board's verdict (research office only when the institution has none).
 *
 * Body: { decision, overallComments, ..., versionId? } — versionId, when sent, must be
 * the open version (guards stale pages). At a BOARD stage also
 * { letter (required), meetingDate?, minutesReference? }.
 */
export async function POST(request, { params }) {
  try {
    const auth = await sessionUser(request);
    if (auth.error) return auth.error;
    const { id } = await params;
    const data = await request.json().catch(() => ({}));
    if (!DECISIONS.includes(data.decision)) {
      return NextResponse.json({ success: false, error: `Decision must be one of ${DECISIONS.join(', ')}` }, { status: 400 });
    }

    const application = await prisma.ethicsApplication.findUnique({
      where: { id }
    });

    if (!application) {
      return NextResponse.json(
        { success: false, error: 'Ethics application not found' },
        { status: 404 }
      );
    }

    const facts = await ethicsReviewFacts(prisma, auth.user, application);
    // Other institutions' applications are not revealed.
    if (!facts.sharesTenant && !facts.isApplicant) {
      return NextResponse.json({ success: false, error: 'Ethics application not found' }, { status: 404 });
    }

    const workflow = await getWorkflowForApplication(prisma, application);
    const versions = await ensureVersions(prisma, application, workflow);
    const version = openVersion(versions);
    if (!version) {
      return NextResponse.json({ success: false, error: 'No version of this protocol is waiting for a decision.' }, { status: 409 });
    }
    if (data.versionId && data.versionId !== version.id) {
      return NextResponse.json({ success: false, error: `This page is out of date: ${versionLabel(version)} is the version waiting for a decision. Reload and try again.` }, { status: 409 });
    }
    if (data.decision === 'CONDITIONAL_APPROVAL' && isExternalKind(version.kind)) {
      return NextResponse.json({ success: false, error: 'External clearances are verified or queried, not conditionally approved.' }, { status: 400 });
    }
    const { stage, type } = currentStage(version);
    const assignments = type === 'REVIEW' ? await loadAssignments(prisma, { versionId: version.id }) : [];
    const check = stageDecisionCheck(auth.user, type, data.decision, { ...facts, assignments, boardAhead: boardStageAhead(version) });
    if (!check.ok) {
      return NextResponse.json({ success: false, error: check.reason }, { status: check.status || 403 });
    }

    let board = null;
    if (type === 'BOARD') {
      const verdict = validateBoardVerdict(data);
      if (!verdict.ok) return NextResponse.json({ success: false, error: verdict.errors.join(' ') }, { status: 400 });
      board = verdict.verdict;
    }

    const comments = text(data.overallComments) || board?.letter || null;
    if (data.decision !== 'APPROVED' && !String(comments || '').trim()) {
      return NextResponse.json({ success: false, error: 'Add a comment so the researcher knows what to change.' }, { status: 400 });
    }

    const identity = reviewerIdentity(auth.user);
    const defaultRole = type === 'BOARD'
      ? (auth.user.accountType === 'ETHICS_CHAIR' ? 'Head of Ethics' : 'Research office (no Head of Ethics)')
      : stage?.role || STAGE_TYPE_ROLES[type] || 'Research office';

    const review = await prisma.ethicsReview.create({
      data: {
        ethicsApplicationId: id,
        versionId: version.id,
        reviewerId: identity.reviewerId,
        reviewerName: identity.reviewerName,
        reviewerRole: type !== 'BOARD' && typeof data.reviewerRole === 'string' && data.reviewerRole.trim() ? data.reviewerRole.slice(0, 100) : defaultRole,
        decision: data.decision,
        overallComments: comments || '',
        ethicalConcerns: text(data.ethicalConcerns),
        riskAssessmentReview: text(data.riskAssessmentReview),
        consentReview: text(data.consentReview),
        dataProtectionReview: text(data.dataProtectionReview),
        recommendations: text(data.recommendations),
        conditions: text(data.conditions),
        stageType: type,
        meetingDate: board?.meetingDate || null,
        minutesReference: board?.minutesReference || null,
        decisionLetter: board?.letter || null,
        reviewDate: new Date()
      }
    });

    const result = await decideVersion(prisma, {
      app: application,
      version,
      versions,
      action: DECISION_TO_ACTION[data.decision],
      user: auth.user,
      comment: comments,
      conditions: text(data.conditions),
      workflow,
      board: type === 'BOARD',
    });

    // Moving into a reviewer stage whose reviews are already all in passes it straight on.
    let final = result;
    if (result.outcome === 'ADVANCED') {
      final = (await advanceReviewStageIfComplete(prisma, result.application, { workflow })) || result;
    }

    const messages = {
      ADVANCED: `Stage approved. ${versionLabel(final.version)} moves to: ${final.version.stages?.[final.version.currentStage]?.name || 'next stage'}.`,
      APPROVED: `${versionLabel(final.version)} approved.`,
      CONDITIONAL_APPROVAL: `${versionLabel(final.version)} approved with conditions.`,
      RETURNED: `${versionLabel(final.version)} returned to the researcher.`,
      REJECTED: `${versionLabel(final.version)} not approved.`,
    };

    return NextResponse.json({
      success: true,
      review,
      application: final.application,
      version: final.version,
      outcome: final.outcome,
      message: messages[final.outcome] || 'Review submitted successfully'
    });
  } catch (error) {
    console.error('Error submitting ethics review:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to submit review' },
      { status: 500 }
    );
  }
}
