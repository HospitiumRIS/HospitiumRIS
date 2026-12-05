import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/auth-server';
import {
  colleaguesWhere,
  findGrantTrackerProposal,
  saveGrantTrackerProposal,
  validateGrantTrackerUpdate,
} from '@/lib/grant-tracker';
import { validateAward } from '@/lib/project-plan';
import { recordAward } from '@/lib/project-plan-server';

export async function PATCH(request, { params }) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id } = await params;
    const proposal = await findGrantTrackerProposal(id, user);

    if (!proposal) {
      return NextResponse.json({ error: 'Approved proposal not found' }, { status: 404 });
    }

    const body = await request.json();
    const parsed = validateGrantTrackerUpdate({
      grantTrackingStatus: body.grantTrackingStatus ?? proposal.grantTrackingStatus,
      grantRequestedAmount:
        body.grantRequestedAmount !== undefined
          ? body.grantRequestedAmount
          : proposal.grantRequestedAmount,
      grantAppliedOn:
        body.grantAppliedOn !== undefined
          ? body.grantAppliedOn
          : proposal.grantAppliedOn,
      grantFollowUpUserId:
        body.grantFollowUpUserId !== undefined
          ? body.grantFollowUpUserId
          : proposal.grantFollowUpUserId,
      grantTrackingNotes:
        body.grantTrackingNotes !== undefined
          ? body.grantTrackingNotes
          : proposal.grantTrackingNotes,
    });

    if (parsed.error) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    // Awarded (#230): the award's amount and dates become the project's budget and dates.
    let award = null;
    if (parsed.status === 'AWARDED') {
      const awardInput = {
        grantAwardedAmount: body.grantAwardedAmount !== undefined ? body.grantAwardedAmount : proposal.grantAwardedAmount,
        grantNumber: body.grantNumber !== undefined ? body.grantNumber : proposal.grantNumber,
        grantStartDate: body.grantStartDate !== undefined ? body.grantStartDate : proposal.grantStartDate,
        grantEndDate: body.grantEndDate !== undefined ? body.grantEndDate : proposal.grantEndDate,
      };
      const checked = validateAward(awardInput);
      if (checked.error) return NextResponse.json({ error: checked.error }, { status: 400 });
      award = checked.data;
    }

    if (parsed.followUpUserId) {
      const assignee = await prisma.user.findFirst({
        where: {
          AND: [{ id: parsed.followUpUserId }, colleaguesWhere(user)],
        },
        select: { id: true },
      });
      if (!assignee) {
        return NextResponse.json(
          { error: 'Follow-up assignee must be an active colleague at your institution' },
          { status: 400 }
        );
      }
    }

    const historyEntry = {
      status: parsed.status,
      requestedAmount: parsed.amount,
      appliedOn: parsed.appliedOn ? parsed.appliedOn.toISOString() : null,
      followUpUserId: parsed.followUpUserId,
      notes: parsed.notes || null,
      ...(award ? { award } : {}),
      updatedAt: new Date().toISOString(),
      updatedBy: {
        id: user.id,
        name: [user.givenName, user.familyName].filter(Boolean).join(' ').trim() || user.email,
      },
    };

    if (award) {
      const changed = proposal.grantTrackingStatus !== 'AWARDED'
        || Number(proposal.grantAwardedAmount) !== award.grantAwardedAmount
        || (proposal.grantNumber || null) !== award.grantNumber
        || (proposal.grantStartDate || '').slice(0, 10) !== award.grantStartDate
        || (proposal.grantEndDate || '').slice(0, 10) !== award.grantEndDate;
      if (changed) await recordAward(id, award, user);
    }

    const updated = await saveGrantTrackerProposal(id, parsed, {
      previousStatus: proposal.grantTrackingStatus,
      previousDecisionOn: proposal.grantDecisionOn,
      historyEntry,
      user,
    });

    return NextResponse.json({
      success: true,
      proposal: updated,
    });
  } catch (error) {
    console.error('Error updating grant tracker:', error);
    return NextResponse.json({ error: 'Failed to update grant tracking' }, { status: 500 });
  }
}
