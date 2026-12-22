import test from 'node:test';
import assert from 'node:assert/strict';
import { definitionErrors } from '../src/lib/forms/definition.js';
import { formErrors } from '../src/lib/forms/logic.js';
import { checkAnswers } from '../src/lib/forms/answers.js';
import { normalizeQuestions, validateAnswers, answersForDisplay } from '../src/lib/proposal-questions.js';
import {
  applicableForms, formAnswersText, legacyKeys, legacyToAnswers, legacyToDefinition, prepareResponse, proposalFacts,
  readResponse, responseFiles, settleFiles, takeOutFiles,
} from '../src/lib/forms/proposal.js';

const QUESTIONS = normalizeQuestions([
  { id: 'q_partner', label: 'Partner organisation', type: 'text', required: true },
  { id: 'q_summary', label: 'Lay summary', type: 'long' },
  { id: 'q_participants', label: 'Number of participants', type: 'number', required: true },
  { id: 'q_site', label: 'Study site', type: 'select', options: ['Nairobi', 'Kisumu', 'Mombasa'], required: true },
  { id: 'q_minors', label: 'Does the study involve children?', type: 'yesno', required: true, followUp: { label: 'How will assent be obtained?', required: true } },
  { id: 'q_start', label: 'Recruitment starts', type: 'date' },
  { id: 'q_letter', label: 'Letter of support', type: 'file', required: true },
  { id: 'Weird-ID 7', label: 'Odd id', type: 'text' },
]);
const LETTER = { fileName: 'other_1700_letter.pdf', originalName: 'letter.pdf', url: '/uploads/proposals/other_1700_letter.pdf', size: 2048, mimeType: 'application/pdf' };
const ANSWERS = {
  q_partner: 'KEMRI',
  q_summary: 'A study of\nmalaria in children.',
  q_participants: 240.5,
  q_site: 'Kisumu',
  q_minors: { value: true, followUp: 'Assent forms in Dholuo and English.' },
  q_start: '2027-02-01',
  q_letter: LETTER,
};

test('#228 questions become a valid form: one field per question, a follow-up shown on Yes', () => {
  const def = legacyToDefinition(QUESTIONS, { title: 'Proposal questions' });
  assert.deepEqual(definitionErrors(def), []);
  assert.deepEqual(formErrors(def), []);
  const fields = def.sections[0].fields;
  assert.deepEqual(fields.map((f) => f.type), ['short_text', 'long_text', 'number', 'single_choice', 'yes_no', 'long_text', 'date', 'file', 'short_text']);
  assert.deepEqual(fields.map((f) => f.label).slice(4, 6), ['Does the study involve children?', 'How will assent be obtained?']);
  assert.deepEqual(fields[5].showIf, { match: 'all', conditions: [{ source: 'field', key: fields[4].key, op: 'equals', value: true }] });
  assert.equal(fields[3].options.map((o) => o.label).join(), 'Nairobi,Kisumu,Mombasa');
  assert.deepEqual(fields.filter((f) => f.required).map((f) => f.label), ['Partner organisation', 'Number of participants', 'Study site', 'Does the study involve children?', 'How will assent be obtained?', 'Letter of support']);
  // Keys are valid, unique and the same every time (answers map to the same keys)
  const keys = Object.values(legacyKeys(QUESTIONS)).map((k) => k.key);
  assert.ok(keys.every((k) => /^[a-z][a-z0-9_]{2,39}$/.test(k)));
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual(legacyKeys(QUESTIONS), legacyKeys(normalizeQuestions(QUESTIONS)));
});

