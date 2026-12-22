import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkProposalForms, ensureLegacyQuestionsForm, formAnswersForSnapshot, formsErrorBody, proposalFormResponses, proposalFormsFor, writeProposalForms,
} from '../src/lib/forms/proposal-server.js';
import { applicableForms, legacyKeys, proposalFacts, readResponse } from '../src/lib/forms/proposal.js';
import { normalizeQuestions } from '../src/lib/proposal-questions.js';
import { newField, normalizeDefinition } from '../src/lib/forms/definition.js';
import { recordSubmittedVersion } from '../src/lib/proposal-versions-server.js';

/** Just enough of Prisma for these helpers. */
function fakeDb() {
  const db = { configs: [], forms: [], versions: [], responses: [], proposals: [], proposalVersions: [] };
  let n = 0;
  const id = (p) => `${p}${++n}`;
  const match = (row, where = {}) => Object.entries(where).every(([k, v]) => {
    if (v && typeof v === 'object' && 'in' in v) return v.in.includes(row[k]);
    if (v && typeof v === 'object' && 'notIn' in v) return !v.notIn.includes(row[k]);
    return row[k] === v;
  });
  const client = {
    proposalFormConfig: {
      findUnique: async ({ where }) => db.configs.find((c) => c.institutionId === where.institutionId) || null,
      updateMany: async ({ where, data }) => {
        const rows = db.configs.filter((c) => match(c, where));
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      },
    },
    form: {
      create: async ({ data }) => {
        const { versions, ...rest } = data;
        const form = { id: id('form'), createdAt: new Date(Date.now() + n), ...rest };
        db.forms.push(form);
        if (versions?.create) db.versions.push({ id: id('ver'), formId: form.id, publishedAt: new Date(), ...versions.create });
        return form;
      },
      findMany: async ({ where }) => db.forms.filter((f) => match(f, where)).map((f) => ({
        ...f,
        versions: db.versions.filter((v) => v.formId === f.id).sort((a, b) => b.version - a.version).slice(0, 1),
      })),
    },
    formResponse: {
      findMany: async ({ where }) => db.responses.filter((r) => match(r, where)).map((r) => ({
        ...r,
        form: db.forms.find((f) => f.id === r.formId),
        formVersion: db.versions.find((v) => v.id === r.formVersionId),
      })),
      upsert: async ({ where, create, update }) => {
        const k = where.formId_subjectType_subjectId;
        const row = db.responses.find((r) => r.formId === k.formId && r.subjectType === k.subjectType && r.subjectId === k.subjectId);
        if (row) { Object.assign(row, update); return row; }
        const made = { id: id('resp'), createdAt: new Date(), ...create };
        db.responses.push(made);
        return made;
      },
      deleteMany: async ({ where }) => {
        const before = db.responses.length;
        db.responses = db.responses.filter((r) => !match(r, where));
        return { count: before - db.responses.length };
      },
    },
    proposal: { findUnique: async ({ where }) => db.proposals.find((p) => p.id === where.id) || null, update: async () => ({}) },
    proposalVersion: {
      findMany: async ({ where }) => db.proposalVersions.filter((v) => v.proposalId === where.proposalId),
      create: async ({ data }) => { const v = { id: id('pv'), ...data }; db.proposalVersions.push(v); return v; },
    },
    $transaction: async (fn) => fn(client),
  };
  const publish = (formId, definition) => {
    const latest = db.versions.filter((v) => v.formId === formId).sort((a, b) => b.version - a.version)[0];
    db.versions.push({ id: id('ver'), formId, version: (latest?.version || 0) + 1, definition, publishedAt: new Date() });
  };
  return { db, client, publish };
}

