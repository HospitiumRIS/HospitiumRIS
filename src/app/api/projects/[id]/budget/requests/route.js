import { NextResponse } from 'next/server';
import { projectBudgetContext } from '@/lib/project-budget-server';
import { createChangeRequest } from '@/lib/project-plan-server';

/**
 * POST /api/projects/[id]/budget/requests { reason, changes: [{ op, lineId?, category?, description?, amount? }] }
 * A researcher on the project proposes budget line changes; the research office decides (#230).
 */
export async function POST(request, { params }) {
  try {
    const { id } = await params;
    const ctx = await projectBudgetContext(request, id);
    if (ctx.error) return ctx.error;
    const result = await createChangeRequest(ctx, await request.json().catch(() => ({})));
    if (result.error) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true, request: result.request }, { status: 201 });
  } catch (error) {
    console.error('Proposing a budget change failed:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
