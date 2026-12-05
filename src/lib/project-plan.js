/**
 * From approved proposal to running project (#230). Pure: no database, no Next.js.
 *
 * - Award: when the grant is marked AWARDED the awarded amount and grant dates are
 *   recorded; the project's budget total and dates then use them.
 * - Original plan (baseline): budget, dates and milestones as they stood at award, or at
 *   the first change for a project with no external grant. Kept for comparison.
 * - Budget change requests: a researcher on the project proposes added, changed or
 *   removed budget lines; the research office approves (applied) or rejects them.
 */

const DAY = 24 * 60 * 60 * 1000;
const money = (v) => Math.round(Number(v || 0) * 100) / 100;
const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
const dayOf = (v) => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
};
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/* ------------------------------------------------------------------- award */

/**
 * Award details, required when the grant tracker status becomes AWARDED.
 * body: { grantAwardedAmount, grantNumber, grantStartDate, grantEndDate }
 */
export function validateAward(body = {}) {
  const amount = num(body.grantAwardedAmount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e12) return { error: 'Enter the amount awarded' };
  const start = dayOf(body.grantStartDate);
  const end = dayOf(body.grantEndDate);
  if (!start) return { error: 'Enter the grant start date' };
  if (!end) return { error: 'Enter the grant end date' };
  if (end < start) return { error: 'The grant end date is before its start date' };
  return {
    ok: true,
    data: { grantAwardedAmount: money(amount), grantNumber: text(body.grantNumber, 120) || null, grantStartDate: start, grantEndDate: end },
  };
}

/** The total the project's budget is measured against: awarded amount, else the proposal's. */
export function projectTotal(p = {}) {
  const awarded = num(p.grantAwardedAmount);
  if (Number.isFinite(awarded) && awarded > 0) return money(awarded);
  const total = num(p.totalBudgetAmount);
  return Number.isFinite(total) ? money(total) : null;
}

/** Project dates: the grant's when awarded, else the proposal's. */
export function projectDates(p = {}) {
  return { startDate: dayOf(p.grantStartDate || p.startDate), endDate: dayOf(p.grantEndDate || p.endDate) };
}

/* ---------------------------------------------------------------- baseline */

const milestoneTitle = (m, i) => text(m?.title || m?.name, 200) || `Milestone ${i + 1}`;
const milestoneDue = (m) => dayOf(m?.dueDate || m?.targetDate);

/** The plan as it stands now, in the shape a baseline keeps. */
export function currentPlan(p = {}, lines = []) {
  const linesTotal = money(lines.reduce((s, l) => s + Number(l.amount || 0), 0));
  return {
    currency: String(p.budgetCurrency || 'USD').toUpperCase(),
    totalBudget: projectTotal(p),
    linesTotal: lines.length ? linesTotal : null,
    lines: lines.map((l) => ({ category: l.category, description: l.description || null, amount: money(l.amount) })),
    ...projectDates(p),
    milestones: (Array.isArray(p.milestones) ? p.milestones : []).map((m, i) => ({ title: milestoneTitle(m, i), dueDate: milestoneDue(m) })),
  };
}

/** A baseline taken now. source: AWARD | FIRST_CHANGE. */
export function buildBaseline(p, lines, { source, at = new Date(), by = null } = {}) {
  return { ...currentPlan(p, lines), source, takenAt: at.toISOString(), takenBy: by };
}

/**
 * Should a baseline be taken now? At award always (it replaces one taken at a first
 * change); before any other change only when there is none yet.
 */
export function needsBaseline(p = {}, reason) {
  if (reason === 'AWARD') return !p.projectBaseline || p.projectBaseline.source !== 'AWARD';
  return !p.projectBaseline;
}

const days = (a, b) => (a && b ? Math.round((new Date(b) - new Date(a)) / DAY) : null);

/**
 * Original plan against now: budget, dates, and each milestone (matched by title, then
 * by position) as ON_PLAN, MOVED (with days), ADDED or REMOVED.
 */
export function compareToBaseline(baseline, now) {
  if (!baseline) return null;
  const plannedBudget = baseline.totalBudget ?? null;
  const currentBudget = now.totalBudget ?? null;
  const used = new Set();
  const key = (t) => String(t || '').trim().toLowerCase();
  const milestones = [];
  (baseline.milestones || []).forEach((b, i) => {
    let j = now.milestones.findIndex((m, k) => !used.has(k) && key(m.title) === key(b.title));
    if (j < 0 && i < now.milestones.length && !used.has(i)) j = i;
    if (j < 0) { milestones.push({ title: b.title, plannedDue: b.dueDate, currentDue: null, state: 'REMOVED', days: null }); return; }
    used.add(j);
    const m = now.milestones[j];
    const shift = days(b.dueDate, m.dueDate);
    const moved = b.dueDate !== m.dueDate;
    milestones.push({ title: m.title, plannedTitle: key(m.title) === key(b.title) ? null : b.title, plannedDue: b.dueDate, currentDue: m.dueDate, state: moved ? 'MOVED' : 'ON_PLAN', days: moved ? shift : 0 });
  });
  now.milestones.forEach((m, k) => {
    if (!used.has(k)) milestones.push({ title: m.title, plannedDue: null, currentDue: m.dueDate, state: 'ADDED', days: null });
  });
  return {
    source: baseline.source,
    takenAt: baseline.takenAt,
    takenBy: baseline.takenBy || null,
    currency: baseline.currency,
    budget: { planned: plannedBudget, current: currentBudget, change: plannedBudget != null && currentBudget != null ? money(currentBudget - plannedBudget) : null },
    lines: { planned: baseline.linesTotal ?? null, current: now.linesTotal ?? null },
    dates: {
      plannedStart: baseline.startDate, currentStart: now.startDate,
      plannedEnd: baseline.endDate, currentEnd: now.endDate,
      endShiftDays: days(baseline.endDate, now.endDate) || 0,
    },
    milestones,
    counts: {
      onPlan: milestones.filter((m) => m.state === 'ON_PLAN').length,
      moved: milestones.filter((m) => m.state === 'MOVED').length,
      added: milestones.filter((m) => m.state === 'ADDED').length,
      removed: milestones.filter((m) => m.state === 'REMOVED').length,
    },
  };
}

