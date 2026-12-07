import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PROPOSAL_REQUIREMENTS,
  completionPercent,
  missingByStep,
  missingRequirements,
  ethicsStatus,
  plainText,
  submissionError,
  wordCount,
} from '../src/lib/proposal-requirements.js';

const COMPLETE = {
  title: 'TOTO-CARE',
  principalInvestigator: 'Justinah Kavata Maluni',
  departments: ['Pediatrics'],
  startDate: '2027-01-16',
  endDate: '2027-12-31',
  researchAreas: ['Neonatal care'],
  researchObjectives: '<p>Reduce newborn deaths</p>',
  methodology: '<p>Stepped-wedge cluster RCT</p>',
  abstract: '<p>Many newborn babies…</p>',
  fundingSource: 'Other',
  ethicsApprovalStatus: 'Approved', // written when an application is linked
};

describe('required fields before submit (#246)', () => {
  it('a complete proposal passes', () => {
    assert.deepEqual(missingRequirements(COMPLETE), []);
    assert.equal(completionPercent(COMPLETE), 100);
    assert.equal(submissionError(COMPLETE), null);
  });

  it('TOTO-CARE as submitted (empty research sections) is refused', () => {
    const toto = { ...COMPLETE, researchAreas: [], researchObjectives: '', methodology: '<p><br></p>', abstract: '&nbsp;' };
    const missing = missingRequirements(toto).map((m) => m.key);
    assert.deepEqual(missing, ['researchAreas', 'researchObjectives', 'methodology', 'abstract']);
    const err = submissionError(toto);
    assert.match(err.error, /Missing: at least one research area, research objectives, research methods, abstract/);
    assert.deepEqual(Object.keys(missingByStep(toto)), ['1']);
    assert.equal(completionPercent(toto), 64);
  });

  it('checks the timeline and the PI placeholder', () => {
    assert.deepEqual(missingRequirements({ ...COMPLETE, endDate: '2026-12-01' }).map((m) => m.key), ['endDate']);
    assert.deepEqual(missingRequirements({ ...COMPLETE, startDate: null }).map((m) => m.key), ['startDate']);
    assert.deepEqual(missingRequirements({ ...COMPLETE, principalInvestigator: 'Current User' }).map((m) => m.key), ['principalInvestigator']);
    assert.deepEqual(missingRequirements({ ...COMPLETE, departments: [' '] }).map((m) => m.key), ['departments']);
  });

  it('an empty proposal misses everything, 0%', () => {
    assert.equal(missingRequirements({}).length, PROPOSAL_REQUIREMENTS.length - 1); // the reason only applies to "not required"
    assert.equal(completionPercent({}), 0);
  });

  it('ethics: linked, not applied yet, or not required with a reason (#247)', () => {
    const base = { ...COMPLETE, ethicsApprovalStatus: '' };
    assert.deepEqual(missingRequirements(base).map((m) => m.key), ['ethics']);
    assert.deepEqual(missingRequirements({ ...base, linkedEthicsApplicationId: 'eth1' }), []);
    assert.deepEqual(missingRequirements({ ...base, ethicsApprovalStatus: 'Pending' }), []);
    assert.deepEqual(missingRequirements({ ...base, ethicsApprovalStatus: 'Not Required' }).map((m) => m.key), ['ethicsExemptionReason']);
    assert.deepEqual(missingRequirements({ ...base, ethicsApprovalStatus: 'Not Required', ethicsExemptionReason: 'Desk review of published data' }), []);
    // The form chose "link" but has not linked anything yet.
    assert.deepEqual(missingRequirements({ ...base, ethicsChoice: 'link' }).map((m) => m.key), ['ethics']);
    assert.equal(ethicsStatus({ ethicsApprovalStatus: 'Submitted' }), 'LINKED');
  });

  it('rich text is read as plain text', () => {
    assert.equal(plainText('<p>Hello&nbsp;<b>world</b></p>'), 'Hello world');
    assert.equal(wordCount('<p>one two</p><p>three</p>'), 3);
  });

  it('the server enforces it on PUT (before files are stored) and on /submit', () => {
    const put = readFileSync('src/app/api/proposals/[id]/route.js', 'utf8');
    const check = put.indexOf('submissionError({ ...existingProposal, ...incoming })');
    assert.ok(check > 0);
    assert.ok(check < put.indexOf('await saveProposalDocument(prefix'), 'checked before files are saved');
    const submit = readFileSync('src/app/api/proposals/[id]/submit/route.js', 'utf8');
    assert.match(submit, /submissionError\(proposal\)/);
  });
});
