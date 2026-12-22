import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-server';
import { userInstitutionId } from '@/lib/proposals/scope';
import { loadProposalFormConfig } from '@/lib/proposal-questions-server';
import { ensureLegacyQuestionsForm } from '@/lib/forms/proposal-server';

/**
 * GET /api/proposals/questions - the signed-in researcher's institution questions for new
 * proposals (#228), the ways they may submit (#229), and the institution's name.
 */
export async function GET(request) {
  try {
    const auth = await requireAuth(request);
    if (auth.error) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const institutionId = userInstitutionId(auth.user);
    // #254: questions carried over to a form are asked through /api/proposals/forms
    await ensureLegacyQuestionsForm(prisma, institutionId, { userId: auth.user.id }).catch((err) => console.error('Could not carry the proposal questions over to a form:', err));
    const config = await loadProposalFormConfig(prisma, institutionId);
    const institution = institutionId
      ? await prisma.institution.findUnique({ where: { id: institutionId }, select: { name: true } }).catch(() => null)
      : null;
    return NextResponse.json({ success: true, institutionName: institution?.name || null, questions: config.questions, routes: config.routes });
  } catch (error) {
    console.error('Error loading proposal questions:', error);
    return NextResponse.json({ success: false, error: 'Failed to load the institution questions' }, { status: 500 });
  }
}