/* ------------------------------------------------- budget change requests */

export const REQUEST_STATUS_LABELS = { PENDING: 'Awaiting the research office', APPROVED: 'Approved', REJECTED: 'Rejected', WITHDRAWN: 'Withdrawn' };
const OPS = ['ADD', 'UPDATE', 'REMOVE'];

/**
 * Clean a requested set of line changes against the project's current lines.
 * Returns { ok, changes } or { ok: false, error }.
 */
export function validateChangeRequest(body = {}, lines = []) {
  const reason = text(body.reason, 1000);
  if (!reason) return { ok: false, error: 'Say why the budget needs to change' };
  const list = Array.isArray(body.changes) ? body.changes.slice(0, 50) : [];
  const byId = new Map(lines.map((l) => [l.id, l]));
  const touched = new Set();
  const changes = [];
  for (const c of list) {
    const op = OPS.includes(c?.op) ? c.op : null;
    if (!op) return { ok: false, error: 'Unknown change' };
    if (op !== 'ADD') {
      if (!byId.has(c.lineId)) return { ok: false, error: 'A change refers to a budget line that no longer exists' };
      if (touched.has(c.lineId)) return { ok: false, error: 'Change each budget line once per request' };
      touched.add(c.lineId);
    }
    if (op === 'REMOVE') { changes.push({ op, lineId: c.lineId }); continue; }
    const category = text(c.category, 80) || (op === 'UPDATE' ? byId.get(c.lineId).category : '');
    if (!category) return { ok: false, error: 'Choose a category for each new line' };
    const amount = num(c.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1e12) return { ok: false, error: `Enter an amount for ${category}` };
    const description = text(c.description, 500) || null;
    changes.push(op === 'ADD' ? { op, category, description, amount: money(amount) } : { op, lineId: c.lineId, category, description, amount: money(amount) });
  }
  if (!changes.length) return { ok: false, error: 'Add at least one change' };
  return { ok: true, changes, reason };
}

/** Lines after a request is applied (for the preview and the new total). */
export function applyChanges(lines = [], changes = []) {
  let next = lines.map((l) => ({ id: l.id, category: l.category, description: l.description || null, amount: money(l.amount) }));
  for (const c of changes) {
    if (c.op === 'ADD') next.push({ id: null, category: c.category, description: c.description || null, amount: money(c.amount) });
    if (c.op === 'UPDATE') next = next.map((l) => (l.id === c.lineId ? { ...l, category: c.category, description: c.description ?? l.description, amount: money(c.amount) } : l));
    if (c.op === 'REMOVE') next = next.filter((l) => l.id !== c.lineId);
  }
  return next;
}

const fmt = (v, cur) => `${cur ? `${cur} ` : ''}${money(v).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** One line per change, e.g. "Travel: 4,000 → 6,500". */
export function describeChanges(changes = [], lines = [], currency = '') {
  const byId = new Map(lines.map((l) => [l.id, l]));
  return changes.map((c) => {
    if (c.op === 'ADD') return `Add ${c.category}: ${fmt(c.amount, currency)}`;
    const l = byId.get(c.lineId);
    const name = l?.category || c.category || 'a line';
    if (c.op === 'REMOVE') return `Remove ${name}${l ? ` (${fmt(l.amount, currency)})` : ''}`;
    const parts = [];
    if (l && c.category && c.category !== l.category) parts.push(`rename to ${c.category}`);
    if (l && money(c.amount) !== money(l.amount)) parts.push(`${fmt(l.amount, currency)} → ${fmt(c.amount, currency)}`);
    return `${name}: ${parts.join(', ') || 'description changed'}`;
  });
}

/** Can this user decide this request? Office in scope, never their own, only pending ones. */
export const canDecideRequest = (user, request, perms) => Boolean(perms?.decide && request?.status === 'PENDING' && request.requestedById !== user?.id);

/* ------------------------------------------------------- milestone history */

/** Summary of a milestone edit for the change history, or null when nothing worth logging changed. */
export function describeMilestoneEdit(before, after) {
  if (!before && after) return `Milestone added: ${milestoneTitle(after, 0)}${milestoneDue(after) ? ` (due ${milestoneDue(after)})` : ''}`;
  if (before && !after) return `Milestone removed: ${milestoneTitle(before, 0)}`;
  const parts = [];
  const bt = milestoneTitle(before, 0); const at = milestoneTitle(after, 0);
  if (bt !== at) parts.push(`renamed to "${at}"`);
  const bd = milestoneDue(before); const ad = milestoneDue(after);
  if (bd !== ad) parts.push(`due ${bd || 'not set'} → ${ad || 'not set'}`);
  const bs = String(before?.status || ''); const as = String(after?.status || '');
  if (bs !== as) parts.push(`status ${bs || 'none'} → ${as || 'none'}`);
  return parts.length ? `Milestone ${bt}: ${parts.join(', ')}` : null;
}
