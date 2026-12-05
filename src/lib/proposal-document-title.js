/**
 * Read a likely title from an uploaded proposal document (#229), to pre-fill the title on
 * the upload route. Best effort and safe to fail: the researcher always checks the title.
 *
 * DOCX: the document's Title property, else the first paragraph styled Title or Heading 1,
 *       else the first paragraph that reads like a title.
 * PDF:  the document's Title (Info dictionary or XMP), when it is not a file name.
 * Works in the browser and in Node (tests).
 */
import JSZip from 'jszip';

const MAX = 250;
const GENERIC = /^(untitled|microsoft word|document\d*|proposal|research proposal|project proposal|title|draft|cover page|table of contents|contents)$/i;

const decodeXml = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&');

/** A usable title, or '' when the text is empty, generic, a file name or too long. */
export function cleanTitle(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim().replace(/^title\s*:\s*/i, '');
  if (!t || t.length < 6 || t.length > MAX) return '';
  if (GENERIC.test(t)) return '';
  if (/\.(docx?|pdf|txt)$/i.test(t) || /^[\w-]+$/.test(t) && !t.includes(' ')) return '';
  return t;
}

/** Paragraphs of word/document.xml as { style, text }. */
export function docxParagraphs(xml = '') {
  const out = [];
  const paras = String(xml).match(/<w:p[ >][\s\S]*?<\/w:p>/g) || [];
  for (const p of paras) {
    const style = (/<w:pStyle w:val="([^"]+)"/.exec(p) || [])[1] || '';
    const text = decodeXml((p.match(/<w:t(?: [^>]*)?>([\s\S]*?)<\/w:t>/g) || []).map((r) => r.replace(/<[^>]+>/g, '')).join(''));
    if (text.trim()) out.push({ style, text: text.trim() });
  }
  return out;
}

/** Title from a DOCX's core properties and body. */
export function titleFromDocxParts({ coreXml = '', documentXml = '' } = {}) {
  const core = /<dc:title>([\s\S]*?)<\/dc:title>/.exec(coreXml);
  const fromCore = cleanTitle(core ? decodeXml(core[1]) : '');
  if (fromCore) return fromCore;
  const paras = docxParagraphs(documentXml);
  const styled = paras.find((p) => /^title$/i.test(p.style)) || paras.find((p) => /^heading ?1$/i.test(p.style));
  const fromStyle = cleanTitle(styled?.text);
  if (fromStyle) return fromStyle;
  for (const p of paras.slice(0, 15)) {
    const words = p.text.split(/\s+/).length;
    const t = words >= 4 ? cleanTitle(p.text) : '';
    if (t && !/[.:;]$/.test(t)) return t;
  }
  return '';
}

/** Decode a PDF literal string body (between the parentheses). */
function pdfLiteral(s) {
  const bytes = [];
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (c !== '\\') { bytes.push(c.charCodeAt(0) & 0xff); continue; }
    const n = s[i + 1];
    const map = { n: 10, r: 13, t: 9, b: 8, f: 12, '(': 40, ')': 41, '\\': 92 };
    if (n in map) { bytes.push(map[n]); i += 1; continue; }
    const oct = /^[0-7]{1,3}/.exec(s.slice(i + 1));
    if (oct) { bytes.push(parseInt(oct[0], 8) & 0xff); i += oct[0].length; continue; }
    i += 1;
  }
  return decodeBytes(bytes);
}

function decodeBytes(bytes) {
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    return out;
  }
  return String.fromCharCode(...bytes);
}

/** Title from a PDF's text (as latin1): Info /Title, then XMP dc:title. */
export function titleFromPdfText(text = '') {
  const lit = /\/Title\s*\(((?:\\.|[^\\)])*)\)/.exec(text);
  if (lit) { const t = cleanTitle(pdfLiteral(lit[1])); if (t) return t; }
  const hex = /\/Title\s*<([0-9A-Fa-f\s]+)>/.exec(text);
  if (hex) {
    const h = hex[1].replace(/\s+/g, '');
    const bytes = [];
    for (let i = 0; i + 1 < h.length; i += 2) bytes.push(parseInt(h.slice(i, i + 2), 16));
    const t = cleanTitle(decodeBytes(bytes));
    if (t) return t;
  }
  const xmp = /<dc:title>[\s\S]*?<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/.exec(text);
  if (xmp) { const t = cleanTitle(decodeXml(xmp[1])); if (t) return t; }
  return '';
}

const latin1 = (buf) => {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return s;
};

/** Title from a document's bytes and name; '' when none can be found. */
export async function extractDocumentTitle(arrayBuffer, name = '') {
  try {
    const ext = String(name).toLowerCase().split('.').pop();
    if (ext === 'docx') {
      const zip = await JSZip.loadAsync(arrayBuffer);
      const coreXml = (await zip.file('docProps/core.xml')?.async('string')) || '';
      const documentXml = (await zip.file('word/document.xml')?.async('string')) || '';
      return titleFromDocxParts({ coreXml, documentXml });
    }
    if (ext === 'pdf') {
      // The Info dictionary and XMP are usually in the first or last part of the file.
      const bytes = new Uint8Array(arrayBuffer);
      const head = latin1(bytes.subarray(0, 256 * 1024));
      const tail = bytes.length > 256 * 1024 ? latin1(bytes.subarray(Math.max(0, bytes.length - 256 * 1024))) : '';
      return titleFromPdfText(`${tail}\n${head}`);
    }
  } catch {
    // Unreadable or encrypted: the researcher types the title.
  }
  return '';
}
