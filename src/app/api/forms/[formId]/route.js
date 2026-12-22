import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-server';
import { userInstitutionId } from '@/lib/proposals/scope';
import { saveStandaloneResponse, standaloneFormFor } from '@/lib/forms/standalone-server';
import { saveFormAttachment } from '@/lib/forms/standalone-files';

/** GET /api/forms/[formId] - a standalone form (#254) and the researcher's answers. */
export async function GET(request, { params }) {
  try {
    const auth = await requireAuth(request);
    if (auth.error) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { formId } = await params;
    const form = await standaloneFormFor(prisma, { formId, institutionId: userInstitutionId(auth.user), userId: auth.user.id });
    if (!form) return NextResponse.json({ success: false, error: 'Form not found' }, { status: 404 });
    const { storedAnswers, ...out } = form;
    return NextResponse.json({ success: true, form: out });
  } catch (error) {
    console.error('Error loading form:', error);
    return NextResponse.json({ success: false, error: 'Failed to load the form' }, { status: 500 });
  }
}

/**
 * PUT /api/forms/[formId] - save or submit the researcher's answers. Multipart:
 * answers (JSON), submit ('1' to send them), and formFile_<token> for each file chosen.
 * Submitting checks every shown required answer; a submitted response is final.
 */
export async function PUT(request, { params }) {
  try {
    const auth = await requireAuth(request);
    if (auth.error) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { formId } = await params;
    const formData = await request.formData();
    let answers = null;
    try { answers = JSON.parse(formData.get('answers') || 'null'); } catch { answers = null; }
    if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
      return NextResponse.json({ success: false, error: 'No answers were sent.' }, { status: 400 });
    }
    const result = await saveStandaloneResponse(prisma, {
      formId,
      institutionId: userInstitutionId(auth.user),
      user: auth.user,
      formAnswers: answers,
      formData,
      submitting: formData.get('submit') === '1',
      saveFile: saveFormAttachment,
    });
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    console.error('Error saving form answers:', error);
    return NextResponse.json({ success: false, error: 'Failed to save your answers' }, { status: 500 });
  }
}
