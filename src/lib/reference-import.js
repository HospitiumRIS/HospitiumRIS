/**
 * References from an imported Word document (#271).
 *
 * Two sources, best first:
 *  1. Reference-manager fields inside the .docx (Zotero, Mendeley, EndNote). Each
 *     citation in the text carries the full reference, so the metadata is exact and
 *     we know where every citation sits.
 *  2. The typed reference list after a "References" heading, split into entries and
 *     parsed as well as plain text allows. These are looked up by DOI or title later
 *     (reference-lookup.js); what cannot be matched is imported as typed and flagged.
 *
 * Then the citations in the text are linked to the imported references (the editor's
 * citation mark: <span data-citation-id data-citation-data>), and the typed list is
 * replaced by a generated one.
 *
 * Pure: no database, no network. Node and browser safe.
 */
import {
  formatCitationAPA,
  formatCitationVancouver,
} from '../utils/citationFormatters.js';

// ---------------------------------------------------------------------------
// Small helpers

export const decodeXml = (s = '') => String(s)
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
  .replace(/&amp;/g, '&');

const decodeHtml = (s = '') => decodeXml(String(s).replace(/&nbsp;/g, ' '));
export const stripTags = (html = '') => decodeHtml(String(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
const escapeHtml = (s = '') => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (s = '') => escapeHtml(s).replace(/"/g, '&quot;');

/** Lower-case, accents and punctuation removed: for comparing titles and names. */
export function normalizeText(s = '') {
  return String(s)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/<[^>]*>/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeDoi(value) {
  if (!value) return null;
  const doi = String(value).trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .replace(/[.,;)\]]+$/, '')
    .toLowerCase();
  return /^10\.\d{4,9}\/\S+$/.test(doi) ? doi : null;
}

/** Same reference? DOI when both have one, else title + year. */
export function referenceKey(ref = {}) {
  const doi = normalizeDoi(ref.doi);
  if (doi) return `doi:${doi}`;
  const title = normalizeText(ref.title).slice(0, 120);
  if (title) return `t:${title}|${ref.year || ''}`;
  return `x:${normalizeText(ref.text).slice(0, 120)}`;
}

/** Token overlap of two titles, 0–1 (Dice coefficient). */
export function titleSimilarity(a = '', b = '') {
  const ta = normalizeText(a).split(' ').filter(Boolean);
  const tb = normalizeText(b).split(' ').filter(Boolean);
  if (!ta.length || !tb.length) return 0;
  const counts = new Map();
  ta.forEach((t) => counts.set(t, (counts.get(t) || 0) + 1));
  let shared = 0;
  tb.forEach((t) => {
    const n = counts.get(t) || 0;
    if (n > 0) { shared += 1; counts.set(t, n - 1); }
  });
  return (2 * shared) / (ta.length + tb.length);
}

/** "Smith, John" → "John Smith"; "Smith J" (Vancouver) → "J Smith"; already "John Smith" is kept. */
export function displayName(name = '') {
  const s = String(name).replace(/\s+/g, ' ').trim().replace(/[.,]+$/, '');
  if (!s) return '';
  if (s.includes(',')) {
    const [family, ...given] = s.split(',');
    const g = given.join(' ').trim();
    return g ? `${g} ${family.trim()}` : family.trim();
  }
  // Vancouver: "Smith JA" → "JA Smith"
  const m = s.match(/^(.+?)\s+([A-Z]{1,3})$/);
  if (m) return `${m[2]} ${m[1]}`;
  return s;
}

/** Family name of a display name ("John Smith" → "Smith"). */
export const familyName = (name = '') => {
  const parts = String(name).trim().split(/\s+/);
  return parts[parts.length - 1] || '';
};

// ---------------------------------------------------------------------------
// 1. Reference-manager fields

const CSL_TYPES = {
  'article-journal': 'article', article: 'article', 'article-magazine': 'article', 'article-newspaper': 'article',
  book: 'book', chapter: 'book_chapter', 'paper-conference': 'conference', thesis: 'thesis', report: 'report', webpage: 'webpage',
};

/** One CSL-JSON item (Zotero, Mendeley) → a reference. */
export function cslToReference(csl = {}) {
  const authors = (csl.author || csl.editor || [])
    .map((a) => (a.literal ? a.literal : [a.given, a['non-dropping-particle'], a.family].filter(Boolean).join(' ')))
    .filter(Boolean);
  const issued = csl.issued || {};
  const year = issued['date-parts']?.[0]?.[0] || (issued.raw ? Number(String(issued.raw).match(/\d{4}/)?.[0]) : null) || null;
  return {
    title: String(csl.title || '').trim(),
    authors,
    year: year ? Number(year) : null,
    journal: csl['container-title'] || csl['collection-title'] || null,
    volume: csl.volume ? String(csl.volume) : null,
    issue: csl.issue ? String(csl.issue) : null,
    pages: csl.page ? String(csl.page).replace(/-/g, '–') : null,
    doi: normalizeDoi(csl.DOI),
    url: csl.URL || null,
    type: CSL_TYPES[csl.type] || 'article',
    abstract: csl.abstract || null,
  };
}

const enValue = (xml, tag) => {
  const m = String(xml).match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`));
  return m ? stripTags(m[1]) : '';
};

/** One EndNote <record> → a reference. */
export function endnoteRecordToReference(record = '') {
  const authorsBlock = String(record).match(/<authors>([\s\S]*?)<\/authors>/)?.[1] || '';
  const authors = [...authorsBlock.matchAll(/<author>([\s\S]*?)<\/author>/g)].map((m) => displayName(stripTags(m[1]))).filter(Boolean);
  const year = Number(enValue(record, 'year').match(/\d{4}/)?.[0]) || null;
  const refType = (String(record).match(/<ref-type name="([^"]+)"/)?.[1] || '').toLowerCase();
  const type = refType.includes('chapter') ? 'book_chapter' : refType.includes('book') ? 'book' : refType.includes('conference') ? 'conference' : 'article';
  return {
    title: enValue(record, 'title'),
    authors,
    year,
    journal: enValue(record, 'secondary-title') || enValue(record, 'full-title') || null,
    volume: enValue(record, 'volume') || null,
    issue: enValue(record, 'number') || null,
    pages: enValue(record, 'pages').replace(/-/g, '–') || null,
    doi: normalizeDoi(enValue(record, 'electronic-resource-num')),
    url: enValue(record, 'url') || null,
    type,
    abstract: enValue(record, 'abstract') || null,
  };
}

const FIELD_TOKEN = /<w:fldChar\b([^>]*?)(?:\/>|>([\s\S]*?)<\/w:fldChar>)|<w:instrText\b[^>]*>([\s\S]*?)<\/w:instrText>|<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:fldSimple\b([^>]*)>|<\/w:fldSimple>|<w:fldSimple\b([^>]*)\/>/g;

/**
 * Every field in document.xml, in reading order: { instr, result, data }.
 * Handles complex fields (begin / instrText / separate / result / end, nested) and
 * simple fields (<w:fldSimple w:instr>).
 */
export function readFields(documentXml = '') {
  const fields = [];
  const stack = [];
  FIELD_TOKEN.lastIndex = 0;
  let m;
  while ((m = FIELD_TOKEN.exec(documentXml))) {
    const [token, charAttrs, charInner, instr, text, simpleAttrs, simpleSelfAttrs] = m;
    if (charAttrs !== undefined) {
      const kind = charAttrs.match(/w:fldCharType="(\w+)"/)?.[1];
      if (kind === 'begin') {
        const data = charInner?.match(/<w:fldData\b[^>]*>([\s\S]*?)<\/w:fldData>/)?.[1] || '';
        stack.push({ instr: '', result: '', data: data.replace(/\s+/g, ''), phase: 'instr' });
      } else if (kind === 'separate' && stack.length) {
        stack[stack.length - 1].phase = 'result';
      } else if (kind === 'end' && stack.length) {
        const f = stack.pop();
        fields.push({ instr: f.instr.trim(), result: f.result.replace(/\s+/g, ' ').trim(), data: f.data });
      }
    } else if (instr !== undefined) {
      if (stack.length && stack[stack.length - 1].phase === 'instr') stack[stack.length - 1].instr += decodeXml(instr);
    } else if (text !== undefined) {
      const t = decodeXml(text);
      stack.forEach((f) => { if (f.phase === 'result') f.result += t; });
    } else if (simpleAttrs !== undefined) {
      stack.push({ instr: decodeXml(simpleAttrs.match(/w:instr="([^"]*)"/)?.[1] || ''), result: '', data: '', phase: 'result', simple: true });
    } else if (simpleSelfAttrs !== undefined) {
      fields.push({ instr: decodeXml(simpleSelfAttrs.match(/w:instr="([^"]*)"/)?.[1] || '').trim(), result: '', data: '' });
    } else if (token === '</w:fldSimple>') {
      // Close the innermost simple field.
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i].simple) {
          const [f] = stack.splice(i, 1);
          fields.push({ instr: f.instr.trim(), result: f.result.replace(/\s+/g, ' ').trim(), data: '' });
          break;
        }
      }
    }
  }
  return fields;
}

const jsonAfter = (instr, marker) => {
  const at = instr.indexOf(marker);
  if (at < 0) return null;
  const start = instr.indexOf('{', at);
  const end = instr.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(instr.slice(start, end + 1)); } catch { return null; }
};

const decodeBase64 = (s) => {
  try {
    return typeof Buffer !== 'undefined' ? Buffer.from(s, 'base64').toString('utf8') : decodeURIComponent(escape(atob(s)));
  } catch { return ''; }
};

/**
 * Citations inserted with a reference manager, in reading order:
 * [{ manager, text, items: [reference] }]. Bibliography fields are ignored.
 */
export function readManagerCitations(documentXml = '') {
  const clusters = [];
  for (const f of readFields(documentXml)) {
    const instr = f.instr;
    if (/ADDIN ZOTERO_ITEM CSL_CITATION/.test(instr) || /ADDIN CSL_CITATION/.test(instr)) {
      const json = jsonAfter(instr, 'CSL_CITATION');
      if (!json?.citationItems?.length) continue;
      const manager = /ZOTERO/.test(instr) ? 'zotero' : 'mendeley';
      const fallback = json.properties?.plainCitation || json.properties?.formattedCitation
        || json.mendeley?.plainTextFormattedCitation || json.mendeley?.formattedCitation || '';
      // Items without their data (e.g. an unrefreshed field) are of no use: skip them.
      const items = json.citationItems
        .filter((ci) => ci.itemData?.title)
        .map((ci) => ({ ...cslToReference(ci.itemData), managerId: String(ci.uris?.[0] || ci.uri?.[0] || ci.id || '') }));
      if (!items.length) continue;
      clusters.push({ manager, text: f.result || stripTags(fallback), items });
    } else if (/ADDIN EN\.CITE(?!\.DATA)/.test(instr)) {
      let xml = instr.includes('<EndNote>') ? instr : '';
      if (!xml && f.data) {
        const decoded = decodeBase64(f.data);
        if (decoded.includes('<EndNote>')) xml = decoded;
      }
      const cites = [...xml.matchAll(/<Cite\b[^>]*>([\s\S]*?)<\/Cite>/g)].map((c) => c[1]);
      const items = cites
        .map((c) => {
          const record = c.match(/<record>([\s\S]*?)<\/record>/)?.[1];
          if (!record) return null;
          return { ...endnoteRecordToReference(record), managerId: `endnote:${enValue(record, 'rec-number') || enValue(c, 'RecNum')}` };
        })
        .filter((item) => item && item.title);
      if (!items.length) continue;
      const display = stripTags(xml.match(/<DisplayText>([\s\S]*?)<\/DisplayText>/)?.[1] || '');
      clusters.push({ manager: 'endnote', text: f.result || display, items });
    }
  }
  return clusters;
}

// ---------------------------------------------------------------------------
// 2. The typed reference list

export const REFERENCES_HEADING = /^(\d+\.?\s*)?(references?|bibliography|literature cited|works cited|reference list|references cited)\s*:?\.?$/i;

/**
 * Where the reference list is in the converted HTML:
 * { start, end, headingEnd, entries: [{ html, text, number }] } or null.
 * The heading is a real heading or a short paragraph that only says "References"
 * (common when Word's heading styles are not used). The list runs to the next heading.
 */
export function findReferenceList(html = '') {
  const s = String(html);
  const blockRe = /<(h[1-6]|p)\b[^>]*>([\s\S]*?)<\/\1>/g;
  let heading = null;
  let m;
  while ((m = blockRe.exec(s))) {
    const text = stripTags(m[2]);
    if (text.length <= 40 && REFERENCES_HEADING.test(text)) heading = { start: m.index, end: m.index + m[0].length, tag: m[1] };
  }
  if (!heading) return null;
  // The list ends at the next heading (or a short bold paragraph that looks like one, e.g. "Appendix").
  const rest = s.slice(heading.end);
  const next = rest.search(/<h[1-6]\b|<p>\s*<strong>\s*(appendix|appendices|supplementary|tables?|figures?|figure legends|acknowledg)/i);
  const end = next < 0 ? s.length : heading.end + next;
  const block = s.slice(heading.end, end);

  let entries = [];
  const listItems = [...block.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)];
  if (listItems.length) {
    entries = listItems.map((li, i) => ({ html: li[1], text: stripTags(li[1]), number: i + 1 }));
  } else {
    entries = [...block.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)]
      .map((p) => ({ html: p[1], text: stripTags(p[1]) }))
      .filter((e) => e.text.length > 15);
    entries.forEach((e, i) => {
      const label = e.text.match(/^\s*(?:\[(\d{1,4})\]|(\d{1,4})[.)])\s*/);
      e.number = label ? Number(label[1] || label[2]) : i + 1;
    });
  }
  return { start: heading.start, headingEnd: heading.end, end, entries };
}

const splitAuthorsApa = (s) => {
  // "Smith, J. A., Jones, B., & Lee, C." → each "Family, Initials."
  const out = [];
  const re = /([^,&]+?),\s*((?:[A-Z][a-z]?\.?\s*-?\s*){1,4})(?=,|&|$|\s+and\b)/g;
  let m;
  const cleaned = s.replace(/\s*&\s*/g, ', ').replace(/\s+and\s+/g, ', ').replace(/,\s*et al\.?/i, '');
  while ((m = re.exec(cleaned))) {
    const family = m[1].replace(/^[\s,]+/, '').trim();
    const initials = m[2].replace(/\s+/g, ' ').trim();
    if (family) out.push(`${initials} ${family}`.trim());
  }
  return out;
};

const splitAuthorsVancouver = (s) => s
  .replace(/,?\s*et al\.?$/i, '')
  .split(/,\s*|\s+and\s+|\s*&\s*/)
  .map((a) => a.trim())
  .filter((a) => a && a.length < 60)
  .map(displayName);

/** Parse one typed reference as well as plain text allows. */
export function parseReferenceText(raw = '') {
  let text = String(raw).replace(/\s+/g, ' ').trim();
  text = text.replace(/^\s*(?:\[(\d{1,4})\]|(\d{1,4})[.)])\s*/, '');
  const doiMatch = text.match(/\b(10\.\d{4,9}\/[^\s"<>]+)/i);
  const doi = doiMatch ? normalizeDoi(doiMatch[1]) : null;
  const url = (text.match(/https?:\/\/\S+/g) || []).map((u) => u.replace(/[.,;)\]]+$/, '')).find((u) => !/doi\.org/i.test(u)) || null;
  const withoutLinks = text.replace(/(https?:\/\/\S+|\bdoi:\s*\S+|\b10\.\d{4,9}\/\S+)/gi, '').trim();

  const ref = { title: '', authors: [], year: null, journal: null, volume: null, issue: null, pages: null, doi, url, type: 'article' };

  // APA and Harvard: Authors (2020). Title. Journal, 12(3), 45–67.
  const apa = withoutLinks.match(/^(.*?)\s*\((\d{4})[a-z]?(?:,[^)]*)?\)\.?\s*(.*)$/);
  if (apa && apa[1].length < 400) {
    ref.authors = splitAuthorsApa(apa[1]);
    if (!ref.authors.length) ref.authors = splitAuthorsVancouver(apa[1]);
    ref.year = Number(apa[2]);
    const rest = apa[3];
    const titleEnd = rest.search(/[.?!](\s|$)/);
    ref.title = (titleEnd > 0 ? rest.slice(0, titleEnd + (rest[titleEnd] === '.' ? 0 : 1)) : rest).trim();
    const after = titleEnd > 0 ? rest.slice(titleEnd + 1).trim() : '';
    const jm = after.match(/^([^,.\d][^,]*?),\s*(\d+)\s*(?:\(([^)]+)\))?\s*,?\s*([\d\w–-]+)?/);
    if (jm) { ref.journal = jm[1].trim(); ref.volume = jm[2]; ref.issue = jm[3] || null; ref.pages = jm[4] ? jm[4].replace(/-/g, '–') : null; }
    else if (after) ref.journal = after.split(/[.,]/)[0].trim() || null;
    return ref;
  }

  // Vancouver and similar: Authors. Title. Journal. 2020;12(3):45–67.
  const parts = withoutLinks.split(/\.\s+(?=[A-Z0-9“"'(\[])/);
  if (parts.length >= 2) {
    ref.authors = splitAuthorsVancouver(parts[0]);
    ref.title = parts[1].replace(/[.]$/, '').trim();
    const tail = parts.slice(2).join('. ');
    const vm = tail.match(/^(.*?)[.]?\s*(\d{4})[^;:\d]*(?:;\s*(\d+)\s*(?:\(([^)]+)\))?\s*(?::\s*([\w–-]+))?)?/);
    if (vm) {
      ref.journal = vm[1].replace(/[.\s]+$/, '').trim() || null;
      ref.year = Number(vm[2]);
      ref.volume = vm[3] || null;
      ref.issue = vm[4] || null;
      ref.pages = vm[5] ? vm[5].replace(/-/g, '–') : null;
    }
  } else {
    ref.title = withoutLinks;
  }
  if (!ref.year) {
    const y = withoutLinks.match(/\b(19|20)\d{2}\b/);
    ref.year = y ? Number(y[0]) : null;
  }
  return ref;
}

// ---------------------------------------------------------------------------
// Citation style in the text

const NUMERIC_BRACKET = /\[(\d{1,4}(?:\s*[,–-]\s*\d{1,4})*)\]/g;
const AUTHOR_YEAR = /\(([^()]{0,200}?\b(?:19|20)\d{2}[a-z]?[^()]{0,40}?)\)/g;
const SUP_NUMBERS = /<sup>\s*(\d{1,4}(?:\s*[,–-]\s*\d{1,4})*)\s*<\/sup>/g;

/** "numeric" ([1], superscript 1) or "author-year" ((Smith, 2020)). */
export function detectCitationStyle(html = '') {
  const text = stripTags(html);
  const numeric = (text.match(NUMERIC_BRACKET) || []).length + (String(html).match(SUP_NUMBERS) || []).length;
  const authorYear = (text.match(AUTHOR_YEAR) || []).filter((c) => /[A-Z][A-Za-z'’-]+/.test(c)).length;
  return numeric > authorYear ? 'numeric' : 'author-year';
}

/** Editor style names for a detected style. */
export const EDITOR_STYLE = { numeric: 'Vancouver', 'author-year': 'APA' };

// ---------------------------------------------------------------------------
// Everything found, before any lookup

/**
 * @param documentXml word/document.xml (for reference-manager fields)
 * @param html        the converted manuscript HTML (for the typed list and style)
 * @returns {
 *   source: 'zotero'|'mendeley'|'endnote'|'typed'|null,
 *   style: 'numeric'|'author-year',
 *   references: [{ key, number, text, origin: 'manager'|'typed', manager, ...parsed }],
 *   clusters: [{ text, keys }]   // manager citations in reading order
 * }
 */
export function extractReferences({ documentXml = '', html = '' } = {}) {
  const list = findReferenceList(html);
  const style = detectCitationStyle(list ? String(html).slice(0, list.start) : html);
  const clusters = readManagerCitations(documentXml);

  if (clusters.length) {
    const byKey = new Map();
    const out = [];
    const keyed = clusters.map((c) => ({
      text: c.text,
      keys: c.items.map((item) => {
        const key = referenceKey(item);
        if (!byKey.has(key)) {
          const ref = { key, number: out.length + 1, text: '', origin: 'manager', manager: c.manager, ...item };
          byKey.set(key, ref);
          out.push(ref);
        }
        return key;
      }),
    }));
    const manager = clusters[0].manager;
    return { source: manager, style, references: out, clusters: keyed, typedCount: list?.entries.length || 0 };
  }

  if (!list || !list.entries.length) return { source: null, style, references: [], clusters: [], typedCount: 0 };
  const seen = new Set();
  const references = list.entries.map((e, i) => {
    const parsed = parseReferenceText(e.text);
    let key = referenceKey({ ...parsed, text: e.text });
    if (seen.has(key)) key = `${key}#${i}`;
    seen.add(key);
    return { key, number: e.number || i + 1, text: e.text, origin: 'typed', manager: null, ...parsed };
  });
  return { source: 'typed', style, references, clusters: [], typedCount: list.entries.length };
}