test('#228 answers are carried over to the new keys with nothing lost (migration test)', () => {
  const def = legacyToDefinition(QUESTIONS);
  const a = legacyToAnswers(QUESTIONS, ANSWERS);
  const k = legacyKeys(QUESTIONS);
  assert.equal(a[k.q_partner.key], 'KEMRI');
  assert.equal(a[k.q_summary.key], 'A study of\nmalaria in children.');
  assert.equal(a[k.q_participants.key], 240.5);
  assert.equal(a[k.q_site.key], 'o_2');
  assert.equal(a[k.q_minors.key], true);
  assert.equal(a[k.q_minors.followUpKey], 'Assent forms in Dholuo and English.');
  assert.equal(a[k.q_start.key], '2027-02-01');
  assert.equal(a[k.q_letter.key][0].fileName, 'other_1700_letter.pdf');
  // Every answered question is still answered, reading the same, and the form accepts it
  assert.equal(validateAnswers(QUESTIONS, ANSWERS).ok, true);
  assert.equal(checkAnswers(def, a).count, 0);
  const before = answersForDisplay(QUESTIONS, ANSWERS).filter((r) => r.answered).map((r) => [r.label, r.text]);
  const rows = readResponse(def, a)[0].rows;
  const after = new Map(rows.map((r) => [r.label, r.text]));
  for (const [label, text] of before) assert.equal(after.get(label), text, label);
  assert.equal(after.get('How will assent be obtained?'), 'Assent forms in Dholuo and English.');
  // A follow-up answered under "No" was never shown; an unanswered required question stays unanswered
  const partial = legacyToAnswers(QUESTIONS, { q_minors: { value: false }, q_site: 'Not an option' });
  assert.deepEqual(partial, { [k.q_minors.key]: false });
  assert.ok(checkAnswers(def, partial).errors[k.q_partner.key]);
  assert.equal(checkAnswers(def, partial).errors[k.q_minors.followUpKey], undefined, 'not required while hidden');
});

test('placement decides which forms a proposal is asked; a submitted form stays', () => {
  const forms = [
    { formId: 'both', placement: { routes: ['FORM', 'UPLOAD'], fundingSources: [], departments: [] } },
    { formId: 'upload', placement: { routes: ['UPLOAD'], fundingSources: [], departments: [] } },
    { formId: 'trials', placement: { routes: ['FORM'], fundingSources: ['Clinical Trial Sponsor'], departments: [] } },
    { formId: 'paeds', placement: { routes: ['FORM'], fundingSources: [], departments: ['Paediatrics'] } },
    { formId: 'old', locked: true, placement: { routes: ['UPLOAD'], fundingSources: [], departments: [] } },
  ];
  const ids = (p) => applicableForms(forms, proposalFacts(p)).map((f) => f.formId);
  assert.deepEqual(ids({ submissionRoute: 'FORM' }), ['both', 'old'], 'the upload-only form is not on the full form');
  assert.deepEqual(ids({ submissionRoute: 'UPLOAD' }), ['both', 'upload', 'old']);
  assert.deepEqual(ids({ fundingSource: 'clinical trial sponsor', departments: ['Surgery', 'paediatrics'] }), ['both', 'trials', 'paeds', 'old']);
  assert.deepEqual(proposalFacts({ researchAreas: ['Malaria'], departments: 'Surgery' }), { fundingSource: '', researchArea: ['Malaria'], submissionRoute: 'FORM', department: ['Surgery'] });
});

test('files: chosen files are sent with tokens; the server keeps only its own files', () => {
  const def = legacyToDefinition(QUESTIONS);
  const key = legacyKeys(QUESTIONS).q_letter.key;
  const chosen = new File(['%PDF'], 'new-letter.pdf', { type: 'application/pdf' });
  const out = takeOutFiles(def, { [key]: [chosen], other: 'x' }, 'form1_');
  assert.deepEqual(out.answers[key], [{ pending: 'form1_0' }]);
  assert.equal(out.files[0].file, chosen);
  assert.equal(out.answers.other, 'x');

  const saved = { fileName: 'other_9_new-letter.pdf', originalName: 'new-letter.pdf', url: '/u/x', size: 4 };
  assert.deepEqual(settleFiles(def, out.answers, { uploaded: { form1_0: saved } })[key], [{ ...saved, name: 'new-letter.pdf' }]);
  // Kept when it is already the response's own file; dropped when it is not
  const previous = { [key]: [LETTER] };
  assert.equal(settleFiles(def, { [key]: [{ fileName: LETTER.fileName }] }, { previous })[key][0].url, LETTER.url);
  assert.deepEqual(settleFiles(def, { [key]: [{ fileName: 'someone-elses.pdf', url: '/steal' }] }, { previous })[key], []);
  assert.deepEqual(responseFiles(def, previous).map((f) => f.fileName), [LETTER.fileName]);
});

