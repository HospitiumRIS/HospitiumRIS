import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  itemCounts,
  itemStatuses,
  itemsForVersion,
  normalizeItems,
  revisionItems,
  suggestTargets,
} from '../src/lib/revision-items.js';
import { proposalSnapshot } from '../src/lib/proposal-versions.js';

// TOTO-CARE's v1 as sent back on 6 Dec, and its revision request.
const V1 = proposalSnapshot({ title: 'TOTO-CARE', researchObjectives: '', methodology: '', abstract: '', coInvestigators: [{ name: 'Joy Owango' }], milestones: [{ title: 'Milestone 1' }] });
const DECISION = { requirements: '1. Add the research objectives.\n2. Describe the methods: study design, sample size and analysis plan.\n3. Write the abstract.' };

describe('requested changes tracked from the edits (#264)', () => {
  it('older decisions get suggested fields from their wording', () => {
    const items = revisionItems(DECISION);
    assert.deepEqual(items.map((i) => i.targets), [['objectives'], ['methods'], ['abstract']]);
    assert.deepEqual(suggestTargets('Please revise the budget and the timeline'), ['timeline', 'budget']);
    assert.deepEqual(suggestTargets('Tidy the language throughout'), []);
  });

  it('tagged items from the decision panel win over suggestions', () => {
    const items = revisionItems({ requirements: 'x', items: [{ text: 'Clarify sites', targets: ['methods', 'nope'] }, { text: '  ' }] });
    assert.deepEqual(items, [{ text: 'Clarify sites', targets: ['methods'] }]);
    assert.equal(normalizeItems([]), null);
    assert.deepEqual(normalizeItems([{ text: ' A ', targets: ['abstract', 'abstract'] }]), [{ text: 'A', targets: ['abstract'] }]);
  });

  it('a change is ticked off when its field differs from the version sent back', () => {
    const items = revisionItems(DECISION);
    const now = { ...V1, researchObjectives: '<p>Reduce newborn deaths</p>', abstract: '' };
    const statuses = itemStatuses(items, V1, now);
    assert.deepEqual(statuses.map((s) => s.status), ['changed', 'unchanged', 'unchanged']);
    assert.deepEqual(statuses[0].changedFields, ['Research objectives']);
    assert.deepEqual(statuses[0].steps, [1]);
    assert.deepEqual(itemCounts(statuses), { total: 3, tracked: 3, changed: 1, open: 2, general: 0 });
  });

  it('general items are not tracked, and form-only keys are not changes', () => {
    const statuses = itemStatuses([{ text: 'Tidy the language', targets: [] }, { text: 'Fix the team', targets: ['team'] }, { text: 'Milestones', targets: ['milestones'] }], V1, {
      ...V1,
      coInvestigators: [{ name: 'Joy Owango', id: 'ui-1', expanded: true }],
      milestones: [{ title: 'Milestone 1', _key: 'tmp' }],
    });
    assert.deepEqual(statuses.map((s) => s.status), ['general', 'unchanged', 'unchanged']);
  });

  it('what the version stores: status and optional notes', () => {
    const statuses = itemStatuses(revisionItems(DECISION), V1, { ...V1, abstract: 'Many newborn babies…' });
    const stored = itemsForVersion(statuses, { 2: ' Abstract written (300 words) ' });
    assert.deepEqual(stored.map((r) => [r.status, r.response]), [['unchanged', ''], ['unchanged', ''], ['changed', 'Abstract written (300 words)']]);
  });

  it('the decision route stores the tags', () => {
    const src = readFileSync('src/app/api/proposals/[id]/review/route.js', 'utf8');
    assert.match(src, /items: decision === 'requires_revision' \? normalizeItems\(body\.revisionItems\) : null/);
  });
});
