import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  authorLine,
  issueText,
  metaLine,
  publicationIssues,
  shortTitle,
  summaryCounts,
  summaryFromPublications,
  summaryFromResponse,
  summaryHeadline,
  summaryLine,
} from '../src/lib/import-summary.js';

const full = { title: 'Malaria adherence in western Kenya', authors: ['Otieno J', 'Wanjiku M', 'Kamau P'], journal: 'Malaria Journal', year: 2025, type: 'article' };
const noJournal = { title: 'Cost of hypertension care', authors: ['Mutua D'], journal: '', year: 2024, type: 'article' };

describe('import summary: one publication (#225)', () => {
  it('writes authors, journal and year as one line', () => {
    assert.equal(metaLine(full), 'Otieno J, Wanjiku M, Kamau P · Malaria Journal · 2025');
    assert.equal(metaLine(noJournal), 'Mutua D · Journal not given · 2024');
    assert.equal(authorLine(['A', 'B', 'C', 'D']), 'A, B, C et al.');
    assert.equal(authorLine([{ given: 'Jane', family: 'Otieno' }]), 'Jane Otieno');
    assert.equal(authorLine('Otieno J; Kamau P'), 'Otieno J, Kamau P');
  });
  it('flags a missing journal (articles only), year or authors', () => {
    assert.deepEqual(publicationIssues(full), []);
    assert.deepEqual(publicationIssues(noJournal), ['journal name']);
    assert.deepEqual(publicationIssues({ title: 'Book', type: 'book', year: 2020, authors: ['X'] }), []);
    assert.deepEqual(publicationIssues({ title: 'Bare' }), ['journal name', 'year', 'authors']);
    assert.equal(issueText(['journal name']), 'Saved without a journal name. Add it from your library.');
    assert.equal(issueText([]), '');
  });
  it('shortens long titles for skipped lines', () => {
    assert.equal(shortTitle('Mobile phone reminders for antenatal care attendance: a cluster randomised trial'), 'Mobile phone reminders for antenatal care attendance: a clus…');
    assert.equal(shortTitle('Short'), 'Short');
  });
});

describe('import summary: from the import API (#225)', () => {
  const sent = [full, { title: 'Already there' }, noJournal, { title: '' }];
  it('uses the added, skipped and failed lists', () => {
    const s = summaryFromResponse({
      added: [{ index: 0, id: 'a', ...full }, { index: 2, id: 'c', ...noJournal }],
      skipped: [{ index: 1, id: 'b', title: 'Already there', reason: 'IN_LIBRARY' }],
      failed: [{ index: 3, title: null, reason: 'Missing title' }],
    }, { source: 'BibTeX', sent });
    assert.deepEqual(summaryCounts(s), { added: 2, skipped: 1, failed: 1, needsLook: 1 });
    assert.equal(s.source, 'BibTeX');
    assert.equal(s.failed[0].title, 'Untitled publication');
    assert.equal(summaryHeadline(s), '2 publications added to your library');
    assert.equal(summaryLine(s), '2 added · 1 already in your library, skipped · 1 could not be added · 1 needs a look');
  });
  it('still reads older responses (publications and warnings)', () => {
    const s = summaryFromResponse({
      publications: [{ id: 'a', ...full }],
      warnings: ['Publication 2: Already in your library', 'Publication 4: Missing title'],
    }, { sent });
    assert.deepEqual(summaryCounts(s), { added: 1, skipped: 1, failed: 1, needsLook: 0 });
    assert.equal(s.skipped[0].title, 'Already there');
    assert.equal(s.failed[0].reason, 'Missing title');
  });
});

describe('import summary: headline when nothing was added (#225)', () => {
  it('says what happened', () => {
    assert.equal(summaryHeadline(summaryFromPublications({ skipped: [full] })), 'Already in your library');
    assert.equal(summaryHeadline(summaryFromPublications({ skipped: [full, noJournal] })), 'All already in your library');
    assert.equal(summaryHeadline(summaryFromPublications({ failed: [{ publication: full, reason: 'x' }] })), 'Nothing was added');
    assert.equal(summaryHeadline(summaryFromPublications({ added: [full] })), '1 publication added to your library');
    assert.equal(summaryLine(summaryFromPublications({ added: [noJournal] })), '1 added · 1 needs a look');
  });
});

describe('import page: no bottom results card or alert() (#225)', () => {
  it('the results card is gone and the page shows the completion screen', () => {
    assert.equal(existsSync('src/components/Publications/ImportResults.jsx'), false);
    const page = readFileSync('src/app/researcher/publications/import/page.js', 'utf8');
    const main = readFileSync('src/components/Publications/ImportPublications.jsx', 'utf8');
    assert.doesNotMatch(page, /alert\(/);
    assert.doesNotMatch(main, /ImportResults/);
    assert.match(main, /<ImportComplete /);
    assert.match(main, /\/researcher\/publications\/manage/);
  });
  it('every source tab reports its outcome', () => {
    for (const tab of ['PubMed', 'Doi', 'OpenAlex', 'Research4Life', 'Bibtex', 'Zotero', 'EndNote', 'Mendeley', 'CiteReady']) {
      const src = readFileSync(`src/components/Publications/ImportTabs/${tab}Import.jsx`, 'utf8');
      assert.match(src, /onImportComplete\?\.\(summaryFrom/, tab);
      assert.doesNotMatch(src, /onImportSuccess/, tab);
    }
  });
  it('the import API returns what happened to each publication', () => {
    const api = readFileSync('src/app/api/publications/import/route.js', 'utf8');
    for (const key of ['added,', 'skipped,', 'failed,']) assert.ok(api.includes(key), key);
  });
});
