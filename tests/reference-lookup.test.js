import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveReferences, STATUS } from '../src/lib/reference-lookup.js';

const json = (body, ok = true) => ({ ok, json: async () => body });

const fakeFetch = (calls) => async (url) => {
  calls.push(url);
  if (url.startsWith('https://api.crossref.org/works/10.1000%2Fknown')) {
    return json({ message: { title: ['Malaria in western Kenya'], author: [{ given: 'Ann', family: 'Wanjiru' }], issued: { 'date-parts': [[2020]] }, 'container-title': ['Lancet'], volume: '395', page: '45-67', DOI: '10.1000/KNOWN', type: 'journal-article' } });
  }
  if (url.startsWith('https://api.crossref.org/')) return json({}, false);
  if (url.startsWith('https://api.openalex.org/works/doi:')) return json({}, false);
  if (url.startsWith('https://api.openalex.org/works?search=Bed%20nets')) {
    return json({ results: [
      { display_name: 'Something else entirely', publication_year: 2019 },
      { display_name: 'Bed nets and malaria in Kisumu County', publication_year: 2019, authorships: [{ author: { display_name: 'Ben Kamau' } }], doi: 'https://doi.org/10.2000/nets', primary_location: { source: { display_name: 'BMJ' } }, biblio: { volume: '3', first_page: '4', last_page: '5' } },
    ] });
  }
  return json({ results: [{ display_name: 'A loosely related paper', publication_year: 2018 }] });
};

test('references are completed by DOI, by confident title match, or flagged', async () => {
  const calls = [];
  const refs = [
    { key: 'a', origin: 'typed', title: 'Malaria in Kenya', doi: '10.1000/known', authors: ['A Wanjiru'], year: 2020, text: 'typed a' },
    { key: 'b', origin: 'typed', title: 'Bed nets and malaria in Kisumu County', year: 2019, authors: [], text: 'typed b' },
    { key: 'c', origin: 'typed', title: 'Cholera in the Lake Victoria basin', year: 2018, authors: ['C Achieng'], journal: 'Typed J', text: 'typed c' },
    { key: 'd', origin: 'manager', title: 'From Zotero', authors: ['Z'], year: 2001 },
  ];
  const out = await resolveReferences(refs, { fetchImpl: fakeFetch(calls) });
  assert.deepEqual(out.map((r) => r.status), [STATUS.DOI, STATUS.TITLE, STATUS.REVIEW, STATUS.MANAGER]);
  assert.equal(out[0].title, 'Malaria in western Kenya');
  assert.equal(out[0].pages, '45–67');
  assert.equal(out[0].text, 'typed a', 'the typed text is kept');
  assert.equal(out[1].doi, '10.2000/nets');
  assert.equal(out[1].pages, '4–5');
  assert.equal(out[2].journal, 'Typed J', 'no confident match: kept as typed');
  assert.ok(!calls.some((u) => u.includes('From%20Zotero')), 'manager references are not looked up');
  assert.ok(calls.some((u) => u.includes('filter=publication_year:2018-2020')));
});

test('the time budget leaves the rest as typed', async () => {
  const slow = async () => { await new Promise((r) => setTimeout(r, 30)); return json({}, false); };
  const refs = Array.from({ length: 6 }, (_, i) => ({ key: `k${i}`, origin: 'typed', title: `A reasonably long title number ${i}`, year: 2020 }));
  const out = await resolveReferences(refs, { fetchImpl: slow, concurrency: 1, budgetMs: 50 });
  assert.ok(out.every((r) => r.status === STATUS.REVIEW));
  assert.equal(out.length, 6);
});
