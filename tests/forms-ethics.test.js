import test from 'node:test';
import assert from 'node:assert/strict';
import { checkEthicsForms, ethicsFacts, ethicsFormFiles, ethicsFormResponses, ethicsFormsFor, writeEthicsForms } from '../src/lib/forms/ethics-forms-server.js';
import { formsErrorBody } from '../src/lib/forms/responses-server.js';
import { newField, normalizeDefinition } from '../src/lib/forms/definition.js';
import { readResponse } from '../src/lib/forms/proposal.js';
import { fakeDb } from './helpers/fake-forms-db.js';

const saveFile = async (applicationId, file) => ({ storedName: `9_${file.name}`, size: file.size });
const fileUrl = (applicationId, storedName, fileId) => (fileId ? `/api/files/${fileId}` : `/api/ethics/applications/${applicationId}/file?name=${storedName}`);

function setup() {
  const fake = fakeDb();
  const v1 = normalizeDefinition({ sections: [{ id: 's_a', title: 'Community', fields: [
    { ...newField('yes_no'), key: 'f_cab', label: 'Community advisory board consulted', required: true },
    { ...newField('long_text'), key: 'f_why', label: 'Why not', required: true, showIf: { match: 'all', conditions: [{ source: 'field', key: 'f_cab', op: 'equals', value: false }] } },
    { ...newField('file'), key: 'f_minutes', label: 'Meeting minutes', config: { accept: ['pdf'], maxSizeMb: 5, multiple: false } },
    { ...newField('short_text'), key: 'f_paeds', label: 'Paediatric lead', required: true, showIf: { match: 'all', conditions: [{ source: 'fact', key: 'department', op: 'equals', value: 'Paediatrics' }] } },
  ] }] });
  fake.db.forms.push({ id: 'eth', institutionId: 'inst', name: 'Community engagement', status: 'PUBLISHED', purpose: 'ETHICS', placement: {}, createdAt: new Date() });
  fake.db.forms.push({ id: 'prop', institutionId: 'inst', name: 'Proposal form', status: 'PUBLISHED', purpose: 'PROPOSAL', placement: { routes: ['FORM'] }, createdAt: new Date() });
  fake.publish('eth', v1);
  fake.publish('prop', v1);
  return fake;
}

test('ethics applications are asked the published ethics forms only', async () => {
  const { client } = setup();
  const forms = await ethicsFormsFor(client, { institutionId: 'inst' });
  assert.deepEqual(forms.map((f) => [f.formId, f.version, f.locked]), [['eth', 1, false]]);
  assert.deepEqual(await ethicsFormsFor(client, { institutionId: 'other' }), []);
});

test('submitting checks shown required answers (rules can use the department); saving does not', async () => {
  const { client, db } = setup();
  const app = { id: 'a1', status: 'DRAFT', department: 'Paediatrics', researchType: 'Survey Research' };
  assert.deepEqual(ethicsFacts(app).department, ['Paediatrics']);

  const draft = await checkEthicsForms(client, { institutionId: 'inst', application: app, formAnswers: { eth: { f_cab: false } } });
  assert.equal(draft.errors, null, 'a draft may be incomplete');
  await writeEthicsForms(client, draft.plan, { application: app, institutionId: 'inst', facts: draft.facts, saveFile, fileUrl });
  assert.equal(db.responses[0].subjectType, 'ETHICS');

  const submit = await checkEthicsForms(client, { institutionId: 'inst', application: app, submitting: true });
  assert.deepEqual(formsErrorBody(submit.errors).formErrors, { eth: { f_why: 'This is required.', f_paeds: 'This is required.' } });
  // Another department: the paediatric lead is not asked
  const surgery = await checkEthicsForms(client, { institutionId: 'inst', application: { ...app, department: 'Surgery' }, submitting: true });
  assert.deepEqual(Object.keys(surgery.errors[0].errors), ['f_why']);
});

test('files go to the ethics store; publishing v2 does not change a submitted application', async () => {
  const { client, db, publish } = setup();
  const app = { id: 'a2', status: 'DRAFT', department: 'Surgery' };
  const formData = { get: (k) => (k === 'formFile_t0' ? new File(['%PDF'], 'minutes.pdf') : null) };
  const check = await checkEthicsForms(client, { institutionId: 'inst', application: app, formAnswers: { eth: { f_cab: true, f_minutes: [{ pending: 't0' }] } }, formData, submitting: true });
  assert.equal(check.errors, null);
  await writeEthicsForms(client, check.plan, { application: app, institutionId: 'inst', facts: check.facts, submitting: true, saveFile, fileUrl });
  const saved = db.responses[0].answers.f_minutes[0];
  assert.equal(saved.fileName, '9_minutes.pdf');
  assert.equal(saved.url, '/api/ethics/applications/a2/file?name=9_minutes.pdf');
  assert.deepEqual((await ethicsFormFiles(client, 'a2')).map((f) => f.name), ['minutes.pdf']);
  app.status = 'SUBMITTED';

  publish('eth', normalizeDefinition({ sections: [{ id: 's_a', title: 'Community', fields: [{ ...newField('short_text'), key: 'f_new', label: 'Something new', required: true }] }] }));
  const [r] = await ethicsFormResponses(client, 'a2');
  assert.equal(r.version, 1);
  assert.deepEqual(readResponse(r.definition, r.answers)[0].rows.map((x) => x.label), ['Community advisory board consulted', 'Meeting minutes']);
  // Revising after the committee asks for changes stays on v1; a new application gets v2
  app.status = 'REVISION_REQUESTED';
  assert.deepEqual((await ethicsFormsFor(client, { institutionId: 'inst', application: app })).map((f) => [f.version, f.locked]), [[1, true]]);
  assert.equal((await ethicsFormsFor(client, { institutionId: 'inst' }))[0].version, 2);
});
