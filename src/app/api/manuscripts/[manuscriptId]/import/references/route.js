import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-server';
import { addPublicationToUserLibrary, userLibraryWhere } from '@/lib/publication-library';
import { resolveReferences, STATUS } from '@/lib/reference-lookup';
import { shareReferenceFolder } from '@/lib/manuscript-reference-folder';
import {
  EDITOR_STYLE,
  buildReferenceList,
  findReferenceList,
  linkCitations,
  normalizeDoi,
  normalizeText,
} from '@/lib/reference-import';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * References of a manuscript started from a Word document (#271).
 *
 * GET  → the references found at import, completed by DOI / title lookup and marked
 *        when already in the caller's library; plus the caller's library folders.
 * POST → import the chosen references into the library (and a folder), add them to the
 *        manuscript's citations, link the citations in the text and replace the typed
 *        reference list with a generated one. Once per manuscript.
 *
 * Only the manuscript's creator, while it is a draft.
 */
async function load(request, params) {
  const auth = await requireAuth(request);
  if (auth.error) return { error: auth.error };
  const { manuscriptId } = await params;
  const manuscript = await prisma.manuscript.findUnique({
    where: { id: manuscriptId },
    select: { id: true, title: true, content: true, status: true, createdBy: true, importSource: true },
  });
  if (!manuscript) return { error: NextResponse.json({ error: 'Manuscript not found' }, { status: 404 }) };
  if (manuscript.createdBy !== auth.user.id) {
    return { error: NextResponse.json({ error: 'Only the manuscript\'s creator can import its references.' }, { status: 403 }) };
  }
  return { user: auth.user, manuscript };
}

const titleYearKey = (title, year) => `${normalizeText(title).slice(0, 120)}|${year || ''}`;

/** The caller's library, indexed by DOI and title + year. */
async function libraryIndex(userId) {
  const pubs = await prisma.publication.findMany({
    where: userLibraryWhere(userId),
    select: { id: true, title: true, doi: true, year: true },
  });
  const byDoi = new Map();
  const byTitle = new Map();
  pubs.forEach((p) => {
    const doi = normalizeDoi(p.doi);
    if (doi) byDoi.set(doi, p.id);
    byTitle.set(titleYearKey(p.title, p.year), p.id);
  });
  return (ref) => byDoi.get(normalizeDoi(ref.doi)) || byTitle.get(titleYearKey(ref.title, ref.year)) || null;
}

const publicView = (r, inLibrary) => ({
  key: r.key,
  number: r.number,
  text: r.text || '',
  status: r.status,
  manager: r.manager || null,
  inLibrary: inLibrary || null,
  title: r.title || '',
  authors: r.authors || [],
  year: r.year || null,
  journal: r.journal || null,
  volume: r.volume || null,
  issue: r.issue || null,
  pages: r.pages || null,
  doi: r.doi || null,
  url: r.url || null,
  type: r.type || 'article',
});

export async function GET(request, { params }) {
  const ctx = await load(request, params);
  if (ctx.error) return ctx.error;
  const { user, manuscript } = ctx;
  const source = manuscript.importSource || {};
  const found = source.references;
  const folders = await prisma.libraryFolder.findMany({ where: { userId: user.id }, select: { id: true, name: true, parentId: true }, orderBy: { name: 'asc' } });
  const base = { folders, defaultFolderName: manuscript.title, imported: source.referencesImport || null };
  if (!found?.references?.length) return NextResponse.json({ success: true, source: null, style: null, references: [], ...base });

  let refs = found.references;
  if (!found.resolvedAt) {
    refs = await resolveReferences(refs);
    await prisma.manuscript.update({
      where: { id: manuscript.id },
      data: { importSource: { ...source, references: { ...found, references: refs, resolvedAt: new Date().toISOString() } } },
    });
  }
  const inLibrary = await libraryIndex(user.id);
  return NextResponse.json({
    success: true,
    source: found.source,
    style: found.style,
    editorStyle: EDITOR_STYLE[found.style] || 'APA',
    linkedFromManager: found.clusters?.length || 0,
    references: refs.map((r) => publicView(r, inLibrary(r))),
    ...base,
  });
}

const clean = (v, max = 1000) => (v === null || v === undefined ? null : String(v).trim().slice(0, max) || null);

export async function POST(request, { params }) {
  const ctx = await load(request, params);
  if (ctx.error) return ctx.error;
  const { user, manuscript } = ctx;
  const source = manuscript.importSource || {};
  const found = source.references;
  if (!found?.references?.length) return NextResponse.json({ error: 'No references were found in this document.' }, { status: 400 });
  if (source.referencesImport) return NextResponse.json({ error: 'The references of this document were already imported.' }, { status: 409 });

  const body = await request.json().catch(() => ({}));
  const chosen = new Map((Array.isArray(body.items) ? body.items : []).map((i) => [i.key, i]));
  const stored = found.references.filter((r) => chosen.has(r.key));
  if (!stored.length) return NextResponse.json({ error: 'Choose at least one reference to import.' }, { status: 400 });

  // The folder: a new one (default "<manuscript title>"), an existing one of the caller's, or none.
  const folderChoice = body.folder || { mode: 'new' };
  let folder = null;
  if (folderChoice.mode === 'existing') {
    folder = await prisma.libraryFolder.findFirst({ where: { id: String(folderChoice.id || ''), userId: user.id }, select: { id: true, name: true } });
    if (!folder) return NextResponse.json({ error: 'That library folder was not found.' }, { status: 400 });
  } else if (folderChoice.mode !== 'none') {
    const name = clean(folderChoice.name, 200) || manuscript.title || 'Imported references';
    folder = await prisma.libraryFolder.create({ data: { userId: user.id, name }, select: { id: true, name: true } });
  }

  const inLibrary = await libraryIndex(user.id);
  const pubs = new Map(); // reference key → publication
  let created = 0;
  let reused = 0;
  for (const ref of stored) {
    // The researcher may have corrected a reference in the review step.
    const edit = chosen.get(ref.key) || {};
    const authors = Array.isArray(edit.authors) ? edit.authors : ref.authors || [];
    const data = {
      title: clean(edit.title ?? ref.title, 1000) || clean(ref.text, 300) || 'Untitled reference',
      authors: authors.map((a) => clean(a, 200)).filter(Boolean).slice(0, 100),
      year: Number(edit.year ?? ref.year) || null,
      journal: clean(edit.journal ?? ref.journal, 500),
      volume: clean(edit.volume ?? ref.volume, 50),
      pages: clean(edit.pages ?? ref.pages, 50),
      doi: normalizeDoi(edit.doi ?? ref.doi),
      url: clean(ref.url, 1000),
      type: ref.type || 'article',
    };
    let publication = null;
    const existingId = inLibrary(data);
    if (existingId) {
      publication = await prisma.publication.findUnique({ where: { id: existingId } });
      reused += 1;
    } else {
      const global = data.doi ? await prisma.publication.findFirst({ where: { doi: data.doi } }) : null;
      publication = global || await prisma.publication.create({
        data: {
          ...data,
          abstract: '',
          keywords: [],
          status: 'PUBLISHED',
          source: ref.manager ? `Word import (${ref.manager})` : 'Word import',
        },
      });
      if (global) reused += 1; else created += 1;
      await addPublicationToUserLibrary(user.id, publication.id);
    }
    if (folder) {
      await prisma.libraryFolderPublication.upsert({
        where: { folderId_publicationId: { folderId: folder.id, publicationId: publication.id } },
        create: { folderId: folder.id, publicationId: publication.id },
        update: {},
      });
    }
    await prisma.manuscriptCitation.upsert({
      where: { manuscriptId_publicationId: { manuscriptId: manuscript.id, publicationId: publication.id } },
      create: { manuscriptId: manuscript.id, publicationId: publication.id, citationCount: 1 },
      update: {},
    });
    pubs.set(ref.key, { ...publication, issue: clean(edit.issue ?? ref.issue, 50) });
  }

  // Link the citations in the text, then replace the typed list.
  const content = manuscript.content || '';
  const list = findReferenceList(content);
  const bodyHtml = list ? content.slice(0, list.start) : content;
  const afterList = list ? content.slice(list.end) : '';
  const linked = linkCitations(bodyHtml, { style: found.style, pubs, refs: found.references, clusters: found.clusters || [] });
  const ordered = found.references.map((r) => pubs.get(r.key)).filter(Boolean);
  const notImported = found.references.filter((r) => !pubs.has(r.key) && r.text);
  const keptAsText = notImported.length
    ? `<p><em>Not imported:</em></p>${notImported.map((r) => `<p>${r.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`).join('')}`
    : '';
  const newContent = `${linked.html}${buildReferenceList(ordered, found.style)}${keptAsText}${afterList}`;

  const summary = {
    at: new Date().toISOString(),
    imported: ordered.length,
    created,
    reused,
    linked: linked.linked,
    unlinked: linked.unlinked,
    needsReview: stored.filter((r) => r.status === STATUS.REVIEW).length,
    folderId: folder?.id || null,
    folderName: folder?.name || null,
    style: found.style,
    source: found.source,
    // The typed list as it was, for reference (#271)
    originalReferences: list ? list.entries.map((e) => e.text) : [],
  };
  await prisma.manuscript.update({
    where: { id: manuscript.id },
    data: {
      content: newContent,
      lastSaved: new Date(),
      citationStyle: EDITOR_STYLE[found.style] || 'APA',
      importSource: { ...source, citationStyle: EDITOR_STYLE[found.style] || 'APA', referencesImport: summary },
    },
  });

  // Anyone already on the manuscript gets the folder too (#272)
  if (folder) {
    const members = await prisma.manuscriptCollaborator.findMany({ where: { manuscriptId: manuscript.id }, select: { userId: true } });
    await shareReferenceFolder(prisma, manuscript.id, members.map((m) => m.userId)).catch((error) => console.error('Reference folder not shared:', error));
  }

  return NextResponse.json({ success: true, ...summary });
}
