/**
 * Short, honest displays of a source for lists and cards (Citation Library, Manage
 * Sources, the citation hover card).
 */

/** "A, B, C, D, E, F et al. (+57)" — long consortium lists are cut. */
export function shortAuthors(authors = [], max = 6) {
  const list = (Array.isArray(authors) ? authors : [authors]).map((a) => String(a || '').trim()).filter(Boolean);
  if (!list.length) return 'Unknown authors';
  if (list.length <= max) return list.join(', ');
  return `${list.slice(0, max).join(', ')} et al. (+${list.length - max})`;
}

/** "PLOS Medicine · 12(6) · e1001847" from the source's own details; nothing invented. */
export function sourceDetails(c = {}) {
  const where = c.journal || c.conference || c.book || c.publisher || '';
  const volume = c.volume ? `${c.volume}${c.issue ? `(${c.issue})` : ''}` : '';
  const pages = c.pages ? String(c.pages).replace(/--?/g, '–') : '';
  return [where, volume, pages].filter(Boolean).join(' · ');
}

/** Tags without repeats of the source or type ("Word import", "word import", "article"). */
export function distinctTags(c = {}, limit = 2) {
  const seen = new Set([String(c.source || '').toLowerCase(), String(c.type || '').toLowerCase(), 'article', 'journal']);
  const out = [];
  for (const tag of c.tags || []) {
    const k = String(tag || '').toLowerCase().replace(/[-_]+/g, ' ').trim();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(tag);
    if (out.length >= limit) break;
  }
  return out;
}

export const doiLink = (c = {}) => {
  const doi = String(c.doi || '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '').trim();
  return doi ? `https://doi.org/${doi}` : (c.url || null);
};
