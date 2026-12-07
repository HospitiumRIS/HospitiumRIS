import test from 'node:test';
import assert from 'node:assert/strict';
import {
  readFields,
  readManagerCitations,
  findReferenceList,
  parseReferenceText,
  detectCitationStyle,
  extractReferences,
  linkCitations,
  buildReferenceList,
  matchAuthorYear,
  referenceKey,
  titleSimilarity,
  displayName,
} from '../src/lib/reference-import.js';

const xmlEscape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// A complex field split over several instrText runs, as Word writes it.
const complexField = (instr, result) => {
  const half = Math.floor(instr.length / 2);
  return `<w:r><w:fldChar w:fldCharType="begin"/></w:r>`
    + `<w:r><w:instrText xml:space="preserve">${xmlEscape(instr.slice(0, half))}</w:instrText></w:r>`
    + `<w:r><w:instrText xml:space="preserve">${xmlEscape(instr.slice(half))}</w:instrText></w:r>`
    + `<w:r><w:fldChar w:fldCharType="separate"/></w:r>`
    + `<w:r><w:t>${xmlEscape(result)}</w:t></w:r>`
    + `<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
};

const csl = (id, family, year, title, doi) => ({
  id,
  uris: [`http://zotero.org/users/1/items/${id}`],
  itemData: { type: 'article-journal', title, author: [{ family, given: 'Ann' }, { family: 'Otieno', given: 'Peter' }], issued: { 'date-parts': [[year]] }, 'container-title': 'Lancet', volume: '10', page: '1-9', DOI: doi },
});

const zotero = (items, text) => complexField(`ADDIN ZOTERO_ITEM CSL_CITATION ${JSON.stringify({ citationID: 'x', properties: { formattedCitation: text, plainCitation: text }, citationItems: items })}`, text);
const mendeley = (items, text) => complexField(`ADDIN CSL_CITATION ${JSON.stringify({ citationItems: items, mendeley: { formattedCitation: text } })}`, text);

const docXml = (body) => `<w:document><w:body><w:p>${body}</w:p></w:body></w:document>`;

test('readFields joins split instructions and keeps the result text', () => {
  const fields = readFields(docXml(`<w:r><w:t>Before </w:t></w:r>${complexField('PAGE \\* MERGEFORMAT', '3')}<w:fldSimple w:instr=" DATE "><w:r><w:t>today</w:t></w:r></w:fldSimple>`));
  assert.deepEqual(fields.map((f) => [f.instr, f.result]), [['PAGE \\* MERGEFORMAT', '3'], ['DATE', 'today']]);
});

test('Zotero and Mendeley citations become references with exact metadata', () => {
  const xml = docXml(
    `<w:r><w:t>Malaria is common </w:t></w:r>${zotero([csl(1, 'Wanjiru', 2020, 'Malaria in Kenya', '10.1000/ABC.1')], '(Wanjiru et al., 2020)')}`
    + `<w:r><w:t> and rising </w:t></w:r>${zotero([csl(1, 'Wanjiru', 2020, 'Malaria in Kenya', '10.1000/abc.1'), csl(2, 'Kamau', 2019, 'Bed nets', null)], '(Wanjiru et al., 2020; Kamau et al., 2019)')}`,
  );
  const clusters = readManagerCitations(xml);
  assert.equal(clusters.length, 2);
  assert.equal(clusters[0].manager, 'zotero');
  assert.equal(clusters[0].items[0].title, 'Malaria in Kenya');
  assert.deepEqual(clusters[0].items[0].authors, ['Ann Wanjiru', 'Peter Otieno']);
  assert.equal(clusters[0].items[0].doi, '10.1000/abc.1');
  assert.equal(clusters[0].items[0].pages, '1–9');

  const out = extractReferences({ documentXml: xml, html: '<p>Malaria is common (Wanjiru et al., 2020) and rising (Wanjiru et al., 2020; Kamau et al., 2019)</p>' });
  assert.equal(out.source, 'zotero');
  assert.equal(out.references.length, 2, 'the same item cited twice is one reference');
  assert.deepEqual(out.clusters.map((c) => c.keys.length), [1, 2]);

  const m = readManagerCitations(docXml(mendeley([{ id: 'ITEM-1', itemData: { title: 'Cholera', author: [{ family: 'Achieng', given: 'M' }], issued: { 'date-parts': [[2018]] } } }], '[1]')));
  assert.equal(m[0].manager, 'mendeley');
  assert.equal(m[0].text, '[1]');
});

