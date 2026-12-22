import test from 'node:test';
import assert from 'node:assert/strict';
import { formWindow, saveStandaloneResponse, standaloneFormFor, standaloneFormsFor } from '../src/lib/forms/standalone-server.js';
import { formStatus } from '../src/lib/forms/standalone.js';
import { newField, normalizeDefinition } from '../src/lib/forms/definition.js';
import { fakeDb } from './helpers/fake-forms-db.js';

const user = { id: 'u1' };
const saveFile = async (file) => ({ fileName: `form_f9`, originalName: file.name, fileId: 'f9', size: file.size });

function setup() {
  const fake = fakeDb();
  const def = normalizeDefinition({ sections: [{ id: 's_a', title: 'Registration', fields: [
    { ...newField('short_text'), key: 'f_name', label: 'Full name', required: true },
    { ...newField('file'), key: 'f_cv', label: 'CV', config: { accept: ['pdf'], maxSizeMb: 5, multiple: false } },
  ] }] });
  const add = (id, extra = {}) => fake.db.forms.push({ id, institutionId: 'inst', name: id, status: 'PUBLISHED', purpose: 'STANDALONE', placement: {}, createdAt: new Date(), ...extra });
  add('open');
  add('soon', { placement: { opensAt: '2027-01-10' } });
  add('over', { placement: { closesAt: '2026-12-01' } });
  add('draft', { status: 'DRAFT' });
  add('prop', { purpose: 'PROPOSAL', placement: { routes: ['FORM'] } });
  add('elsewhere', { institutionId: 'other' });
  ['open', 'soon', 'over', 'draft', 'prop', 'elsewhere'].forEach((id) => { if (id !== 'draft') fake.publish(id, def); });
  return { ...fake, def };
}
const today = '2026-12-22';

test('researchers see their institution\'s published standalone forms and where each stands', async () => {
  const { client } = setup();
  const list = await standaloneFormsFor(client, { institutionId: 'inst', userId: 'u1', today });
  assert.deepEqual(list.map((f) => [f.formId, f.window.state]), [['open', 'OPEN'], ['soon', 'NOT_OPEN'], ['over', 'CLOSED']]);
  assert.equal(await standaloneFormFor(client, { formId: 'elsewhere', institutionId: 'inst', userId: 'u1', today }), null, 'another institution\'s form');
  assert.equal(await standaloneFormFor(client, { formId: 'prop', institutionId: 'inst', userId: 'u1', today }), null, 'a proposal form has no link');
  assert.deepEqual(formWindow({ opensAt: '2026-12-22', closesAt: '2026-12-22' }, today).state, 'OPEN', 'open on both end days');
});

test('save, then send: required answers checked, sent answers are final and keep their version', async () => {
  const { client, db, publish, def } = setup();
  const args = { formId: 'open', institutionId: 'inst', user, saveFile, today };
  const draft = await saveStandaloneResponse(client, { ...args, formAnswers: {} });
  assert.equal(draft.status, 200, 'a draft can be incomplete');
  const missing = await saveStandaloneResponse(client, { ...args, formAnswers: {}, submitting: true });
  assert.equal(missing.status, 400);
  assert.deepEqual(missing.body.formErrors, { open: { f_name: 'This is required.' } });

  const formData = { get: (k) => (k === 'formFile_t0' ? new File(['%PDF'], 'cv.pdf') : null) };
  const sent = await saveStandaloneResponse(client, { ...args, formAnswers: { f_name: 'Amina Otieno', f_cv: [{ pending: 't0' }] }, formData, submitting: true });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.answers.f_cv[0].fileId, 'f9');
  assert.equal(db.responses[0].subjectType, 'STANDALONE');
  assert.equal(db.responses[0].subjectId, 'u1');

  assert.equal((await saveStandaloneResponse(client, { ...args, formAnswers: { f_name: 'Changed' } })).status, 409, 'sent answers are final');
  publish('open', normalizeDefinition({ sections: [{ id: 's_a', title: 'Registration v2', fields: [{ ...newField('short_text'), key: 'f_other', label: 'Other', required: true }] }] }));
  const mine = await standaloneFormFor(client, { formId: 'open', institutionId: 'inst', userId: 'u1', today });
  assert.deepEqual([mine.version, mine.locked, mine.definition.sections[0].title, mine.answers.f_name], [1, true, def.sections[0].title, 'Amina Otieno']);
  const list = await standaloneFormsFor(client, { institutionId: 'inst', userId: 'u1', today });
  assert.equal(list[0].response.status, 'SUBMITTED');
  // Someone else starts on v2
  assert.equal((await standaloneFormFor(client, { formId: 'open', institutionId: 'inst', userId: 'u2', today })).version, 2);
});

test('answers are refused before a form opens and after it closes', async () => {
  const { client } = setup();
  const soon = await saveStandaloneResponse(client, { formId: 'soon', institutionId: 'inst', user, saveFile, today, formAnswers: { f_name: 'A' } });
  assert.deepEqual([soon.status, soon.body.error], [409, 'This form opens on 2027-01-10.']);
  const over = await saveStandaloneResponse(client, { formId: 'over', institutionId: 'inst', user, saveFile, today, formAnswers: { f_name: 'A' } });
  assert.deepEqual([over.status, over.body.error], [409, 'This form closed on 2026-12-01.']);
  assert.equal((await saveStandaloneResponse(client, { formId: 'elsewhere', institutionId: 'inst', user, saveFile, today, formAnswers: {} })).status, 404);
});

test('the list shows each form\'s state in words', () => {
  const open = { window: { state: 'OPEN', closesAt: '2027-01-31' }, response: null };
  assert.deepEqual([formStatus(open).label, formStatus(open).action], ['Open', 'Start']);
  assert.match(formStatus(open).text, /Open until 31 Jan 2027/);
  assert.equal(formStatus({ ...open, response: { status: 'DRAFT' } }).action, 'Continue');
  assert.equal(formStatus({ ...open, response: { status: 'SUBMITTED', submittedAt: '2026-12-20T10:00:00Z' } }).label, 'Submitted');
  assert.equal(formStatus({ window: { state: 'CLOSED', closesAt: '2026-12-01' }, response: null }).action, null);
});
