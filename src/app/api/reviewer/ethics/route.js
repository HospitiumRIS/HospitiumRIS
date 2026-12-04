import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { sessionUser } from '@/lib/review-access-server';
import { resolveTenantId } from '@/lib/tenant';
import { isEthicsAccountType } from '@/lib/account-types';
import { OPEN_STATUSES } from '@/lib/ethics-versions';
import { ensureVersions } from '@/lib/ethics-versions-server';
import { decidedItem, groupBoard, groupReviewerAssignments } from '@/lib/reviewer-dashboard';

const APP_SELECT = { id: true, title: true, referenceNumber: true, principalInvestigator: true, department: true };
const VERSION_SELECT = { id: true, versionMajor: true, versionMinor: true, renewalSeq: true, kind: true, status: true };

/** Users whose protocols belong to this institution (same rule as resolveTenantId). */
async function institutionUserIds(tenantId) {
  if (!tenantId) return [];
  const rows = await prisma.user.findMany({
    where: { OR: [{ secondaryInstitutionId: tenantId }, { institution: { is: { id: tenantId } } }] },
    select: { id: true, secondaryInstitutionId: true, institution: { select: { id: true } } },
  });
  return rows.filter((u) => resolveTenantId(u) === tenantId).map((u) => u.id);
}

/** The Head of Ethics's board area: open versions of the institution's protocols and recent verdicts. */
async function boardFor(user) {
  const tenantId = resolveTenantId(user);
  const owners = (await institutionUserIds(tenantId)).filter((id) => id !== user.id);
  if (!owners.length) return { ...groupBoard([]), decided: [] };

  // Protocols submitted before versions existed get their first version now, as the record pages do.
  const legacy = await prisma.ethicsApplication.findMany({
    where: { userId: { in: owners }, status: { in: ['SUBMITTED', 'UNDER_REVIEW'] }, versions: { none: {} } },
    take: 25,
  });
  for (const app of legacy) await ensureVersions(prisma, app).catch(() => null);

  const versions = await prisma.ethicsProtocolVersion.findMany({
    where: { status: { in: OPEN_STATUSES }, ethicsApplication: { userId: { in: owners } } },
    include: {
      ethicsApplication: { select: APP_SELECT },
      assignments: { select: { id: true, versionId: true, status: true, dueDate: true, submittedAt: true } },
    },
    orderBy: { submittedAt: 'asc' },
    take: 300,
  });
  const decided = await prisma.ethicsReview.findMany({
    where: { stageType: 'BOARD', ethicsApplication: { userId: { in: owners } } },
    include: { ethicsApplication: { select: APP_SELECT } },
    orderBy: { reviewDate: 'desc' },
    take: 50,
  });
  return { ...groupBoard(versions), decided: decided.map(decidedItem) };
}

/**
 * GET - The /reviewer dashboard (#219) for Ethics Reviewers and the Head of Ethics:
 * the signed-in user's own review assignments, grouped (to accept, in progress, due soon,
 * completed, history). The Head of Ethics also gets the board area for their institution:
 * protocols awaiting reviewers, with reviewers, ready for verdict, and recent verdicts.
 */
export async function GET(request) {
  try {
    const auth = await sessionUser(request);
    if (auth.error) return auth.error;
    const { user } = auth;
    if (!isEthicsAccountType(user.accountType)) {
      return NextResponse.json({ success: false, error: 'The reviewer dashboard is for Ethics Reviewers and the Head of Ethics.' }, { status: 403 });
    }

    const mine = await prisma.ethicsReviewAssignment.findMany({
      where: { reviewerId: user.id },
      include: { ethicsApplication: { select: APP_SELECT }, version: { select: VERSION_SELECT } },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
    const isChair = user.accountType === 'ETHICS_CHAIR';

    return NextResponse.json({
      success: true,
      role: isChair ? 'chair' : 'reviewer',
      reviews: groupReviewerAssignments(mine),
      board: isChair ? await boardFor(user) : null,
    });
  } catch (error) {
    console.error('Error loading the reviewer dashboard:', error);
    return NextResponse.json({ success: false, error: 'Failed to load your reviews' }, { status: 500 });
  }
}
