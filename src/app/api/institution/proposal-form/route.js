import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireInstitutionPortalAccess } from '@/lib/institution-scope';
import { normalizeEthicsGateMode } from '@/lib/ethics-gate';
import { MAX_OPTIONS, MAX_QUESTIONS, QUESTION_TYPES, QUESTION_TYPE_LABELS, normalizeQuestions, normalizeRoutes, questionSetErrors } from '@/lib/proposal-questions';

const meta = { types: QUESTION_TYPES, typeLabels: QUESTION_TYPE_LABELS, maxQuestions: MAX_QUESTIONS, maxOptions: MAX_OPTIONS };

/** GET /api/institution/proposal-form - this institution's own questions on project proposals (#228). */
export async function GET() {
  try {
    const access = await requireInstitutionPortalAccess();
    if (access.error) return access.error;
    const row = await prisma.proposalFormConfig.findUnique({ where: { institutionId: access.institution.id } });
    return NextResponse.json({
      success: true,
      institution: { id: access.institution.id, name: access.institution.name || null },
      questions: normalizeQuestions(row?.questions),
      routes: normalizeRoutes(row?.routes),
      ethicsGate: normalizeEthicsGateMode(row?.ethicsGate),
      updatedAt: row?.updatedAt || null,
      ...meta,
    });
  } catch (error) {
    console.error('Error loading proposal questions:', error);
    return NextResponse.json({ success: false, error: 'Failed to load the proposal questions' }, { status: 500 });
  }
}

/**
 * PUT /api/institution/proposal-form - save the questions and the ways to submit ({ questions, routes }). Research office
 * or Institution Admin. Applies to drafts and new proposals; submitted proposals keep the
 * questions they were asked.
 */
export async function PUT(request) {
  try {
    const access = await requireInstitutionPortalAccess();
    if (access.error) return access.error;
    const body = await request.json().catch(() => ({}));
    if (Array.isArray(body.questions) && body.questions.length > MAX_QUESTIONS) {
      return NextResponse.json({ success: false, error: `Add at most ${MAX_QUESTIONS} questions.` }, { status: 400 });
    }
    const questions = normalizeQuestions(body.questions);
    const errors = questionSetErrors(questions);
    if (errors.length) return NextResponse.json({ success: false, error: errors.join(' ') }, { status: 400 });
    if (body.routes && body.routes.form === false && body.routes.upload === false) {
      return NextResponse.json({ success: false, error: 'Keep at least one way to submit a proposal.' }, { status: 400 });
    }
    const existing = await prisma.proposalFormConfig.findUnique({ where: { institutionId: access.institution.id } });
    const routes = normalizeRoutes(body.routes || existing?.routes);
    const ethicsGate = normalizeEthicsGateMode(body.ethicsGate ?? existing?.ethicsGate);
    const row = await prisma.proposalFormConfig.upsert({
      where: { institutionId: access.institution.id },
      create: { institutionId: access.institution.id, questions, routes, ethicsGate, updatedById: access.user.id },
      update: { questions, routes, ethicsGate, updatedById: access.user.id },
    });
    return NextResponse.json({ success: true, questions, routes, ethicsGate, updatedAt: row.updatedAt, message: 'Proposal questions saved.', ...meta });
  } catch (error) {
    console.error('Error saving proposal questions:', error);
    return NextResponse.json({ success: false, error: 'Failed to save the proposal questions' }, { status: 500 });
  }
}
