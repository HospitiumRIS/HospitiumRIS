import test from 'node:test';
import assert from 'node:assert/strict';
import { newField, normalizeDefinition } from '../src/lib/forms/definition.js';
import {
  SENSITIVE_PERMISSION, exportSheets, filterRows, filterableFields, maySeeSensitive, responseColumns, toCsv, withoutSensitive,
} from '../src/lib/forms/responses.js';
import { accountPermissions, canSeeSensitive } from '../src/lib/forms/responses-report-server.js';
import { readResponse } from '../src/lib/forms/proposal.js';

const f = (type, key, label, extra = {}) => ({ ...newField(type), key, label, ...extra });
const study = f('single_choice', 'f_study', 'Study type', { options: [{ id: 'o_obs', label: 'Observational' }, { id: 'o_trial', label: 'Clinical trial' }, { id: 'o_qual', label: 'Qualitative' }] });
const v1 = normalizeDefinition({ sections: [{ id: 's_a', title: 'Study', fields: [
  study,
  f('number', 'f_n', 'Participants'),
  f('date', 'f_start', 'Start date'),
  f('short_text', 'f_hiv', 'HIV status of participants', { sensitive: true }),
  f('short_text', 'f_old', 'Dropped in v2'),
  f('group', 'f_budget', 'Budget', { fields: [f('short_text', 'f_item', 'Item'), f('currency', 'f_cost', 'Cost')] }),
] }] });
const v2 = normalizeDefinition({ sections: [{ id: 's_a', title: 'Study', fields: [
  { ...study, label: 'Type of study' },
  f('number', 'f_n', 'Participants'),
  f('date', 'f_start', 'Start date'),
  f('short_text', 'f_hiv', 'HIV status of participants', { sensitive: true }),
  f('group', 'f_budget', 'Budget', { fields: [f('short_text', 'f_item', 'Item'), f('currency', 'f_cost', 'Cost')] }),
] }, { id: 's_sites', title: 'Sites', repeat: { enabled: true, min: 0, max: 5, itemLabel: 'Site' }, fields: [f('short_text', 'f_site', 'Site name')] }] });

const row = (id, def, version, who, answers, submittedAt = '2026-12-10T09:00:00Z') => ({
  id, subjectType: 'STANDALONE', subjectId: `u_${id}`, submittedAt, version, who: { name: who, email: `${who.split(' ')[0].toLowerCase()}@aku.edu` }, record: null, definition: def, answers,
});
const ROWS = [
  row('r1', v2, 2, 'Amina Otieno', { f_study: 'o_trial', f_n: 240, f_start: '2027-02-01', f_hiv: 'Positive cohort', f_budget: [{ f_item: 'Test kits', f_cost: 12000 }, { f_item: 'Transport', f_cost: 4500.5 }], s_sites: [{ f_site: 'Kisumu' }, { f_site: 'Siaya' }] }, '2026-12-20T10:00:00Z'),
  row('r2', v2, 2, 'Brian Mwangi', { f_study: 'o_obs', f_n: 80, f_start: '2027-05-01', f_hiv: 'Mixed' }, '2026-12-15T10:00:00Z'),
  row('r3', v1, 1, 'Chebet Kiprop', { f_study: 'o_trial', f_n: 30, f_start: '2026-11-01', f_old: '=HYPERLINK("http://x")', f_hiv: 'Negative' }, '2026-11-02T10:00:00Z'),
];
const DEFS = [v2, v1];

test('columns: every version\'s fields once, by key, newest label first; tables and repeating sections apart', () => {
  const c = responseColumns(DEFS, { includeSensitive: true });
  assert.deepEqual(c.fields.map((x) => `${x.label} [${x.key}]`), ['Type of study [f_study]', 'Participants [f_n]', 'Start date [f_start]', 'HIV status of participants [f_hiv]', 'Dropped in v2 [f_old]']);
  assert.deepEqual(c.groups.map((g) => [g.key, g.kind]), [['f_budget', 'table'], ['s_sites', 'section']]);
  assert.deepEqual(filterableFields(c).map((x) => [x.key, x.kind]), [['f_study', 'choice'], ['f_n', 'number'], ['f_start', 'date']]);
});

test('export matches the filtered table (acceptance)', () => {
  const c = responseColumns(DEFS, { includeSensitive: true });
  const query = { filters: [{ key: 'f_study', values: ['o_trial'] }, { key: 'f_n', min: 100 }], search: '' };
  const table = filterRows(ROWS, c, query);
  assert.deepEqual(table.map((r) => r.id), ['r1']);
  const [main] = exportSheets(table, c, { groups: 'sheets' });
  assert.deepEqual(main.rows.map((r) => r[0]), table.map((r) => r.id), 'the same submissions, in the same order');
  // and the same answers the table shows, column by column
  const idx = (k) => main.header.findIndex((h) => h.endsWith(`[${k}]`));
  assert.equal(main.rows[0][idx('f_study')], 'Clinical trial');
  assert.equal(main.rows[0][idx('f_n')], '240');

  // Other filters: date range, version, submitted dates, search over text and tables
  assert.deepEqual(filterRows(ROWS, c, { filters: [{ key: 'f_start', min: '2027-01-01', max: '2027-03-31' }] }).map((r) => r.id), ['r1']);
  assert.deepEqual(filterRows(ROWS, c, { filters: [{ key: '$version', values: [1] }] }).map((r) => r.id), ['r3']);
  assert.deepEqual(filterRows(ROWS, c, { filters: [{ key: '$submitted', min: '2026-12-01' }] }).map((r) => r.id), ['r1', 'r2']);
  assert.deepEqual(filterRows(ROWS, c, { search: 'siaya' }).map((r) => r.id), ['r1'], 'search reaches repeating sections');
  assert.deepEqual(filterRows(ROWS, c, { search: 'brian' }).map((r) => r.id), ['r2']);
  assert.equal(filterRows(ROWS, c, { filters: [{ key: 'f_study', values: [] }] }).length, 3, 'an empty filter keeps everything');
});

