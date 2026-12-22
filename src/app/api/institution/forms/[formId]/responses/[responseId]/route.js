import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireForm } from '@/lib/forms/server';
import { canSeeSensitive, formResponseRows, recordHref } from '@/lib/forms/responses-report-server';
import { withoutSensitive } from '@/lib/forms/responses';

/** GET /api/institution/forms/[formId]/responses/[responseId] - one submitted response in full (#255). */
export async function GET(request, { params }) {
  try {
    const { formId, responseId } = await params;
    const ctx = await requireForm(formId);
    if (ctx.error) return ctx.error;
    const { rows } = await formResponseRows(prisma, ctx.form.id);
    const row = rows.find((r) => r.id === responseId);
    if (!row) return NextResponse.json({ success: false, error: 'Response not found' }, { status: 404 });
    const includeSensitive = await canSeeSensitive(prisma, ctx.access.user);
    const { definition, answers, hidden } = includeSensitive ? { definition: row.definition, answers: row.answers, hidden: 0 } : withoutSensitive(row.definition, row.answers);
    return NextResponse.json({
      success: true,
      response: {
        id: row.id, formId: ctx.form.id, name: ctx.form.name, subjectType: row.subjectType, submittedAt: row.submittedAt, version: row.version,
        who: row.who, record: row.record ? { ...row.record, href: recordHref(row) } : null, definition, answers, hiddenSensitive: hidden,
      },
    });
  } catch (error) {
    console.error('Error loading a form response:', error);
    return NextResponse.json({ success: false, error: 'Failed to load the response' }, { status: 500 });
  }
}
