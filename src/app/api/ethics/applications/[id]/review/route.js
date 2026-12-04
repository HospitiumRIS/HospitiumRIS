import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { forbidden, sessionUser } from '@/lib/review-access-server';
import { canDecideEthics, reviewerIdentity } from '@/lib/review-access';
import { staffSharesTenantWithEthicsApplication } from '@/lib/tenant';
import { decideVersion, ensureVersions, getWorkflowForApplication } from '@/lib/ethics-versions-server';
import { DECISION_TO_ACTION, currentStageIndex, isExternalKind, openVersion, versionLabel } from '@/lib/ethics-versions';

const DECISIONS = ['APPROVED', 'CONDITIONAL_APPROVAL', 'REJECTED', 'REVISION_REQUESTED'];
const text = (v, max = 20000) => (typeof v === 'string' ? v.slice(0, max) : null);

/**
 * POST - Record a decision on the protocol version waiting for review (#6).
 * Research office of the applicant's institution only, never on their own application;
 * the reviewer is the signed-in user.
 *
 * The decision applies to the current stage of the open version's route (set by the
 * institution's workflow): APPROVED moves it to the next stage, or at the last stage
 * puts the version in force. REVISION_REQUESTED returns it to the researcher; the
 * version in force (if any) stays in force. Body: { decision, overallComments, ...,
 * versionId? } — versionId, when sent, must be the open version (guards stale pages).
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

    const sharesTenant = await staffSharesTenantWithEthicsApplication(prisma, auth.user, application);
    if (!canDecideEthics(auth.user, application, { sharesTenant })) {
      // Other institutions' applications are not revealed.
      if (!sharesTenant && auth.user.accountType !== 'GLOBAL_ADMIN') {
        return NextResponse.json({ success: false, error: 'Ethics application not found' }, { status: 404 });
      }
      return forbidden('Only the research office of the applicant\'s institution can record a decision, and not on its own application');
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
    const comments = text(data.overallComments);
    if (data.decision !== 'APPROVED' && !String(comments || '').trim()) {
      return NextResponse.json({ success: false, error: 'Add a comment so the researcher knows what to change.' }, { status: 400 });
    }

    const identity = reviewerIdentity(auth.user);
    const stage = version.stages?.[currentStageIndex(version)] || null;

    const review = await prisma.ethicsReview.create({
      data: {
        ethicsApplicationId: id,
        versionId: version.id,
        reviewerId: identity.reviewerId,
        reviewerName: identity.reviewerName,
        reviewerRole: typeof data.reviewerRole === 'string' && data.reviewerRole.trim() ? data.reviewerRole.slice(0, 100) : stage?.role || 'Research office',
        decision: data.decision,
        overallComments: comments || '',
        ethicalConcerns: text(data.ethicalConcerns),
        riskAssessmentReview: text(data.riskAssessmentReview),
        consentReview: text(data.consentReview),
        dataProtectionReview: text(data.dataProtectionReview),
        recommendations: text(data.recommendations),
        conditions: text(data.conditions),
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
    });

    const messages = {
      ADVANCED: `Stage approved. ${versionLabel(result.version)} moves to: ${result.version.stages?.[result.version.currentStage]?.name || 'next stage'}.`,
      APPROVED: `${versionLabel(result.version)} approved.`,
      CONDITIONAL_APPROVAL: `${versionLabel(result.version)} approved with conditions.`,
      RETURNED: `${versionLabel(result.version)} returned to the researcher.`,
      REJECTED: `${versionLabel(result.version)} not approved.`,
    };

    return NextResponse.json({
      success: true,
      review,
      application: result.application,
      version: result.version,
      outcome: result.outcome,
      message: messages[result.outcome] || 'Review submitted successfully'
    });
  } catch (error) {
    console.error('Error submitting ethics review:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to submit review' },
      { status: 500 }
    );
  }
}
