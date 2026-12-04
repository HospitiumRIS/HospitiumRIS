import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireInstitutionPortalAccess } from '@/lib/institution-scope';
import { DEFAULT_POLICIES, DEFAULT_ROUTES, ROLE_OPTIONS, ROUTE_KEYS, ROUTE_LABELS, normalizeWorkflow } from '@/lib/ethics-versions';

const meta = { routeKeys: ROUTE_KEYS, routeLabels: ROUTE_LABELS, roles: ROLE_OPTIONS, defaults: { routes: DEFAULT_ROUTES, policies: DEFAULT_POLICIES } };

/** GET /api/institution/ethics/workflow - this institution's ethics review routes and version policies. */
export async function GET() {
  try {
    const access = await requireInstitutionPortalAccess();
    if (access.error) return access.error;
    const row = await prisma.ethicsWorkflowConfig.findUnique({ where: { institutionId: access.institution.id } });
    return NextResponse.json({ success: true, workflow: normalizeWorkflow(row || {}), customised: Boolean(row), updatedAt: row?.updatedAt || null, ...meta });
  } catch (error) {
    console.error('Error loading ethics workflow:', error);
    return NextResponse.json({ success: false, error: 'Failed to load the ethics workflow' }, { status: 500 });
  }
}

/**
 * PUT /api/institution/ethics/workflow - save routes and policies ({ routes, policies }).
 * Versions already in review keep the route they were submitted with.
 */
export async function PUT(request) {
  try {
    const access = await requireInstitutionPortalAccess();
    if (access.error) return access.error;
    const body = await request.json().catch(() => ({}));
    const workflow = normalizeWorkflow({ routes: body.routes, policies: body.policies });
    const row = await prisma.ethicsWorkflowConfig.upsert({
      where: { institutionId: access.institution.id },
      create: { institutionId: access.institution.id, routes: workflow.routes, policies: workflow.policies, updatedById: access.user.id },
      update: { routes: workflow.routes, policies: workflow.policies, updatedById: access.user.id },
    });
    return NextResponse.json({ success: true, workflow, customised: true, updatedAt: row.updatedAt, ...meta });
  } catch (error) {
    console.error('Error saving ethics workflow:', error);
    return NextResponse.json({ success: false, error: 'Failed to save the ethics workflow' }, { status: 500 });
  }
}
