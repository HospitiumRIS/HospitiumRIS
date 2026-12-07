/**
 * Ethics gate on proposals and projects (#232). Pure, for node:test.
 *
 * Reads the linked ethics application (its expiry is kept in step with the protocol
 * version in force, #218) or, without one, the proposal's own ethics fields. Says
 * whether ethics clearance is in place, and if not, why.
 *
 * Institutions choose (proposal settings) whether a gap only warns ('WARN', default)
 * or also blocks approving the proposal ('BLOCK').
 */

export const ETHICS_GATE_MODES = ['WARN', 'BLOCK'];
export const normalizeEthicsGateMode = (v) => (String(v || '').toUpperCase() === 'BLOCK' ? 'BLOCK' : 'WARN');
export const EXPIRY_WARNING_DAYS = 60;

/** Codes, worst first. ok: clearance in place; warn: needs attention; bad: not in place. */
export const ETHICS_GATE_CODES = {
  REJECTED: { look: 'bad', label: 'Ethics not approved', blocking: true },
  EXPIRED: { look: 'bad', label: 'Ethics approval expired', blocking: true },
  MISSING: { look: 'none', label: 'No ethics approval linked', blocking: true },
  PENDING: { look: 'warn', label: 'Ethics approval pending', blocking: true },
  CONDITIONS: { look: 'warn', label: 'Ethics conditions not yet met', blocking: true },
  EXPIRING: { look: 'warn', label: 'Ethics approval expiring', blocking: false },
  NOT_REQUIRED: { look: 'ok', label: 'Ethics review not required', blocking: false },
  OK: { look: 'ok', label: 'Ethics approved', blocking: false },
};

/** Codes the office filter treats as "needs attention". */
export const ETHICS_ATTENTION = ['REJECTED', 'EXPIRED', 'MISSING', 'PENDING', 'CONDITIONS', 'EXPIRING'];

const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const DAY = 86400000;

/**
 * @param app       linked ethics application { status, expiryDate, approvalConditions, conditionsMet } or null
 * @param proposal  { ethicsApprovalStatus, ... } (used when no application is linked)
 * @returns { code, look, label, message, blocking, expiry, daysLeft }
 */
export function ethicsGate(app, proposal = {}, now = new Date()) {
  const raw = app?.status || proposal?.ethicsApprovalStatus || '';
  const s = String(raw).toUpperCase().replace(/\s+/g, '_');
  const expiry = app?.expiryDate ? new Date(app.expiryDate) : null;
  const daysLeft = expiry ? Math.ceil((expiry.getTime() - new Date(now).getTime()) / DAY) : null;
  const out = (code, message, extra = {}) => ({ code, ...ETHICS_GATE_CODES[code], message, expiry: expiry ? expiry.toISOString() : null, daysLeft, ...extra });

  if (!raw) return out('MISSING', 'Link an ethics approval before the project starts work with participants or their data.');
  if (s.includes('NOT_REQUIRED') || s.includes('EXEMPT')) {
    const reason = String(proposal?.ethicsExemptionReason || '').trim();
    return out('NOT_REQUIRED', reason ? `The researcher says ethics review is not required: ${reason}` : 'The study was declared exempt from ethics review.');
  }
  if (s.includes('REJECT')) return out('REJECTED', 'The ethics committee did not approve this study.');
  if (s === 'EXPIRED' || (daysLeft !== null && daysLeft < 0)) {
    return out('EXPIRED', `Expired${expiry ? ` on ${fmt(expiry)}` : ''}. Work with participants must pause until it is renewed.`);
  }
  if (s.includes('APPROV')) {
    const conditional = s.includes('CONDITION');
    if (conditional && app && !app.conditionsMet) {
      return out('CONDITIONS', 'Approved with conditions that are not yet marked as met.', { label: 'Conditionally approved · conditions open' });
    }
    if (daysLeft !== null && daysLeft <= EXPIRY_WARNING_DAYS) {
      return out('EXPIRING', `Expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'} (${fmt(expiry)}). Plan the renewal now.`, { label: conditional ? 'Conditionally approved · expiring' : 'Approved · expiring' });
    }
    return out('OK', expiry ? `Valid until ${fmt(expiry)}.` : 'Ethics clearance is in place for this study.', { label: conditional ? 'Conditionally approved' : 'Approved' });
  }
  // Draft, submitted, under review, revision requested, withdrawn, "Pending", "Submitted"...
  const pretty = String(raw).replace(/_/g, ' ').toLowerCase();
  return out('PENDING', app ? `The linked ethics application is ${pretty}. Approval is not in place yet.` : 'Ethics approval is not in place yet.', { label: `Ethics ${pretty}` });
}

/** The gate for a proposal as returned by the APIs (first linked application). */
export function proposalEthicsGate(proposal, now = new Date()) {
  const app = proposal?.ethicsLinks?.[0]?.ethicsApplication || proposal?.ethicsApplication || null;
  return ethicsGate(app, proposal, now);
}

/**
 * May the office approve this proposal? Only BLOCK mode stops it, and only for a
 * blocking gap. Returns null when fine, else the reason.
 */
export function approvalBlockedByEthics(gate, mode) {
  if (normalizeEthicsGateMode(mode) !== 'BLOCK' || !gate?.blocking) return null;
  return `Ethics clearance must be in place before approval (${gate.label.toLowerCase()}). Link an approved ethics application, or mark the study as not requiring ethics review.`;
}

/** Prisma include for the first linked ethics application, as the gate needs it. */
export const ETHICS_LINK_INCLUDE = {
  orderBy: { createdAt: 'desc' },
  take: 1,
  include: {
    ethicsApplication: {
      select: { id: true, status: true, expiryDate: true, approvalConditions: true, conditionsMet: true, referenceNumber: true },
    },
  },
};

/** Compact gate for list rows. */
export function ethicsSummary(proposal, now = new Date()) {
  const g = proposalEthicsGate(proposal, now);
  return { code: g.code, look: g.look, label: g.label, message: g.message, expiry: g.expiry, daysLeft: g.daysLeft, attention: ETHICS_ATTENTION.includes(g.code) };
}
