/**
 * Authors from an imported Word document's title page (#272).
 *
 * Best effort, always confirmed by the researcher before anyone is invited:
 *  - the title page is the blocks before the first section heading (Abstract,
 *    Introduction, Background…) or the first heading of any kind
 *  - the author line: names separated by commas, "and", "&" or ";", each followed by
 *    superscript markers (<sup>1,2</sup>, ¹², *, †) that tie it to numbered
 *    affiliations and mark the corresponding author; degrees are dropped
 *  - affiliations: the lines that start with a marker, or that read like one
 *  - emails and ORCID iDs anywhere on the title page, tied to the nearest name
 *
 * Pure: no database, no network.
 */

const decode = (s = '') => String(s)
  .replace(/&nbsp;/g, ' ')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&amp;/g, '&');

const SUPER_DIGITS = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9' };
const SECTION_START = /^(\d+\.?\s*)?(abstract|summary|introduction|background|keywords?|key words|main text|plain language summary|highlights)\b/i;
const DEGREES = /\b(Ph\.?\s?D|M\.?\s?D|MBChB|MBBS|MBBCh|MMed|MPH|MSc|M\.?Sc|BSc|B\.?Sc|BPharm|MPharm|MA|BA|RN|RM|BScN|MScN|DrPH|DPhil|FRCP|FRCPCH|FRCS|FCP|FCPaed|MRCP|MRCPCH|Prof\.?|Dr\.?)\b\.?/g;
const INSTITUTION_WORDS = /\b(universit|department|dept\.?|faculty|school|college|hospital|institut|centre|center|ministry|programme|program|unit|laborator|clinic|foundation|trust|council|agency|organi[sz]ation|county|research|division|kemri|who\b)/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const ORCID = /(?:https?:\/\/orcid\.org\/)?(\d{4}-\d{4}-\d{4}-\d{3}[\dX])/g;
const CORRESPONDING_LINE = /correspond|\bcontact author\b|\baddress for correspondence\b/i;

/** Lower-case, accents removed: for comparing names. */
export const normName = (s = '') => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();

