import { NextResponse } from 'next/server';
import prisma from '../../../../../lib/prisma.js';
import { requireAuth } from '../../../../../lib/auth-server.js';
import { canAccessProposal } from '../../../../../lib/proposals/visibility.js';
import { isPersonallyInvolved } from '../../../../../lib/proposals/scope.js';
import { checkProjectStatusChange, projectStatusOf } from '../../../../../lib/project-status.js';
import { logChange } from '../../../../../lib/project-plan-server.js';

/**
 * PATCH /api/proposals/[id]/status { newStatus: Active | On Hold | Completed, reason?, notes?, effectiveDate? }
 *
 * Sets the status of a running project (an approved proposal). Only the project team or
 * the research office, and never the proposal's review status: that is decided on the
 * review pages. Each change is kept in projectStatusHistory and the project's change log.
 */
export async function PATCH(request, { params }) {
  try {
    const auth = await requireAuth(request);
    if (auth.error) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    const { user } = auth;

    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const newStatus = typeof body.newStatus === 'string' ? body.newStatus.trim() : '';

    const proposal = await prisma.proposal.findUnique({ where: { id } });
    const inScope = Boolean(proposal) && (await canAccessProposal(user, proposal));
    const check = checkProjectStatusChange(user, proposal, newStatus, { inScope, involved: isPersonallyInvolved(user, proposal) });
    if (!check.ok) return NextResponse.json({ error: check.error }, { status: check.status });

    const fromStatus = projectStatusOf(proposal);
    const name = `${user.givenName || ''} ${user.familyName || ''}`.trim() || user.email;
    const effective = body.effectiveDate && !Number.isNaN(new Date(body.effectiveDate).getTime()) ? new Date(body.effectiveDate).toISOString() : new Date().toISOString();
    const entry = {
      id: `status-${Date.now()}`,
      category: 'status_change',
      fromStatus,
      toStatus: newStatus,
      reason: typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '',
      notes: typeof body.notes === 'string' ? body.notes.slice(0, 5000) : '',
      effectiveDate: effective,
      changedBy: user.id,
      changedByName: name,
      changedAt: new Date().toISOString(),
    };

    await prisma.proposal.update({
      where: { id },
      data: { projectStatus: newStatus, projectStatusHistory: { push: entry } },
    });
    await logChange(prisma, {
      proposalId: id, kind: 'PROJECT_STATUS', action: 'CHANGED', user,
      before: { status: fromStatus }, after: { status: newStatus },
      summary: `Project status: ${fromStatus} → ${newStatus}${entry.reason ? ` (${entry.reason})` : ''}`,
    });

    return NextResponse.json({ success: true, status: newStatus, proposalStatus: proposal.status, entry });
  } catch (error) {
    console.error('Error updating project status:', error);
    return NextResponse.json({ error: 'Failed to update project status' }, { status: 500 });
  }
}
