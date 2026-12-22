import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-server';
import { userInstitutionId } from '@/lib/proposals/scope';
import { standaloneFormsFor } from '@/lib/forms/standalone-server';

/**
 * GET /api/forms - the standalone forms of the signed-in researcher's institution
 * (#254): surveys, registrations and requests from the research office, with whether
 * each is open and where the researcher's answers stand.
 */
export async function GET(request) {
  try {
    const auth = await requireAuth(request);
    if (auth.error) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const institutionId = userInstitutionId(auth.user);
    const forms = institutionId ? await standaloneFormsFor(prisma, { institutionId, userId: auth.user.id }) : [];
    return NextResponse.json({ success: true, forms });
  } catch (error) {
    console.error('Error listing forms:', error);
    return NextResponse.json({ success: false, error: 'Failed to load the forms' }, { status: 500 });
  }
}
