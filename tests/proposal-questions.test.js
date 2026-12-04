import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  answerFiles,
  answersForDisplay,
  cleanAnswers,
  normalizeQuestions,
  questionSetErrors,
  questionsForProposal,
  validateAnswers,
} from '../src/lib/proposal-questions.js';

const SET = normalizeQuestions([
  { id: 'theme', label: 'Strategic research theme', type: 'select', required: true, options: ['Infectious disease', 'Maternal health', 'infectious disease', ''] },
  { id: 'partners', label: 'Are partner institutions involved?', type: 'yesno', required: true, followUp: { label: 'Which institutions, and their role', required: true } },
  { id: 'students', label: 'Postgraduate students involved', type: 'number' },
  { id: 'letter', label: 'Head of department endorsement letter', type: 'file', required: true },
  { id: 'start', label: 'Fieldwork start', type: 'date' },
  { id: 'notes', label: 'Anything else', type: 'long' },
]);
const LETTER = { fileName: 'other_1_letter.pdf', originalName: 'letter.pdf', url: '/api/files/f1', fileId: 'f1', mimeType: 'application/pdf', size: 1200 };

describe('proposal questions: the institution\'s set (#228)', () => {
  it('keeps known types, trims, de-duplicates options and drops unnamed questions', () => {
    const qs = normalizeQuestions([
      { label: '  Lab space?  ', type: 'weird' },
      { label: '' },
      { label: 'Lab space?', type: 'text' },
      { label: 'Pick', type: 'select', options: ['A', 'a', 'B'] },
      { label: 'Yes or no', type: 'yesno', followUp: { label: '' } },
    ]);
    assert.equal(qs.length, 4);
    assert.equal(qs[0].type, 'text');
    assert.equal(qs[0].label, 'Lab space?');
    assert.notEqual(qs[0].id, qs[1].id, 'ids are unique');
    assert.deepEqual(qs[2].options, ['A', 'B']);
    assert.equal(qs[3].followUp, null);
    assert.deepEqual(SET[0].options, ['Infectious disease', 'Maternal health']);
  });
  it('keeps ids, so answers stay attached after edits', () => {
    assert.deepEqual(normalizeQuestions(SET).map((q) => q.id), SET.map((q) => q.id));
  });
  it('a list needs at least two options; at most 30 questions', () => {
    assert.deepEqual(questionSetErrors(normalizeQuestions([{ label: 'Pick', type: 'select', options: ['Only'] }])), ['"Pick" needs at least two options to pick from.']);
    assert.equal(normalizeQuestions(Array.from({ length: 40 }, (_, i) => ({ label: `Q${i}` }))).length, 30);
  });
});

describe('proposal questions: answers (#228)', () => {
  it('types answers and drops ones that do not fit', () => {
    const a = cleanAnswers(SET, {
      theme: 'Not an option', partners: { value: 'yes', followUp: '  Partner U: data collection ' }, students: '3',
      start: '2027-02-01T00:00:00.000Z', notes: '  long text  ', stray: 'x', letter: { fileName: 'someone-elses.pdf' },
    });
    assert.equal('theme' in a, false);
    assert.deepEqual(a.partners, { value: true, followUp: 'Partner U: data collection' });
    assert.equal(a.students, 3);
    assert.equal(a.start, '2027-02-01');
    assert.equal(a.notes, 'long text');
    assert.equal('stray' in a, false);
    assert.equal('letter' in a, false, 'a file never comes from the browser');
  });
  it('files come from what the server saved or already holds; null removes', () => {
    assert.deepEqual(cleanAnswers(SET, {}, { uploaded: { letter: LETTER } }).letter, LETTER);
    assert.deepEqual(cleanAnswers(SET, {}, { previous: { letter: LETTER } }).letter, LETTER);
    assert.equal('letter' in cleanAnswers(SET, { letter: null }, { previous: { letter: LETTER } }), false);
  });
  it('No drops a follow-up answer', () => {
    assert.deepEqual(cleanAnswers(SET, { partners: { value: false, followUp: 'x' } }).partners, { value: false });
  });
});

describe('proposal questions: submitting (#228)', () => {
  it('lists required questions without an answer, and a required follow-up', () => {
    const none = validateAnswers(SET, {});
    assert.equal(none.ok, false);
    assert.deepEqual(none.errors.map((e) => e.id), ['theme', 'partners', 'letter']);
    assert.equal(none.errors.find((e) => e.id === 'letter').message, 'Upload: Head of department endorsement letter');
    const noFollowUp = validateAnswers(SET, { theme: 'Maternal health', partners: { value: true }, letter: LETTER });
    assert.deepEqual(noFollowUp.errors, [{ id: 'partners', message: 'Answer: Which institutions, and their role' }]);
    assert.equal(validateAnswers(SET, { theme: 'Maternal health', partners: { value: false }, letter: LETTER }).ok, true);
  });
  it('drafts follow the current questions; submitted proposals keep theirs', () => {
    const snapshot = [{ id: 'old', label: 'Old question', type: 'text', required: true }];
    assert.deepEqual(questionsForProposal({ status: 'DRAFT', customQuestions: snapshot }, SET).map((q) => q.id), SET.map((q) => q.id));
    assert.deepEqual(questionsForProposal({ status: 'REVISION_REQUESTED', customQuestions: snapshot }, SET).map((q) => q.id), ['old']);
    assert.deepEqual(questionsForProposal({ status: 'UNDER_REVIEW' }, SET), [], 'submitted before questions existed: none');
    assert.deepEqual(questionsForProposal(null, SET).map((q) => q.id), SET.map((q) => q.id));
  });
});

describe('proposal questions: showing answers (#228)', () => {
  it('gives each question its answer as text', () => {
    const rows = answersForDisplay(SET, { theme: 'Maternal health', partners: { value: true, followUp: 'Partner U' }, students: 0, letter: LETTER });
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    assert.equal(by.theme.text, 'Maternal health');
    assert.equal(by.partners.text, 'Yes');
    assert.equal(by.partners.detail, 'Partner U');
    assert.equal(by.students.text, '0');
    assert.equal(by.letter.text, 'letter.pdf');
    assert.equal(by.start.answered, false);
    assert.deepEqual(answerFiles({ letter: LETTER, theme: 'x' }), [LETTER]);
  });
});

describe('proposal questions: wiring (#228)', () => {
  it('create, save and submit all check the answers; downloads include answer files', () => {
    assert.match(readFileSync('src/app/api/proposals/route.js', 'utf8'), /prepareProposalAnswers/);
    assert.match(readFileSync('src/app/api/proposals/[id]/route.js', 'utf8'), /prepareProposalAnswers/);
    assert.match(readFileSync('src/app/api/proposals/[id]/submit/route.js', 'utf8'), /validateAnswers/);
    assert.match(readFileSync('src/app/api/proposals/[id]/files/[fileName]/route.js', 'utf8'), /answerFiles\(proposal\.customAnswers\)/);
  });
  it('the settings API is for the research office of the institution', () => {
    const src = readFileSync('src/app/api/institution/proposal-form/route.js', 'utf8');
    assert.equal((src.match(/requireInstitutionPortalAccess\(\)/g) || []).length, 2);
    assert.match(src, /institutionId: access\.institution\.id/);
  });
});
