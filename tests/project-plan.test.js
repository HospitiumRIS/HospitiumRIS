import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  applyChanges,
  buildBaseline,
  canDecideRequest,
  compareToBaseline,
  currentPlan,
  describeChanges,
  describeMilestoneEdit,
  needsBaseline,
  projectDates,
  projectTotal,
  validateAward,
  validateChangeRequest,
} from '../src/lib/project-plan.js';

const LINES = [
  { id: 'l1', category: 'Travel', description: null, amount: 4000 },
  { id: 'l2', category: 'Equipment', description: 'Freezer', amount: 12000 },
];
const PROJECT = {
  status: 'APPROVED', budgetCurrency: 'kes', totalBudgetAmount: 20000, grantAwardedAmount: null,
  startDate: '2027-01-01T00:00:00Z', endDate: '2027-12-31T00:00:00Z',
  milestones: [{ title: 'Ethics approval', dueDate: '2027-02-01' }, { title: 'Data collection', targetDate: '2027-06-30' }],
};

describe('project plan: award (#230)', () => {
  it('needs the amount and grant dates; the number is optional', () => {
    assert.equal(validateAward({}).error, 'Enter the amount awarded');
    assert.equal(validateAward({ grantAwardedAmount: 5000 }).error, 'Enter the grant start date');
    assert.equal(validateAward({ grantAwardedAmount: 5000, grantStartDate: '2027-02-01', grantEndDate: '2027-01-01' }).error, 'The grant end date is before its start date');
    assert.deepEqual(validateAward({ grantAwardedAmount: '18000.456', grantStartDate: '2027-02-01', grantEndDate: '2028-01-31T00:00:00Z', grantNumber: ' G-12 ' }).data,
      { grantAwardedAmount: 18000.46, grantNumber: 'G-12', grantStartDate: '2027-02-01', grantEndDate: '2028-01-31' });
  });
  it('the project uses the awarded amount and grant dates once awarded', () => {
    assert.equal(projectTotal(PROJECT), 20000);
    assert.equal(projectTotal({ ...PROJECT, grantAwardedAmount: '18000' }), 18000);
    assert.deepEqual(projectDates(PROJECT), { startDate: '2027-01-01', endDate: '2027-12-31' });
    assert.deepEqual(projectDates({ ...PROJECT, grantStartDate: '2027-02-01', grantEndDate: '2028-01-31' }), { startDate: '2027-02-01', endDate: '2028-01-31' });
  });
});

describe('project plan: the original plan (#230)', () => {
  it('records budget, lines, dates and milestones', () => {
    const b = buildBaseline(PROJECT, LINES, { source: 'AWARD', at: new Date('2027-01-05T00:00:00Z'), by: 'Office' });
    assert.equal(b.currency, 'KES');
    assert.equal(b.totalBudget, 20000);
    assert.equal(b.linesTotal, 16000);
    assert.deepEqual(b.milestones, [{ title: 'Ethics approval', dueDate: '2027-02-01' }, { title: 'Data collection', dueDate: '2027-06-30' }]);
    assert.equal(b.takenBy, 'Office');
  });
  it('is taken at award (replacing one taken at a first change) or before the first change', () => {
    assert.equal(needsBaseline({}, 'FIRST_CHANGE'), true);
    assert.equal(needsBaseline({ projectBaseline: { source: 'FIRST_CHANGE' } }, 'FIRST_CHANGE'), false);
    assert.equal(needsBaseline({ projectBaseline: { source: 'FIRST_CHANGE' } }, 'AWARD'), true);
    assert.equal(needsBaseline({ projectBaseline: { source: 'AWARD' } }, 'AWARD'), false);
  });
  it('compares with now: budget change, end date shift, milestones moved, added, removed', () => {
    const baseline = buildBaseline(PROJECT, LINES, { source: 'AWARD' });
    const now = currentPlan({
      ...PROJECT, grantAwardedAmount: 22000, endDate: '2028-01-30T00:00:00Z',
      milestones: [{ title: 'Ethics approval', dueDate: '2027-02-01' }, { title: 'Data collection', dueDate: '2027-07-30' }, { title: 'Final report', dueDate: '2028-01-15' }],
    }, LINES);
    const c = compareToBaseline(baseline, now);
    assert.deepEqual(c.budget, { planned: 20000, current: 22000, change: 2000 });
    assert.equal(c.dates.endShiftDays, 30);
    assert.deepEqual(c.milestones.map((m) => [m.title, m.state, m.days]), [['Ethics approval', 'ON_PLAN', 0], ['Data collection', 'MOVED', 30], ['Final report', 'ADDED', null]]);
    const removed = compareToBaseline(baseline, currentPlan({ ...PROJECT, milestones: [] }, LINES));
    assert.deepEqual(removed.milestones.map((m) => m.state), ['REMOVED', 'REMOVED']);
    assert.equal(compareToBaseline(null, now), null);
  });
  it('a renamed milestone keeps its place and shows the old name', () => {
    const baseline = buildBaseline(PROJECT, [], { source: 'AWARD' });
    const c = compareToBaseline(baseline, currentPlan({ ...PROJECT, milestones: [{ title: 'Ethics clearance', dueDate: '2027-02-01' }, PROJECT.milestones[1]] }, []));
    assert.equal(c.milestones[0].plannedTitle, 'Ethics approval');
    assert.equal(c.milestones[0].state, 'ON_PLAN');
  });
});