test('a sensitive field is left out of exports for users without the permission (acceptance)', () => {
  assert.equal(maySeeSensitive({ accountType: 'RESEARCH_ADMIN' }, ['manage_institution_proposals']), false);
  assert.equal(maySeeSensitive({ accountType: 'INSTITUTION_ADMIN' }, [SENSITIVE_PERMISSION]), true);
  assert.equal(maySeeSensitive({ accountType: 'GLOBAL_ADMIN' }, []), true);

  const without = responseColumns(DEFS, { includeSensitive: false });
  assert.equal(without.hiddenSensitive, 1);
  for (const groups of ['sheets', 'flatten']) {
    const sheets = exportSheets(ROWS, without, { groups });
    const all = JSON.stringify(sheets);
    assert.ok(!all.includes('f_hiv') && !all.includes('HIV status'), `${groups}: no column`);
    assert.ok(!/Positive cohort|Mixed|Negative/.test(all), `${groups}: no answers`);
  }
  assert.ok(!toCsv(exportSheets(ROWS, without, { groups: 'flatten' })[0]).includes('Positive cohort'));
  // Nor can it be reached through search or filters
  assert.deepEqual(filterRows(ROWS, without, { search: 'positive cohort' }), []);
  assert.equal(filterRows(ROWS, without, { filters: [{ key: 'f_hiv', values: ['x'] }] }).length, 3);
  // Nor in the full response
  const one = withoutSensitive(v2, ROWS[0].answers);
  assert.equal(one.hidden, 1);
  assert.equal(one.answers.f_hiv, undefined);
  assert.ok(!JSON.stringify(readResponse(one.definition, one.answers)).includes('HIV'));
  assert.ok(!JSON.stringify(readResponse(v2, ROWS[0].answers, { includeSensitive: false })).includes('Positive'));

  // With the permission it is there
  const withIt = exportSheets(ROWS, responseColumns(DEFS, { includeSensitive: true }), { groups: 'sheets' });
  assert.ok(JSON.stringify(withIt).includes('Positive cohort'));
});

test('tables and repeating sections: a sheet each, or flattened into one cell', () => {
  const c = responseColumns(DEFS, { includeSensitive: true });
  const sheets = exportSheets(ROWS, c, { groups: 'sheets', formName: 'Study registration: 2027/28' });
  assert.deepEqual(sheets.map((s) => s.name), ['Study registration  2027 28', 'Budget', 'Sites']);
  assert.deepEqual(sheets[1].header, ['Response ID', 'Researcher', 'Row', 'Item [f_item]', 'Cost [f_cost]']);
  assert.deepEqual(sheets[1].rows.map((r) => r.slice(0, 4)), [['r1', 'Amina Otieno', 1, 'Test kits'], ['r1', 'Amina Otieno', 2, 'Transport']]);
  assert.match(sheets[1].rows[1][4], /4,500\.50$/);
  assert.equal(sheets[1].rows.length, 2);
  assert.equal(sheets[2].rows.map((r) => r[3]).join(), 'Kisumu,Siaya');

  const [flat] = exportSheets(ROWS, c, { groups: 'flatten' });
  const cellOf = (k) => flat.rows[0][flat.header.findIndex((h) => h.endsWith(`[${k}]`))];
  assert.match(cellOf('f_budget'), /^Item: Test kits \| Cost: .*12,000\.00; Item: Transport \| Cost: .*4,500\.50$/);
  assert.equal(cellOf('s_sites'), 'Site name: Kisumu; Site name: Siaya');
  // Typed export keeps numbers as numbers
  const [typed] = exportSheets(ROWS, c, { typed: true });
  assert.equal(typed.rows[0][typed.header.indexOf('Participants [f_n]')], 240);
});

test('CSV: quoted properly, readable as UTF-8, and formulas are not run', () => {
  const c = responseColumns(DEFS, { includeSensitive: true });
  const csv = toCsv(exportSheets(ROWS, c, { groups: 'flatten' })[0]);
  assert.ok(csv.startsWith('\uFEFFResponse ID,Researcher,Email,Submitted,Form version,Linked record,Type of study [f_study]'));
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"")"`), 'a formula is written as text');
  assert.equal(csv.trim().split('\r\n').length, 4);
});

test('the account type\'s permissions are read whether stored as a string or a list', async () => {
  const db = (permissions) => ({ accountType: { findUnique: async () => ({ permissions }) } });
  assert.deepEqual(await accountPermissions(db(JSON.stringify(['a', SENSITIVE_PERMISSION])), { accountType: 'INSTITUTION_ADMIN' }), ['a', SENSITIVE_PERMISSION]);
  assert.equal(await canSeeSensitive(db([SENSITIVE_PERMISSION]), { accountType: 'X' }), true);
  assert.equal(await canSeeSensitive(db('not json'), { accountType: 'RESEARCH_ADMIN' }), false);
  assert.equal(await canSeeSensitive(db(null), { accountType: 'GLOBAL_ADMIN' }), true);
});
