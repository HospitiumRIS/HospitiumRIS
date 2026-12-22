import test from 'node:test';
import assert from 'node:assert/strict';
import { newField, newSection, normalizeDefinition } from '../src/lib/forms/definition.js';
import { appliesToProposal, describePlacement, diffDefinitions, isOpen, normalizePlacement, placementErrors, sameDefinition } from '../src/lib/forms/versions.js';

function v1() {
  const s = newSection('Study');
  const title = { ...newField('short_text'), label: 'Study title', required: true };
  const kind = { ...newField('single_choice'), label: 'Kind of study' };
  const old = { ...newField('number'), label: 'Old question' };
  s.fields.push(title, kind, old);
  return { def: normalizeDefinition({ sections: [s] }), title, kind, old, s };
}

test('changelog: fields matched by key, so a rename is a change, not a remove + add', () => {
  const { def, title, kind, old } = v1();
  const next = JSON.parse(JSON.stringify(def));
  next.sections[0].fields[0].label = 'Title of the study';
  next.sections[0].fields[1].options.push({ id: 'o_newxxxx', label: 'Option 3' });
  next.sections[0].fields = next.sections[0].fields.filter((f) => f.key !== old.key);
  next.sections[0].fields.push({ ...newField('date'), label: 'Start date' });
  next.sections.push({ ...newSection('Budget'), fields: [] });
  const d = diffDefinitions(def, next);
  assert.deepEqual(d.fields.added.map((f) => f.label), ['Start date']);
  assert.deepEqual(d.fields.removed.map((f) => f.key), [old.key]);
  const renamed = d.fields.changed.find((f) => f.key === title.key);
  assert.deepEqual(renamed.what, ['label']);
  assert.equal(renamed.was, 'Study title');
  assert.deepEqual(d.fields.changed.find((f) => f.key === kind.key).what, ['options']);
  assert.deepEqual(d.sections.added.map((s) => s.title), ['Budget']);
  assert.equal(d.summary, '1 field added, 1 removed, 2 changed, 1 section added');
  assert.equal(diffDefinitions(def, def).count, 0);
  assert.ok(sameDefinition(def, JSON.parse(JSON.stringify(def))));
  assert.ok(!sameDefinition(def, next));
});

test('changelog: the first version lists everything as added', () => {
  const { def } = v1();
  const d = diffDefinitions(null, def);
  assert.equal(d.fields.added.length, 3);
  assert.equal(d.sections.added.length, 1);
});

test('placement on proposals: per route, and optionally per funding source or department', () => {
  const uploadOnly = normalizePlacement('PROPOSAL', { routes: ['UPLOAD'] });
  assert.equal(appliesToProposal(uploadOnly, { submissionRoute: 'UPLOAD' }), true);
  assert.equal(appliesToProposal(uploadOnly, { submissionRoute: 'FORM' }), false, 'acceptance: the full form does not show an upload-only form');
  const both = normalizePlacement('PROPOSAL', {});
  assert.deepEqual(both.routes, ['FORM', 'UPLOAD'], 'both routes by default');
  const sponsored = normalizePlacement('PROPOSAL', { routes: ['FORM'], fundingSources: ['Clinical Trial Sponsor'], departments: ['Pediatrics', 'Surgery'] });
  assert.equal(appliesToProposal(sponsored, { submissionRoute: 'FORM', fundingSource: 'clinical trial sponsor', departments: ['Pediatrics'] }), true);
  assert.equal(appliesToProposal(sponsored, { submissionRoute: 'FORM', fundingSource: 'Internal Hospital Fund', departments: ['Pediatrics'] }), false);
  assert.equal(appliesToProposal(sponsored, { submissionRoute: 'FORM', fundingSource: 'Clinical Trial Sponsor', departments: ['Oncology'] }), false);
  assert.match(describePlacement('PROPOSAL', sponsored), /Full proposal form \(only funded by Clinical Trial Sponsor, in Pediatrics or Surgery\)/);
  assert.deepEqual(placementErrors('PROPOSAL', { routes: [] }), ['Choose at least one way of submitting a proposal.']);
});

test('standalone forms open and close by date', () => {
  const p = normalizePlacement('STANDALONE', { opensAt: '2027-01-10', closesAt: '2027-02-10', junk: 1 });
  assert.deepEqual(p, { opensAt: '2027-01-10', closesAt: '2027-02-10' });
  assert.equal(isOpen(p, '2027-01-09'), false);
  assert.equal(isOpen(p, '2027-01-10'), true);
  assert.equal(isOpen(p, '2027-02-11'), false);
  assert.equal(isOpen({}, '2030-01-01'), true);
  assert.deepEqual(placementErrors('STANDALONE', { opensAt: '2027-03-01', closesAt: '2027-02-01' }), ['The closing date is before the opening date.']);
  assert.deepEqual(normalizePlacement('ETHICS', { anything: true }), {});
});

test('publishing: checks first, then freezes the draft as the next version with its changelog', async () => {
  const { readFileSync } = await import('node:fs');
  const route = readFileSync('src/app/api/institution/forms/[formId]/publish/route.js', 'utf8');
  assert.match(route, /requireForm\(formId\)/, 'scoped to the institution and the research office');
  assert.match(route, /formErrors\(draft\)/, 'a form with problems is not published');
  assert.match(route, /sameDefinition\(draft, form\.live\.definition\)[\s\S]*status: 409/, 'nothing changed: refused');
  assert.match(route, /const version = \(form\.live\?\.version \|\| 0\) \+ 1/);
  assert.match(route, /formVersion\.create\(\{[\s\S]*definition: draft,[\s\S]*publishedById: access\.user\.id,[\s\S]*changes,/);
  assert.match(route, /\$transaction/);
  // A published version is never edited: nothing updates form_versions
  const all = ['src/app/api/institution/forms/route.js', 'src/app/api/institution/forms/[formId]/route.js', route].map((f) => (f.includes('\n') ? f : readFileSync(f, 'utf8'))).join('\n');
  assert.ok(!/formVersion\.(update|delete|upsert)/.test(all), 'versions are immutable (acceptance: v2 does not change what was answered on v1)');
});