describe('project plan: budget change requests (#230)', () => {
  it('needs a reason and at least one valid change against current lines', () => {
    assert.equal(validateChangeRequest({ changes: [{ op: 'REMOVE', lineId: 'l1' }] }, LINES).error, 'Say why the budget needs to change');
    assert.equal(validateChangeRequest({ reason: 'x', changes: [] }, LINES).error, 'Add at least one change');
    assert.match(validateChangeRequest({ reason: 'x', changes: [{ op: 'REMOVE', lineId: 'gone' }] }, LINES).error, /no longer exists/);
    assert.match(validateChangeRequest({ reason: 'x', changes: [{ op: 'REMOVE', lineId: 'l1' }, { op: 'UPDATE', lineId: 'l1', amount: 5 }] }, LINES).error, /once per request/);
    assert.match(validateChangeRequest({ reason: 'x', changes: [{ op: 'ADD', category: 'Travel' }] }, LINES).error, /Enter an amount/);
    const ok = validateChangeRequest({ reason: ' Fieldwork moved ', changes: [{ op: 'UPDATE', lineId: 'l1', amount: '6500' }, { op: 'ADD', category: 'Participant costs', amount: 1500 }, { op: 'REMOVE', lineId: 'l2' }] }, LINES);
    assert.equal(ok.ok, true);
    assert.equal(ok.reason, 'Fieldwork moved');
    assert.deepEqual(ok.changes[0], { op: 'UPDATE', lineId: 'l1', category: 'Travel', description: null, amount: 6500 });
  });
  it('previews the lines after the change and describes it', () => {
    const changes = [{ op: 'UPDATE', lineId: 'l1', category: 'Travel', amount: 6500 }, { op: 'ADD', category: 'Participant costs', amount: 1500 }, { op: 'REMOVE', lineId: 'l2' }];
    assert.deepEqual(applyChanges(LINES, changes).map((l) => [l.category, l.amount]), [['Travel', 6500], ['Participant costs', 1500]]);
    assert.deepEqual(describeChanges(changes, LINES, 'KES'), ['Travel: KES 4,000 → KES 6,500', 'Add Participant costs: KES 1,500', 'Remove Equipment (KES 12,000)']);
  });
  it('only the office decides, never on their own request, only while pending', () => {
    const perms = { decide: true };
    assert.equal(canDecideRequest({ id: 'o' }, { status: 'PENDING', requestedById: 'r' }, perms), true);
    assert.equal(canDecideRequest({ id: 'r' }, { status: 'PENDING', requestedById: 'r' }, perms), false);
    assert.equal(canDecideRequest({ id: 'o' }, { status: 'APPROVED', requestedById: 'r' }, perms), false);
    assert.equal(canDecideRequest({ id: 'o' }, { status: 'PENDING', requestedById: 'r' }, { decide: false }), false);
  });
});

describe('project plan: milestone history (#230)', () => {
  it('describes what changed, and ignores edits that change nothing tracked', () => {
    assert.equal(describeMilestoneEdit(null, { title: 'Final report', dueDate: '2028-01-15' }), 'Milestone added: Final report (due 2028-01-15)');
    assert.equal(describeMilestoneEdit({ title: 'A', dueDate: '2027-01-01', status: 'pending' }, { title: 'A', dueDate: '2027-02-01', status: 'in_progress' }), 'Milestone A: due 2027-01-01 → 2027-02-01, status pending → in_progress');
    assert.equal(describeMilestoneEdit({ title: 'A', dueDate: '2027-01-01', notes: 'x' }, { title: 'A', dueDate: '2027-01-01', notes: 'y' }), null);
  });
});

describe('project plan: wiring (#230)', () => {
  it('the grant tracker records the award and shows proposals to their creator', () => {
    assert.match(readFileSync('src/app/api/researcher/grant-tracker/[id]/route.js', 'utf8'), /validateAward\(awardInput\)[\s\S]*recordAward\(id, award, user\)/);
    assert.match(readFileSync('src/lib/grant-tracker.js', 'utf8'), /p\."createdById" = \$\{user\.id\}/);
  });
  it('budget line and milestone changes take the baseline first and are logged', () => {
    const budget = readFileSync('src/lib/project-budget-server.js', 'utf8');
    assert.equal((budget.match(/ensureBaseline\(prisma, ctx\.proposal\.id, 'FIRST_CHANGE'/g) || []).length, 3);
    assert.equal((budget.match(/kind: 'BUDGET_LINE'/g) || []).length, 3);
    const ms = readFileSync('src/app/api/proposals/[id]/milestones/route.js', 'utf8');
    assert.match(ms, /ensureBaseline\(prisma, id, 'FIRST_CHANGE'/);
    assert.match(ms, /trackMilestoneChange/);
  });
  it('researchers propose; the office alone edits lines directly', () => {
    const budget = readFileSync('src/lib/project-budget-server.js', 'utf8');
    assert.match(budget, /requestChange: Boolean\(perms\.claim && !perms\.editLines\)/);
    const plan = readFileSync('src/lib/project-plan-server.js', 'utf8');
    assert.match(plan, /if \(!ctx\.perms\.requestChange\)/);
    assert.match(plan, /canDecideRequest\(ctx\.user, request, ctx\.perms\)/);
  });
});
