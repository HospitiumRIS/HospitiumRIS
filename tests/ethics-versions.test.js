import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ROUTES, applicationUpdateForOutcome, applyDecision, buildStages, canStartChange, diffSnapshots,
  inForceLabel, inForceVersion, nextVersionLabel, normalizeWorkflow, plainValue, protocolSummary,
  returnedVersion, versionLabel, versionState,
} from '../src/lib/ethics-versions.js';

let n = 0;
const v = (kind, major, minor, status, extra = {}) => ({
  id: `v${++n}`, kind, versionMajor: major, versionMinor: minor, renewalSeq: 0, status,
  submittedAt: new Date(Date.UTC(2025, 0, n)).toISOString(), stages: [], snapshot: {}, ...extra,
});

// v1.0 returned → v1.1 approved → v2.0 major amendment approved → R1 renewal → v2.1 minor in review
const history = () => {
  n = 0;
  return [
    v('INITIAL', 1, 0, 'RETURNED'),
    v('REVISION', 1, 1, 'APPROVED'),
    v('AMENDMENT_MAJOR', 2, 0, 'APPROVED'),
    v('RENEWAL', 2, 0, 'APPROVED', { renewalSeq: 1 }),
    v('AMENDMENT_MINOR', 2, 1, 'IN_REVIEW', { stages: buildStages(DEFAULT_ROUTES, 'AMENDMENT_MINOR') }),
  ];
};

describe('numbering', () => {
  it('starts at v1.0', () => {
    assert.equal(nextVersionLabel([], 'INITIAL'), 'v1.0');
    assert.equal(nextVersionLabel([], 'EXTERNAL'), 'v1.0');
  });
  it('resubmissions and minor amendments add 0.1, major amendments the next whole number', () => {
    const h = history();
    assert.equal(nextVersionLabel(h, 'REVISION'), 'v2.2');
    assert.equal(nextVersionLabel(h, 'AMENDMENT_MINOR'), 'v2.2');
    assert.equal(nextVersionLabel(h, 'AMENDMENT_MAJOR'), 'v3.0');
    assert.equal(nextVersionLabel(h.slice(0, 1), 'REVISION'), 'v1.1');
  });
  it('renewals keep the number of the version in force and add R', () => {
    const h = history();
    assert.equal(nextVersionLabel(h, 'RENEWAL'), 'v2.0 · R2');
    assert.equal(versionLabel(h[3]), 'v2.0 · R1');
  });
});

describe('in force', () => {
  it('is the latest approved content version, with its renewal tag', () => {
    const h = history();
    assert.equal(inForceVersion(h).id, h[2].id);
    assert.equal(inForceLabel(h), 'v2.0 · R1');
  });
  it('a pending amendment does not replace it', () => {
    const h = history();
    assert.equal(versionState(h[4], h).label, 'In review · stage 1 of 2');
    assert.equal(versionState(h[1], h).label, 'Superseded');
    assert.equal(versionState(h[2], h).label, 'In force');
  });
  it('returned is only the latest version', () => {
    const h = history();
    assert.equal(returnedVersion(h), null);
    assert.equal(returnedVersion(h.slice(0, 1)).id, h[0].id);
  });
});

describe('starting a change', () => {
  it('blocks a second open change by default', () => {
    const r = canStartChange({ versions: history(), kind: 'AMENDMENT_MAJOR' });
    assert.equal(r.ok, false);
    assert.match(r.reason, /v2\.1 is still open/);
  });
  it('allows it when the institution turns the policy off', () => {
    const policies = normalizeWorkflow({ policies: { oneOpenChange: false } }).policies;
    assert.equal(canStartChange({ versions: history(), kind: 'RENEWAL', policies }).ok, true);
  });
  it('needs a version in force and the right kind for the source', () => {
    assert.equal(canStartChange({ versions: [], kind: 'RENEWAL' }).ok, false);
    assert.equal(canStartChange({ external: true, versions: history().slice(0, 3), kind: 'RENEWAL' }).ok, false);
  });
});

