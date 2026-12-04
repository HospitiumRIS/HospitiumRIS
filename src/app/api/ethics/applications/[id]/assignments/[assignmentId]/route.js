import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { sessionUser } from '@/lib/review-access-server';
import { canAccessEthicsApplication } from '@/lib/ethics-access';
import { resolveTenantId } from '@/lib/tenant';
import { OPEN_STATUSES, versionLabel } from '@/lib/ethics-versions';
import {
  ASSIGNMENT_TRANSITIONS,
  assignableReviewer,
  canManageEthicsReviewers,
  cleanReviewInput,
  parseDueDate,
  reviewProgress,
  reviewerAssignmentView,
  staffAssignmentView,
  transitionCheck,
  validateReviewSubmission,
} from '@/lib/ethics-review';
import {
  ASSIGNMENT_INCLUDE,
  advanceReviewStageIfComplete,
  ethicsReviewFacts,
  loadAssignments,
  notifyReviewerAssigned,
} from '@/lib/ethics-review-server';

const bad = (error, status = 400) => NextResponse.json({ success: false, error }, { status });
const notFound = () => bad('Review assignment not found', 404);
const str = (v, max = 5000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const name = (u) => `${u?.givenName || ''} ${u?.familyName || ''}`.trim() || u?.email || 'The reviewer';

async function notify(data) {
  try {
    await prisma.notification.create({ data: { category: 'ETHICS', ...data } });
  } catch (error) {
    console.warn('Could not create ethics notification', error?.message);
  }
}

/**
 * PATCH - Act on one reviewer assignment (#218). Body: { action, ... }.
 *
 * The assigned reviewer:
 *   accept   { conflictOfInterest: false }            declare no conflict and start the review
 *   decline  { reason, conflictOfInterest?, conflictDetails? }
 *   save     { ratings, sectionComments, recommendation, commentsToResearcher, confidentialComments }
 *   submit   same fields as save; every section rated, a recommendation, and comments to the
 *            researcher unless recommending approval. When it is the last outstanding review,
 *            the reviewer stage passes and the Head of Ethics is told.
 * The research office or Head of Ethics:
 *   withdraw { reason? }
 *   reassign { reviewerId, dueDate? }                 withdraw this one and assign someone else
 *   extend   { dueDate }
 */
export async function PATCH(request, { params }) {
  try {
    const auth = await sessionUser(request);
    if (auth.error) return auth.error;
    const { user } = auth;
    const { id, assignmentId } = await params;

    const assignment = await prisma.ethicsReviewAssignment.findUnique({
      where: { id: assignmentId },
      include: { ...ASSIGNMENT_INCLUDE, version: true, ethicsApplication: true },
    });
    if (!assignment || assignment.ethicsApplicationId !== id) return notFound();
    const application = assignment.ethicsApplication;
    if (!(await canAccessEthicsApplication(prisma, user, application))) return notFound();

    const body = await request.json().catch(() => ({}));
    const action = String(body.action || '');
    const check = transitionCheck(action, assignment);
    if (!check.ok) return bad(check.reason, ASSIGNMENT_TRANSITIONS[action] ? 409 : 400);

    const facts = await ethicsReviewFacts(prisma, user, application);
    if (check.by === 'reviewer' && assignment.reviewerId !== user.id) {
      return bad('Only the assigned reviewer can do this.', 403);
    }
    if (check.by === 'manager' && !canManageEthicsReviewers(user, facts)) {
      return bad('Only the research office or the Head of Ethics can change reviewer assignments.', 403);
    }
    if (!OPEN_STATUSES.includes(assignment.version.status)) {
      return bad(`${versionLabel(assignment.version)} is no longer in review.`, 409);
    }

    const now = new Date();
    let updated;
    let message;
    let advance = false;

    if (action === 'accept') {
      if (body.conflictOfInterest !== false) {
        return bad('Declare that you have no conflict of interest to accept. If you have one, decline the review instead.');
      }
      updated = await prisma.ethicsReviewAssignment.update({
        where: { id: assignment.id },
        data: { status: 'ACCEPTED', respondedAt: now, conflictOfInterest: false, conflictDetails: null },
        include: ASSIGNMENT_INCLUDE,
      });
      message = 'Review accepted.';
    } else if (action === 'decline') {
      const conflict = body.conflictOfInterest === true;
      const reason = str(body.reason) || (conflict ? 'Conflict of interest' : '');
      if (!reason) return bad('Give a reason for declining.');
      updated = await prisma.ethicsReviewAssignment.update({
        where: { id: assignment.id },
        data: { status: 'DECLINED', respondedAt: now, declineReason: reason, conflictOfInterest: conflict, conflictDetails: conflict ? str(body.conflictDetails) || null : null },
        include: ASSIGNMENT_INCLUDE,
      });
      // The stage does not pass on a decline: whoever assigned the review picks a replacement.
      if (assignment.assignedById) {
        await notify({
          userId: assignment.assignedById,
          ethicsApplicationId: application.id,
          type: 'ETHICS_REVIEW_ASSIGNED',
          title: 'Reviewer declined',
          message: `${name(assignment.reviewer)} declined to review ${versionLabel(assignment.version)} of "${application.title}"${conflict ? ' (conflict of interest)' : ''}. Assign another reviewer.`,
          actionRequired: true,
          actionUrl: `/institution/ethics/review/${application.id}/review`,
          data: { assignmentId: assignment.id, versionId: assignment.versionId },
        });
      }
      message = 'Review declined.';
    } else if (action === 'save' || action === 'submit') {
      const input = cleanReviewInput(body);
      const merged = {
        ratings: Object.keys(input.ratings).length ? input.ratings : assignment.ratings || {},
        sectionComments: Object.keys(input.sectionComments).length ? input.sectionComments : assignment.sectionComments || {},
        recommendation: input.recommendation ?? assignment.recommendation ?? null,
        commentsToResearcher: 'commentsToResearcher' in body ? input.commentsToResearcher : assignment.commentsToResearcher,
        confidentialComments: 'confidentialComments' in body ? input.confidentialComments : assignment.confidentialComments,
      };
      if (action === 'submit') {
        const v = validateReviewSubmission({ ...merged, conflictOfInterest: assignment.conflictOfInterest });
        if (!v.ok) return NextResponse.json({ success: false, error: v.errors.join(' '), errors: v.errors }, { status: 400 });
      }
      updated = await prisma.ethicsReviewAssignment.update({
        where: { id: assignment.id },
        data: {
          ...merged,
          draftSavedAt: now,
          ...(action === 'submit' ? { status: 'SUBMITTED', submittedAt: now } : {}),
        },
        include: ASSIGNMENT_INCLUDE,
      });
      message = action === 'submit' ? 'Review submitted.' : 'Draft saved.';
      advance = action === 'submit';
    } else if (action === 'withdraw') {
      updated = await prisma.ethicsReviewAssignment.update({
        where: { id: assignment.id },
        data: { status: 'WITHDRAWN', withdrawnAt: now, withdrawnById: user.id, withdrawReason: str(body.reason) || null },
        include: ASSIGNMENT_INCLUDE,
      });
      await notify({
        userId: assignment.reviewerId,
        ethicsApplicationId: application.id,
        type: 'ETHICS_REVIEW_ASSIGNED',
        title: 'Review withdrawn',
        message: `Your review of ${versionLabel(assignment.version)} of "${application.title}" is no longer needed.`,
        actionUrl: '/reviewer',
        data: { assignmentId: assignment.id, versionId: assignment.versionId },
      });
      message = 'Reviewer withdrawn.';
      advance = true;
    } else if (action === 'reassign') {
      const next = typeof body.reviewerId === 'string'
        ? await prisma.user.findUnique({
          where: { id: body.reviewerId },
          select: { id: true, givenName: true, familyName: true, email: true, accountType: true, status: true, deletedAt: true, secondaryInstitutionId: true, institution: { select: { id: true } } },
        })
        : null;
      const others = (await prisma.ethicsReviewAssignment.findMany({ where: { versionId: assignment.versionId } })).filter((a) => a.id !== assignment.id);
      const ok = assignableReviewer(next ? { ...next, tenantId: resolveTenantId(next) } : null, { tenantId: facts.tenantId, applicantId: application.userId, existing: others });
      if (!ok.ok) return bad(ok.reason);
      const keepDue = assignment.dueDate && new Date(assignment.dueDate) > now ? assignment.dueDate : undefined;
      const due = parseDueDate(body.dueDate || keepDue, now);
      if (!due.ok) return bad(due.reason);
      // A declined assignment keeps its decline on record; an open one is withdrawn.
      const steps = [
        prisma.ethicsReviewAssignment.create({
          data: { ethicsApplicationId: application.id, versionId: assignment.versionId, reviewerId: next.id, assignedById: user.id, dueDate: due.date },
          include: ASSIGNMENT_INCLUDE,
        }),
      ];
      if (assignment.status !== 'DECLINED') {
        steps.push(prisma.ethicsReviewAssignment.update({
          where: { id: assignment.id },
          data: { status: 'WITHDRAWN', withdrawnAt: now, withdrawnById: user.id, withdrawReason: str(body.reason) || `Reassigned to ${name(next)}` },
        }));
      }
      const [created] = await prisma.$transaction(steps);
      await notifyReviewerAssigned(prisma, { app: application, version: assignment.version, assignment: created });
      updated = created;
      message = `Reassigned to ${name(next)}.`;
    } else if (action === 'extend') {
      const due = parseDueDate(body.dueDate, now);
      if (!body.dueDate || !due.ok) return bad(due.reason || 'Choose the new due date.');
      updated = await prisma.ethicsReviewAssignment.update({ where: { id: assignment.id }, data: { dueDate: due.date }, include: ASSIGNMENT_INCLUDE });
      message = 'Due date changed.';
    }

    let outcome = null;
    if (advance) {
      const result = await advanceReviewStageIfComplete(prisma, application);
      outcome = result?.outcome || null;
      if (outcome) message += ' All assigned reviews are in: the reviewer stage is complete.';
    }
    const progress = reviewProgress(await loadAssignments(prisma, { versionId: assignment.versionId }));
    const view = updated.reviewerId === user.id && !canManageEthicsReviewers(user, facts) ? reviewerAssignmentView : staffAssignmentView;
    return NextResponse.json({ success: true, assignment: view(updated), progress, outcome, message });
  } catch (error) {
    console.error('Error updating ethics review assignment:', error);
    return bad('Failed to update the review assignment', 500);
  }
}
