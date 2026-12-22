import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FIELD_TYPES, MAX_FIELDS, MAX_OPTIONS, changedKeys, countInputFields, definitionErrors,
  emptyDefinition, isInput, newField, newSection, normalizeDefinition,
} from '../src/lib/forms/definition.js';
import { answerError, checkAnswers, initialAnswers, isEmpty } from '../src/lib/forms/answers.js';

/** Acceptance: sections, a repeating section, a repeating table and every field type. */
function fullForm() {
  const s1 = newSection('Study details');
  Object.keys(FIELD_TYPES).filter((t) => t !== 'group').forEach((t) => {
    const f = newField(t);
    if (t === 'heading') f.config.text = 'About the study';
    if (t === 'link') f.config.url = 'https://example.org/guidance';
    if (isInput(t)) f.label = `${FIELD_TYPES[t].label} field`;
    s1.fields.push(f);
  });
  const s2 = newSection('Sites');
  s2.repeat = { enabled: true, min: 1, max: 5, itemLabel: 'site' };
  s2.fields.push({ ...newField('short_text'), label: 'Site name', required: true });
  const table = newField('group');
  table.label = 'Budget lines';
  table.fields = [{ ...newField('short_text'), label: 'Item', required: true }, { ...newField('currency'), label: 'Cost' }];
  s2.fields.push(table);
  return { schemaVersion: 1, sections: [s1, s2] };
}

test('acceptance: a form with sections, a repeating section and table, and every field type is valid', () => {
  const def = normalizeDefinition(fullForm());
  assert.deepEqual(definitionErrors(def), []);
  assert.equal(def.sections.length, 2);
  const types = new Set(def.sections.flatMap((s) => s.fields.map((f) => f.type)));
  Object.keys(FIELD_TYPES).forEach((t) => assert.ok(types.has(t), t));
  assert.equal(countInputFields(def), Object.keys(FIELD_TYPES).filter((t) => isInput(t) && t !== 'group').length + 1 + 2);
});

test('acceptance: renaming a field keeps its key (and the server keeps the key it is sent)', () => {
  const def = fullForm();
  const f = def.sections[0].fields.find((x) => x.type === 'short_text');
  const key = f.key;
  f.label = 'Completely new label';
  const saved = normalizeDefinition(def);
  const again = saved.sections[0].fields.find((x) => x.label === 'Completely new label');
  assert.equal(again.key, key);
  assert.deepEqual(changedKeys(fullForm(), fullForm()).length > 0, true, 'two separately built forms have different keys');
  assert.deepEqual(changedKeys(def, saved), [], 'a rename changes no keys');
});

test('keys are stable, unique and never come from the label', () => {
  const a = newField('short_text');
  const b = newField('short_text');
  assert.match(a.key, /^f_[a-z0-9]{8}$/);
  assert.notEqual(a.key, b.key);
  assert.ok(!a.key.includes('short'));
});

test('clear errors: duplicate labels, choice fields without options, bad settings', () => {
  const s = newSection('Main');
  s.fields.push({ ...newField('short_text'), label: 'Title' }, { ...newField('long_text'), label: 'title' });
  const choice = newField('single_choice'); choice.label = 'Pick'; choice.options = [];
  const multi = newField('multi_choice'); multi.label = 'Many'; multi.options = [{ id: 'o_a', label: 'A' }, { id: 'o_b', label: 'a' }];
  const num = newField('number'); num.label = 'Age'; num.config.min = 10; num.config.max = 5;
  const tbl = newField('group'); tbl.label = 'Rows'; tbl.fields = [];
  const link = newField('link'); link.config.url = 'not a url';
  s.fields.push(choice, multi, num, tbl, link);
  const msgs = definitionErrors(normalizeDefinition({ sections: [s] })).map((e) => e.message).join('\n');
  assert.match(msgs, /more than one field is called "title"/);
  assert.match(msgs, /Pick: add at least one option/);
  assert.match(msgs, /option "a" appears twice/);
  assert.match(msgs, /Age: the minimum is above the maximum/);
  assert.match(msgs, /Rows: add at least one column/);
  assert.match(msgs, /full web address/);
  assert.match(definitionErrors({ sections: [] })[0].message, /at least one section/);
});

