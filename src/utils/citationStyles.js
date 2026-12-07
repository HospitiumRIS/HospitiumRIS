/**
 * Citation styles: one registry for the editor's in-text citations, its reference
 * list, the Bibliography Generator and Word imports.
 *
 * A citation is the editor's citation object:
 *   { title, authors: ['Given Family' | 'Family, Given' | 'Family GI'], year, journal,
 *     volume, issue, pages, doi, url, type: journal|book|book_chapter|conference,
 *     publisher, prefix, suffix, pageNumbers, suppressAuthor }
 *
 * Reference strings use light markup: *italic* and **bold**. Use referenceToHtml or
 * referenceToText to display them.
 *
 * Pure; browser and Node.
 */

// ---------------------------------------------------------------------------
// Names

const PARTICLES = /^(van|von|der|den|de|da|del|della|di|du|la|le|bin|ibn|al|el|dos|das|do|ter|ten|op)$/i;

/** "John A. Smith" | "Smith, John A." | "Smith JA" → { given: ['John', 'A'], family: 'Smith' }. */
export function parseName(raw = '') {
  const s = String(raw || '').replace(/\s+/g, ' ').trim().replace(/[,;]+$/, '');
  if (!s) return { given: [], family: '' };
  if (s.includes(',')) {
    const [family, ...rest] = s.split(',');
    return { given: tokens(rest.join(' ')), family: family.trim() };
  }
  const parts = s.split(' ');
  // Vancouver form: "Smith JA" / "Smith J-A"
  const last = parts[parts.length - 1];
  if (parts.length >= 2 && /^[A-Z]{1,3}$/.test(last) && !/^[A-Z]{1,3}$/.test(parts[0])) {
    return { given: [...last], family: parts.slice(0, -1).join(' ') };
  }
  if (parts.length === 1) return { given: [], family: parts[0] };
  let i = parts.length - 1;
  while (i > 1 && PARTICLES.test(parts[i - 1])) i -= 1;
  return { given: tokens(parts.slice(0, i).join(' ')), family: parts.slice(i).join(' ') };
}

// "John A." → ['John', 'A']; "J.-P." → ['J-P']; "JA" (initials only) → ['J', 'A']
function tokens(given = '') {
  const t = String(given).trim();
  if (!t) return [];
  if (/^[A-Z]{2,3}$/.test(t)) return [...t];
  // "Oona MR" → Oona, M, R: a run of 2–3 capitals is initials
  return t.split(/\s+/)
    .map((w) => w.replace(/\.+$/g, '').replace(/\.(?=-)/g, ''))
    .flatMap((w) => (/^[A-Z]{2,3}$/.test(w) ? [...w] : w.split(/\.(?=[A-Z])/)))
    .filter(Boolean);
}

const initial = (w) => (w.includes('-') ? w.split('-').map((p) => p.charAt(0).toUpperCase()).join('-') : w.charAt(0).toUpperCase());

/** Initials of the given names. dots: "J. A." (space ' ') / "J.A." (space ''); no dots: "JA". */
export function initials(given = [], { dots = true, space = ' ' } = {}) {
  if (!dots) return given.map(initial).join('').replace(/-/g, '');
  return given.map((w) => `${initial(w).split('-').join('.-')}.`).join(space);
}

const fullGiven = (given) => given.map((w) => (w.length === 1 ? `${w}.` : w)).join(' ');

const NAME = {
  // Smith, J. A.
  famInitDots: (n) => (n.given.length ? `${n.family}, ${initials(n.given)}` : n.family),
  // Smith, J.A.
  famInitTight: (n) => (n.given.length ? `${n.family}, ${initials(n.given, { space: '' })}` : n.family),
  // Smith JA
  famInitNoDots: (n) => (n.given.length ? `${n.family} ${initials(n.given, { dots: false })}` : n.family),
  // J. A. Smith
  initDotsFam: (n) => (n.given.length ? `${initials(n.given)} ${n.family}` : n.family),
  // Smith, John A.
  famFull: (n) => (n.given.length ? `${n.family}, ${fullGiven(n.given)}` : n.family),
  // John A. Smith
  fullFam: (n) => (n.given.length ? `${fullGiven(n.given)} ${n.family}` : n.family),
};

