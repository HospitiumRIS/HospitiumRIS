import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { sessionUser } from '@/lib/review-access-server';
import { canAccessEthicsApplication } from '@/lib/ethics-access';
import { resolveTenantId } from '@/lib/tenant';
import { ensureVersions, getWorkflowForApplication } from '@/lib/ethics-versions-server';
import { openVersion, versionLabel } from '@/lib/ethics-versions';
import {
  REVIEWER_ACCOUNT_TYPES,
  applicantReviewView,
  assignableReviewer,
  canManageEthicsReviewers,
  canRecordBoardVerdict,
  currentStage,
  parseDueDate,
  reviewProgress,
  reviewerAssignmentView,
  routeHasPendingReview,
  staffAssignmentView,
} from '@/lib/ethics-review';
import { ASSIGNMENT_INCLUDE, ethicsReviewFacts, loadAssignments, notifyReviewerAssigned } from '@/lib/ethics-review-server';

const bad = (error, status = 400) => NextResponse.json({ success: false, error }, { status });
const notFound = () => bad('Ethics application not found', 404);

const REVIEWER_TENANT_SELECT = {
  id: true, givenName: true, familyName: true, email: true, accountType: true, status: true, deletedAt: true,
  secondaryInstitutionId: true, institution: { select: { id: true } },
};

/** Ethics Reviewers (and Heads of Ethics) of an institution who can take a review. */
async function candidateReviewers(tenantId, applicantId) {
  if (!tenantId) return [];
  const rows = await prisma.user.findMany({
    where: {
      accountType: { in: REVIEWER_ACCOUNT_TYPES },
      status: 'ACTIVE',
      deletedAt: null,
      id: { not: applicantId || undefined },
      OR: [{ secondaryInstitutionId: tenantId }, { institution: { is: { id: tenantId } } }],
    },
    select: { id: true, givenName: true, familyName: true, email: true, accountType: true },
    orderBy: [{ familyName: 'asc' }, { givenName: 'asc' }],
  });
  const load = await prisma.ethicsReviewAssignment.groupBy({
    by: ['reviewerId'],
    where: { reviewerId: { in: rows.map((r) => r.id) }, status: { in: ['PENDING', 'ACCEPTED'] } },
    _count: { _all: true },
  }).catch(() => []);
  const open = Object.fromEntries(load.map((l) => [l.reviewerId, l._count._all]));
  return rows.map((r) => ({
    id: r.id,
    name: `${r.givenName || ''} ${r.familyName || ''}`.trim() || r.email,
    email: r.email,
    accountType: r.accountType,
    openReviews: open[r.id] || 0,
  }));
}

async function load(request, params) {
  const auth = await sessionUser(request);
  if (auth.error) return { error: auth.error };
  const { id } = await params;
  const application = await prisma.ethicsApplication.findUnique({ where: { id } });
  if (!application) return { error: notFound() };
  if (!(await canAccessEthicsApplication(prisma, auth.user, application))) return { error: notFound() };
  const facts = await ethicsReviewFacts(prisma, auth.user, application);
  return { user: auth.user, application, facts };
}

/**
 * GET - Reviewer assignments of a protocol (#218), shaped for who is asking:
 *   research office / Head of Ethics: every assignment, progress on the open version,
 *     the current stage, what they may do, and the reviewers they can assign;
 *   an assigned reviewer: their own assignments only;
 *   the applicant: submitted comments to the researcher, without reviewer identities.
 */