test('EndNote citations are read from the field, including encoded field data', () => {
  const record = '<record><rec-number>7</rec-number><ref-type name="Journal Article">17</ref-type><contributors><authors><author><style face="normal">Mwangi, Grace</style></author></authors></contributors><titles><title><style face="normal">Typhoid outbreaks</style></title><secondary-title>BMJ</secondary-title></titles><dates><year>2017</year></dates><volume>4</volume><pages>10-12</pages><electronic-resource-num>10.1136/bmj.x9</electronic-resource-num></record>';
  const en = `<EndNote><Cite><Author>Mwangi</Author><Year>2017</Year><RecNum>7</RecNum><DisplayText>(Mwangi, 2017)</DisplayText>${record}</Cite></EndNote>`;
  const inline = readManagerCitations(docXml(complexField(`ADDIN EN.CITE ${en}`, '(Mwangi, 2017)')));
  assert.equal(inline[0].manager, 'endnote');
  assert.deepEqual(inline[0].items[0].authors, ['Grace Mwangi']);
  assert.equal(inline[0].items[0].title, 'Typhoid outbreaks');
  assert.equal(inline[0].items[0].doi, '10.1136/bmj.x9');

  const data = Buffer.from(en).toString('base64');
  const encoded = `<w:r><w:fldChar w:fldCharType="begin"><w:fldData xml:space="preserve">${data}</w:fldData></w:fldChar></w:r><w:r><w:instrText> ADDIN EN.CITE </w:instrText></w:r>`
    + `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> ADDIN EN.CITE.DATA </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`
    + '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>(Mwangi, 2017)</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>';
  const viaData = readManagerCitations(docXml(encoded));
  assert.equal(viaData.length, 1);
  assert.equal(viaData[0].items[0].year, 2017);
  assert.equal(viaData[0].text, '(Mwangi, 2017)');
});

test('the typed reference list is found after a heading or a bold "References" paragraph', () => {
  const html = '<h1>Intro</h1><p>Text [1].</p><h2>References</h2><ol><li>Smith J. A. B.</li><li>Second ref here.</li></ol><h2>Appendix</h2><p>x</p>';
  const list = findReferenceList(html);
  assert.equal(list.entries.length, 2);
  assert.equal(list.entries[1].number, 2);
  assert.ok(html.slice(list.end).startsWith('<h2>Appendix'));

  const bold = '<p>Body.</p><p><strong>REFERENCES</strong></p><p>1. Wanjiru A, Otieno P. Malaria in Kenya. Lancet. 2020;10(2):1-9.</p><p>2. Kamau B. Bed nets in Kisumu. BMJ. 2019;3:4-5.</p>';
  const list2 = findReferenceList(bold);
  assert.equal(list2.entries.length, 2);
  assert.equal(list2.entries[0].number, 1);
  assert.equal(findReferenceList('<p>No list here</p>'), null);
});

