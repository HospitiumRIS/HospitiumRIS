import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { proposalReviewContext } from '@/lib/review-access-server';
import { listVersions } from '../../../../../lib/proposal-versions-server.js';
import { pendingRevision } from '../../../../../lib/proposal-versions.js';
import { revisionItems } from '../../../../../lib/revision-items.js';

/**
 * GET: the proposal's versions (#239), oldest first, with what changed, the
 * researcher's responses and each version's decision. Also the revision request the
 * researcher still has to answer, and their draft answers. Same readers as the review.
 */
export async function GET(request, { params }) {
  try {
    const { id } = await params;
    const ctx = await proposalReviewContext(request, id);
    if (ctx.error) return ctx.error;
    if (!ctx.perms.read) return NextResponse.json({ error: 'Proposal not found' }, { status: 404 });

    const [versions, proposal] = await Promise.all([
      listVersions(prisma, id),
      prisma.proposal.findUnique({ where: { id }, select: { status: true, revisionResponses: true } }),
    ]);
    const pending = proposal?.status === 'REVISION_REQUESTED' ? pendingRevision(versions) : null;

    return NextResponse.json({
      versions,
      pendingRevision: pending
        ? {
          versionNumber: pending.version.versionNumber,
          requirements: pending.requirements,
          // Requested changes with the fields they are about (#264), and the version
          // they are compared with, so the form can tell which are done.
          items: revisionItems(pending.version.decision || {}),
          baseSnapshot: pending.version.snapshot || {},
          requestedBy: pending.version.decision?.byName || null,
          requestedAt: pending.version.decidedAt || null,
        }
        : null,
      draftResponses: pending ? (proposal?.revisionResponses || {}) : {},
    });
  } catch (error) {
    console.error('Error loading proposal versions:', error);
    return NextResponse.json({ error: 'Failed to load versions' }, { status: 500 });
  }
}