/** Turn superscripts into ⟨…⟩ markers and the rest into plain text. */
export function markersToText(html = '') {
  let s = String(html)
    .replace(/<sup>([\s\S]*?)<\/sup>/gi, (_, inner) => `⟨${decode(inner.replace(/<[^>]*>/g, '')).trim()}⟩`)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, ' ');
  s = decode(s);
  // Unicode superscript digits (¹²) and a trailing *, †, ‡, # or ✉ after a name are markers too.
  // Each superscript digit is its own affiliation ("¹²" = 1 and 2): papers rarely have ten.
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹](?:[,⁎]?[⁰¹²³⁴⁵⁶⁷⁸⁹])*/g, (m) => `⟨${[...m].map((c) => SUPER_DIGITS[c]).filter(Boolean).join(',')}⟩`);
  s = s.replace(/([A-Za-zÀ-ɏ.)])\s?([*†‡#✉]+)/g, '$1⟨$2⟩');
  return s.replace(/⟩[ \t]*⟨/g, ',').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
}

/** "Justinah Kavata Maluni" → { given: 'Justinah Kavata', family: 'Maluni' }; "Maluni JK" → given 'JK'. */
export function splitName(name = '') {
  const s = String(name).trim().replace(/\s+/g, ' ');
  const comma = s.match(/^([^,]+),\s*(.+)$/);
  if (comma) return { given: comma[2].trim(), family: comma[1].trim() };
  const vancouver = s.match(/^(.+?)\s+([A-Z]{1,3})$/);
  if (vancouver) return { given: vancouver[2], family: vancouver[1] };
  const parts = s.split(' ');
  if (parts.length === 1) return { given: '', family: parts[0] };
  // Keep particles with the family name: "van der Merwe", "de Souza".
  let i = parts.length - 1;
  while (i > 1 && /^(van|von|der|de|da|del|di|du|la|le|bin|ibn|al)$/i.test(parts[i - 1])) i -= 1;
  return { given: parts.slice(0, i).join(' '), family: parts.slice(i).join(' ') };
}

const looksLikeName = (s) => {
  const t = s.trim();
  if (t.length < 3 || t.length > 60 || /\d|@|https?:/.test(t)) return false;
  if (INSTITUTION_WORDS.test(t)) return false;
  const words = t.split(/\s+/);
  if (words.length < 2 || words.length > 6) return false;
  // Every word but particles starts upper-case (or is initials like "M." / "JK").
  return words.every((w) => /^[A-ZÀ-Þ]/.test(w) || /^(van|von|der|de|da|del|di|du|la|le|bin|ibn|al)$/i.test(w));
};

const parseMarkers = (m = '') => {
  const out = { affiliations: [], corresponding: false };
  String(m).split(/[,\s]+/).filter(Boolean).forEach((tok) => {
    if (/[*✉]/.test(tok)) out.corresponding = true;
    const n = tok.replace(/[^0-9a-z]/gi, '');
    if (n) out.affiliations.push(/^\d+$/.test(n) ? Number(n) : n.toLowerCase());
  });
  return out;
};

/**
 * Split an author line into people. Returns [] when the line does not read like one.
 * @param text the block as text with ⟨markers⟩ (markersToText)
 */
export function parseAuthorLine(text = '') {
  // Pull ORCID iDs out first so their digits are not taken for affiliation numbers.
  const orcids = [];
  const withoutOrcid = String(text).replace(/\(?\s*(?:https?:\/\/orcid\.org\/)?(\d{4}-\d{4}-\d{4}-\d{3}[\dX])\s*\)?/g, (_, id) => { orcids.push(id); return `⟪${orcids.length - 1}⟫`; });
  // Split outside markers.
  const pieces = [];
  let buf = '';
  let depth = 0;
  for (const ch of withoutOrcid) {
    if (ch === '⟨') depth += 1;
    if (ch === '⟩') depth = Math.max(0, depth - 1);
    if (!depth && (ch === ',' || ch === ';' || ch === '\n')) { pieces.push(buf); buf = ''; continue; }
    buf += ch;
  }
  pieces.push(buf);
  const people = [];
  pieces
    .flatMap((p) => p.split(/\s+(?:and|&)\s+/i))
    .map((p) => p.trim())
    .filter(Boolean)
    .forEach((piece) => {
      let markers = '';
      let orcid = null;
      let name = piece
        .replace(/⟨([^⟩]*)⟩/g, (_, m) => { markers += `,${m}`; return ' '; })
        .replace(/⟪(\d+)⟫/g, (_, i) => { orcid = orcids[Number(i)]; return ' '; });
      name = name.replace(DEGREES, ' ').replace(/[()]/g, ' ').replace(/\s+/g, ' ').replace(/^[\s,.]+|[\s,]+$/g, '').trim();
      if (/^(and|&)$/i.test(name) || !name) return;
      if (!looksLikeName(name)) { people.push(null); return; }
      const m = parseMarkers(markers);
      people.push({ name, ...splitName(name), affiliationRefs: m.affiliations, corresponding: m.corresponding, orcid });
    });
  // A line with anything that is not a name is not an author line (e.g. a sentence).
  if (!people.length || people.some((p) => p === null)) return [];
  return people;
}

/** "1 Department of Paediatrics, University of Nairobi, Kenya" → { ref: 1, text }. */
export function parseAffiliationLine(text = '') {
  const t = String(text).trim();
  // A line that starts with a superscript marker is an affiliation whatever it names;
  // a plain "1." must also read like an institution.
  const sup = t.match(/^⟨([^⟩*†‡#✉]+)⟩\s*(.+)$/);
  const m = sup || t.match(/^(\d{1,2}|[a-z])[.)]?\s+(.+)$/);
  if (m && (sup ? !/^[^@]*@[^@]*$/.test(m[2].trim()) || INSTITUTION_WORDS.test(m[2]) : INSTITUTION_WORDS.test(m[2]))) {
    const ref = /^\d+$/.test(m[1].trim()) ? Number(m[1].trim()) : m[1].trim().toLowerCase();
    return { ref, text: m[2].replace(/[.;]\s*$/, '').trim() };
  }
  if (INSTITUTION_WORDS.test(t) && !EMAIL.test(t) && t.length < 300) {
    EMAIL.lastIndex = 0;
    return { ref: null, text: t.replace(/[.;]\s*$/, '') };
  }
  EMAIL.lastIndex = 0;
  return null;
}

/** The blocks of the title page, as text with markers. */
export function titlePageBlocks(html = '') {
  const blocks = [];
  const re = /<(h[1-6]|p|li)\b[^>]*>([\s\S]*?)<\/\1>/g;
  let m;
  while ((m = re.exec(String(html))) && blocks.length < 25) {
    const text = markersToText(m[2]);
    if (/^h/.test(m[1]) || SECTION_START.test(text)) break;
    if (text) blocks.push(text);
  }
  return blocks;
}

/**
 * Authors on the title page, in order.
 * @returns [{ key, order, name, given, family, affiliations: [text], email, orcid, corresponding }]
 */
export function extractAuthors(html = '', { documentAuthor = '' } = {}) {
  const blocks = titlePageBlocks(html);
  let people = [];
  const affiliationMap = new Map();
  const loose = [];
  const rest = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      if (!people.length || !parseAffiliationLine(line)) {
        const found = !CORRESPONDING_LINE.test(line) ? parseAuthorLine(line) : [];
        if (found.length && !people.length) { people = found; continue; }
      }
      const aff = parseAffiliationLine(line);
      if (aff && people.length) {
        if (aff.ref !== null) affiliationMap.set(aff.ref, aff.text);
        else loose.push(aff.text);
        continue;
      }
      rest.push(line);
    }
  }

  const all = [...blocks.join('\n').matchAll(EMAIL)].map((e) => e[0]);
  const byFamily = (line) => people.find((p) => p.family && new RegExp(`\\b${normName(p.family)}\\b`).test(normName(line)));
  // Emails and ORCID iDs outside the author line: tie each to a name on the same line,
  // else to the corresponding author.
  for (const line of rest) {
    const isCorresponding = CORRESPONDING_LINE.test(line);
    const named = byFamily(line);
    const target = named || (isCorresponding ? people.find((p) => p.corresponding) || (people.length === 1 ? people[0] : null) : null);
    if (isCorresponding && named) named.corresponding = true;
    const email = (line.match(EMAIL) || [])[0];
    if (email && target && !target.email) target.email = email.toLowerCase();
    [...line.matchAll(ORCID)].forEach((o) => {
      const who = byFamily(line.slice(0, o.index + 1).split(/[;,]/).pop()) || named;
      if (who && !who.orcid) who.orcid = o[1];
    });
  }
  // One email on the page and one corresponding author without one: theirs.
  const unclaimed = all.map((e) => e.toLowerCase()).filter((e) => !people.some((p) => p.email === e));
  const corresponding = people.filter((p) => p.corresponding && !p.email);
  if (unclaimed.length === 1 && corresponding.length === 1) corresponding[0].email = unclaimed[0];

  if (!people.length && documentAuthor && looksLikeName(documentAuthor)) {
    people = [{ name: documentAuthor, ...splitName(documentAuthor), affiliationRefs: [], corresponding: false, orcid: null, fromProperties: true }];
  }

  return people.map((p, i) => ({
    key: `a${i + 1}`,
    order: i + 1,
    name: p.name,
    given: p.given,
    family: p.family,
    affiliations: [
      ...p.affiliationRefs.map((r) => affiliationMap.get(r)).filter(Boolean),
      ...(p.affiliationRefs.length || affiliationMap.size ? [] : loose.slice(0, 1)),
    ],
    email: p.email || null,
    orcid: p.orcid || null,
    corresponding: Boolean(p.corresponding),
    fromProperties: Boolean(p.fromProperties),
  }));
}

/** Score a Hospitium user against an author found in the document. */
export function sameName(author = {}, user = {}) {
  const fam = normName(author.family);
  const given = normName(author.given);
  const uf = normName(user.familyName || user.orcidFamilyName);
  const ug = normName(user.givenName || user.orcidGivenNames);
  if (!fam || fam !== uf) return false;
  if (!given || !ug) return false;
  // Full first name, or initials that agree ("J K" / "JK" vs "Justinah Kavata").
  const gFirst = given.split(' ')[0];
  const uFirst = ug.split(' ')[0];
  if (gFirst === uFirst) return true;
  // Initials only ("JK", "J. K."): the first must agree.
  if (!/^([A-Z]\.?\s*){1,3}$/.test(String(author.given).trim())) return false;
  return given.replace(/\s+/g, '')[0] === uFirst[0];
}
