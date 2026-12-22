import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { normalizeDefinition } from '@/lib/forms/definition';
import { formErrors } from '@/lib/forms/logic';
import { formSummary, requireForm } from '@/lib/forms/server';
import { diffDefinitions, normalizePlacement, placementErrors, sameDefinition } from '@/lib/forms/versions';

/**
 * POST /api/institution/forms/[formId]/publish { note? } (#254)
 *
 * Freezes the saved draft as the next version and makes it the live one, with who
 * published it, when, and what changed since the version before. Answers already given
 * keep the version they were given on. Refused when the draft has problems, when nothing
 * changed since the live version, or when the form is archived.
 */
export async function POST(request, { params }) {
  const { formId } = await params;
  const ctx = await requireForm(formId);
  if (ctx.error) return ctx.error;
  const { access, form } = ctx;
  const body = await request.json().catch(() => ({}));

  if (form.status === 'ARCHIVED') {
    return NextResponse.json({ success: false, error: 'Restore the form before publishing it.' }, { status: 409 });
  }
  const draft = normalizeDefinition(form.draft);
  const errors = formErrors(draft);
  if (errors.length) return NextResponse.json({ success: false, error: 'Fix the problems in the form before publishing.', errors }, { status: 400 });
  const placementProblems = placementErrors(form.purpose, normalizePlacement(form.purpose, form.placement));
  if (placementProblems.length) return NextResponse.json({ success: false, error: placementProblems.join(' ') }, { status: 400 });
  if (form.live && sameDefinition(draft, form.live.definition)) {
    return NextResponse.json({ success: false, error: `Nothing has changed since version ${form.live.version}.` }, { status: 409 });
  }

  const version = (form.live?.version || 0) + 1;
  const changes = diffDefinitions(form.live?.definition || null, draft);
  const created = await prisma.$transaction(async (tx) => {
    const v = await tx.formVersion.create({
      data: {
        formId: form.id,
        version,
        definition: draft,
        publishedById: access.user.id,
        changes,
        note: String(body.note || '').trim().slice(0, 1000) || null,
      },
    });
    await tx.form.update({ where: { id: form.id }, data: { status: 'PUBLISHED', draft, updatedById: access.user.id } });
    return v;
  });

  const updated = await prisma.form.findUnique({ where: { id: form.id }, include: { versions: { select: { version: true, publishedAt: true }, orderBy: { version: 'desc' } } } });
  updated.live = created;
  return NextResponse.json({
    success: true,
    message: `Version ${version} published.`,
    version: { version, publishedAt: created.publishedAt, changes, note: created.note },
    form: { ...formSummary(updated), draft, live: { version, publishedAt: created.publishedAt, definition: draft } },
  });
}
