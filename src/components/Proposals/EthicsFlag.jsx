'use client';

/** Ethics gate (#232) for list rows: a small pill with the reason on hover. */
import { Tooltip } from '@mui/material';
import StatusPill from '@/components/common/StatusPill';

const TONE = { ok: 'success', warn: 'warning', bad: 'danger', none: 'neutral' };
const SHORT = {
  OK: 'Approved',
  NOT_REQUIRED: 'Not required',
  EXPIRING: 'Expiring',
  EXPIRED: 'Expired',
  MISSING: 'Not linked',
  PENDING: 'Pending',
  CONDITIONS: 'Conditions open',
  REJECTED: 'Not approved',
};

export const ETHICS_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'attention', label: 'Needs attention' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'EXPIRING', label: 'Expiring within 60 days' },
  { value: 'MISSING', label: 'Not linked' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'CONDITIONS', label: 'Conditions open' },
  { value: 'OK', label: 'In place' },
];

/** Does a row's ethics summary match the chosen filter? */
export function matchesEthicsFilter(ethics, filter) {
  if (!filter || filter === 'all') return true;
  if (!ethics) return false;
  if (filter === 'attention') return Boolean(ethics.attention);
  if (filter === 'OK') return ethics.code === 'OK' || ethics.code === 'NOT_REQUIRED';
  return ethics.code === filter;
}

export default function EthicsFlag({ ethics }) {
  if (!ethics) return null;
  const label = ethics.code === 'EXPIRING' && Number.isFinite(ethics.daysLeft) ? `Expires in ${ethics.daysLeft}d` : SHORT[ethics.code] || ethics.label;
  return (
    <Tooltip title={`${ethics.label}. ${ethics.message || ''}`}>
      <span><StatusPill label={label} tone={TONE[ethics.look] || 'neutral'} /></span>
    </Tooltip>
  );
}