test('saving: hidden answers dropped; submitting checks what is shown', () => {
  const def = legacyToDefinition(QUESTIONS);
  const k = legacyKeys(QUESTIONS);
  const draft = prepareResponse(def, { [k.q_minors.key]: false, [k.q_minors.followUpKey]: 'left over' });
  assert.equal(draft.errors, null);
  assert.equal(draft.answers[k.q_minors.followUpKey], undefined);
  const sub = prepareResponse(def, legacyToAnswers(QUESTIONS, { ...ANSWERS, q_minors: { value: true } }), { submitting: true });
  assert.deepEqual(Object.keys(sub.errors), [k.q_minors.followUpKey]);
});

test('answers as text for the version comparison', () => {
  const def = legacyToDefinition(QUESTIONS);
  const text = formAnswersText([{ name: 'Proposal questions', definition: def, answers: legacyToAnswers(QUESTIONS, ANSWERS) }]);
  assert.equal(text['Proposal questions · Study site'], 'Kisumu');
  assert.equal(text['Proposal questions · Does the study involve children?'], 'Yes');
  assert.equal(text['Proposal questions · Letter of support'], 'letter.pdf');
  assert.equal(text['Proposal questions · Lay summary'], 'A study of\nmalaria in children.');
  assert.equal(Object.keys(text).length, 8);
});

test('in the browser: files out for sending, stored files back after the save, checks see file names', async () => {
  const { takeOutAllFiles, replaceSentFiles, checkFormsInBrowser } = await import('../src/lib/forms/proposal.js');
  const cv = new File(['x'], 'cv.pdf');
  const answers = { formA: { f_cv: [cv], f_name: 'Ann', rows: [{ f_doc: [new File(['y'], 'b.docx')] }] } };
  const sent = takeOutAllFiles(answers);
  assert.deepEqual(sent.formAnswers, { formA: { f_cv: [{ pending: 't0' }], f_name: 'Ann', rows: [{ f_doc: [{ pending: 't1' }] }] } });
  assert.deepEqual(sent.files.map((f) => f.file.name), ['cv.pdf', 'b.docx']);
  const saved = { f_cv: [{ fileName: 'other_1_cv.pdf', name: 'cv.pdf' }], f_name: 'Ann', rows: [{ f_doc: [{ fileName: 'other_2_b.docx' }] }] };
  const after = replaceSentFiles({ ...answers.formA, f_name: 'Ann B' }, saved);
  assert.equal(after.f_cv[0].fileName, 'other_1_cv.pdf');
  assert.equal(after.rows[0].f_doc[0].fileName, 'other_2_b.docx');
  assert.equal(after.f_name, 'Ann B', 'typing since the save is kept');

  const def = { sections: [{ id: 's', title: 'S', fields: [{ key: 'f_cv', type: 'file', label: 'CV', required: true, config: { accept: ['pdf'], maxSizeMb: 1 } }] }] };
  assert.deepEqual(checkFormsInBrowser([{ formId: 'formA', definition: def }], { formA: { f_cv: [cv] } }), {});
  assert.deepEqual(checkFormsInBrowser([{ formId: 'formA', definition: def }], { formA: {} }), { formA: { f_cv: 'This is required.' } });
});
