import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireInstitutionPortalAccess } from '@/lib/institution-scope';
import { PURPOSES, emptyDefinition, newKey, normalizeDefinition } from '@/lib/forms/definition';
import { formSummary, purposeOf } from '@/lib/forms/server';
import { submittedCounts } from '@/lib/forms/standalone-server';

/**
 * Custom forms library (#252).
 * GET  → this institution's forms (?status=DRAFT|PUBLISHED|ARCHIVED)
 * POST → create { name, purpose, description } or copy { duplicateOf }
 * Research office only (Research Admin, Institution Admin), scoped to the institution.
 */
export async function GET(request) {
  const access = await requireInstitutionPortalAccess();
  if (access.error) return access.error;
  const status = new URL(request.url).searchParams.get('status');
  const forms = await prisma.form.findMany({
    where: { institutionId: access.institution.id, ...(['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(status) ? { status } : {}) },
    include: { versions: { select: { version: true, publishedAt: true, definition: true }, orderBy: { version: 'desc' }, take: 1 } },
    orderBy: { updatedAt: 'desc' },
  });
  const counts = await submittedCounts(prisma, forms.map((f) => f.id)).catch(() => new Map());
  return NextResponse.json({ success: true, forms: forms.map((f) => formSummary({ ...f, live: f.versions[0] || null, responseCount: counts.get(f.id) || 0 })), purposes: PURPOSES });
}

/** A copy with fresh field keys: answers to the original never mix with the copy's. */
function rekey(def) {
  const copy = normalizeDefinition(JSON.parse(JSON.stringify(def)));
  copy.sections.forEach((s) => {
    s.id = newKey('s');
    s.fields.forEach((f) => {
      f.key = newKey();
      (f.fields || []).forEach((sub) => { sub.key = newKey(); });
    });
  });
  return copy;
}

export async function POST(request) {
  const access = await requireInstitutionPortalAccess();
  if (access.error) return access.error;
  const body = await request.json().catch(() => ({}));

  let source = null;
  if (body.duplicateOf) {
    source = await prisma.form.findUnique({ where: { id: String(body.duplicateOf) } });
    if (!source || source.institutionId !== access.institution.id) {
      return NextResponse.json({ success: false, error: 'Form not found' }, { status: 404 });
    }
  }
  const name = String(body.name ?? (source ? `${source.name} (copy)` : '')).trim().slice(0, 200);
  if (!name) return NextResponse.json({ success: false, error: 'Give the form a name.' }, { status: 400 });

  const form = await prisma.form.create({
    data: {
      institutionId: access.institution.id,
      name,
      description: String(body.description ?? source?.description ?? '').slice(0, 2000) || null,
      purpose: purposeOf(body.purpose ?? source?.purpose),
      draft: source ? rekey(source.draft) : emptyDefinition(),
      placement: source?.placement || {},
      createdById: access.user.id,
      updatedById: access.user.id,
    },
    include: { versions: true },
  });
  return NextResponse.json({ success: true, form: formSummary(form) }, { status: 201 });
}
