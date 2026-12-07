import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  approvalBlockedByEthics,
  ethicsGate,
  ethicsSummary,
  normalizeEthicsGateMode,
  proposalEthicsGate,
} from '../src/lib/ethics-gate.js';
import { normalizeFormConfig } from '../src/lib/proposal-questions.js';

const NOW = new Date('2026-12-07T09:00:00Z');
const app = (extra) => ({ status: 'APPROVED', expiryDate: '2027-12-04T00:00:00Z', conditionsMet: false, ...extra });

describe('ethics gate (#232)', () => {
  it('approved and valid: ok, not blocking', () => {
    const g = ethicsGate(app(), {}, NOW);
    assert.equal(g.code, 'OK');
    assert.equal(g.blocking, false);
    assert.match(g.message, /Valid until 4 Dec 2027/);
  });

  it('expiring within 60 days warns; expired is bad and blocking', () => {
    const soon = ethicsGate(app({ expiryDate: '2027-01-20T00:00:00Z' }), {}, NOW);
    assert.equal(soon.code, 'EXPIRING');
    assert.equal(soon.daysLeft, 44);
    assert.equal(soon.blocking, false);
    const gone = ethicsGate(app({ expiryDate: '2026-11-30T00:00:00Z' }), {}, NOW);
    assert.equal(gone.code, 'EXPIRED');
    assert.equal(gone.look, 'bad');
    assert.equal(gone.blocking, true);
    assert.equal(ethicsGate({ status: 'EXPIRED' }, {}, NOW).code, 'EXPIRED');
  });

  it('conditional approval with open conditions blocks; met conditions do not', () => {
    assert.equal(ethicsGate(app({ status: 'CONDITIONAL_APPROVAL' }), {}, NOW).code, 'CONDITIONS');
    assert.equal(ethicsGate(app({ status: 'CONDITIONAL_APPROVAL', conditionsMet: true }), {}, NOW).code, 'OK');
  });

  it('missing, "not applied yet" (Pending) and in-review applications are pending/missing', () => {
    assert.equal(ethicsGate(null, {}, NOW).code, 'MISSING');
    assert.equal(ethicsGate(null, { ethicsApprovalStatus: 'Pending' }, NOW).code, 'PENDING');
    assert.equal(ethicsGate({ status: 'UNDER_REVIEW' }, {}, NOW).code, 'PENDING');
    assert.equal(ethicsGate(null, { ethicsApprovalStatus: 'Not Required' }, NOW).code, 'NOT_REQUIRED');
    assert.equal(ethicsGate({ status: 'REJECTED' }, {}, NOW).code, 'REJECTED');
  });

  it('a linked application wins over the proposal field', () => {
    const p = { ethicsApprovalStatus: 'Pending', ethicsLinks: [{ ethicsApplication: app() }] };
    assert.equal(proposalEthicsGate(p, NOW).code, 'OK');
    const s = ethicsSummary({ ethicsApprovalStatus: 'Pending' }, NOW);
    assert.equal(s.attention, true);
  });

  it('only BLOCK mode stops approval, and only for blocking gaps', () => {
    const missing = ethicsGate(null, {}, NOW);
    const expiring = ethicsGate(app({ expiryDate: '2027-01-20T00:00:00Z' }), {}, NOW);
    assert.equal(approvalBlockedByEthics(missing, 'WARN'), null);
    assert.match(approvalBlockedByEthics(missing, 'BLOCK'), /must be in place before approval/);
    assert.equal(approvalBlockedByEthics(expiring, 'BLOCK'), null);
    assert.equal(normalizeEthicsGateMode('block'), 'BLOCK');
    assert.equal(normalizeEthicsGateMode(undefined), 'WARN');
    assert.equal(normalizeFormConfig({}).ethicsGate, 'WARN');
    assert.equal(normalizeFormConfig({ ethicsGate: 'BLOCK' }).ethicsGate, 'BLOCK');
  });

  it('the decision route enforces the setting', () => {
    const src = readFileSync('src/app/api/proposals/[id]/review/route.js', 'utf8');
    assert.match(src, /approvalBlockedByEthics\(proposalEthicsGate\(proposal\), config\.ethicsGate\)/);
  });
});

describe('ethics not required: the reason reaches the office (#247)', () => {
  it('shows the researcher reason in the gate message', () => {
    const g = ethicsGate(null, { ethicsApprovalStatus: 'Not Required', ethicsExemptionReason: 'Desk review of published data' }, NOW);
    assert.equal(g.code, 'NOT_REQUIRED');
    assert.match(g.message, /Desk review of published data/);
  });
});

describe('linked ethics in the proposal routes (#257)', () => {
  it('PUT checks access, takes status from the application and removes old links', () => {
    const src = readFileSync('src/app/api/proposals/[id]/route.js', 'utf8');
    assert.match(src, /canAccessEthicsApplication\(prisma, auth\.user, linkedApp\)/);
    assert.match(src, /ethicsApprovalStatus: linkedApp \? linkedStatusLabel\(linkedApp\.status\)/);
    assert.match(src, /proposalEthicsLink\.deleteMany/);
  });
  it('POST checks access before linking and requires fields when submitting', () => {
    const src = readFileSync('src/app/api/proposals/route.js', 'utf8');
    assert.match(src, /canAccessEthicsApplication\(prisma, user, app\)/);
    assert.match(src, /submissionError\(proposalData\)/);
  });
});