/**
 * Format an author list.
 * @param first   formatter for the first author
 * @param rest    formatter for the others (default: same)
 * @param sep     between names; lastSep before the last
 * @param max     list everyone up to this many; above it, `keep` names then etAl
 */
function authorList(authors = [], { first, rest = first, sep = ', ', lastSep = sep, max = 99, keep = max, etAl = ' et al.', etAlSep = '' } = {}) {
  const names = (authors || []).map(parseName).filter((n) => n.family);
  if (!names.length) return '';
  const fmt = (n, i) => (i === 0 ? first(n) : rest(n));
  if (names.length > max) {
    const shown = names.slice(0, keep).map(fmt);
    return `${shown.join(sep)}${etAlSep}${etAl}`;
  }
  const all = names.map(fmt);
  if (all.length === 1) return all[0];
  return `${all.slice(0, -1).join(sep)}${lastSep}${all[all.length - 1]}`;
}

const families = (authors = []) => (authors || []).map(parseName).filter((n) => n.family).map((n) => n.family);

// ---------------------------------------------------------------------------
// Pieces

const clean = (v) => (v === null || v === undefined ? '' : String(v).trim());
const title = (c) => clean(c.title).replace(/[.\s]+$/, '') || 'Untitled';
const endsWithStop = (s) => /[.?!]$/.test(s);
// "Title" + "." unless it already ends with ? or !
const sentence = (s) => (s ? (endsWithStop(s) ? s : `${s}.`) : '');
const pages = (c) => clean(c.pages).replace(/--?/g, '–');
const doi = (c) => clean(c.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '');
const doiUrl = (c) => (doi(c) ? `https://doi.org/${doi(c)}` : clean(c.url));
const isBook = (c) => /book/.test(String(c.type || '')) && !/chapter/.test(String(c.type || ''));
const isChapter = (c) => /chapter/.test(String(c.type || ''));
const year = (c) => clean(c.year) || 'n.d.';

/** Join parts, skipping empty ones, then tidy doubled punctuation. */
function tidy(s) {
  return String(s)
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/([.?!])\.(?!\.)/g, '$1')
    .replace(/,\s*,/g, ',')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------
// Styles

const authorDateInline = ({ and = '&', comma = ', ', three = false, pageSep = ', p. ', etAl = 'et al.' } = {}) => (c, { bare } = {}) => {
  const fam = families(c.authors);
  let who = '';
  if (fam.length === 1) who = fam[0];
  else if (fam.length === 2) who = `${fam[0]} ${and} ${fam[1]}`;
  else if (fam.length === 3 && three) who = `${fam[0]}, ${fam[1]}, ${and} ${fam[2]}`;
  else if (fam.length >= 2) who = `${fam[0]} ${etAl}`;
  else who = clean(c.title).split(/\s+/).slice(0, 3).join(' ') || 'Anon.';
  let core = c.suppressAuthor ? year(c) : `${who}${comma}${year(c)}`;
  if (c.pageNumbers) core += `${pageSep}${c.pageNumbers}`;
  return wrap(core, c, bare ? null : '()');
};

function wrap(core, c, brackets) {
  const inner = [clean(c.prefix), core, clean(c.suffix)].filter(Boolean).join(' ');
  return brackets ? `${brackets[0]}${inner}${brackets[1]}` : inner;
}

const numberInline = (mark) => (c, { number = 1, bare } = {}) => {
  const n = String(number);
  if (mark === 'superscript') return n;
  if (bare) return n;
  return wrap(n, c, mark === 'paren' ? '()' : '[]');
};

const container = (c) => clean(c.journal);

