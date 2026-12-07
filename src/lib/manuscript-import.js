/**
 * Start a manuscript from a Word document (#270).
 *
 * .docx only, up to 25 MB. The document is converted to the editor's HTML with
 * mammoth: structure is kept (headings, lists, tables, emphasis, super/subscript,
 * footnotes, images); fonts, spacing and line numbers are dropped. Tracked changes
 * are accepted (mammoth reads inserted text and skips deleted text); comments are
 * not imported and are counted in the report.
 *
 * Node only (mammoth, JSZip). Pure apart from the saveImage callback.
 */
import mammoth from 'mammoth';
import JSZip from 'jszip';
import { cleanTitle, titleFromDocxParts } from './proposal-document-title.js';
import { extractReferences } from './reference-import.js';

export const DOCX_MAX_BYTES = 25 * 1024 * 1024;
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Word styles → editor elements. Anything not listed falls back to mammoth's defaults. */
export const STYLE_MAP = [
  "p[style-name='Title'] => h1:fresh",
  "p[style-name='Subtitle'] => h2:fresh",
  "p[style-name='Heading 1'] => h1:fresh",
  "p[style-name='Heading 2'] => h2:fresh",
  "p[style-name='Heading 3'] => h3:fresh",
  "p[style-name='Heading 4'] => h4:fresh",
  "p[style-name='Abstract'] => p:fresh",
  "p[style-name='Caption'] => p.caption:fresh",
  "p[style-name='Quote'] => blockquote > p:fresh",
  "p[style-name='Intense Quote'] => blockquote > p:fresh",
  'r[style-name=\'Strong\'] => strong',
  'r[style-name=\'Emphasis\'] => em',
  'u => u',
  'strike => s',
  // Comments are reported, not imported (#273).
  'comment-reference => !',
];

/** Check an upload before reading it. Returns an error message or null. */
export function docxUploadError({ name = '', size = 0, type = '', head = null } = {}) {
  const lower = String(name).toLowerCase();
  if (lower.endsWith('.doc')) return 'This is an older Word file (.doc). Open it in Word, choose Save As → Word Document (.docx), then upload that.';
  if (!lower.endsWith('.docx')) return 'Upload a Word document (.docx). Other formats, including PDF, are not supported yet.';
  if (!size) return 'The file is empty.';
  if (size > DOCX_MAX_BYTES) return `The file is ${(size / (1024 * 1024)).toFixed(1)} MB; the limit is 25 MB including figures. Compress the images in Word (File → Compress Pictures) and try again.`;
  if (type && type !== DOCX_TYPE && type !== 'application/octet-stream' && type !== 'application/zip') return 'This does not look like a Word document.';
  // A .docx is a ZIP file: it starts with "PK".
  if (head && !(head[0] === 0x50 && head[1] === 0x4b)) return 'This file could not be read as a Word document. It may be damaged or password-protected.';
  return null;
}

const count = (text, re) => (String(text || '').match(re) || []).length;

/** What is inside the .docx that conversion does not show (comments, changes, equations, reference-manager fields). */
export async function inspectDocx(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const read = async (path) => (zip.file(path) ? zip.file(path).async('string') : '');
  const [documentXml, coreXml, commentsXml, footnotesXml] = await Promise.all([
    read('word/document.xml'), read('docProps/core.xml'), read('word/comments.xml'), read('word/footnotes.xml'),
  ]);
  if (!documentXml) throw new Error('NOT_A_WORD_DOCUMENT');
  // Footnote ids 0 and -1 are Word's separators.
  const footnotes = (footnotesXml.match(/<w:footnote\b[^>]*w:id="(\d+)"/g) || []).filter((m) => !/w:id="(0|-1)"/.test(m)).length;
  return {
    documentXml,
    title: titleFromDocxParts({ coreXml, documentXml }),
    comments: count(commentsXml, /<w:comment\b/g),
    insertions: count(documentXml, /<w:ins\b/g),
    deletions: count(documentXml, /<w:del\b/g),
    equations: count(documentXml, /<m:oMath\b/g),
    footnotes,
    referenceManager: {
      zotero: count(documentXml, /ADDIN ZOTERO_ITEM/g),
      mendeley: count(documentXml, /ADDIN CSL_CITATION/g),
      endnote: count(documentXml, /ADDIN EN\.CITE/g),
    },
  };
}

