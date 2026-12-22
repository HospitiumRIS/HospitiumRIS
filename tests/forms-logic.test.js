import test from 'node:test';
import assert from 'node:assert/strict';
import { newField, newSection, normalizeDefinition } from '../src/lib/forms/definition.js';
import { checkAnswers } from '../src/lib/forms/answers.js';
import { evaluateForm, formErrors, logicErrors, operatorsFor, pruneHidden, testCondition, usesOf } from '../src/lib/forms/logic.js';

const field = (type, extra = {}) => ({ ...newField(type), ...extra });

/** Section 1 asks about human participants; section 2 only appears when the answer is Yes. */
function humanParticipantsForm() {
  const s1 = newSection('About the study');
  const humans = field('yes_no', { label: 'Involves human participants', required: true });
  s1.fields.push(humans);
  const s2 = newSection('Participants');
  const consent = field('long_text', { label: 'How consent is obtained', required: true });
  const count = field('number', { label: 'Number of participants', required: true });
  s2.fields.push(consent, count);
  s2.showIf = { match: 'all', conditions: [{ source: 'field', key: humans.key, op: 'equals', value: true }] };
  return { def: normalizeDefinition({ sections: [s1, s2] }), humans, consent, count, s2 };
}

test('acceptance: a section shown only when "Involves human participants = Yes" is required when shown and ignored when hidden', () => {
  const { def, humans, consent, count, s2 } = humanParticipantsForm();
  assert.deepEqual(formErrors(def), []);

  // No: the section is hidden, nothing in it is required, and its answers are dropped
  const no = { [humans.key]: false, [consent.key]: 'left over from before', [count.key]: '12' };
  assert.ok(evaluateForm(def, no).isHidden(s2.id));
  assert.equal(checkAnswers(def, no).count, 0);
  assert.deepEqual(pruneHidden(def, no), { [humans.key]: false });

  // Yes: shown, so its required fields must be answered
  const yes = { [humans.key]: true };
  const r = checkAnswers(def, yes);
  assert.equal(r.errors[consent.key], 'This is required.');
  assert.equal(r.errors[count.key], 'This is required.');
  assert.equal(checkAnswers(def, { ...yes, [consent.key]: 'Written consent', [count.key]: '40' }).count, 0);

  // Not answered yet: hidden (the rule needs Yes)
  assert.equal(checkAnswers(def, {}).errors[consent.key], undefined);
  assert.equal(checkAnswers(def, {}).errors[humans.key], 'This is required.');
});

test('acceptance: a budget total updates from a table and is kept when saved', () => {
  const s = newSection('Budget');
  const table = field('group', { label: 'Budget lines' });
  const item = field('short_text', { label: 'Item' });
  const qty = field('number', { label: 'Quantity' });
  const unit = field('currency', { label: 'Unit cost' });
  const line = field('calculated', { label: 'Line total', config: { operation: 'multiply', inputs: [], decimals: 2 } });
  line.config.inputs = [qty.key, unit.key];
  table.fields = [item, qty, unit, line];
  const overhead = field('currency', { label: 'Overhead' });
  const total = field('calculated', { label: 'Budget total', config: { operation: 'table_sum', table: table.key, column: line.key, decimals: 2 } });
  const grand = field('calculated', { label: 'Grand total', config: { operation: 'sum', inputs: [total.key, overhead.key], decimals: 2 } });
  const rows = field('calculated', { label: 'Lines', config: { operation: 'table_rows', table: table.key } });
  s.fields.push(table, overhead, total, grand, rows);
  const def = normalizeDefinition({ sections: [s] });
  assert.deepEqual(formErrors(def), []);

  const answers = { [table.key]: [{ [item.key]: 'Reagents', [qty.key]: '3', [unit.key]: '1500.50' }, { [item.key]: 'Travel', [qty.key]: '2', [unit.key]: '2000' }], [overhead.key]: '500' };
  const { answers: filled } = evaluateForm(def, answers);
  assert.equal(filled[table.key][0][line.key], 4501.5);
  assert.equal(filled[table.key][1][line.key], 4000);
  assert.equal(filled[total.key], 8501.5);
  assert.equal(filled[grand.key], 9001.5);
  assert.equal(filled[rows.key], 2);

  // Change a quantity: the totals follow
  answers[table.key][1][qty.key] = '3';
  assert.equal(evaluateForm(def, answers).answers[total.key], 10501.5);
  // Saved with the answers
  assert.equal(pruneHidden(def, answers)[total.key], 10501.5);
  assert.equal(checkAnswers(def, answers).count, 0, 'calculated fields are never "required"');
});

test('acceptance: removing a field a rule or calculation uses is reported, and blocks saving', () => {
  const { def, humans } = humanParticipantsForm();
  const uses = usesOf(def, humans.key);
  assert.equal(uses.length, 1);
  assert.equal(uses[0].kind, 'section');
  assert.equal(uses[0].label, 'Participants');
  // Removed anyway: the rule now points at nothing, and the form cannot be saved
  const without = { ...def, sections: [{ ...def.sections[0], fields: [] }, def.sections[1]] };
  assert.match(logicErrors(without).map((e) => e.message).join(' '), /uses a field that no longer exists/);
});