// ---------------------------------------------------------------------------
// Linking citations in the text and rebuilding the list

/** The citation object the editor keeps on each citation mark. */
export function citationData(pub = {}) {
  const t = String(pub.type || '').toLowerCase();
  const type = t.includes('chapter') ? 'book_chapter' : t.includes('book') ? 'book' : t.includes('conference') ? 'conference' : 'journal';
  return {
    id: pub.id,
    type,
    title: pub.title || '',
    authors: pub.authors || [],
    journal: pub.journal || null,
    year: pub.year || null,
    volume: pub.volume || null,
    issue: pub.issue || null,
    pages: pub.pages || null,
    doi: pub.doi || null,
    url: pub.url || null,
  };
}

const citationSpan = (text, pub) => `<span data-citation-id="${escapeAttr(pub.id)}" data-citation-data="${escapeAttr(JSON.stringify(citationData(pub)))}">${text}</span>`;

const expandNumbers = (s) => {
  const out = [];
  s.split(/\s*,\s*/).forEach((part) => {
    const r = part.match(/^(\d+)\s*[–-]\s*(\d+)$/);
    if (r) {
      const a = Number(r[1]);
      const b = Number(r[2]);
      if (b >= a && b - a < 50) for (let n = a; n <= b; n += 1) out.push(n);
    } else if (/^\d+$/.test(part)) out.push(Number(part));
  });
  return out;
};

