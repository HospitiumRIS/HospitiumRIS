import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { sessionUser } from '@/lib/review-access-server';
import { canModifyEthicsApplication } from '@/lib/ethics-access';
import { userInstitutionId } from '@/lib/proposals/scope';
import { checkEthicsForms, writeEthicsForms } from '@/lib/forms/ethics-forms-server';
import { formsErrorBody } from '@/lib/forms/responses-server';
import { ethicsFileUrl, saveEthicsFile } from '@/lib/ethics-files';

/**
 * PUT /api/ethics/applications/[id]/forms - save the applicant's answers to the
 * institution's forms (#254). Multipart: formAnswers (JSON { [formId]: answers }) and
 * a formFile_<token> for each file chosen in the browser. Saving never requires every
 * answer; submitting checks them (POST .../submit).
 */
export async function PUT(request, { params }) {
  try {
    const auth = await sessionUser(request);
    if (auth.error) return auth.error;
    const { id } = await params;
    const application = await prisma.ethicsApplication.findUnique({ where: { id } });
    if (!application || !(await canModifyEthicsApplication(prisma, auth.user, application))) {
      return NextResponse.json({ success: false, error: 'Ethics application not found' }, { status: 404 });
    }
    if (!['DRAFT', 'REVISION_REQUESTED'].includes(application.status)) {
      return NextResponse.json({ success: false, error: 'This application can no longer be changed.' }, { status: 409 });
    }
    const formData = await request.formData();
    let formAnswers = null;
    try { formAnswers = JSON.parse(formData.get('formAnswers') || 'null'); } catch { formAnswers = null; }
    if (!formAnswers || typeof formAnswers !== 'object') return NextResponse.json({ success: false, error: 'No answers were sent.' }, { status: 400 });

    const institutionId = userInstitutionId(auth.user);
    const check = await checkEthicsForms(prisma, { institutionId, application, formAnswers, formData });
    if (check.errors) return NextResponse.json(formsErrorBody(check.errors, { what: 'saving' }), { status: 400 });
    const written = await writeEthicsForms(prisma, check.plan, {
      application, institutionId, facts: check.facts, user: auth.user, saveFile: saveEthicsFile, fileUrl: ethicsFileUrl,
    });
    return NextResponse.json({ success: true, formAnswers: Object.fromEntries(written.map((r) => [r.formId, r.answers])) });
  } catch (error) {
    console.error('Error saving ethics form answers:', error);
    return NextResponse.json({ success: false, error: 'Failed to save your answers' }, { status: 500 });
  }
}