const QUESTIONS = normalizeQuestions([
  { id: 'q_partner', label: 'Partner organisation', type: 'text', required: true },
  { id: 'q_minors', label: 'Does the study involve children?', type: 'yesno', followUp: { label: 'How will assent be obtained?', required: true } },
  { id: 'q_letter', label: 'Letter of support', type: 'file' },
]);
const LETTER = { fileName: 'other_1_letter.pdf', originalName: 'letter.pdf', url: '/uploads/proposals/other_1_letter.pdf', size: 10 };
const saveFile = async (prefix, file) => ({ fileName: `${prefix}_9_${file.name}`, originalName: file.name, url: `/uploads/proposals/${prefix}_9_${file.name}`, size: file.size });

test('#228 questions become a published "Proposal questions" form once, and drafts keep their answers', async () => {
  const { db, client } = fakeDb();
  db.configs.push({ institutionId: 'inst', questions: QUESTIONS, routes: { form: true, upload: true }, questionsFormId: null, updatedById: 'office' });
  const formId = await ensureLegacyQuestionsForm(client, 'inst');
  assert.ok(formId);
  assert.equal(await ensureLegacyQuestionsForm(client, 'inst'), formId, 'carried over once');
  assert.equal(db.forms.length, 1);
  assert.equal(db.forms[0].name, 'Proposal questions');
  assert.equal(db.forms[0].status, 'PUBLISHED');
  assert.deepEqual(db.forms[0].placement.routes, ['FORM', 'UPLOAD']);
  assert.equal(db.versions[0].version, 1);
  assert.equal(db.configs[0].questions.length, 3, 'the old list is kept as it was');

  // A draft with #228 answers sees them in the form, under the new keys
  const draft = { id: 'p1', status: 'DRAFT', institutionId: 'inst', customQuestions: QUESTIONS, customAnswers: { q_partner: 'KEMRI', q_minors: { value: true, followUp: 'Assent forms' }, q_letter: LETTER } };
  db.proposals.push(draft);
  const [form] = await proposalFormsFor(client, { institutionId: 'inst', proposal: draft });
  const k = legacyKeys(QUESTIONS);
  assert.equal(form.answers[k.q_partner.key], 'KEMRI');
  assert.equal(form.answers[k.q_minors.followUpKey], 'Assent forms');
  assert.equal(form.answers[k.q_letter.key][0].url, LETTER.url);
  // Saving keeps the #228 file: it is the proposal's own
  const check = await checkProposalForms(client, { proposal: draft, institutionId: 'inst', body: { formAnswers: { [form.formId]: form.answers } } });
  assert.equal(check.errors, null);
  await writeProposalForms(client, check.plan, { proposalId: 'p1', institutionId: 'inst', facts: check.facts, saveFile });
  assert.equal(db.responses[0].answers[k.q_letter.key][0].fileName, LETTER.fileName);
  assert.equal(db.responses[0].version, 1);

  // No questions: nothing to carry over
  db.configs.push({ institutionId: 'empty', questions: [], questionsFormId: null });
  assert.equal(await ensureLegacyQuestionsForm(client, 'empty'), null);
  assert.equal(db.forms.length, 1);
});

