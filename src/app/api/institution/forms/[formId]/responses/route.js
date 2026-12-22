import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireForm } from '@/lib/forms/server';
import { readQuery, recordHref, responseTable } from '@/lib/forms/responses-report-server';
import { cellText, filterableFields } from '@/lib/forms/responses';

/**
 * GET /api/institution/forms/[formId]/responses?filters=&search= - the submitted
 * answers to a form (#255), filtered, for the research office. Fields marked sensitive
 * are left out unless the user's account type has view_sensitive_form_data.
 */
export async function GET(request, { params }) {
  try {
    const { formId } = await params;
    const ctx = await requireForm(formId);
    if (ctx.error) return ctx.error;
    const query = readQuery(new URL(request.url).searchParams);
    const { columns, includeSensitive, total, rows } = await responseTable(prisma, { form: ctx.form, user: ctx.access.user, query });
    return NextResponse.json({
      success: true,
      form: { id: ctx.form.id, name: ctx.form.name, purpose: ctx.form.purpose, status: ctx.form.status },
      total,
      includeSensitive,
      hiddenSensitive: columns.hiddenSensitive,
      columns: {
        fields: columns.fields.map(({ key, label, type }) => ({ key, label, type })),
        groups: columns.groups.map(({ key, label, kind }) => ({ key, label, kind })),
      },
      filterable: filterableFields(columns),
      versions: [...new Set((ctx.form.versions || []).map((v) => v.version))],
      rows: rows.map((r) => ({
        id: r.id,
        subjectType: r.subjectType,
        submittedAt: r.submittedAt,
        version: r.version,
        who: r.who,
        record: r.record ? { ...r.record, href: recordHref(r) } : null,
        cells: Object.fromEntries(columns.fields.map((c) => [c.key, cellText(r, c)])),
      })),
    });
  } catch (error) {
    console.error('Error loading form responses:', error);
    return NextResponse.json({ success: false, error: 'Failed to load the responses' }, { status: 500 });
  }
}
