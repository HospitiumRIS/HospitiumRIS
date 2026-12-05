import { NextResponse } from 'next/server';
import { projectBudgetContext } from '@/lib/project-budget-server';
import { actOnChangeRequest } from '@/lib/project-plan-server';

/**
 * PATCH /api/projects/[id]/budget/requests/[requestId] { action: approve | reject | withdraw, note? }
 * The research office approves (the lines change) or rejects; the researcher may withdraw (#230).
 */
export async function PATCH(request, { params }) {
  try {
    const { id, requestId } = await params;
    const ctx = await projectBudgetContext(request, id);
    if (ctx.error) return ctx.error;
    const result = await actOnChangeRequest(ctx, requestId, await request.json().catch(() => ({})));
    if (result.error) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Deciding a budget change failed:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