test('publishing v2 does not change what a proposal submitted on v1 shows', async () => {
  const { db, client, publish } = fakeDb();
  const v1 = normalizeDefinition({ sections: [{ id: 's_a', title: 'Study', fields: [{ ...newField('short_text'), key: 'f_site', label: 'Study site', required: true }] }] });
  db.forms.push({ id: 'form1', institutionId: 'inst', name: 'Site details', status: 'PUBLISHED', purpose: 'PROPOSAL', placement: { routes: ['FORM', 'UPLOAD'], fundingSources: [], departments: [] }, createdAt: new Date() });
  publish('form1', v1);
  const p = { id: 'p1', status: 'DRAFT', institutionId: 'inst', submissionRoute: 'FORM' };
  db.proposals.push(p);

  // Submitting with the required field empty is refused, with the form named
  const empty = await checkProposalForms(client, { proposal: p, institutionId: 'inst', submitting: true, body: { formAnswers: { form1: {} } } });
  assert.match(formsErrorBody(empty.errors).error, /Site details \(1 to fix\)/);
  assert.deepEqual(formsErrorBody(empty.errors).formErrors, { form1: { f_site: 'This is required.' } });

  const ok = await checkProposalForms(client, { proposal: p, institutionId: 'inst', submitting: true, body: { formAnswers: { form1: { f_site: 'Kisumu' } } } });
  assert.equal(ok.errors, null);
  await writeProposalForms(client, ok.plan, { proposalId: 'p1', institutionId: 'inst', facts: ok.facts, submitting: true, saveFile });
  p.status = 'UNDER_REVIEW';
  assert.ok(db.responses[0].submittedAt);

  // v2 renames the field and adds a required one
  publish('form1', normalizeDefinition({ sections: [{ id: 's_a', title: 'Study', fields: [
    { ...newField('short_text'), key: 'f_site', label: 'Main study site', required: true },
    { ...newField('number'), key: 'f_n', label: 'Participants', required: true },
  ] }] }));

  const shown = await proposalFormResponses(client, 'p1');
  assert.equal(shown[0].version, 1);
  assert.deepEqual(readResponse(shown[0].definition, shown[0].answers)[0].rows.map((r) => [r.label, r.text]), [['Study site', 'Kisumu']]);
  // Editing the submitted proposal (e.g. after a revision request) stays on v1
  const forms = await proposalFormsFor(client, { institutionId: 'inst', proposal: p });
  assert.deepEqual(forms.map((f) => [f.formId, f.version, f.locked]), [['form1', 1, true]]);
  // A new draft gets v2
  const fresh = await proposalFormsFor(client, { institutionId: 'inst', proposal: null });
  assert.equal(fresh[0].version, 2);
});

test('a form placed on the upload route only is not asked on the full form; stale draft answers go on submit', async () => {
  const { db, client, publish } = fakeDb();
  const def = normalizeDefinition({ sections: [{ id: 's_a', title: 'Upload extras', fields: [{ ...newField('short_text'), key: 'f_word', label: 'Word count', required: true }] }] });
  db.forms.push({ id: 'up', institutionId: 'inst', name: 'Upload extras', status: 'PUBLISHED', purpose: 'PROPOSAL', placement: { routes: ['UPLOAD'], fundingSources: [], departments: [] }, createdAt: new Date() });
  db.forms.push({ id: 'trial', institutionId: 'inst', name: 'Trial sponsor', status: 'PUBLISHED', purpose: 'PROPOSAL', placement: { routes: ['FORM'], fundingSources: ['Clinical Trial Sponsor'], departments: [] }, createdAt: new Date() });
  db.forms.push({ id: 'old', institutionId: 'inst', name: 'Archived', status: 'ARCHIVED', purpose: 'PROPOSAL', placement: { routes: ['FORM'] }, createdAt: new Date() });
  publish('up', def); publish('trial', def); publish('old', def);

  const all = await proposalFormsFor(client, { institutionId: 'inst' });
  assert.deepEqual(all.map((f) => f.formId), ['up', 'trial'], 'archived forms are not asked');
  assert.deepEqual(applicableForms(all, proposalFacts({ submissionRoute: 'FORM' })).map((f) => f.formId), []);
  assert.deepEqual(applicableForms(all, proposalFacts({ submissionRoute: 'UPLOAD' })).map((f) => f.formId), ['up']);

  // Full form, trial-funded draft answers the trial form, then changes funder and submits
  const p = { id: 'p2', status: 'DRAFT', institutionId: 'inst', submissionRoute: 'FORM', fundingSource: 'Clinical Trial Sponsor' };
  db.proposals.push(p);
  const draft = await checkProposalForms(client, { proposal: p, institutionId: 'inst', body: { formAnswers: { trial: { f_word: '5' }, up: { f_word: 'ignored' } } } });
  assert.deepEqual(draft.plan.map((x) => x.form.formId), ['trial'], 'the upload form is not saved for a full-form proposal');
  await writeProposalForms(client, draft.plan, { proposalId: 'p2', institutionId: 'inst', facts: draft.facts, saveFile });
  assert.equal(db.responses.length, 1);
  const submit = await checkProposalForms(client, { proposal: p, institutionId: 'inst', submitting: true, body: { fundingSource: 'Internal Hospital Fund' } });
  assert.equal(submit.errors, null);
  await writeProposalForms(client, submit.plan, { proposalId: 'p2', institutionId: 'inst', facts: submit.facts, submitting: true, saveFile });
  assert.equal(db.responses.length, 0, 'answers to a form it is no longer asked are removed');
});

