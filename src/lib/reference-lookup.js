/**
 * Complete typed references from scholarly indexes (#271).
 *
 *  - a DOI in the text → Crossref (OpenAlex if Crossref has nothing)
 *  - no DOI → OpenAlex title search; accepted only on a confident match
 *    (title similarity ≥ 0.9 and the year within one of the typed year)
 *  - otherwise the reference stays as parsed and is flagged "Needs review"
 *
 * References from a reference manager are exact already and are not looked up.
 * fetch is injectable for tests. Every request has a timeout, and the whole run has a
 * time budget: whatever is not reached in time stays as typed.
 */
import { normalizeDoi, titleSimilarity } from './reference-import.js';

const UA = 'HospitiumRis/1.0 (https://hospitiumris.com)';
const REQUEST_MS = 8000;

export const STATUS = {
  MANAGER: 'manager',     // from Zotero / Mendeley / EndNote
  DOI: 'doi',             // matched by DOI
  TITLE: 'title',         // matched by title
  REVIEW: 'review',       // imported as typed; check it
};

const crossrefType = (t = '') => (t.includes('book-chapter') ? 'book_chapter' : t.includes('book') ? 'book' : t.includes('proceedings') ? 'conference' : 'article');

export function fromCrossref(work = {}) {
  const year = work.issued?.['date-parts']?.[0]?.[0] || work.published?.['date-parts']?.[0]?.[0] || null;
  return {
    title: (work.title || [])[0] || '',
    authors: (work.author || []).map((a) => [a.given, a.family].filter(Boolean).join(' ') || a.name).filter(Boolean),
    year: year ? Number(year) : null,
    journal: (work['container-title'] || [])[0] || null,
    volume: work.volume || null,
    issue: work.issue || null,
    pages: work.page ? String(work.page).replace(/-/g, '–') : null,
    doi: normalizeDoi(work.DOI),
    url: work.URL || null,
    type: crossrefType(work.type),
  };
}

export function fromOpenAlex(work = {}) {
  const b = work.biblio || {};
  return {
    title: work.display_name || work.title || '',
    authors: (work.authorships || []).map((a) => a.author?.display_name).filter(Boolean),
    year: work.publication_year || null,
    journal: work.primary_location?.source?.display_name || null,
    volume: b.volume || null,
    issue: b.issue || null,
    pages: b.first_page ? (b.last_page && b.last_page !== b.first_page ? `${b.first_page}–${b.last_page}` : b.first_page) : null,
    doi: normalizeDoi(work.doi),
    url: work.doi || work.primary_location?.landing_page_url || null,
    type: crossrefType(work.type || ''),
  };
}

async function getJson(fetchImpl, url) {
  const res = await fetchImpl(url, { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(REQUEST_MS) });
  if (!res.ok) return null;
  return res.json();
}

const mailto = () => (process.env.OPENALEX_MAILTO ? `&mailto=${encodeURIComponent(process.env.OPENALEX_MAILTO)}` : '');

export async function lookupDoi(doi, fetchImpl = fetch) {
  const d = normalizeDoi(doi);
  if (!d) return null;
  try {
    const cr = await getJson(fetchImpl, `https://api.crossref.org/works/${encodeURIComponent(d)}`);
    if (cr?.message?.title?.length) return fromCrossref(cr.message);
  } catch { /* fall through */ }
  try {
    const oa = await getJson(fetchImpl, `https://api.openalex.org/works/doi:${encodeURIComponent(d)}?select=display_name,authorships,publication_year,primary_location,biblio,doi,type${mailto()}`);
    if (oa?.display_name) return fromOpenAlex(oa);
  } catch { /* nothing */ }
  return null;
}

export async function lookupTitle(title, year, fetchImpl = fetch) {
  const t = String(title || '').trim();
  if (t.length < 12) return null;
  const filter = year ? `&filter=publication_year:${Number(year) - 1}-${Number(year) + 1}` : '';
  try {
    const oa = await getJson(fetchImpl, `https://api.openalex.org/works?search=${encodeURIComponent(t.slice(0, 250))}${filter}&per-page=5&select=display_name,authorships,publication_year,primary_location,biblio,doi,type${mailto()}`);
    const best = (oa?.results || [])
      .map((w) => ({ w, score: titleSimilarity(t, w.display_name) }))
      .sort((a, b) => b.score - a.score)[0];
    if (best && best.score >= 0.9) return fromOpenAlex(best.w);
  } catch { /* nothing */ }
  return null;
}

/** Keep the typed values where the index has none. */
const merge = (typed, found) => {
  const out = { ...typed };
  Object.entries(found).forEach(([k, v]) => { if (v !== null && v !== undefined && !(Array.isArray(v) && !v.length) && v !== '') out[k] = v; });
  return out;
};

/**
 * Resolve every reference: [{ ...ref, status }]. Order is kept.
 * @param refs from extractReferences
 */
export async function resolveReferences(refs = [], { fetchImpl = fetch, concurrency = 5, budgetMs = 40000 } = {}) {
  const started = Date.now();
  const out = refs.map((r) => ({ ...r, status: r.origin === 'manager' ? STATUS.MANAGER : (r.status || null) }));
  const queue = out.map((r, i) => i).filter((i) => !out[i].status || (out[i].status === STATUS.REVIEW && !out[i].checked));

  const work = async () => {
    while (queue.length) {
      const i = queue.shift();
      const ref = out[i];
      if (Date.now() - started > budgetMs) { ref.status = STATUS.REVIEW; continue; }
      let found = null;
      let status = STATUS.REVIEW;
      if (ref.doi) {
        found = await lookupDoi(ref.doi, fetchImpl);
        if (found) status = STATUS.DOI;
      }
      if (!found && ref.title) {
        found = await lookupTitle(ref.title, ref.year, fetchImpl);
        if (found) status = STATUS.TITLE;
      }
      out[i] = { ...(found ? merge(ref, found) : ref), status, checked: true };
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, work));
  return out;
}
