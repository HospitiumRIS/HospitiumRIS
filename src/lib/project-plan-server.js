/**
 * Database side of the project plan (#230): award, original plan, change history and
 * budget change requests. Rules live in project-plan.js.
 */
import prisma from '@/lib/prisma';
import {
  applyChanges,
  buildBaseline,
  canDecideRequest,
  compareToBaseline,
  currentPlan,
  describeChanges,
  needsBaseline,
  validateChangeRequest,
} from '@/lib/project-plan';

const PLAN_SELECT = {
  id: true, status: true, milestones: true, budgetCurrency: true, totalBudgetAmount: true, grantAwardedAmount: true,
  startDate: true, endDate: true, grantStartDate: true, grantEndDate: true, projectBaseline: true,
};
export const personName = (u) => (u ? `${u.givenName || ''} ${u.familyName || ''}`.trim() || u.email || null : null);

/** Record who changed what. db: prisma or a transaction client. */
export function logChange(db, { proposalId, kind, action, summary, before = null, after = null, user = null }) {
  return db.projectChange.create({
    data: { proposalId, kind, action, summary: String(summary).slice(0, 1000), before, after, byId: user?.id || null, byName: personName(user) },
  });
}

/**
 * Take the original plan if it is due (#230): at award, or before the first change to a
 * project that has none. Call before changing lines or milestones, and after an award.
 */
export async function ensureBaseline(db, proposalId, reason, user) {
  const p = await db.proposal.findUnique({ where: { id: proposalId }, select: PLAN_SELECT });
  if (!p || p.status !== 'APPROVED' || !needsBaseline(p, reason)) return null;
  const lines = await db.projectBudgetLine.findMany({ where: { proposalId }, orderBy: { createdAt: 'asc' } });
  const baseline = buildBaseline(p, lines, { source: reason === 'AWARD' ? 'AWARD' : 'FIRST_CHANGE', by: personName(user) });
  await db.proposal.update({ where: { id: proposalId }, data: { projectBaseline: baseline } });
  await logChange(db, {
    proposalId, kind: 'BASELINE', action: 'TAKEN', user, after: baseline,
    summary: reason === 'AWARD' ? 'Original plan recorded at award' : 'Original plan recorded before the first change',
  });
  return baseline;
}

/** Grant awarded: store the award, log it, and record the original plan. */
export async function recordAward(proposalId, award, user) {
  return prisma.$transaction(async (tx) => {
    const before = await tx.proposal.findUnique({ where: { id: proposalId }, select: { grantAwardedAmount: true, grantNumber: true, grantStartDate: true, grantEndDate: true, budgetCurrency: true } });
    await tx.proposal.update({
      where: { id: proposalId },
      data: {
        grantAwardedAmount: award.grantAwardedAmount,
        grantNumber: award.grantNumber,
        grantStartDate: new Date(`${award.grantStartDate}T00:00:00Z`),
        grantEndDate: new Date(`${award.grantEndDate}T00:00:00Z`),
      },
    });
    const cur = (before?.budgetCurrency || 'USD').toUpperCase();
    await logChange(tx, {
      proposalId, kind: 'AWARD', action: 'CHANGED', user,
      before: before ? { ...before, grantAwardedAmount: before.grantAwardedAmount ? Number(before.grantAwardedAmount) : null } : null,
      after: award,
      summary: `Grant awarded: ${cur} ${Number(award.grantAwardedAmount).toLocaleString('en-US')}${award.grantNumber ? `, grant ${award.grantNumber}` : ''}, ${award.grantStartDate} to ${award.grantEndDate}`,
    });
    await ensureBaseline(tx, proposalId, 'AWARD', user);
  });
}

/** The project's plan for the budget page: original vs now, change requests, history. */
export async function loadPlan(proposalId, lines, viewer) {
  const [p, requests, changes] = await Promise.all([
    prisma.proposal.findUnique({ where: { id: proposalId }, select: PLAN_SELECT }),
    prisma.projectBudgetChangeRequest.findMany({ where: { proposalId }, orderBy: { createdAt: 'desc' }, take: 30 }),
    prisma.projectChange.findMany({ where: { proposalId }, orderBy: { createdAt: 'desc' }, take: 60 }),
  ]);
  const now = currentPlan(p || {}, lines);
  const ids = [...new Set(requests.flatMap((r) => [r.requestedById, r.decidedById]).filter(Boolean))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, givenName: true, familyName: true, email: true } }) : [];
  const nameOf = new Map(users.map((u) => [u.id, personName(u)]));
  return {
    comparison: compareToBaseline(p?.projectBaseline || null, now),
    requests: requests.map((r) => ({
      id: r.id,
      status: r.status,
      reason: r.reason,
      changes: r.changes,
      summary: describeChanges(r.changes, lines, now.currency),
      newTotal: applyChanges(lines, r.changes).reduce((s, l) => s + l.amount, 0),
      requestedBy: nameOf.get(r.requestedById) || null,
      mine: r.requestedById === viewer?.id,
      decidedBy: r.decidedById ? nameOf.get(r.decidedById) || null : null,
      decidedAt: r.decidedAt,
      decisionNote: r.decisionNote,
      createdAt: r.createdAt,
    })),
    history: changes.map((c) => ({ id: c.id, kind: c.kind, action: c.action, summary: c.summary, by: c.byName, at: c.createdAt })),
  };
}

