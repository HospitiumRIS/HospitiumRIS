import { NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import prisma from '@/lib/prisma';
import { requireForm } from '@/lib/forms/server';
import { readQuery, responseTable } from '@/lib/forms/responses-report-server';
import { exportSheets, safeCell, toCsv } from '@/lib/forms/responses';

const fileBase = (name) => String(name || 'form').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 60) || 'form';

/**
 * GET /api/institution/forms/[formId]/responses/export?format=csv|xlsx&groups=sheets|flatten&filters=&search=
 * The rows of the filtered table (#255), one per submission; columns are field labels
 * with their keys. Tables and repeating sections go to sheets of their own (Excel) or
 * are flattened into one cell (CSV always). Sensitive fields follow the same rule as
 * the table.
 */
export async function GET(request, { params }) {
  try {
    const { formId } = await params;
    const ctx = await requireForm(formId);
    if (ctx.error) return ctx.error;
    const sp = new URL(request.url).searchParams;
    const format = sp.get('format') === 'xlsx' ? 'xlsx' : 'csv';
    const groups = format === 'csv' || sp.get('groups') === 'flatten' ? 'flatten' : 'sheets';
    const { columns, rows } = await responseTable(prisma, { form: ctx.form, user: ctx.access.user, query: readQuery(sp) });
    const sheets = exportSheets(rows, columns, { groups, formName: ctx.form.name, typed: format === 'xlsx' });
    const stamp = new Date().toISOString().slice(0, 10);
    const name = `${fileBase(ctx.form.name)}_responses_${stamp}`;
    if (format === 'csv') {
      return new NextResponse(toCsv(sheets[0]), {
        headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}.csv"`, 'Cache-Control': 'no-store' },
      });
    }
    const book = XLSX.utils.book_new();
    for (const s of sheets) {
      const ws = XLSX.utils.aoa_to_sheet([s.header, ...s.rows.map((r) => r.map(safeCell))]);
      ws['!cols'] = s.header.map((h) => ({ wch: Math.min(Math.max(String(h).length + 2, 12), 50) }));
      XLSX.utils.book_append_sheet(book, ws, s.name);
    }
    const buf = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
    return new NextResponse(buf, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${name}.xlsx"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Error exporting form responses:', error);
    return NextResponse.json({ success: false, error: 'Failed to export the responses' }, { status: 500 });
  }
}
