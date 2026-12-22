import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { sessionUser } from '@/lib/review-access-server';
import { canModifyEthicsApplication } from '@/lib/ethics-access';
import { userInstitutionId } from '@/lib/proposals/scope';
import { ethicsFormsFor } from '@/lib/forms/ethics-forms-server';
import { forResearcher } from '@/lib/forms/responses-server';

/**
 * GET /api/ethics/applications/forms[?applicationId=] - the institution's forms an
 * ethics application is asked (#254), with the applicant's answers so far. Drafts get
 * each form's live version; submitted applications keep the version they answered.
 */
export async function GET(request) {
  try {
    const auth = await sessionUser(request);
    if (auth.error) return auth.error;
    const applicationId = new URL(request.url).searchParams.get('applicationId');
    let application = null;
    if (applicationId) {
      application = await prisma.ethicsApplication.findUnique({ where: { id: applicationId } });
      if (!application || !(await canModifyEthicsApplication(prisma, auth.user, application))) {
        return NextResponse.json({ success: false, error: 'Ethics application not found' }, { status: 404 });
      }
    }
    const forms = await ethicsFormsFor(prisma, { institutionId: userInstitutionId(auth.user), application });
    return NextResponse.json({ success: true, forms: forResearcher(forms) });
  } catch (error) {
    console.error('Error loading ethics forms:', error);
    return NextResponse.json({ success: false, error: 'Failed to load your institution\'s forms' }, { status: 500 });
  }
}