/** A researcher on the project proposes budget line changes. */
export async function createChangeRequest(ctx, body) {
  if (!ctx.perms.requestChange) return { status: 403, error: 'You cannot propose budget changes on this project' };
  const lines = await prisma.projectBudgetLine.findMany({ where: { proposalId: ctx.proposal.id } });
  const v = validateChangeRequest(body, lines);
  if (!v.ok) return { status: 400, error: v.error };
  const pending = await prisma.projectBudgetChangeRequest.count({ where: { proposalId: ctx.proposal.id, requestedById: ctx.user.id, status: 'PENDING' } });
  if (pending) return { status: 409, error: 'You already have a budget change waiting for the research office. Withdraw it to send a new one.' };
  const request = await prisma.projectBudgetChangeRequest.create({ data: { proposalId: ctx.proposal.id, requestedById: ctx.user.id, changes: v.changes, reason: v.reason } });
  const cur = (ctx.proposal.budgetCurrency || 'USD').toUpperCase();
  await logChange(prisma, { proposalId: ctx.proposal.id, kind: 'BUDGET_REQUEST', action: 'REQUESTED', user: ctx.user, after: v.changes, summary: `Budget change proposed: ${describeChanges(v.changes, lines, cur).join('; ')}` });
  return { request };
}

/** approve | reject (research office, not their own) | withdraw (the researcher who sent it). */
export async function actOnChangeRequest(ctx, requestId, { action, note } = {}) {
  const request = await prisma.projectBudgetChangeRequest.findFirst({ where: { id: requestId, proposalId: ctx.proposal.id } });
  if (!request) return { status: 404, error: 'Budget change not found' };
  if (request.status !== 'PENDING') return { status: 409, error: 'This budget change has already been decided' };
  const reason = typeof note === 'string' ? note.trim().slice(0, 1000) : '';
  const cur = (ctx.proposal.budgetCurrency || 'USD').toUpperCase();

  if (action === 'withdraw') {
    if (request.requestedById !== ctx.user.id) return { status: 403, error: 'Only the person who sent it can withdraw it' };
    await prisma.projectBudgetChangeRequest.update({ where: { id: request.id }, data: { status: 'WITHDRAWN', decidedAt: new Date() } });
    await logChange(prisma, { proposalId: ctx.proposal.id, kind: 'BUDGET_REQUEST', action: 'WITHDRAWN', user: ctx.user, summary: 'Budget change withdrawn' });
    return { ok: true };
  }
  if (!canDecideRequest(ctx.user, request, ctx.perms)) return { status: 403, error: 'Only the research office can decide budget changes, and not their own' };
  if (action === 'reject') {
    if (!reason) return { status: 400, error: 'Give a reason' };
    await prisma.projectBudgetChangeRequest.update({ where: { id: request.id }, data: { status: 'REJECTED', decidedById: ctx.user.id, decidedAt: new Date(), decisionNote: reason } });
    await logChange(prisma, { proposalId: ctx.proposal.id, kind: 'BUDGET_REQUEST', action: 'REJECTED', user: ctx.user, summary: `Budget change rejected: ${reason}` });
    return { ok: true };
  }
  if (action !== 'approve') return { status: 400, error: 'Unknown action' };

  try {
  await prisma.$transaction(async (tx) => {
    await ensureBaseline(tx, ctx.proposal.id, 'FIRST_CHANGE', ctx.user);
    const lines = await tx.projectBudgetLine.findMany({ where: { proposalId: ctx.proposal.id } });
    // Re-check against the lines as they are now: the office may have edited them meanwhile.
    const v = validateChangeRequest({ reason: request.reason, changes: request.changes }, lines);
    if (!v.ok) throw Object.assign(new Error(`${v.error}. Reject this change and ask for a new one.`), { status: 409 });
    for (const c of v.changes) {
      if (c.op === 'ADD') await tx.projectBudgetLine.create({ data: { proposalId: ctx.proposal.id, category: c.category, description: c.description, amount: c.amount, createdById: ctx.user.id } });
      if (c.op === 'UPDATE') await tx.projectBudgetLine.update({ where: { id: c.lineId }, data: { category: c.category, description: c.description, amount: c.amount } });
      if (c.op === 'REMOVE') await tx.projectBudgetLine.delete({ where: { id: c.lineId } });
    }
    await tx.projectBudgetChangeRequest.update({ where: { id: request.id }, data: { status: 'APPROVED', decidedById: ctx.user.id, decidedAt: new Date(), decisionNote: reason || null } });
    await logChange(tx, {
      proposalId: ctx.proposal.id, kind: 'BUDGET_REQUEST', action: 'APPROVED', user: ctx.user,
      before: lines.map((l) => ({ id: l.id, category: l.category, amount: Number(l.amount) })), after: v.changes,
      summary: `Budget change approved: ${describeChanges(v.changes, lines, cur).join('; ')}`,
    });
  });
  } catch (err) {
    if (err.status) return { status: err.status, error: err.message };
    throw err;
  }
  return { ok: true };
}
