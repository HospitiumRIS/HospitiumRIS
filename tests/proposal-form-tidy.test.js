import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync('src/app/researcher/projects/proposals/create/page.js', 'utf8');

// The amount helpers live in the page; evaluate them from its source.
const grab = (name) => {
  const start = page.indexOf(`const ${name} = `);
  const end = page.indexOf('\n};\n', start) + 3;
  return page.slice(start, end);
};
// eslint-disable-next-line no-new-func
const { parseAmountInput, formatAmountInput } = new Function(`${grab('parseAmountInput')}\n${grab('formatAmountInput')}\nreturn { parseAmountInput, formatAmountInput };`)();

describe('proposal form tidy-ups (#249, #259)', () => {
  it('no collaborative proposals box or manuscripts search on the form (#249)', () => {
    assert.doesNotMatch(page, /fetchCollaborativeProposals/);
    assert.doesNotMatch(page, /Link related collaborative writing work/);
    assert.match(page, /linkedCollaborativeProposals: formData\.linkedCollaborativeProposals/, 'existing links are still sent back unchanged');
  });

  it('amounts show with separators and are stored as plain numbers', () => {
    assert.equal(formatAmountInput('12000000'), '12,000,000');
    assert.equal(formatAmountInput('1234.5'), '1,234.5');
    assert.equal(formatAmountInput(''), '');
    assert.equal(parseAmountInput('12,000,000'), '12000000');
    assert.equal(parseAmountInput('KSh 1,234.567'), '1234.56');
  });

  it('untitled milestones and deliverables are not saved', () => {
    assert.match(page, /milestones: \(formData\.milestones \|\| \[\]\)\.filter\(\(m\) => String\(m\?\.title \|\| ''\)\.trim\(\)\)/);
  });

  it('title box grows, abstract shows a word count', () => {
    assert.match(page, /label="Project Title \*"\n\s+multiline/);
    assert.match(page, /<WordCount value=\{formData\.abstract\} min=\{250\} max=\{500\} \/>/);
  });
});