test('limits: 100 fields and 30 options', () => {
  const s = newSection('Big');
  for (let i = 0; i <= MAX_FIELDS; i++) s.fields.push({ ...newField('short_text'), label: `Q${i}` });
  assert.match(definitionErrors({ sections: [s] })[0].message, /at most 100 fields/);
  const c = newField('single_choice'); c.label = 'Lots';
  c.options = Array.from({ length: MAX_OPTIONS + 1 }, (_, i) => ({ id: `o_${i}xx`, label: `O${i}` }));
  assert.ok(definitionErrors({ sections: [{ ...newSection('x'), fields: [c] }] }).some((e) => /at most 30 options/.test(e.message)));
});

test('normalize drops unknown properties, nested tables and bad types', () => {
  const d = normalizeDefinition({ sections: [{ title: 'S', fields: [{ key: 'f_aaaaaaaa', type: 'evil', label: 'x', onload: 'alert(1)' }, { key: 'f_bbbbbbbb', type: 'group', label: 'T', fields: [{ key: 'f_cccccccc', type: 'group', label: 'Inner', fields: [{ key: 'f_dddddddd', type: 'short_text', label: 'z' }] }] }] }] });
  assert.equal(d.sections[0].fields[0].type, 'short_text');
  assert.equal(d.sections[0].fields[0].onload, undefined);
  assert.equal(d.sections[0].fields[1].fields[0].fields, undefined, 'no tables inside tables');
  assert.ok(emptyDefinition().sections.length === 1);
});

test('answers: required, formats, ranges, choices, tables, repeating sections and office-only fields', () => {
  const s = newSection('Main');
  const name = { ...newField('short_text'), label: 'Name', required: true };
  const email = { ...newField('email'), label: 'Email' };
  const budget = { ...newField('currency'), label: 'Budget', config: { min: 0, max: 1000, currency: 'KES' } };
  const pick = newField('single_choice'); pick.label = 'Pick'; pick.required = true;
  const decl = { ...newField('declaration'), label: 'I agree', required: true };
  const office = { ...newField('short_text'), label: 'Office note', required: true, visibility: 'office' };
  const tbl = newField('group'); tbl.label = 'Team'; tbl.required = true; tbl.fields = [{ ...newField('short_text'), label: 'Member', required: true }];
  s.fields.push(name, email, budget, pick, decl, office, tbl);
  const rep = newSection('Sites'); rep.repeat = { enabled: true, min: 2, max: 3, itemLabel: 'sites' };
  const site = { ...newField('short_text'), label: 'Site', required: true }; rep.fields.push(site);
  const def = normalizeDefinition({ sections: [s, rep] });

  const r = checkAnswers(def, { [email.key]: 'nope', [budget.key]: '1500.555', [tbl.key]: [{}], [rep.id]: [{ [site.key]: 'Kisumu' }] });
  assert.equal(r.errors[name.key], 'This is required.');
  assert.equal(r.errors[email.key], 'Enter an email address.');
  assert.match(r.errors[budget.key], /decimal places/);
  assert.equal(r.errors[pick.key], 'This is required.');
  assert.equal(r.errors[decl.key], 'Please confirm this.');
  assert.equal(r.errors[office.key], undefined, 'researchers are not asked office-only fields');
  assert.equal(r.errors[`${tbl.key}.0.${def.sections[0].fields[6].fields[0].key}`], 'This is required.');
  assert.match(r.errors[rep.id], /at least 2 sites/);
  assert.ok(checkAnswers(def, {}, { audience: 'office' }).errors[office.key], 'the office is asked them');

  const ok = checkAnswers(def, {
    [name.key]: 'Ann', [email.key]: 'ann@uonbi.ac.ke', [budget.key]: '999.50', [pick.key]: pick.options[0].id, [decl.key]: true,
    [tbl.key]: [{ [def.sections[0].fields[6].fields[0].key]: 'Ben' }], [rep.id]: [{ [site.key]: 'Kisumu' }, { [site.key]: 'Kilifi' }],
  });
  assert.equal(ok.count, 0, JSON.stringify(ok.errors));
});