describe('decisions', () => {
  it('approve moves through stages, then closes the version', () => {
    const h = history();
    const a = applyDecision(h[4], 'APPROVE', { by: { id: 'u', name: 'Sec' } });
    assert.equal(a.outcome, 'ADVANCED');
    assert.equal(a.version.stages[1].state, 'CURRENT');
    const b = applyDecision(a.version, 'APPROVE', { by: { id: 'c', name: 'Chair' } });
    assert.equal(b.outcome, 'APPROVED');
    assert.equal(b.version.status, 'APPROVED');
  });
  it('a returned amendment leaves the approved application approved', () => {
    const h = history();
    const r = applyDecision(h[4], 'RETURN', { comment: 'Why 24 months?' });
    const versions = h.map((x) => (x.id === r.version.id ? r.version : x));
    const upd = applicationUpdateForOutcome({ app: { status: 'APPROVED' }, version: r.version, versions, outcome: r.outcome });
    assert.equal(upd.status, undefined);
    assert.equal(inForceVersion(versions).id, h[2].id);
  });
  it('a returned first submission puts the application into revision', () => {
    n = 0;
    const first = v('INITIAL', 1, 0, 'IN_REVIEW', { stages: buildStages(DEFAULT_ROUTES, 'INITIAL') });
    const r = applyDecision(first, 'RETURN', { comment: 'Clarify consent' });
    assert.equal(applicationUpdateForOutcome({ app: { status: 'UNDER_REVIEW' }, version: r.version, versions: [r.version], outcome: r.outcome }).status, 'REVISION_REQUESTED');
  });
  it('an approved amendment copies its snapshot into the application', () => {
    const h = history();
    const amend = { ...h[4], snapshot: { title: 'T', studyDuration: '24 months', participantCount: '320' } };
    const a = applyDecision(applyDecision(amend, 'APPROVE').version, 'APPROVE');
    const versions = h.map((x) => (x.id === a.version.id ? a.version : x));
    const upd = applicationUpdateForOutcome({ app: { status: 'APPROVED', approvalDate: '2025-03-01', expiryDate: '2027-03-14' }, version: a.version, versions, outcome: a.outcome });
    assert.equal(upd.studyDuration, '24 months');
    assert.equal(upd.participantCount, 320);
    assert.equal(upd.expiryDate, undefined);
  });
  it('an approved renewal moves the expiry', () => {
    const h = history().slice(0, 3);
    const ren = { ...v('RENEWAL', 2, 0, 'IN_REVIEW', { renewalSeq: 1, requestedValidTo: '2028-03-14', stages: buildStages(DEFAULT_ROUTES, 'RENEWAL') }) };
    const done = applyDecision(applyDecision(ren, 'APPROVE').version, 'APPROVE').version;
    const upd = applicationUpdateForOutcome({ app: { status: 'APPROVED', expiryDate: '2027-03-14' }, version: done, versions: [...h, done], outcome: 'APPROVED' });
    assert.equal(new Date(upd.expiryDate).toISOString().slice(0, 10), '2028-03-14');
  });
  it('refuses a version that is not open', () => {
    assert.throws(() => applyDecision(history()[2], 'APPROVE'));
  });
});

describe('workflow and diffs', () => {
  it('fills missing or empty routes from the defaults and clamps policies', () => {
    const w = normalizeWorkflow({ routes: { INITIAL: [{ name: '  ' }], RENEWAL: [{ name: 'Chair only', role: 'ERC Chair' }] }, policies: { renewalWindowDays: 1000, keepInForce: false } });
    assert.equal(w.routes.INITIAL.length, 3);
    assert.deepEqual(w.routes.RENEWAL, [{ name: 'Chair only', role: 'ERC Chair', type: 'BOARD' }]);
    assert.equal(w.policies.renewalWindowDays, 365);
    assert.equal(w.policies.keepInForce, false);
  });
  it('compares text without markup', () => {
    assert.equal(plainValue('<p>Hello&nbsp;world</p>'), 'Hello world');
    const d = diffSnapshots({ title: 'A', methodology: '<p>x</p>', participantCount: 240 }, { title: 'A', methodology: 'x', participantCount: 320 });
    assert.deepEqual(d.map((c) => c.field), ['participantCount']);
  });
  it('summarises the next step for the researcher', () => {
    n = 0;
    const returned = [v('INITIAL', 1, 0, 'RETURNED')];
    assert.equal(protocolSummary({ status: 'REVISION_REQUESTED' }, returned).nextStep.key, 'revise');
    const now = new Date('2026-12-04');
    const s = protocolSummary({ status: 'APPROVED', expiryDate: '2027-01-10' }, history().slice(0, 4), { now });
    assert.equal(s.state, 'RENEWAL_DUE');
    assert.equal(s.nextStep.key, 'renew');
  });
});

describe('boolean fields', () => {
  it('a missing yes/no field is the same as "no"', () => {
    assert.deepEqual(diffSnapshots({ vulnerablePopulations: false }, {}), []);
    assert.equal(diffSnapshots({ vulnerablePopulations: false }, { vulnerablePopulations: true }).length, 1);
  });
});
