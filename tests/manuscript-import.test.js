import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import {
  DOCX_MAX_BYTES,
  cleanHtml,
  convertDocx,
  docxUploadError,
  guessManuscriptType,
  removeTitleBlock,
  summarizeHtml,
  extractAbstract,
  extractKeywords,
  extractField,
} from '../src/lib/manuscript-import.js';

// 1×1 transparent PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const p = (text, style) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

/** A small but realistic manuscript .docx built in memory. */
async function buildDocx({ title = 'Bubble CPAP in Kenyan Newborn Units: a stepped-wedge trial', coreTitle = '' } = {}) {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`);
  zip.file('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`);
  zip.file('docProps/core.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${coreTitle}</dc:title></cp:coreProperties>`);
  zip.file('word/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style>
<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/></w:style>
</w:styles>`);
  zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>
<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>
</Relationships>`);
  zip.file('word/media/image1.png', PNG);
  zip.file('word/comments.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:comment w:id="1" w:author="Joy"><w:p><w:r><w:t>Check this number</w:t></w:r></w:p></w:comment></w:comments>`);
  const image = `<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:docPr id="1" name="Figure 1" descr="Unit layout"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rId5"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  const body = [
    p(title, 'Title'),
    p('Justinah Kavata Maluni¹, Joy Owango¹'),
    p('Introduction', 'Heading1'),
    p('Neonatal mortality remains high in county hospitals.'),
    // A Zotero citation field
    `<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ADDIN ZOTERO_ITEM CSL_CITATION {"citationItems":[{"id":1}]} </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>(Smith 2020)</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`,
    // Tracked changes: an insertion is kept, a deletion is dropped
    `<w:p><w:r><w:t xml:space="preserve">Coverage was </w:t></w:r><w:ins w:id="2" w:author="Joy"><w:r><w:t>78%</w:t></w:r></w:ins><w:del w:id="3" w:author="Joy"><w:r><w:delText>60%</w:delText></w:r></w:del></w:p>`,
    `<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Unit</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Deaths</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`,
    image,
    p('Figure 1. Unit layout', 'Caption'),
    p('', ''),
    p('References', 'Heading1'),
    p('1. Smith J, Doe A. Bubble CPAP in low-resource settings. Lancet. 2020;395:1-10. doi:10.1016/S0140-6736(20)00001-1'),
    p('2. Ochieng P. Kangaroo Mother Care coverage in Kenya. BMJ Glob Health. 2021;6:e004321.'),
  ].join('');
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><w:body>${body}</w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

describe('manuscripts from Word (#270)', () => {
  it('refuses what it cannot read, with useful messages', () => {
    assert.match(docxUploadError({ name: 'paper.doc', size: 10 }), /Save As → Word Document \(\.docx\)/);
    assert.match(docxUploadError({ name: 'paper.pdf', size: 10 }), /including PDF, are not supported/);
    assert.match(docxUploadError({ name: 'paper.docx', size: DOCX_MAX_BYTES + 1 }), /limit is 25 MB/);
    assert.match(docxUploadError({ name: 'paper.docx', size: 10, head: Buffer.from('%P') }), /could not be read/);
    assert.equal(docxUploadError({ name: 'Paper.DOCX', size: 10, head: Buffer.from('PK') }), null);
  });

  it('converts a manuscript: title out, structure in, figures saved, changes accepted, comments counted', async () => {
    const buffer = await buildDocx();
    const saved = [];
    const out = await convertDocx(buffer, {
      fileName: 'draft_v3.docx',
      saveImage: async (data, type, i) => { saved.push([data.length, type, i]); return `/api/files/img${i}`; },
    });
    assert.equal(out.title, 'Bubble CPAP in Kenyan Newborn Units: a stepped-wedge trial');
    assert.ok(!out.html.includes('stepped-wedge trial</h1>'), 'the title is not repeated in the body');
    assert.match(out.html, /<h1>Introduction<\/h1>/);
    assert.match(out.html, /<table>/);
    assert.match(out.html, /<img alt="Unit layout" src="\/api\/files\/img1"/);
    assert.match(out.html, /<p><em>Figure 1\. Unit layout<\/em><\/p>/);
    assert.match(out.html, /Coverage was 78%/);
    assert.ok(!out.html.includes('60%'), 'deleted text is dropped');
    assert.deepEqual(saved, [[PNG.length, 'image/png', 1]]);
    assert.equal(out.type, 'Article');
    const r = out.report;
    assert.equal(r.comments, 1);
    assert.equal(r.trackedChanges, 2);
    assert.equal(r.tables, 1);
    assert.equal(r.images, 1);
    assert.equal(r.references, 2);
    assert.equal(r.referenceManager.zotero, 1);
    assert.ok(r.warnings.includes('Tracked changes were accepted.'));
    assert.ok(r.warnings.some((w) => /1 comment was not imported/.test(w)));
  });

  it('prefers the document Title property, and falls back to the file name', async () => {
    const withCore = await convertDocx(await buildDocx({ coreTitle: 'TOTO-CARE trial protocol paper' }));
    assert.equal(withCore.title, 'TOTO-CARE trial protocol paper');
    const noTitle = await convertDocx(await buildDocx({ title: '' }), { fileName: 'kmc_coverage_paper.docx' });
    assert.ok(noTitle.title.length > 0);
  });

  it('helpers: type guess, title removal, report, tidy', () => {
    assert.equal(guessManuscriptType('Bubble CPAP: a systematic review and meta-analysis'), 'Review Article');
    assert.equal(guessManuscriptType('Neonatal outcomes', 'Dear Editor, we read with interest'), 'Letter to Editor');
    assert.equal(removeTitleBlock('<h1>My title</h1><p>Body</p>', 'My title'), '<p>Body</p>');
    assert.equal(cleanHtml('<p></p><p>Text</p><a id="_Toc1"></a>'), '<p>Text</p>');
    const s = summarizeHtml('<h1>Intro</h1><p>a b c</p><h2>References</h2><ol><li>x</li><li>y</li></ol>');
    assert.equal(s.references, 2);
    assert.equal(s.headings, 2);
  });

  it('picks up the abstract, keywords and research field for the details step', () => {
    const html = '<p>Authors</p><h2>Abstract</h2><p><strong>Background:</strong> Neonatal mortality remains high in Kenyan county hospitals.</p><p><strong>Methods:</strong> A stepped-wedge trial in 12 units.</p><p>Keywords: bubble CPAP; neonatal care, Kenya · low-resource settings</p><h1>Introduction</h1><p>Body text.</p>';
    const abstract = extractAbstract(html);
    assert.match(abstract, /^Background: Neonatal mortality remains high/);
    assert.match(abstract, /Methods: A stepped-wedge trial in 12 units\.$/);
    assert.ok(!/Keywords|Body text/.test(abstract));
    assert.deepEqual(extractKeywords(html), ['bubble CPAP', 'neonatal care', 'Kenya', 'low-resource settings']);
    assert.equal(extractAbstract('<p>Abstract: We studied kangaroo mother care coverage in five Kenyan counties over two years.</p>'), 'We studied kangaroo mother care coverage in five Kenyan counties over two years.');
    assert.equal(extractAbstract('<h1>Introduction</h1><p>No abstract here at all in this document.</p>'), '');
    assert.deepEqual(extractKeywords('<p><strong>Key words</strong></p><p>malaria, Kisumu</p>'), ['malaria', 'Kisumu']);
    assert.deepEqual(extractKeywords('<p>Nothing</p>', 'neonatology; CPAP'), ['neonatology', 'CPAP']);
    assert.equal(extractField('<p>Research field: Neonatology.</p>'), 'Neonatology');
    assert.equal(extractField('<p>x</p>', { subject: 'Public Health' }), 'Public Health');
    assert.equal(extractField('<p>x</p>'), '');
  });

  it('reads the authors from the title page (#272)', async () => {
    const out = await convertDocx(await buildDocx());
    assert.deepEqual(out.authors.map((a) => a.name), ['Justinah Kavata Maluni', 'Joy Owango']);
    assert.equal(out.report.authors, 2);
  });

  it('finds the typed references and their numbered citations (#271)', async () => {
    const out = await convertDocx(await buildDocx());
    const refs = out.references;
    assert.equal(refs.source, 'typed', 'a Zotero field without item data is ignored');
    assert.equal(refs.references.length, 2);
    assert.equal(refs.references[0].doi, '10.1016/s0140-6736(20)00001-1');
    assert.equal(refs.references[1].title, 'Kangaroo Mother Care coverage in Kenya');
    assert.equal(out.report.referenceSource, 'typed');
  });

  it('reads Zotero citations from a real conversion and links them in the text (#271)', async () => {
    const item = (id, family, year, title) => ({ id, uris: [`http://zotero.org/users/1/items/${id}`], itemData: { type: 'article-journal', title, author: [{ family, given: 'Ann' }], issued: { 'date-parts': [[year]] }, 'container-title': 'Lancet' } });
    const field = (items, text) => {
      const instr = ` ADDIN ZOTERO_ITEM CSL_CITATION ${JSON.stringify({ citationItems: items, properties: { plainCitation: text } })} `
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      return `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve">${instr}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${text}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    };
    const zip = await JSZip.loadAsync(await buildDocx());
    let xml = await zip.file('word/document.xml').async('string');
    xml = xml.replace(/<w:p><w:r><w:fldChar[\s\S]*?<\/w:p>/, `<w:p><w:r><w:t xml:space="preserve">Deaths fell </w:t></w:r>${field([item(1, 'Smith', 2020, 'Bubble CPAP in low-resource settings'), item(2, 'Ochieng', 2021, 'Kangaroo Mother Care coverage in Kenya')], '(Smith, 2020; Ochieng, 2021)')}<w:r><w:t>.</w:t></w:r></w:p>`);
    zip.file('word/document.xml', xml);
    const out = await convertDocx(await zip.generateAsync({ type: 'nodebuffer' }));
    assert.equal(out.references.source, 'zotero');
    assert.equal(out.references.references.length, 2);
    assert.match(out.html, /Deaths fell \(Smith, 2020; Ochieng, 2021\)\./, 'mammoth keeps the citation text');
    const { linkCitations, findReferenceList } = await import('../src/lib/reference-import.js');
    const pubs = new Map(out.references.references.map((r, i) => [r.key, { id: `p${i}`, ...r }]));
    const list = findReferenceList(out.html);
    const linked = linkCitations(out.html.slice(0, list.start), { style: out.references.style, pubs, clusters: out.references.clusters });
    assert.equal(linked.linked, 1);
    assert.equal(linked.unlinked, 0);
    assert.match(linked.html, /\(<span data-citation-id="p0"[^>]*>Smith, 2020<\/span>; <span data-citation-id="p1"[^>]*>Ochieng, 2021<\/span>\)/);
  });

  it('the route and storage are wired', () => {
    const route = readFileSync('src/app/api/manuscripts/import/route.js', 'utf8');
    assert.match(route, /module: 'MANUSCRIPT_IMAGE'/);
    assert.match(route, /module: 'MANUSCRIPT_DOCUMENT'/);
    assert.match(route, /prisma\.manuscript\.delete/, 'a failed conversion leaves no empty draft');
    const policy = readFileSync('src/lib/storage/policy.js', 'utf8');
    assert.match(policy, /MANUSCRIPT_IMAGE: \{\n[^}]*visibility: 'PUBLIC'/);
  });
});