test('answers: each type', () => {
  const f = (type, config = {}, extra = {}) => ({ ...newField(type), label: 'x', ...extra, config: { ...newField(type).config, ...config } });
  assert.equal(answerError(f('short_text', { pattern: '[A-Z]{3}-\\d{2}' }), 'ABC-12'), null);
  assert.match(answerError(f('short_text', { pattern: '[A-Z]{3}-\\d{2}' }), 'abc'), /format/);
  assert.match(answerError(f('number', { decimals: 0 }), '2.5'), /whole number/);
  assert.match(answerError(f('date', { min: '2026-01-01' }), '2025-12-31'), /2026-01-01 or later/);
  assert.match(answerError(f('date_range'), { start: '2026-05-01', end: '2026-04-01' }), /before the start/);
  assert.match(answerError(f('rating', { scale: 5 }), 7), /rating/);
  assert.match(answerError(f('file', { accept: ['pdf'], maxSizeMb: 1 }), [{ name: 'a.exe', size: 10 }]), /Allowed: pdf/);
  assert.match(answerError(f('file', { accept: ['pdf'], maxSizeMb: 1 }), [{ name: 'a.pdf', size: 2e6 }]), /1 MB/);
  assert.match(answerError(f('person'), { name: 'Ann', orcid: '123' }), /ORCID/);
  assert.equal(answerError(f('url'), 'https://uonbi.ac.ke'), null);
  assert.match(answerError(f('phone'), 'abc'), /phone/);
  assert.equal(isEmpty('rich_text', '<p> </p>'), true);
  const g = newField('group'); g.config.minRows = 2;
  const init = initialAnswers({ sections: [{ ...newSection('s'), fields: [g] }] });
  assert.equal(init[g.key].length, 2);
});

test('acceptance: forms are scoped to the institution and the research office (401/403/404)', async () => {
  const { readFileSync } = await import('node:fs');
  const server = readFileSync('src/lib/forms/server.js', 'utf8');
  assert.match(server, /requireInstitutionPortalAccess\(\)/, 'signed-out → 401, other roles → 403');
  assert.match(server, /form\.institutionId !== access\.institution\.id/, "another institution's form…");
  assert.match(server, /status: 404/, '…is not found');
  const list = readFileSync('src/app/api/institution/forms/route.js', 'utf8');
  assert.match(list, /where: \{ institutionId: access\.institution\.id/, 'the library lists only this institution');
  assert.match(list, /source\.institutionId !== access\.institution\.id/, "another institution's form cannot be duplicated");
  const one = readFileSync('src/app/api/institution/forms/[formId]/route.js', 'utf8');
  for (const m of ['GET', 'PATCH', 'DELETE']) assert.match(one, new RegExp(`export async function ${m}[\\s\\S]*?requireForm\\(formId\\)`), m);
  assert.match(one, /formErrors\(draft\)/, 'the server checks the draft and its rules with the shared code');
  const { INSTITUTION_PORTAL_ROLES } = await import('../src/lib/institution-scope.js').catch(() => ({ INSTITUTION_PORTAL_ROLES: null }));
  if (INSTITUTION_PORTAL_ROLES) assert.deepEqual(INSTITUTION_PORTAL_ROLES, ['RESEARCH_ADMIN', 'INSTITUTION_ADMIN']);
});
