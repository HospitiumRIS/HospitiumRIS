import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireInstitutionPortalAccess } from '@/lib/institution-scope';
import { normalizeEthicsGateMode } from '@/lib/ethics-gate';
import { normalizeRoutes } from '@/lib/proposal-questions';
import { ensureLegacyQuestionsForm } from '@/lib/forms/proposal-server';
import { PROPOSAL_PURPOSES } from '@/lib/forms/proposal';

/**
 * The institution's forms on proposals (#254). The #228 questions are carried over to
 * a form ("Proposal questions") the first time this is asked.
 */
async function formsOnProposals(institutionId, userId) {
  const questionsFormId = await ensureLegacyQuestionsForm(prisma, institutionId, { userId }).catch((err) => {
    console.error('Could not carry the proposal questions over to a form:', err);
    return null;
  });
  const forms = await prisma.form.findMany({
    where: { institutionId, purpose: { in: PROPOSAL_PURPOSES }, status: { not: 'ARCHIVED' } },
    select: { id: true, name: true, status: true },
    orderBy: { createdAt: 'asc' },
  });
  return { questionsFormId, forms };
}

/** GET /api/institution/proposal-form - how this institution takes proposals (#229, #232) and its forms on them (#254). */
export async function GET() {
  try {
    const access = await requireInstitutionPortalAccess();
    if (access.error) return access.error;
    const forms = await formsOnProposals(access.institution.id, access.user.id);
    const row = await prisma.proposalFormConfig.findUnique({ where: { institutionId: access.institution.id } });
    return NextResponse.json({
      success: true,
      institution: { id: access.institution.id, name: access.institution.name || null },
      routes: normalizeRoutes(row?.routes),
      ethicsGate: normalizeEthicsGateMode(row?.ethicsGate),
      updatedAt: row?.updatedAt || null,
      ...forms,
    });
  } catch (error) {
    console.error('Error loading proposal settings:', error);
    return NextResponse.json({ success: false, error: 'Failed to load the proposal settings' }, { status: 500 });
  }
}

/**
 * PUT /api/institution/proposal-form - save the ways to submit and the ethics gate
 * ({ routes, ethicsGate }). Research office or Institution Admin. Questions are asked
 * with forms now (#254): Administration → Forms.
 */
export async function PUT(request) {
  try {
    const access = await requireInstitutionPortalAccess();
    if (access.error) return access.error;
    const body = await request.json().catch(() => ({}));
    if (body.routes && body.routes.form === false && body.routes.upload === false) {
      return NextResponse.json({ success: false, error: 'Keep at least one way to submit a proposal.' }, { status: 400 });
    }
    const existing = await prisma.proposalFormConfig.findUnique({ where: { institutionId: access.institution.id } });
    const routes = normalizeRoutes(body.routes || existing?.routes);
    const ethicsGate = normalizeEthicsGateMode(body.ethicsGate ?? existing?.ethicsGate);
    const row = await prisma.proposalFormConfig.upsert({
      where: { institutionId: access.institution.id },
      create: { institutionId: access.institution.id, questions: [], routes, ethicsGate, updatedById: access.user.id },
      update: { routes, ethicsGate, updatedById: access.user.id },
    });
    return NextResponse.json({ success: true, routes, ethicsGate, updatedAt: row.updatedAt, message: 'Proposal settings saved.' });
  } catch (error) {
    console.error('Error saving proposal settings:', error);
    return NextResponse.json({ success: false, error: 'Failed to save the proposal settings' }, { status: 500 });
  }
}
