import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-server';
import { userInstitutionId } from '@/lib/proposals/scope';
import { findAccessibleProposal } from '@/lib/proposals/visibility';
import { proposalFormsFor } from '@/lib/forms/proposal-server';
import { withoutOfficeFields } from '@/lib/forms/proposal';

/**
 * GET /api/proposals/forms[?proposalId=] - the institution's forms a proposal can be
 * asked (#254), with the answers given so far. The page shows the ones whose placement
 * fits what is filled in (applicableForms). Drafts get each form's live version;
 * submitted proposals keep the version they answered.
 */
export async function GET(request) {
  try {
    const auth = await requireAuth(request);
    if (auth.error) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const proposalId = new URL(request.url).searchParams.get('proposalId');
    let proposal = null;
    if (proposalId) {
      if (!(await findAccessibleProposal(auth.user, proposalId))) return NextResponse.json({ success: false, error: 'Proposal not found' }, { status: 404 });
      proposal = await prisma.proposal.findUnique({ where: { id: proposalId } });
    }
    const institutionId = proposal?.institutionId || userInstitutionId(auth.user);
    const forms = await proposalFormsFor(prisma, { institutionId, proposal, userId: auth.user.id });
    return NextResponse.json({
      success: true,
      forms: forms.map((f) => ({ ...f, answers: withoutOfficeFields(f.definition, f.answers) })),
    });
  } catch (error) {
    console.error('Error loading proposal forms:', error);
    return NextResponse.json({ success: false, error: 'Failed to load your institution\'s forms' }, { status: 500 });
  }
}
