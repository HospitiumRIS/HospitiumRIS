import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { PURPOSES, FIELD_TYPES, MAX_FIELDS, MAX_OPTIONS, normalizeDefinition } from '@/lib/forms/definition';
import { formErrors } from '@/lib/forms/logic';
import { formSummary, requireForm, purposeOf } from '@/lib/forms/server';

/**
 * One custom form (#252).
 * GET    → the form and its draft definition
 * PATCH  → { name?, description?, purpose?, draft?, status? } — the draft is checked with
 *          the shared rules and refused with the list of problems; status: ARCHIVED, or
 *          back to DRAFT / PUBLISHED from ARCHIVED
 * DELETE → only a form that was never published (published forms are archived)
 */
export async function GET(request, { params }) {
  const { formId } = await params;
  const ctx = await requireForm(formId);
  if (ctx.error) return ctx.error;
  return NextResponse.json({
    success: true,
    form: { ...formSummary(ctx.form), draft: normalizeDefinition(ctx.form.draft) },
    meta: { purposes: PURPOSES, fieldTypes: FIELD_TYPES, maxFields: MAX_FIELDS, maxOptions: MAX_OPTIONS },
  });
}

export async function PATCH(request, { params }) {
  const { formId } = await params;
  const ctx = await requireForm(formId);
  if (ctx.error) return ctx.error;
  const { access, form } = ctx;
  const body = await request.json().catch(() => ({}));
  const data = { updatedById: access.user.id };

  if (body.name !== undefined) {
    const name = String(body.name).trim().slice(0, 200);
    if (!name) return NextResponse.json({ success: false, error: 'Give the form a name.' }, { status: 400 });
    data.name = name;
  }
  if (body.description !== undefined) data.description = String(body.description || '').slice(0, 2000) || null;
  if (body.purpose !== undefined) data.purpose = purposeOf(body.purpose);
  if (body.draft !== undefined) {
    const draft = normalizeDefinition(body.draft);
    // The definition and its rules (#253): the same checks as the builder
    const errors = formErrors(draft);
    if (errors.length) return NextResponse.json({ success: false, error: 'The form has problems to fix before it can be saved.', errors }, { status: 400 });
    data.draft = draft;
  }
  if (body.status !== undefined) {
    if (body.status === 'ARCHIVED') data.status = 'ARCHIVED';
    else if (form.status === 'ARCHIVED' && ['DRAFT', 'PUBLISHED'].includes(body.status)) {
      // Restoring: back to published only if a version was published
      data.status = form.versions.length && body.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT';
    } else if (body.status !== form.status) {
      return NextResponse.json({ success: false, error: 'Publishing comes with form versions; for now a form can be archived or restored.' }, { status: 400 });
    }
  }

  const updated = await prisma.form.update({ where: { id: form.id }, data, include: { versions: { select: { version: true, publishedAt: true }, orderBy: { version: 'desc' } } } });
  return NextResponse.json({ success: true, form: { ...formSummary(updated), draft: normalizeDefinition(updated.draft) } });
}

export async function DELETE(request, { params }) {
  const { formId } = await params;
  const ctx = await requireForm(formId);
  if (ctx.error) return ctx.error;
  if (ctx.form.versions.length) {
    return NextResponse.json({ success: false, error: 'This form has been published, so it is kept with its responses. Archive it instead.' }, { status: 409 });
  }
  await prisma.form.delete({ where: { id: ctx.form.id } });
  return NextResponse.json({ success: true });
}