/**
 * Link numbers inside "1, 3–5": each number that is a known reference becomes a
 * citation; separators stay plain text. Numbers inside a range ("4" in "3–5") have
 * no text of their own and are only counted as cited.
 */
function linkNumberList(inner, byNumber, cited) {
  let linked = 0;
  const html = inner.replace(/\d{1,4}/g, (n) => {
    const pub = byNumber.get(Number(n));
    if (!pub) return n;
    linked += 1;
    cited.add(pub.id);
    return citationSpan(n, pub);
  });
  expandNumbers(inner).forEach((n) => { const pub = byNumber.get(n); if (pub) cited.add(pub.id); });
  return { html, linked };
}

const AUTHOR_YEAR_PIECE = /^\s*(?:(?:e\.g\.|see|cf\.)\s*,?\s*)?([A-ZÀ-ɏ][\wÀ-ɏ'’-]+)(?:\s+(?:et al\.?|and colleagues)|\s*(?:&|and)\s*[A-ZÀ-ɏ][\wÀ-ɏ'’-]+)?\s*,?\s*((?:19|20)\d{2})([a-z])?/;

/** Find the reference cited as "Smith et al., 2020b": unique family name + year (+ letter). */
export function matchAuthorYear(piece, refs) {
  const m = String(piece).match(AUTHOR_YEAR_PIECE);
  if (!m) return null;
  const family = normalizeText(m[1]);
  const year = Number(m[2]);
  const hits = refs.filter((r) => Number(r.year) === year && r.authors?.length && normalizeText(familyName(r.authors[0])) === family);
  if (hits.length === 1) return hits[0];
  if (hits.length > 1 && m[3]) return hits[m[3].charCodeAt(0) - 97] || null;
  return null;
}

