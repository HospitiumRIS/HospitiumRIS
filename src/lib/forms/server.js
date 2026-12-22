/**
 * Custom forms (#252): server helpers. Every form belongs to one institution; only that
 * institution's research office (Research Admin, Institution Admin) can see or edit it.
 */
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireInstitutionPortalAccess } from '@/lib/institution-scope';
import { PURPOSES } from './definition';
import { describePlacement, normalizePlacement, sameDefinition } from './versions';

/** The caller's institution access, and the form if it belongs to that institution. */
export async function requireForm(formId) {
  const access = await requireInstitutionPortalAccess();
  if (access.error) return { error: access.error };
  const form = await prisma.form.findUnique({
    where: { id: String(formId || '') },
    include: { versions: { select: { version: true, publishedAt: true }, orderBy: { version: 'desc' } } },
  });
  // Another institution's form is "not found", not "forbidden": nothing about it leaks.
  if (!form || form.institutionId !== access.institution.id) {
    return { error: NextResponse.json({ success: false, error: 'Form not found' }, { status: 404 }) };
  }
  // The live (latest published) version, to compare the draft with (#254)
  form.live = form.versions.length
    ? await prisma.formVersion.findUnique({ where: { formId_version: { formId: form.id, version: form.versions[0].version } } })
    : null;
  return { access, form };
}

export const purposeOf = (v) => (Object.prototype.hasOwnProperty.call(PURPOSES, v) ? v : 'STANDALONE');

/** What the library and the builder show. */
export function formSummary(form) {
  const versions = form.versions || [];
  const sections = form.draft?.sections || [];
  return {
    id: form.id,
    name: form.name,
    description: form.description || '',
    purpose: form.purpose,
    purposeLabel: PURPOSES[form.purpose] || PURPOSES.STANDALONE,
    status: form.status,
    version: versions[0]?.version || 0,
    publishedAt: versions[0]?.publishedAt || null,
    sectionCount: sections.length,
    fieldCount: sections.reduce((n, s) => n + (s.fields?.length || 0), 0),
    // Submitted answers, wherever the form is used (#254); set by the list route
    responseCount: form.responseCount || 0,
    placement: normalizePlacement(form.purpose, form.placement),
    placementText: describePlacement(form.purpose, normalizePlacement(form.purpose, form.placement)),
    // Edited since the last publish (#254)
    unpublishedChanges: Boolean(form.live) && !sameDefinition(form.draft, form.live.definition),
    updatedAt: form.updatedAt,
    createdAt: form.createdAt,
  };
}