export const CITATION_STYLES = [
  // ---------------- Author–date
  {
    id: 'APA',
    label: 'APA 7th edition',
    group: 'author-date',
    inline: authorDateInline({ and: '&', comma: ', ' }),
    reference: (c) => {
      const who = authorList(c.authors, { first: NAME.famInitDots, sep: ', ', lastSep: ', & ', max: 20, keep: 19, etAl: ', … ', etAlSep: '' });
      const head = `${who ? sentence(who) : ''} (${year(c)}).`;
      if (isBook(c)) return tidy(`${head} *${title(c)}*. ${clean(c.publisher)}. ${doiUrl(c)}`);
      const vol = clean(c.volume) ? `, *${clean(c.volume)}*${clean(c.issue) ? `(${clean(c.issue)})` : ''}` : '';
      const src = container(c) ? ` *${container(c)}*${vol}${pages(c) ? `, ${pages(c)}` : ''}.` : '';
      return tidy(`${head} ${sentence(title(c))}${src} ${doiUrl(c)}`);
    },
  },
  {
    id: 'Harvard',
    label: 'Harvard',
    group: 'author-date',
    inline: authorDateInline({ and: 'and', comma: ' ' }),
    reference: (c) => {
      const who = authorList(c.authors, { first: NAME.famInitTight, sep: ', ', lastSep: ' and ', max: 3, keep: 1 });
      if (isBook(c)) return tidy(`${who} (${year(c)}) *${title(c)}*. ${clean(c.publisher)}.`);
      const vol = clean(c.volume) ? `, ${clean(c.volume)}${clean(c.issue) ? `(${clean(c.issue)})` : ''}` : '';
      const src = container(c) ? `, *${container(c)}*${vol}${pages(c) ? `, pp. ${pages(c)}` : ''}` : '';
      return tidy(`${who} (${year(c)}) '${title(c)}'${src}.${doi(c) ? ` doi: ${doi(c)}.` : ''}`);
    },
  },
  {
    id: 'Chicago',
    label: 'Chicago (author–date)',
    group: 'author-date',
    inline: authorDateInline({ and: 'and', comma: ' ', three: true, pageSep: ', ' }),
    reference: (c) => {
      const who = authorList(c.authors, { first: NAME.famFull, rest: NAME.fullFam, sep: ', ', lastSep: ', and ', max: 10, keep: 7, etAlSep: ',', etAl: ' et al.' });
      const two = (c.authors || []).length === 2 ? who.replace(', and ', ' and ') : who;
      if (isBook(c)) return tidy(`${sentence(two)} ${year(c)}. *${title(c)}*. ${clean(c.publisher)}.`);
      const vol = clean(c.volume) ? ` ${clean(c.volume)}${clean(c.issue) ? ` (${clean(c.issue)})` : ''}` : '';
      const src = container(c) ? ` *${container(c)}*${vol}${pages(c) ? `: ${pages(c)}` : ''}.` : '';
      return tidy(`${sentence(two)} ${year(c)}. "${sentence(title(c))}"${src} ${doiUrl(c)}${doiUrl(c) ? '.' : ''}`);
    },
  },
  {
    id: 'ASA',
    label: 'ASA (sociology)',
    group: 'author-date',
    inline: authorDateInline({ and: 'and', comma: ' ', three: true, pageSep: ':' }),
    reference: (c) => {
      const who = authorList(c.authors, { first: NAME.famFull, rest: NAME.fullFam, sep: ', ', lastSep: ', and ' });
      const two = (c.authors || []).length === 2 ? who.replace(', and ', ' and ') : who;
      if (isBook(c)) return tidy(`${sentence(two)} ${year(c)}. *${title(c)}*. ${clean(c.publisher)}.`);
      const vol = clean(c.volume) ? ` ${clean(c.volume)}${clean(c.issue) ? `(${clean(c.issue)})` : ''}` : '';
      const src = container(c) ? ` *${container(c)}*${vol}${pages(c) ? `:${pages(c)}` : ''}.` : '';
      return tidy(`${sentence(two)} ${year(c)}. "${sentence(title(c))}"${src}${doi(c) ? ` doi:${doi(c)}.` : ''}`);
    },
  },
  {
    id: 'Cell',
    label: 'Cell',
    group: 'author-date',
    inline: authorDateInline({ and: 'and', comma: ', ' }),
    reference: (c) => {
      const who = authorList(c.authors, { first: NAME.famInitTight, sep: ', ', lastSep: ', and ', max: 10, keep: 10, etAl: ', et al.' });
      const two = (c.authors || []).length === 2 ? who.replace(', and ', ' and ') : who;
      if (isBook(c)) return tidy(`${two} (${year(c)}). ${sentence(title(c))} (${clean(c.publisher)}).`);
      const src = container(c) ? ` ${container(c)}${clean(c.volume) ? ` *${clean(c.volume)}*` : ''}${pages(c) ? `, ${pages(c)}` : ''}.` : '';
      return tidy(`${two} (${year(c)}). ${sentence(title(c))}${src} ${doiUrl(c)}`);
    },
  },
  {
    id: 'CSE',
    label: 'CSE (name–year)',
    group: 'author-date',
    inline: authorDateInline({ and: 'and', comma: ' ' }),
    reference: (c) => {
      const who = authorList(c.authors, { first: NAME.famInitNoDots, sep: ', ', max: 10, keep: 10, etAl: ', et al.' });
      if (isBook(c)) return tidy(`${sentence(who)} ${year(c)}. ${sentence(title(c))} ${clean(c.publisher)}.`);
      const vol = clean(c.volume) ? ` ${clean(c.volume)}${clean(c.issue) ? `(${clean(c.issue)})` : ''}` : '';
      const src = container(c) ? ` ${sentence(container(c))}${vol}${pages(c) ? `:${pages(c)}` : ''}.` : '';
      return tidy(`${sentence(who)} ${year(c)}. ${sentence(title(c))}${src}${doi(c) ? ` doi:${doi(c)}.` : ''}`);
    },
  },
  // ---------------- Numbered
  {
    id: 'Vancouver',
    label: 'Vancouver',
    group: 'numbered',
    mark: 'bracket',
    reference: (c) => vancouverLike(c, { max: 6, keep: 6, italic: false }),
  },
  {
    id: 'AMA',
    label: 'AMA 11th edition',
    group: 'numbered',
    mark: 'superscript',
    reference: (c) => vancouverLike(c, { max: 6, keep: 3, italic: true }),
  },
  {
    id: 'IEEE',
    label: 'IEEE',
    group: 'numbered',
    mark: 'bracket',
    reference: (c) => {
      const who = authorList(c.authors, { first: NAME.initDotsFam, sep: ', ', lastSep: (c.authors || []).length === 2 ? ' and ' : ', and ', max: 6, keep: 1, etAl: ' et al.' });
      if (isBook(c)) return tidy(`${who}, *${title(c)}*. ${clean(c.publisher)}, ${year(c)}.`);
      const parts = [
        container(c) ? `*${container(c)}*` : '',
        clean(c.volume) ? `vol. ${clean(c.volume)}` : '',
        clean(c.issue) ? `no. ${clean(c.issue)}` : '',
        pages(c) ? `pp. ${pages(c)}` : '',
        clean(c.year) ? clean(c.year) : '',
        doi(c) ? `doi: ${doi(c)}` : '',
      ].filter(Boolean).join(', ');
      return tidy(`${who}, "${title(c)}," ${parts}.`);
    },
  },
  {
    id: 'Nature',
    label: 'Nature',
    group: 'numbered',
    mark: 'superscript',
    reference: (c) => {
      const who = authorList(c.authors, { first: NAME.famInitDots, sep: ', ', lastSep: ' & ', max: 5, keep: 1, etAl: ' et al.' });
      if (isBook(c)) return tidy(`${who} *${title(c)}* (${clean(c.publisher)}, ${year(c)}).`);
      const src = container(c) ? ` *${container(c)}*${clean(c.volume) ? ` **${clean(c.volume)}**` : ''}${pages(c) ? `, ${pages(c)}` : ''}` : '';
      return tidy(`${sentence(who)} ${sentence(title(c))}${src} (${year(c)}).`);
    },
  },
  {
    id: 'Science',
    label: 'Science',
    group: 'numbered',
    mark: 'paren',
    reference: (c) => {
      const who = authorList(c.authors, { first: NAME.initDotsFam, sep: ', ', max: 5, keep: 1, etAl: ' et al.' });
      if (isBook(c)) return tidy(`${who}, *${title(c)}* (${clean(c.publisher)}, ${year(c)}).`);
      const src = container(c) ? ` *${container(c)}*${clean(c.volume) ? ` **${clean(c.volume)}**` : ''}${pages(c) ? `, ${pages(c)}` : ''}` : '';
      return tidy(`${who}, ${title(c)}.${src} (${year(c)}).`);
    },
  },
  {
    id: 'Lancet',
    label: 'The Lancet',
    group: 'numbered',
    mark: 'superscript',
    reference: (c) => {
      const who = authorList(c.authors, { first: NAME.famInitNoDots, sep: ', ', max: 6, keep: 3, etAl: ', et al' });
      if (isBook(c)) return tidy(`${sentence(who)} ${sentence(title(c))} ${clean(c.publisher)}, ${year(c)}.`);
      const src = container(c) ? ` *${container(c)}* ${year(c)};${clean(c.volume) ? ` **${clean(c.volume)}**` : ''}${pages(c) ? `: ${pages(c)}` : ''}.` : '';
      return tidy(`${sentence(who)} ${sentence(title(c))}${src}`);
    },
  },
  {
    id: 'BMJ',
    label: 'BMJ',
    group: 'numbered',
    mark: 'superscript',
    reference: (c) => {
      const who = authorList(c.authors, { first: NAME.famInitNoDots, sep: ', ', max: 6, keep: 3, etAl: ', et al' });
      if (isBook(c)) return tidy(`${sentence(who)} ${sentence(title(c))} ${clean(c.publisher)}, ${year(c)}.`);
      const src = container(c) ? ` *${container(c)}* ${year(c)};${clean(c.volume)}${pages(c) ? `:${pages(c)}` : ''}.` : '';
      return tidy(`${sentence(who)} ${sentence(title(c))}${src}${doi(c) ? ` doi:${doi(c)}` : ''}`);
    },
  },
  {
    id: 'PLOS',
    label: 'PLOS',
    group: 'numbered',
    mark: 'bracket',
    reference: (c) => vancouverLike(c, { max: 6, keep: 6, italic: false, withDoi: true }),
  },
  {
    id: 'ACS',
    label: 'ACS (chemistry)',
    group: 'numbered',
    mark: 'superscript',
    reference: (c) => {
      const who = authorList(c.authors, { first: NAME.famInitDots, sep: '; ', max: 10, keep: 10, etAl: '; et al.' });
      if (isBook(c)) return tidy(`${who} *${title(c)}*; ${clean(c.publisher)}, ${year(c)}.`);
      const src = container(c)
        ? ` *${container(c)}* **${year(c)}**${clean(c.volume) ? `, *${clean(c.volume)}*` : ''}${clean(c.issue) ? ` (${clean(c.issue)})` : ''}${pages(c) ? `, ${pages(c)}` : ''}.`
        : '';
      return tidy(`${who} ${sentence(title(c))}${src}${doi(c) ? ` DOI: ${doi(c)}.` : ''}`);
    },
  },
  // ---------------- Humanities
  {
    id: 'MLA',
    label: 'MLA 9th edition',
    group: 'humanities',
    inline: (c, { bare } = {}) => {
      const fam = families(c.authors);
      const who = fam.length === 1 ? fam[0] : fam.length === 2 ? `${fam[0]} and ${fam[1]}` : fam.length ? `${fam[0]} et al.` : `"${clean(c.title).split(/\s+/).slice(0, 3).join(' ')}"`;
      const core = [c.suppressAuthor ? '' : who, c.pageNumbers ? clean(c.pageNumbers) : ''].filter(Boolean).join(' ') || year(c);
      return wrap(core, c, bare ? null : '()');
    },
    reference: (c) => {
      const names = (c.authors || []).map(parseName).filter((n) => n.family);
      const who = names.length === 1 ? NAME.famFull(names[0])
        : names.length === 2 ? `${NAME.famFull(names[0])}, and ${NAME.fullFam(names[1])}`
          : names.length ? `${NAME.famFull(names[0])}, et al.` : '';
      if (isBook(c)) return tidy(`${sentence(who)} *${title(c)}*. ${clean(c.publisher)}, ${year(c)}.`);
      const parts = [
        container(c) ? `*${container(c)}*` : '',
        clean(c.volume) ? `vol. ${clean(c.volume)}` : '',
        clean(c.issue) ? `no. ${clean(c.issue)}` : '',
        clean(c.year),
        pages(c) ? `pp. ${pages(c)}` : '',
      ].filter(Boolean).join(', ');
      return tidy(`${sentence(who)} "${sentence(title(c))}" ${parts}.${doiUrl(c) ? ` ${doiUrl(c)}.` : ''}`);
    },
  },
];