test('no circular rules: rules and calculations may only use fields above them', () => {
  const s = newSection('S');
  const a = field('number', { label: 'A' });
  const b = field('number', { label: 'B' });
  a.showIf = { match: 'all', conditions: [{ source: 'field', key: b.key, op: 'gt', value: 1 }] };
  b.showIf = { match: 'all', conditions: [{ source: 'field', key: a.key, op: 'gt', value: 1 }] };
  const self = field('calculated', { label: 'Self', config: { operation: 'sum', inputs: [] } });
  self.config.inputs = [self.key];
  s.fields.push(a, b, self);
  const msgs = logicErrors(normalizeDefinition({ sections: [s] })).map((e) => e.message).join('\n');
  assert.match(msgs, /A: the rule uses "B", which comes later/);
  assert.doesNotMatch(msgs, /B: the rule uses "A"/, 'B may use A, which is above it');
  assert.match(msgs, /cannot use itself/);
});

test('rules: operators by type, all/any, proposal facts, values needed', () => {
  assert.deepEqual(operatorsFor('yes_no'), ['equals']);
  assert.ok(operatorsFor('date').includes('before'));
  assert.ok(!operatorsFor('short_text').includes('gt'));
  assert.equal(testCondition({ op: 'contains', value: 'malaria' }, 'Severe Malaria in children', 'long_text'), true);
  assert.equal(testCondition({ op: 'any_of', value: ['o_a', 'o_b'] }, 'o_b', 'single_choice'), true);
  assert.equal(testCondition({ op: 'contains', value: 'o_c' }, ['o_a'], 'multi_choice'), false);
  assert.equal(testCondition({ op: 'gt', value: '100' }, '150', 'currency'), true);
  assert.equal(testCondition({ op: 'before', value: '2026-01-01' }, '2025-06-01', 'date'), true);
  assert.equal(testCondition({ op: 'empty' }, '', 'short_text'), true);

  const s1 = newSection('Funding');
  const amount = field('currency', { label: 'Amount' });
  s1.fields.push(amount);
  const s2 = newSection('Sponsor agreement');
  s2.fields.push(field('file', { label: 'Agreement', required: true }));
  s2.showIf = { match: 'any', conditions: [
    { source: 'fact', key: 'fundingSource', op: 'any_of', value: ['Private Industry Sponsor', 'Clinical Trial Sponsor'] },
    { source: 'field', key: amount.key, op: 'gt', value: 1000000 },
  ] };
  const def = normalizeDefinition({ sections: [s1, s2] });
  assert.deepEqual(formErrors(def), []);
  assert.ok(evaluateForm(def, {}, { facts: { fundingSource: 'Internal Hospital Fund' } }).isHidden(s2.id));
  assert.ok(!evaluateForm(def, {}, { facts: { fundingSource: 'Clinical Trial Sponsor' } }).isHidden(s2.id));
  assert.ok(!evaluateForm(def, { [amount.key]: '2000000' }, { facts: {} }).isHidden(s2.id), 'any: the amount alone is enough');

  const bad = normalizeDefinition({ sections: [{ ...s1, showIf: { match: 'all', conditions: [{ source: 'fact', key: 'fundingSource', op: 'equals', value: '' }] } }] });
  assert.match(logicErrors(bad).map((e) => e.message).join(' '), /needs a value/);
});

test('rules inside a repeating section look at the same entry', () => {
  const s = newSection('Sites');
  s.repeat = { enabled: true, min: 1, max: 5, itemLabel: 'site' };
  const abroad = field('yes_no', { label: 'Outside Kenya' });
  const permit = field('short_text', { label: 'Foreign permit number', required: true });
  permit.showIf = { match: 'all', conditions: [{ source: 'field', key: abroad.key, op: 'equals', value: true }] };
  s.fields.push(abroad, permit);
  const def = normalizeDefinition({ sections: [s] });
  const answers = { [s.id]: [{ [abroad.key]: false }, { [abroad.key]: true }] };
  const r = checkAnswers(def, answers);
  assert.equal(r.errors[`${s.id}.0.${permit.key}`], undefined);
  assert.equal(r.errors[`${s.id}.1.${permit.key}`], 'This is required.');
});

test('a field hidden by a rule is not used by later rules or totals', () => {
  const s = newSection('S');
  const has = field('yes_no', { label: 'Has extra costs' });
  const extra = field('number', { label: 'Extra' });
  extra.showIf = { match: 'all', conditions: [{ source: 'field', key: has.key, op: 'equals', value: true }] };
  const base = field('number', { label: 'Base' });
  const total = field('calculated', { label: 'Total', config: { operation: 'sum', inputs: [] } });
  total.config.inputs = [base.key, extra.key];
  s.fields.push(has, extra, base, total);
  const def = normalizeDefinition({ sections: [s] });
  assert.equal(evaluateForm(def, { [has.key]: false, [extra.key]: '999', [base.key]: '10' }).answers[total.key], 10);
  assert.equal(evaluateForm(def, { [has.key]: true, [extra.key]: '999', [base.key]: '10' }).answers[total.key], 1009);
});
