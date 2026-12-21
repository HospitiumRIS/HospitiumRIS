import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EDITABLE_FIELDS, countWords, sanitizeManuscriptUpdate } from '../src/lib/manuscript-update.js';

test('#275: a PATCH with createdBy (or any other column) is refused and changes nothing', () => {
  for (const field of ['createdBy', 'publishedPublicationId', 'importSource', 'wordCount', 'lastUpdatedBy', 'createdAt', 'workflowMeta', 'id']) {
    const r = sanitizeManuscriptUpdate({ title: 'Fine', [field]: 'attacker' });
    assert.ok(r.error, field);
    assert.match(r.error, new RegExp(field));
    assert.equal(r.data, undefined);
  }
});

test('the fields the app sends are accepted and cleaned', () => {
  // Word import details step
  assert.deepEqual(sanitizeManuscriptUpdate({ title: '  TOTO-CARE  ', type: 'Article', field: ' ', description: ' x ', keywords: [' CPAP ', 'CPAP', '', 'Kenya'] }).data,
    { title: 'TOTO-CARE', type: 'Article', field: null, description: 'x', keywords: ['CPAP', 'Kenya'] });
  // Editor autosave, rename, citation style; list page details
  assert.deepEqual(sanitizeManuscriptUpdate({ content: '<p>Hi</p>' }).data, { content: '<p>Hi</p>' });
  assert.deepEqual(sanitizeManuscriptUpdate({ citationStyle: 'Nature' }).data, { citationStyle: 'Nature' });
  assert.deepEqual(sanitizeManuscriptUpdate({ description: null, keywords: [] }).data, { description: null, keywords: [] });
  assert.deepEqual(EDITABLE_FIELDS.sort(), ['citationStyle', 'content', 'description', 'field', 'keywords', 'title', 'type']);
});

test('bad values are refused', () => {
  assert.match(sanitizeManuscriptUpdate({ status: 'PUBLISHED' }).error, /status/);
  assert.match(sanitizeManuscriptUpdate({ title: '   ' }).error, /title/);
  assert.match(sanitizeManuscriptUpdate({ citationStyle: 'Made-up' }).error, /citation style/);
  assert.match(sanitizeManuscriptUpdate({ content: { evil: true } }).error, /text/);
  assert.match(sanitizeManuscriptUpdate({ keywords: Array.from({ length: 31 }, (_, i) => `k${i}`) }).error, /30/);
  assert.match(sanitizeManuscriptUpdate({}).error, /Nothing/);
  assert.ok(sanitizeManuscriptUpdate(null).error);
  assert.ok(sanitizeManuscriptUpdate([]).error);
});

test('word count and wiring', () => {
  assert.equal(countWords('<p>One&nbsp;two</p><p>three</p>'), 3);
  assert.equal(countWords(''), 0);
  const route = readFileSync('src/app/api/manuscripts/[manuscriptId]/route.js', 'utf8');
  const patch = route.slice(route.indexOf('export async function PATCH'), route.indexOf('export async function DELETE'));
  assert.match(patch, /sanitizeManuscriptUpdate\(/);
  assert.match(patch, /const updateData = checked\.data;/);
  assert.ok(!/const updateData = await request\.json\(\)/.test(patch));
  assert.match(patch, /canEdit: true/, 'collaborators still need edit rights');
});