function vancouverLike(c, { max, keep, italic, withDoi = true }) {
  const who = authorList(c.authors, { first: NAME.famInitNoDots, sep: ', ', max, keep, etAl: ', et al' });
  if (isBook(c)) return tidy(`${sentence(who)} ${sentence(title(c))} ${clean(c.publisher)}; ${year(c)}.`);
  const j = container(c) ? (italic ? `*${container(c)}*` : container(c)) : '';
  const vol = clean(c.volume) ? `;${clean(c.volume)}${clean(c.issue) ? `(${clean(c.issue)})` : ''}` : '';
  const src = j ? ` ${sentence(j)} ${clean(c.year) || ''}${vol}${pages(c) ? `:${pages(c)}` : ''}.` : '';
  return tidy(`${sentence(who)} ${sentence(title(c))}${src}${withDoi && doi(c) ? ` doi:${doi(c)}` : ''}`);
}

export const STYLE_GROUPS = [
  { id: 'author-date', label: 'Author–date', hint: '(Smith et al., 2020)' },
  { id: 'numbered', label: 'Numbered', hint: '[1] or ¹' },
  { id: 'humanities', label: 'Humanities', hint: '(Smith 45)' },
];

const BY_ID = new Map(CITATION_STYLES.map((s) => [s.id, s]));
/** The style, falling back to APA for unknown ids. */
export const getStyle = (id) => BY_ID.get(id) || BY_ID.get(String(id || '').replace(/\s*\d.*$/, '')) || BY_ID.get('APA');
export const isNumericStyle = (id) => getStyle(id).group === 'numbered';
export const isSuperscriptStyle = (id) => getStyle(id).mark === 'superscript';