test('typed references are parsed: APA and Vancouver', () => {
  const apa = parseReferenceText('Wanjiru, A., Otieno, P. K., & Kamau, B. (2020). Malaria in western Kenya: a cohort study. The Lancet, 395(3), 45-67. https://doi.org/10.1016/S0140-6736(20)30001-1');
  assert.deepEqual(apa.authors, ['A. Wanjiru', 'P. K. Otieno', 'B. Kamau']);
  assert.equal(apa.year, 2020);
  assert.equal(apa.title, 'Malaria in western Kenya: a cohort study');
  assert.equal(apa.journal, 'The Lancet');
  assert.equal(apa.volume, '395');
  assert.equal(apa.issue, '3');
  assert.equal(apa.pages, '45–67');
  assert.equal(apa.doi, '10.1016/s0140-6736(20)30001-1');

  const van = parseReferenceText('12. Wanjiru A, Otieno PK, Kamau B, et al. Malaria in western Kenya. Lancet. 2020;395(3):45-67. doi:10.1016/x.2020.1');
  assert.deepEqual(van.authors, ['A Wanjiru', 'PK Otieno', 'B Kamau']);
  assert.equal(van.title, 'Malaria in western Kenya');
  assert.equal(van.journal, 'Lancet');
  assert.equal(van.year, 2020);
  assert.equal(van.volume, '395');
  assert.equal(van.pages, '45–67');
  assert.equal(van.doi, '10.1016/x.2020.1');
});

test('citation style is detected from the text', () => {
  assert.equal(detectCitationStyle('<p>As shown [1, 2] and [3–5].</p>'), 'numeric');
  assert.equal(detectCitationStyle('<p>As shown<sup>1,2</sup> before<sup>3</sup>.</p>'), 'numeric');
  assert.equal(detectCitationStyle('<p>As shown (Smith et al., 2020; Lee, 2019).</p>'), 'author-year');
});

const pub = (id, family, year, extra = {}) => ({ id, title: `Paper ${id}`, authors: [`Ann ${family}`], year, journal: 'Lancet', ...extra });

test('numeric citations link to the numbered references, ranges included', () => {
  const refs = [1, 2, 3, 4].map((n) => ({ key: `k${n}`, number: n }));
  const pubs = new Map(refs.map((r) => [r.key, pub(`p${r.number}`, 'X', 2020)]));
  const r = linkCitations('<p>Seen before [1] and [2–4].</p><p>Also<sup>1,3</sup> and [9].</p>', { style: 'numeric', pubs, refs });
  assert.equal(r.linked, 3);
  assert.equal(r.unlinked, 1, '[9] is not in the list');
  assert.deepEqual([...r.cited].sort(), ['p1', 'p2', 'p3', 'p4']);
  assert.match(r.html, /\[<span data-citation-id="p2"[^>]*>2<\/span>–<span data-citation-id="p4"[^>]*>4<\/span>\]/);
  assert.match(r.html, /<sup><span data-citation-id="p1"[^>]*>1<\/span>,<span data-citation-id="p3"/);
  assert.match(r.html, /\[9\]/);
});

test('author–year citations link by family name and year, with a/b letters', () => {
  const refs = [
    { key: 'a', authors: ['Ann Wanjiru'], year: 2020 },
    { key: 'b', authors: ['Ben Kamau'], year: 2019 },
    { key: 'c', authors: ['Ben Kamau'], year: 2019 },
  ];
  assert.equal(matchAuthorYear('Wanjiru et al., 2020', refs).key, 'a');
  assert.equal(matchAuthorYear('Kamau, 2019b', refs).key, 'c');
  assert.equal(matchAuthorYear('Kamau, 2019', refs), null, 'ambiguous without a letter');
  const pubs = new Map([['a', pub('pa', 'Wanjiru', 2020)], ['b', pub('pb', 'Kamau', 2019)], ['c', pub('pc', 'Kamau', 2019)]]);
  const r = linkCitations('<p>Rising (Wanjiru et al., 2020; Kamau, 2019a) but not (Nobody, 2001) nor (2020).</p>', { style: 'author-year', pubs, refs });
  assert.equal(r.linked, 1);
  assert.equal(r.unlinked, 1);
  assert.match(r.html, /\(<span data-citation-id="pa"[^>]*>Wanjiru et al\., 2020<\/span>; <span data-citation-id="pb"[^>]*>Kamau, 2019a<\/span>\)/);
});

