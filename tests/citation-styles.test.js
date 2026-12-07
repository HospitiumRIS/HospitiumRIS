import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CITATION_STYLES,
  STYLE_GROUPS,
  formatInline,
  formatReference,
  getStyle,
  inlineExample,
  isNumericStyle,
  parseName,
  referenceToHtml,
  referenceToText,
  sortReferences,
} from '../src/utils/citationStyles.js';
import { formatCitationAPA, formatCitationVancouver, getCitationStyles } from '../src/utils/citationFormatters.js';
import { distinctTags, shortAuthors, sourceDetails } from '../src/utils/citationDisplay.js';

const bohren = {
  title: 'The Mistreatment of Women during Childbirth in Health Facilities Globally: A Mixed-Methods Systematic Review',
  authors: ['Meghan A. Bohren', 'Joshua P. Vogel', 'Erin C. Hunter', 'Olha Lutsiv', 'Suprita K. Makh', 'João Paulo Souza', 'Carolina Aguiar'],
  journal: 'PLOS Medicine', year: 2015, volume: '12', issue: '6', pages: 'e1001847', doi: '10.1371/journal.pmed.1001847', type: 'journal',
};
const campbell = {
  title: 'Strategies for reducing maternal mortality: getting on with what works',
  authors: ['Oona MR Campbell', 'Wendy J Graham'], journal: 'The Lancet', year: 2006, volume: '368', pages: '1284-1299', doi: '10.1016/S0140-6736(06)69381-1', type: 'journal',
};

test('16 styles in three groups, each with a label and working formatters', () => {
  assert.equal(CITATION_STYLES.length, 16);
  assert.deepEqual(STYLE_GROUPS.map((g) => g.id), ['author-date', 'numbered', 'humanities']);
  for (const s of CITATION_STYLES) {
    assert.ok(STYLE_GROUPS.some((g) => g.id === s.group), s.id);
    const ref = formatReference(bohren, s.id);
    assert.ok(ref.includes('Mistreatment of Women'), `${s.id} reference has the title`);
    assert.ok(!/\.\.(?!\.)/.test(referenceToText(ref)), `${s.id} has no doubled full stops: ${ref}`);
    assert.ok(formatInline(bohren, s.id, { number: 2 }).text.length > 0);
    assert.ok(inlineExample(s.id));
  }
  // The old ids keep working, unknown ones fall back to APA
  ['APA', 'MLA', 'Chicago', 'Harvard', 'Vancouver', 'IEEE', 'AMA'].forEach((id) => assert.equal(getStyle(id).id, id));
  assert.equal(getStyle('nonsense').id, 'APA');
  assert.equal(getCitationStyles().length, 16);
});

test('the double-dot bugs from the screenshots are gone', () => {
  const apa = formatReference(bohren, 'APA');
  assert.match(apa, /^Bohren, M\. A\., Vogel, J\. P\., /);
  assert.ok(!apa.includes('et al..'));
  assert.match(formatReference(campbell, 'APA'), /^Campbell, O\. M\. R\., & Graham, W\. J\. \(2006\)\. /);
  // Italic markup renders as <em>, not asterisks
  assert.match(referenceToHtml(formatReference(campbell, 'APA')), /<em>The Lancet<\/em>, <em>368<\/em>, 1284–1299\. <a href="https:\/\/doi\.org\/10\.1016\/S0140-6736\(06\)69381-1"/);
  assert.match(referenceToHtml(formatReference(campbell, 'Nature')), /<em>The Lancet<\/em> <strong>368<\/strong>, 1284–1299 \(2006\)\./);
});

