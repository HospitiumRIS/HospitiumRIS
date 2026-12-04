/**
 * What a publication import did, for the completion screen on
 * /researcher/publications/import (#225). Pure: no database, no React.
 *
 * A summary is { source, added: [item], skipped: [item], failed: [item] } where an item is
 * { id?, title, meta, issues: [text], reason? }.
 */

const clean = (v) => (typeof v === 'string' ? v.trim() : v);

/** Authors as one line: "Otieno J, Wanjiku M, Kamau P" (first three, then "et al."). */
export function authorLine(authors) {
  const list = (Array.isArray(authors) ? authors : typeof authors === 'string' ? authors.split(/;|\band\b/) : [])
    .map((a) => (typeof a === 'string' ? a : a?.name || [a?.given, a?.family].filter(Boolean).join(' ')))
    .map(clean)
    .filter(Boolean);
  if (!list.length) return '';
  return list.length > 3 ? `${list.slice(0, 3).join(', ')} et al.` : list.join(', ');
}

const JOURNAL_TYPES = ['article', 'journal', 'journal-article', 'journal article', 'journalarticle'];
const needsJournal = (pub) => !pub?.type || JOURNAL_TYPES.includes(String(pub.type).toLowerCase());

/** Gaps worth fixing in the library: no journal (for articles), no year, no authors. */
export function publicationIssues(pub = {}) {
  const issues = [];
  if (needsJournal(pub) && !clean(pub.journal)) issues.push('journal name');
  if (!pub.year && !pub.publicationDate) issues.push('year');
  if (!authorLine(pub.authors)) issues.push('authors');
  return issues;
}

/** "Saved without a journal name. Add it from your library." */
export function issueText(issues = []) {
  if (!issues.length) return '';
  const words = issues.length === 1 ? issues[0] : `${issues.slice(0, -1).join(', ')} or ${issues[issues.length - 1]}`;
  return `Saved without ${issues.length === 1 && issues[0] !== 'authors' ? 'a ' : ''}${words}. Add ${issues.length === 1 && issues[0] !== 'authors' ? 'it' : 'them'} from your library.`;
}

/** Second line under a title: authors · journal · year. */
export function metaLine(pub = {}) {
  const year = pub.year || (pub.publicationDate ? new Date(pub.publicationDate).getFullYear() : null);
  return [authorLine(pub.authors), clean(pub.journal) || (needsJournal(pub) ? 'Journal not given' : null), year].filter(Boolean).join(' · ');
}

const item = (pub = {}, extra = {}) => ({
  id: pub.id || null,
  title: clean(pub.title) || 'Untitled publication',
  meta: metaLine(pub),
  issues: publicationIssues(pub),
  ...extra,
});

/**
 * Summary from POST /api/publications/import. Uses its added/skipped/failed lists; older
 * responses (publications + warnings only) still give the added items and the counts.
 * sent: the publications that were sent, to name skipped and failed ones by title.
 */
export function summaryFromResponse(data = {}, { source = null, sent = [] } = {}) {
  const byIndex = (i) => sent[i] || {};
  const added = Array.isArray(data.added)
    ? data.added.map((a) => item({ ...byIndex(a.index), ...a }))
    : (data.publications || []).map((p) => item(p));
  let skipped = Array.isArray(data.skipped) ? data.skipped.map((s) => item({ ...byIndex(s.index), ...s }, { reason: s.reason || 'IN_LIBRARY' })) : [];
  let failed = Array.isArray(data.failed) ? data.failed.map((f) => item({ ...byIndex(f.index), ...f }, { reason: f.reason || null })) : [];
  if (!Array.isArray(data.skipped) && !Array.isArray(data.failed)) {
    for (const w of data.warnings || data.errors || []) {
      const m = /^Publication (\d+): (.*)$/.exec(String(w));
      const pub = m ? byIndex(Number(m[1]) - 1) : {};
      const reason = m ? m[2] : String(w);
      if (/already/i.test(reason)) skipped.push(item(pub, { reason: 'IN_LIBRARY' }));
      else failed.push(item(pub, { reason }));
    }
  }
  return { source, added, skipped, failed };
}

/** Summary built by a tab that imported one publication at a time. */
export function summaryFromPublications({ added = [], skipped = [], failed = [] } = {}, { source = null } = {}) {
  return {
    source,
    added: added.map((p) => item(p)),
    skipped: skipped.map((p) => item(p, { reason: 'IN_LIBRARY' })),
    failed: failed.map((f) => item(f.publication || f, { reason: f.reason || null })),
  };
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function summaryCounts(summary = {}) {
  const added = summary.added || [];
  return {
    added: added.length,
    skipped: (summary.skipped || []).length,
    failed: (summary.failed || []).length,
    needsLook: added.filter((a) => a.issues?.length).length,
  };
}

/** "4 publications added to your library" (or what happened when nothing was added). */
export function summaryHeadline(summary = {}) {
  const c = summaryCounts(summary);
  if (c.added) return `${plural(c.added, 'publication')} added to your library`;
  if (c.skipped && !c.failed) return c.skipped === 1 ? 'Already in your library' : 'All already in your library';
  if (c.failed) return 'Nothing was added';
  return 'Nothing to add';
}

/** "4 added · 1 already in your library, skipped · 1 need a look" (only the parts that apply). */
export function summaryLine(summary = {}) {
  const c = summaryCounts(summary);
  return [
    c.added ? `${c.added} added` : null,
    c.skipped ? `${c.skipped} already in your library, skipped` : null,
    c.failed ? `${c.failed} could not be added` : null,
    c.needsLook ? `${c.needsLook} need${c.needsLook === 1 ? 's' : ''} a look` : null,
  ].filter(Boolean).join(' · ');
}

/** Short title for a skipped/failed line: the first 60 characters, then "…". */
export function shortTitle(title = '', max = 60) {
  const t = String(title).trim();
  return t.length > max ? `${t.slice(0, max).trimEnd()}…` : t;
}