test('reference-manager citations are linked where their text appears, in order', () => {
  const pubs = new Map([['a', pub('pa', 'Wanjiru', 2020)], ['b', pub('pb', 'Kamau', 2019)]]);
  const clusters = [
    { text: '(Wanjiru et al., 2020)', keys: ['a'] },
    { text: 'missing citation', keys: ['a'] },
    { text: '(Wanjiru et al., 2020; Kamau et al., 2019)', keys: ['a', 'b'] },
    { text: '[1,2]', keys: ['a', 'b'] },
  ];
  const html = '<p>Common (Wanjiru et al., 2020) &amp; rising (Wanjiru et al., 2020; Kamau et al., 2019). Also [1,2].</p>';
  const r = linkCitations(html, { style: 'author-year', pubs, clusters });
  assert.equal(r.linked, 3);
  assert.equal(r.unlinked, 1);
  assert.match(r.html, /Common <span data-citation-id="pa"[^>]*>\(Wanjiru et al\., 2020\)<\/span> &amp; rising \(<span data-citation-id="pa"[^>]*>Wanjiru et al\., 2020<\/span>; <span data-citation-id="pb"/);
  assert.match(r.html, /\[<span data-citation-id="pa"[^>]*>1<\/span>,<span data-citation-id="pb"[^>]*>2<\/span>\]/);
  // The citation data is valid JSON the editor can read back.
  const attr = r.html.match(/data-citation-data="([^"]*)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  assert.equal(JSON.parse(attr).id, 'pa');
});

test('a typed list end to end: extract, link, rebuild', () => {
  const html = '<p>Malaria is rising [1] and nets help [2].</p><h2>References</h2><ol><li>Wanjiru A, Otieno P. Malaria in Kenya. Lancet. 2020;10:1-9.</li><li>Kamau B. Bed nets in Kisumu. BMJ. 2019;3:4-5. doi:10.1136/bmj.1</li></ol>';
  const out = extractReferences({ documentXml: '', html });
  assert.equal(out.source, 'typed');
  assert.equal(out.style, 'numeric');
  assert.equal(out.references.length, 2);
  assert.equal(out.references[1].doi, '10.1136/bmj.1');
  const pubs = new Map(out.references.map((r, i) => [r.key, { id: `p${i + 1}`, ...r }]));
  const list = findReferenceList(html);
  const linked = linkCitations(html.slice(0, list.start), { style: out.style, pubs, refs: out.references });
  assert.equal(linked.linked, 2);
  const rebuilt = buildReferenceList([...pubs.values()], 'numeric');
  assert.match(rebuilt, /^<h2>References<\/h2><p[^>]*><strong[^>]*>1\.<\/strong> Wanjiru A, Otieno P\. Malaria in Kenya\. Lancet\. 2020;10:1–9\.<\/p>/);
});

test('helpers: keys, similarity and names', () => {
  assert.equal(referenceKey({ doi: 'https://doi.org/10.1000/ABC.' }), 'doi:10.1000/abc');
  assert.equal(referenceKey({ title: 'Malaria: in Kenya!', year: 2020 }), 't:malaria in kenya|2020');
  assert.ok(titleSimilarity('Malaria in western Kenya: a cohort study', 'Malaria in Western Kenya — A cohort study.') > 0.95);
  assert.ok(titleSimilarity('Malaria in Kenya', 'Cholera in Uganda') < 0.5);
  assert.equal(displayName('Smith, John'), 'John Smith');
  assert.equal(displayName('Smith JA'), 'JA Smith');
  assert.equal(displayName('John Smith'), 'John Smith');
});

test('the references route is wired: creator only, once, library + folder + citations', async () => {
  const { readFileSync } = await import('node:fs');
  const route = readFileSync('src/app/api/manuscripts/[manuscriptId]/import/references/route.js', 'utf8');
  assert.match(route, /manuscript\.createdBy !== auth\.user\.id/);
  assert.match(route, /referencesImport\) return NextResponse\.json\([^)]*status: 409/);
  assert.match(route, /addPublicationToUserLibrary/);
  assert.match(route, /libraryFolderPublication\.upsert/);
  assert.match(route, /manuscriptCitation\.upsert/);
  assert.match(route, /userId: user\.id/, 'an existing folder must be the caller\'s');
});