/**
 * The in-text citation. Numbered styles need the citation's number (order of first
 * citation). bare: without the brackets, for a citation inside a group written by hand.
 * @returns { text, superscript }
 */
export function formatInline(citation = {}, styleId = 'APA', { number = 1, bare = false } = {}) {
  const style = getStyle(styleId);
  if (style.group === 'numbered') {
    return { text: numberInline(style.mark)(citation, { number, bare }), superscript: style.mark === 'superscript' };
  }
  return { text: style.inline(citation, { bare }), superscript: false };
}

/** One entry of the reference list, with *italic* / **bold** markup. */
export function formatReference(citation = {}, styleId = 'APA') {
  return getStyle(styleId).reference(citation);
}

/** A short example of the style's in-text citation, for menus. */
export function inlineExample(styleId) {
  const sample = { authors: ['Ann Wanjiru', 'Ben Otieno', 'Carol Kamau'], year: 2020, title: 'Example' };
  const { text, superscript } = formatInline(sample, styleId, { number: 1 });
  return superscript ? 'text¹' : text;
}

/** The order of the reference list: citation order for numbered styles, else by author then year. */
export function sortReferences(citations = [], styleId = 'APA') {
  if (isNumericStyle(styleId)) return [...citations];
  const key = (c) => `${(families(c.authors)[0] || clean(c.title)).toLowerCase()}|${clean(c.year)}|${clean(c.title).toLowerCase()}`;
  return [...citations].sort((a, b) => key(a).localeCompare(key(b)));
}

const escapeHtml = (s = '') => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Markup → HTML: **bold**, *italic*, links. */
export function referenceToHtml(ref = '') {
  return escapeHtml(ref)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/(https?:\/\/[^\s<]+[^\s<.,;])/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
}

/** Markup → plain text. */
export const referenceToText = (ref = '') => String(ref).replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*(.+?)\*/g, '$1');