/**
 * Apply a function to every text run of the HTML outside tags, knowing whether the
 * run is inside <sup> and skipping existing citation spans and links.
 */
function mapTextRuns(html, fn) {
  let depthSup = 0;
  let skip = 0;
  return String(html).replace(/(<[^>]+>)|([^<]+)/g, (all, tag, text) => {
    if (tag) {
      if (/^<sup\b/i.test(tag)) depthSup += 1;
      else if (/^<\/sup>/i.test(tag)) depthSup = Math.max(0, depthSup - 1);
      if (/^<(a|span data-citation-id)\b/i.test(tag)) skip += 1;
      else if (skip && /^<\/(a|span)>/i.test(tag)) skip -= 1;
      return tag;
    }
    return skip ? text : fn(text, depthSup > 0);
  });
}

/**
 * Link the citations in the body text.
 * @param html     the body (everything before the reference list)
 * @param style    'numeric' | 'author-year'
 * @param pubs     Map key → imported publication { id, title, authors, year, ... }
 * @param refs     extracted references (with key and number)
 * @param clusters manager citations [{ text, keys }] in reading order
 * @returns { html, linked, unlinked, cited: Set<publicationId> }
 */
export function linkCitations(html, { style, pubs, refs = [], clusters = [] }) {
  const cited = new Set();
  let linked = 0;
  let unlinked = 0;

  if (clusters.length) {
    // Reference-manager citations: locate each citation's text in reading order
    // across the whole text, then link the ones that sit inside a single text run.
    const runs = [];
    let skip = 0;
    String(html).replace(/(<[^>]+>)|([^<]+)/g, (all, tag, text) => {
      if (tag) {
        if (/^<(a|span data-citation-id)\b/i.test(tag)) skip += 1;
        else if (skip && /^<\/(a|span)>/i.test(tag)) skip -= 1;
        runs.push({ tag });
      } else runs.push({ text: decodeHtml(text), skip: skip > 0 });
      return all;
    });
    let offset = 0;
    runs.forEach((r) => { if (r.text !== undefined) { r.start = offset; offset += r.text.length; } });
    const full = runs.filter((r) => r.text !== undefined).map((r) => r.text).join('');
    let cursor = 0;
    const placed = [];
    clusters.forEach((c) => {
      const needle = decodeHtml(c.text).replace(/\s+/g, ' ').trim();
      const at = needle ? full.indexOf(needle, cursor) : -1;
      if (at < 0) { unlinked += 1; return; }
      placed.push({ at, needle, cluster: c });
      cursor = at + needle.length;
    });

    const renderCluster = (needle, c) => {
      const inCluster = c.keys.map((k) => pubs.get(k)).filter(Boolean);
      inCluster.forEach((p) => cited.add(p.id));
      if (!inCluster.length) { unlinked += 1; return escapeHtml(needle); }
      linked += 1;
      if (inCluster.length === 1) return citationSpan(escapeHtml(needle), inCluster[0]);
      const numbers = needle.match(/^([[(]?\s*)(\d{1,4}(?:\s*[,–-]\s*\d{1,4})*)(\s*[\])]?)$/);
      if (numbers) {
        const byNumber = new Map();
        expandNumbers(numbers[2]).forEach((n, idx) => { if (inCluster[idx]) byNumber.set(n, inCluster[idx]); });
        return escapeHtml(numbers[1]) + linkNumberList(numbers[2], byNumber, cited).html + escapeHtml(numbers[3]);
      }
      const open = /^[(\[]/.test(needle) ? needle[0] : '';
      const close = /[)\]]$/.test(needle) ? needle[needle.length - 1] : '';
      const pieces = needle.slice(open.length, needle.length - close.length).split(/\s*;\s*/);
      if (pieces.length === inCluster.length) {
        return escapeHtml(open) + pieces.map((s, idx) => citationSpan(escapeHtml(s), inCluster[idx])).join('; ') + escapeHtml(close);
      }
      return citationSpan(escapeHtml(needle), inCluster[0]);
    };

    let p = 0;
    const out = runs.map((r) => {
      if (r.tag) return r.tag;
      const end = r.start + r.text.length;
      let html2 = '';
      let local = 0;
      while (p < placed.length && placed[p].at < end) {
        const { at, needle, cluster } = placed[p];
        p += 1;
        if (r.skip || at < r.start || at + needle.length > end) { unlinked += 1; continue; }
        const from = at - r.start;
        html2 += escapeHtml(r.text.slice(local, from)) + renderCluster(needle, cluster);
        local = from + needle.length;
      }
      return html2 + escapeHtml(r.text.slice(local));
    }).join('');
    return { html: out, linked, unlinked, cited };
  }

  if (style === 'numeric') {
    const byNumber = new Map();
    refs.forEach((r) => { const p = pubs.get(r.key); if (p) byNumber.set(Number(r.number), p); });
    const out = mapTextRuns(html, (text, inSup) => {
      let t = text.replace(NUMERIC_BRACKET, (all, inner) => {
        const nums = expandNumbers(inner);
        if (!nums.length || nums.some((n) => n > 2000)) return all;
        if (!nums.every((n) => byNumber.has(n))) { unlinked += 1; return all; }
        const r = linkNumberList(inner, byNumber, cited);
        linked += r.linked ? 1 : 0;
        return `[${r.html}]`;
      });
      if (inSup && /^\s*\d{1,4}(\s*[,–-]\s*\d{1,4})*\s*$/.test(t)) {
        const nums = expandNumbers(t.trim());
        if (nums.length && nums.every((n) => byNumber.has(n))) {
          const r = linkNumberList(t, byNumber, cited);
          linked += 1;
          t = r.html;
        } else unlinked += 1;
      }
      return t;
    });
    return { html: out, linked, unlinked, cited };
  }

  // Author–year: "(Smith et al., 2020; Jones & Lee, 2019a)"
  const imported = refs.filter((r) => pubs.has(r.key));
  const out = mapTextRuns(html, (text) => text.replace(AUTHOR_YEAR, (all, inner) => {
    const pieces = decodeHtml(inner).split(/\s*;\s*/);
    let any = false;
    const linkedPieces = pieces.map((piece) => {
      const ref = matchAuthorYear(piece, imported);
      if (!ref) { if (AUTHOR_YEAR_PIECE.test(piece)) unlinked += 1; return escapeHtml(piece); }
      const pub = pubs.get(ref.key);
      cited.add(pub.id);
      any = true;
      return citationSpan(escapeHtml(piece), pub);
    });
    if (!any) return all;
    linked += 1;
    return `(${linkedPieces.join('; ')})`;
  }));
  return { html: out, linked, unlinked, cited };
}

/**
 * The reference list the editor would generate: "References" heading, numbered
 * entries. Numeric style keeps the citation order; author–year is alphabetical.
 */
export function buildReferenceList(pubs = [], style = 'author-year') {
  const ordered = style === 'numeric'
    ? pubs
    : [...pubs].sort((a, b) => familyName(a.authors?.[0] || '').localeCompare(familyName(b.authors?.[0] || '')));
  const format = style === 'numeric' ? (c) => formatCitationVancouver(c, 'bibliography') : (c) => formatCitationAPA(c, 'bibliography');
  const items = ordered.map((pub, i) => {
    const text = escapeHtml(format(citationData(pub)))
      .replace(/\*(.*?)\*/g, '<em>$1</em>')
      .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
    return `<p style="margin-left: 2.5em; text-indent: -2.5em;"><strong style="color: #8b6cbc;">${i + 1}.</strong> ${text}</p>`;
  });
  return `<h2>References</h2>${items.join('')}`;
}