test('in-text citations by style', () => {
  assert.equal(formatInline(campbell, 'APA').text, '(Campbell & Graham, 2006)');
  assert.equal(formatInline(bohren, 'APA').text, '(Bohren et al., 2015)');
  assert.equal(formatInline(campbell, 'Harvard').text, '(Campbell and Graham 2006)');
  assert.equal(formatInline(campbell, 'MLA').text, '(Campbell and Graham)');
  assert.equal(formatInline({ ...campbell, pageNumbers: '12' }, 'APA').text, '(Campbell & Graham, 2006, p. 12)');
  assert.equal(formatInline({ ...campbell, suppressAuthor: true }, 'APA').text, '(2006)');
  assert.equal(formatInline({ ...campbell, prefix: 'see' }, 'APA').text, '(see Campbell & Graham, 2006)');
  assert.deepEqual(formatInline(campbell, 'Vancouver', { number: 4 }), { text: '[4]', superscript: false });
  assert.deepEqual(formatInline(campbell, 'Nature', { number: 4 }), { text: '4', superscript: true });
  assert.deepEqual(formatInline(campbell, 'Science', { number: 4 }), { text: '(4)', superscript: false });
  // Inside a group written by hand: no brackets of its own
  assert.equal(formatInline(campbell, 'APA', { bare: true }).text, 'Campbell & Graham, 2006');
  assert.equal(formatInline(campbell, 'IEEE', { number: 2, bare: true }).text, '2');
});

test('reference list order: citation order for numbered styles, author then year otherwise', () => {
  const list = [bohren, campbell, { ...campbell, authors: ['Ann Achieng'], title: 'A' }];
  assert.deepEqual(sortReferences(list, 'Vancouver').map((c) => c.authors[0]), ['Meghan A. Bohren', 'Oona MR Campbell', 'Ann Achieng']);
  assert.deepEqual(sortReferences(list, 'APA').map((c) => c.authors[0]), ['Ann Achieng', 'Meghan A. Bohren', 'Oona MR Campbell']);
  assert.ok(isNumericStyle('Lancet'));
  assert.ok(!isNumericStyle('Cell'));
});

test('names in every form', () => {
  assert.deepEqual(parseName('Smith, John A.'), { given: ['John', 'A'], family: 'Smith' });
  assert.deepEqual(parseName('Smith JA'), { given: ['J', 'A'], family: 'Smith' });
  assert.deepEqual(parseName('J.A. Smith'), { given: ['J', 'A'], family: 'Smith' });
  assert.deepEqual(parseName('Johan van der Merwe'), { given: ['Johan'], family: 'van der Merwe' });
  assert.deepEqual(parseName('World Health Organization').family, 'Organization');
  assert.match(formatReference({ title: 'T', authors: ['Jean-Paul Sartre'], year: 2000 }, 'APA'), /^Sartre, J\.-P\. \(2000\)/);
});

test('the old formatter functions now use the registry', () => {
  assert.equal(formatCitationAPA(campbell, 'inline'), '(Campbell & Graham, 2006)');
  assert.equal(formatCitationVancouver(campbell, 'inline', 3), '[3]');
  assert.match(formatCitationVancouver(campbell, 'bibliography'), /^Campbell OMR, Graham WJ\. Strategies/);
});

test('library and sources displays show only real details', () => {
  const many = Array.from({ length: 60 }, (_, i) => `Author ${i}`);
  assert.equal(shortAuthors(many), 'Author 0, Author 1, Author 2, Author 3, Author 4, Author 5 et al. (+54)');
  assert.equal(sourceDetails(bohren), 'PLOS Medicine · 12(6) · e1001847');
  assert.equal(sourceDetails({ journal: 'BMJ' }), 'BMJ');
  assert.deepEqual(distinctTags({ source: 'Word import', type: 'article', tags: ['word import', 'article', 'neonatal-care', 'kenya', 'more'] }), ['neonatal-care', 'kenya']);
});

test('no invented publishers or journals left in the citation code', async () => {
  const { readFileSync } = await import('node:fs');
  const files = [
    'src/app/researcher/publications/collaborate/edit/[id]/components/CitationLibraryModal.jsx',
    'src/app/api/citations/route.js',
    'src/app/api/manuscripts/[manuscriptId]/citations/route.js',
  ];
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    assert.ok(!/Journal of Medical Technology|Academic Press/.test(src), f);
  }
  const page = readFileSync('src/app/researcher/publications/collaborate/edit/[id]/page.js', 'utf8');
  assert.ok(!/Citation Style: APA/.test(page), 'the seven style items are replaced by the side menu');
  assert.match(page, /STYLE_GROUPS\.flatMap/);
});
