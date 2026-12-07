import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-server';
import { normName, sameName } from '@/lib/author-import';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * Authors of a manuscript started from a Word document (#272).
 *
 * GET  → the authors found on the title page, each matched to a Hospitium user (by ORCID
 *        iD, email, or name + institution), an ORCID record, or ORCID candidates found
 *        by name; the uploader's own row is marked. Emails of matched users are not sent
 *        to the browser: invitations name them by account.
 * POST → save the confirmed author list (order, affiliations, corresponding author) with
 *        the manuscript (workflowMeta.authors), for the title page and submissions.
 *        Invitations are sent separately, through POST /api/manuscripts/invitations.
 *
 * Only the manuscript's creator.
 */
async function load(request, params) {
  const auth = await requireAuth(request);
  if (auth.error) return { error: auth.error };
  const { manuscriptId } = await params;
  const manuscript = await prisma.manuscript.findUnique({
    where: { id: manuscriptId },
    select: { id: true, createdBy: true, importSource: true, workflowMeta: true },
  });
  if (!manuscript) return { error: NextResponse.json({ error: 'Manuscript not found' }, { status: 404 }) };
  if (manuscript.createdBy !== auth.user.id) {
    return { error: NextResponse.json({ error: 'Only the manuscript\'s creator can invite its authors.' }, { status: 403 }) };
  }
  return { user: auth.user, manuscript };
}

const USER_SELECT = { id: true, email: true, givenName: true, familyName: true, orcidId: true, orcidGivenNames: true, orcidFamilyName: true, primaryInstitution: true };
const userView = (u, via) => ({
  type: 'user',
  via,
  userId: u.id,
  name: `${u.givenName || u.orcidGivenNames || ''} ${u.familyName || u.orcidFamilyName || ''}`.trim(),
  institution: u.primaryInstitution || null,
  orcid: u.orcidId || null,
});

/** ORCID public search by name (and affiliation when known): up to 3 candidates. */
async function orcidCandidates(author) {
  const given = String(author.given || '').replace(/[^\p{L}\s.-]/gu, '').trim();
  const family = String(author.family || '').replace(/[^\p{L}\s.-]/gu, '').trim();
  if (!family || !given || given.replace(/[\s.]/g, '').length < 2) return [];
  const q = `given-names:(${given.split(/\s+/)[0]}) AND family-name:(${family})`;
  try {
    const res = await fetch(`https://pub.orcid.org/v3.0/expanded-search/?q=${encodeURIComponent(q)}&rows=5`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const affiliations = normName((author.affiliations || []).join(' '));
    return (data['expanded-result'] || [])
      .map((r) => ({
        orcid: r['orcid-id'],
        name: `${r['given-names'] || ''} ${r['family-names'] || ''}`.trim(),
        institution: (r['institution-name'] || [])[0] || null,
        // Same institution as on the title page first
        score: (r['institution-name'] || []).some((i) => i && affiliations.includes(normName(i))) ? 1 : 0,
      }))
      .filter((c) => c.orcid && sameName(author, { givenName: c.name.split(' ')[0], familyName: c.name.split(' ').slice(1).join(' ') || family }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(({ score, ...c }) => c);
  } catch {
    return [];
  }
}

async function matchAuthor(author, me) {
  const email = String(author.email || '').toLowerCase();
  const isMe = (author.orcid && author.orcid === me.orcidId)
    || (email && email === String(me.email || '').toLowerCase())
    || sameName(author, me);
  if (isMe) return { match: { type: 'self', userId: me.id, name: `${me.givenName} ${me.familyName}`.trim() } };

  if (author.orcid) {
    const u = await prisma.user.findFirst({ where: { orcidId: author.orcid }, select: USER_SELECT });
    if (u) return { match: userView(u, 'orcid') };
  }
  if (email) {
    const u = await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: USER_SELECT });
    if (u) return { match: userView(u, 'email') };
  }
  if (author.family) {
    const same = (await prisma.user.findMany({
      where: { OR: [{ familyName: { equals: author.family, mode: 'insensitive' } }, { orcidFamilyName: { equals: author.family, mode: 'insensitive' } }] },
      select: USER_SELECT,
      take: 25,
    })).filter((u) => sameName(author, u));
    const affiliations = normName((author.affiliations || []).join(' '));
    const sameInstitution = same.filter((u) => u.primaryInstitution && (affiliations.includes(normName(u.primaryInstitution)) || normName(u.primaryInstitution) === normName(me.primaryInstitution)));
    // A unique name, or a unique name within the institution: matched. Several: offer them.
    if (sameInstitution.length === 1) return { match: userView(sameInstitution[0], 'name') };
    if (same.length === 1 && !affiliations) return { match: userView(same[0], 'name') };
    if (same.length) return { match: null, users: same.slice(0, 5).map((u) => userView(u, 'name')) };
  }
  if (author.orcid) return { match: { type: 'orcid', orcid: author.orcid, name: author.name } };
  return { match: null };
}

export async function GET(request, { params }) {
  const ctx = await load(request, params);
  if (ctx.error) return ctx.error;
  const { user, manuscript } = ctx;
  const found = manuscript.importSource?.authors || [];
  if (!found.length) return NextResponse.json({ success: true, authors: [] });

  const me = await prisma.user.findUnique({ where: { id: user.id }, select: USER_SELECT });
  const [invitations, collaborators] = await Promise.all([
    prisma.manuscriptInvitation.findMany({ where: { manuscriptId: manuscript.id, status: 'PENDING' }, select: { invitedUserId: true, email: true, orcidId: true } }),
    prisma.manuscriptCollaborator.findMany({ where: { manuscriptId: manuscript.id }, select: { userId: true } }),
  ]);

  const started = Date.now();
  let selfTaken = false;
  const authors = [];
  for (const a of found) {
    const result = await matchAuthor(a, me);
    if (result.match?.type === 'self') {
      if (selfTaken) result.match = null; else selfTaken = true;
    }
    let candidates = [];
    if (!result.match && !result.users && Date.now() - started < 30000) candidates = await orcidCandidates(a);
    const m = result.match;
    const already = m?.userId
      ? collaborators.some((c) => c.userId === m.userId) || invitations.some((i) => i.invitedUserId === m.userId)
      : invitations.some((i) => (a.email && i.email === String(a.email).toLowerCase()) || (a.orcid && i.orcidId === a.orcid));
    authors.push({ ...a, match: m || null, userCandidates: result.users || [], orcidCandidates: candidates, alreadyInvited: Boolean(already) });
  }
  return NextResponse.json({ success: true, authors });
}

const clean = (v, max = 300) => (v === null || v === undefined ? null : String(v).trim().slice(0, max) || null);

export async function POST(request, { params }) {
  const ctx = await load(request, params);
  if (ctx.error) return ctx.error;
  const { manuscript } = ctx;
  const body = await request.json().catch(() => ({}));
  const list = (Array.isArray(body.authors) ? body.authors : []).slice(0, 100).map((a, i) => ({
    order: i + 1,
    name: clean(a.name, 200),
    given: clean(a.given, 120),
    family: clean(a.family, 120),
    affiliations: (Array.isArray(a.affiliations) ? a.affiliations : []).map((x) => clean(x, 300)).filter(Boolean).slice(0, 10),
    email: clean(a.email, 200),
    orcid: /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(String(a.orcid || '')) ? a.orcid : null,
    corresponding: Boolean(a.corresponding),
    userId: clean(a.userId, 50),
    isOwner: Boolean(a.isSelf),
  })).filter((a) => a.name);
  if (!list.length) return NextResponse.json({ error: 'Add at least one author.' }, { status: 400 });

  await prisma.manuscript.update({
    where: { id: manuscript.id },
    data: {
      workflowMeta: { ...(manuscript.workflowMeta || {}), authors: list },
      importSource: { ...(manuscript.importSource || {}), authorsSavedAt: new Date().toISOString() },
    },
  });
  return NextResponse.json({ success: true, authors: list });
}