const stripTags = (html) => String(html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const REFERENCES_HEADING = /^(references?|bibliography|literature cited|works cited|reference list)\.?$/i;

/** Counts for the report, from the converted HTML. */
export function summarizeHtml(html = '') {
  const headings = [...String(html).matchAll(/<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/g)].map((m) => stripTags(m[2]));
  const text = stripTags(html);
  // The reference list: entries after a "References" heading until the next heading.
  let references = 0;
  const refHeading = [...String(html).matchAll(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/g)].find((m) => REFERENCES_HEADING.test(stripTags(m[1])));
  if (refHeading) {
    const after = String(html).slice(refHeading.index + refHeading[0].length);
    const block = after.split(/<h[1-4][^>]*>/)[0];
    const items = count(block, /<li\b/g);
    references = items || (block.match(/<p\b[^>]*>[\s\S]*?<\/p>/g) || []).filter((p) => stripTags(p).length > 20).length;
  }
  return {
    words: text ? text.split(' ').length : 0,
    headings: headings.length,
    tables: count(html, /<table\b/g),
    images: count(html, /<img\b/g),
    references,
    referencesHeading: Boolean(refHeading),
  };
}

/** Remove the paragraph or heading that is the title: it lives in the title field. */
export function removeTitleBlock(html = '', title = '') {
  const t = stripTags(title).toLowerCase();
  if (!t) return html;
  const re = /<(h[1-4]|p)[^>]*>([\s\S]*?)<\/\1>/g;
  let m;
  let checked = 0;
  while ((m = re.exec(html)) && checked < 6) {
    checked += 1;
    if (stripTags(m[2]).toLowerCase() === t) return (html.slice(0, m.index) + html.slice(m.index + m[0].length)).trim();
  }
  return html;
}

/** Tidy mammoth's output for the editor: no empty paragraphs, no stray anchors. */
export function cleanHtml(html = '') {
  return String(html)
    .replace(/<a id="[^"]*"><\/a>/g, '')
    .replace(/<p>(\s|&nbsp;|<br\s*\/?>)*<\/p>/g, '')
    // Figure and table captions become italic paragraphs.
    .replace(/<p class="caption">([\s\S]*?)<\/p>/g, '<p><em>$1</em></p>')
    .trim();
}

/** A first guess at the manuscript type, from the title and opening text. */
export function guessManuscriptType(title = '', text = '') {
  const s = `${title} ${String(text).slice(0, 3000)}`.toLowerCase();
  if (/systematic review|scoping review|meta-analys|narrative review|literature review/.test(s)) return 'Review Article';
  const opening = String(text).trim().slice(0, 200).toLowerCase();
  if (/^(dear editor|to the editor)/.test(opening) || /letter to the editor/.test(s)) return 'Letter to Editor';
  if (/\beditorial\b/.test(String(title).toLowerCase())) return 'Editorial';
  if (/\bpreprint\b/.test(s)) return 'Preprint';
  return 'Article';
}

/**
 * Convert a .docx buffer for the editor.
 * @param buffer    the file
 * @param saveImage async (Buffer, contentType, index) => src URL; null to drop images
 * @returns { html, title, type, report, references }
 */
export async function convertDocx(buffer, { saveImage = null, fileName = '' } = {}) {
  const inside = await inspectDocx(buffer);
  let imageIndex = 0;
  const convertImage = mammoth.images.imgElement(async (image) => {
    imageIndex += 1;
    if (!saveImage) return { src: '' };
    const data = await image.read();
    const src = await saveImage(Buffer.from(data), image.contentType, imageIndex);
    return { src: src || '', alt: image.altText || '' };
  });
  const result = await mammoth.convertToHtml({ buffer }, { styleMap: STYLE_MAP, convertImage, includeDefaultStyleMap: true });
  const fallbackTitle = cleanTitle(String(fileName).replace(/\.docx$/i, '').replace(/[_-]+/g, ' '));
  const title = cleanTitle(inside.title) || fallbackTitle || 'Untitled manuscript';
  let html = cleanHtml(result.value).replace(/<img src=""[^>]*>/g, '');
  html = removeTitleBlock(html, title);
  const summary = summarizeHtml(html);
  // References for the next step (#271): reference-manager fields first, else the typed list.
  let references = { source: null, style: 'author-year', references: [], clusters: [], typedCount: 0 };
  try {
    references = extractReferences({ documentXml: inside.documentXml, html });
  } catch (error) {
    console.error('manuscript import: references not read', error);
  }
  const report = {
    ...summary,
    references: Math.max(summary.references, references.references.length),
    referenceSource: references.source,
    footnotes: inside.footnotes,
    equations: inside.equations,
    comments: inside.comments,
    trackedChanges: inside.insertions + inside.deletions,
    referenceManager: inside.referenceManager,
    warnings: [
      ...(inside.insertions + inside.deletions ? ['Tracked changes were accepted.'] : []),
      ...(inside.comments ? [`${inside.comments} comment${inside.comments === 1 ? ' was' : 's were'} not imported.`] : []),
      ...(inside.equations ? [`${inside.equations} equation${inside.equations === 1 ? '' : 's'} may not display exactly as in Word.`] : []),
    ],
    titleFromDocument: Boolean(cleanTitle(inside.title)),
  };
  return { html, title, type: guessManuscriptType(title, stripTags(html)), report, references };
}
