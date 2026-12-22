import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireForm } from '@/lib/forms/server';

/** GET /api/institution/forms/[formId]/versions: published versions with their changelogs (#254). */
export async function GET(request, { params }) {
  const { formId } = await params;
  const ctx = await requireForm(formId);
  if (ctx.error) return ctx.error;
  const versions = await prisma.formVersion.findMany({
    where: { formId: ctx.form.id },
    select: { id: true, version: true, publishedAt: true, publishedById: true, changes: true, note: true },
    orderBy: { version: 'desc' },
  });
  const ids = [...new Set(versions.map((v) => v.publishedById).filter(Boolean))];
  const people = ids.length
    ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, givenName: true, familyName: true } })
    : [];
  const name = new Map(people.map((p) => [p.id, `${p.givenName || ''} ${p.familyName || ''}`.trim()]));
  return NextResponse.json({
    success: true,
    versions: versions.map((v) => ({ ...v, publishedBy: name.get(v.publishedById) || null })),
  });
}