test('files chosen in the browser are checked, stored, and only the proposal\'s own files are kept', async () => {
  const { db, client, publish } = fakeDb();
  const def = normalizeDefinition({ sections: [{ id: 's_a', title: 'Files', fields: [{ ...newField('file'), key: 'f_cv', label: 'CV', config: { accept: ['pdf'], maxSizeMb: 1, multiple: false } }] }] });
  db.forms.push({ id: 'files', institutionId: 'inst', name: 'Files', status: 'PUBLISHED', purpose: 'PROPOSAL', placement: { routes: ['FORM'] }, createdAt: new Date() });
  publish('files', def);
  const p = { id: 'p3', status: 'DRAFT', institutionId: 'inst', submissionRoute: 'FORM' };
  db.proposals.push(p);
  const fd = (name, size) => ({ get: (k) => (k === 'formFile_t0' ? new File([new Uint8Array(size)], name) : null) });

  const wrong = await checkProposalForms(client, { proposal: p, institutionId: 'inst', body: { formAnswers: { files: { f_cv: [{ pending: 't0' }] } } }, formData: fd('cv.exe', 5) });
  assert.match(formsErrorBody(wrong.errors).error, /CV: Allowed: pdf/);

  const good = await checkProposalForms(client, { proposal: p, institutionId: 'inst', body: { formAnswers: { files: { f_cv: [{ pending: 't0' }] } } }, formData: fd('cv.pdf', 5) });
  assert.equal(good.errors, null);
  await writeProposalForms(client, good.plan, { proposalId: 'p3', institutionId: 'inst', facts: good.facts, saveFile });
  assert.equal(db.responses[0].answers.f_cv[0].fileName, 'other_9_cv.pdf');

  const steal = await checkProposalForms(client, { proposal: p, institutionId: 'inst', body: { formAnswers: { files: { f_cv: [{ fileName: 'other_5_someone_else.pdf', url: '/x' }] } } } });
  await writeProposalForms(client, steal.plan, { proposalId: 'p3', institutionId: 'inst', facts: steal.facts, saveFile });
  assert.deepEqual(db.responses[0].answers.f_cv, []);
});

test('the version snapshot (#239) includes form answers as readable text', async () => {
  const { db, client, publish } = fakeDb();
  const def = normalizeDefinition({ sections: [{ id: 's_a', title: 'Study', fields: [{ ...newField('yes_no'), key: 'f_kids', label: 'Involves children' }] }] });
  db.forms.push({ id: 'f', institutionId: 'inst', name: 'Safeguarding', status: 'PUBLISHED', purpose: 'PROPOSAL', placement: { routes: ['FORM'] }, createdAt: new Date() });
  publish('f', def);
  const p = { id: 'p4', status: 'UNDER_REVIEW', institutionId: 'inst', title: 'Malaria study', submissionRoute: 'FORM' };
  db.proposals.push(p);
  db.responses.push({ id: 'r', formId: 'f', formVersionId: db.versions[0].id, version: 1, subjectType: 'PROPOSAL', subjectId: 'p4', answers: { f_kids: true }, createdAt: new Date() });
  assert.deepEqual(await formAnswersForSnapshot(client, p), { 'Safeguarding · Involves children': 'Yes' });
  const v = await recordSubmittedVersion(client, 'p4');
  assert.deepEqual(v.snapshot.formAnswers, { 'Safeguarding · Involves children': 'Yes' });
});
