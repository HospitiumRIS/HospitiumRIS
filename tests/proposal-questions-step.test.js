import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync('src/app/researcher/projects/proposals/create/page.js', 'utf8');

describe('institution questions get their own step (#250)', () => {
  it('questions render in their own step, not at the top of Review', () => {
    const questionsCase = page.indexOf('case 7: // Institution questions (#250)');
    const reviewCase = page.indexOf('case 8: // Proposal Summary');
    assert.ok(questionsCase > 0 && reviewCase > questionsCase);
    const fields = page.indexOf('<ProposalQuestionFields');
    assert.ok(fields > questionsCase && fields < reviewCase, 'question fields sit in the questions step');
    assert.equal(page.split('<ProposalQuestionFields').length - 1, 1, 'and nowhere else');
  });

  it('the step is skipped and hidden when the institution asks nothing', () => {
    assert.match(page, /const visibleSteps = STEP_META\.map\(\(_, i\) => i\)\.filter\(\(i\) => i !== QUESTIONS_STEP \|\| hasQuestionsStep\)/);
    assert.match(page, /prev \+ 1 === QUESTIONS_STEP && !hasQuestionsStep \? prev \+ 2/);
    assert.match(page, /prev - 1 === QUESTIONS_STEP && !hasQuestionsStep \? prev - 2/);
    assert.match(page, /if \(!visibleSteps\.includes\(index\)\) return null;/);
  });

  it('answers are part of the Review summary, and a missing answer opens the step', () => {
    assert.match(page, /step: QUESTIONS_STEP,\n\s+title: `\$\{institutionQuestions\.institutionName \|\| 'Institution'\} questions`/);
    assert.match(page, /setActiveStep\(QUESTIONS_STEP\);/);
  });
});

describe('step chips number the visible steps (#250 follow-up)', () => {
  it('a hidden questions step does not leave a gap in the numbers', () => {
    assert.match(page, /<CheckIcon sx=\{\{ fontSize: 13 \}\} \/> : visibleSteps\.indexOf\(index\) \+ 1\}/);
  });
});