export async function GET(request, { params }) {
  try {
    const ctx = await load(request, params);
    if (ctx.error) return ctx.error;
    const { user, application, facts } = ctx;
    const workflow = await getWorkflowForApplication(prisma, application);
    const versions = await ensureVersions(prisma, application, workflow);
    const open = openVersion(versions);
    const stage = open ? currentStage(open) : { index: -1, stage: null, type: null };
    const all = await loadAssignments(prisma, { ethicsApplicationId: application.id });
    const onOpen = open ? all.filter((a) => a.versionId === open.id) : [];

    const canManage = canManageEthicsReviewers(user, facts);
    const stageInfo = open ? {
      versionId: open.id,
      versionLabel: versionLabel(open),
      index: stage.index,
      name: stage.stage?.name || null,
      type: stage.type,
      reviewStagePending: routeHasPendingReview(open),
    } : null;

    if (canManage) {
      return NextResponse.json({
        success: true,
        view: 'staff',
        stage: stageInfo,
        progress: reviewProgress(onOpen),
        assignments: all.map(staffAssignmentView),
        permissions: {
          canManage,
          canAssign: Boolean(open && routeHasPendingReview(open)),
          canRecordVerdict: canRecordBoardVerdict(user, facts),
          institutionHasChair: facts.institutionHasChair,
        },
        candidates: await candidateReviewers(facts.tenantId, application.userId),
      });
    }

    const mine = all.filter((a) => a.reviewerId === user.id);
    if (mine.length && !facts.isApplicant) {
      return NextResponse.json({
        success: true,
        view: 'reviewer',
        stage: stageInfo,
        assignments: mine.map(reviewerAssignmentView),
        permissions: { canManage: false, canRecordVerdict: canRecordBoardVerdict(user, facts) },
      });
    }

    if (facts.isApplicant) {
      return NextResponse.json({ success: true, view: 'applicant', reviews: applicantReviewView(all) });
    }

    // Head of Ethics without management rights here, or anyone else who can read the record.
    return NextResponse.json({ success: true, view: 'none', assignments: [] });
  } catch (error) {
    console.error('Error loading ethics review assignments:', error);
    return bad('Failed to load reviewer assignments', 500);
  }
}

/**
 * POST - Assign reviewers to the open version (#218). Research office or Head of Ethics
 * of the applicant's institution. Body: { reviewerIds: [id] | reviewerId, dueDate? }.
 * Due date defaults to 14 days from now. Each reviewer is notified.
 */
export async function POST(request, { params }) {
  try {
    const ctx = await load(request, params);
    if (ctx.error) return ctx.error;
    const { user, application, facts } = ctx;
    if (!canManageEthicsReviewers(user, facts)) {
      return bad('Only the research office or the Head of Ethics of the applicant\'s institution can assign reviewers, and not on their own protocol.', 403);
    }
    const body = await request.json().catch(() => ({}));
    const ids = [...new Set((Array.isArray(body.reviewerIds) ? body.reviewerIds : [body.reviewerId]).filter((x) => typeof x === 'string' && x))];
    if (!ids.length) return bad('Choose at least one reviewer.');
    if (ids.length > 12) return bad('Assign at most 12 reviewers at a time.');
    const due = parseDueDate(body.dueDate);
    if (!due.ok) return bad(due.reason);

    const workflow = await getWorkflowForApplication(prisma, application);
    const versions = await ensureVersions(prisma, application, workflow);
    const open = openVersion(versions);
    if (!open) return bad('No version of this protocol is in review.', 409);
    if (body.versionId && body.versionId !== open.id) return bad(`This page is out of date: ${versionLabel(open)} is the version in review. Reload and try again.`, 409);
    if (!routeHasPendingReview(open)) return bad(`The review route for ${versionLabel(open)} has no reviewer stage left, so reviewers cannot be assigned.`, 409);

    const existing = await prisma.ethicsReviewAssignment.findMany({ where: { versionId: open.id } });
    const people = await prisma.user.findMany({ where: { id: { in: ids } }, select: REVIEWER_TENANT_SELECT });
    const byId = Object.fromEntries(people.map((p) => [p.id, p]));
    for (const rid of ids) {
      const p = byId[rid];
      const check = assignableReviewer(p ? { ...p, tenantId: resolveTenantId(p) } : null, { tenantId: facts.tenantId, applicantId: application.userId, existing });
      if (!check.ok) {
        const who = p ? `${p.givenName || ''} ${p.familyName || ''}`.trim() || p.email : 'A reviewer';
        return bad(`${who}: ${check.reason}`);
      }
    }

    const created = await prisma.$transaction(ids.map((rid) => prisma.ethicsReviewAssignment.create({
      data: {
        ethicsApplicationId: application.id,
        versionId: open.id,
        reviewerId: byId[rid].id,
        assignedById: user.id,
        dueDate: due.date,
      },
      include: ASSIGNMENT_INCLUDE,
    })));
    for (const assignment of created) await notifyReviewerAssigned(prisma, { app: application, version: open, assignment });

    const all = [...existing, ...created];
    return NextResponse.json({
      success: true,
      assignments: created.map(staffAssignmentView),
      progress: reviewProgress(all),
      message: `${created.length} reviewer${created.length === 1 ? '' : 's'} assigned to ${versionLabel(open)}.`,
    }, { status: 201 });
  } catch (error) {
    console.error('Error assigning ethics reviewers:', error);
    return bad('Failed to assign reviewers', 500);
  }
}
