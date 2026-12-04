'use client';

import React from 'react';
import { Box, Stack, Typography, alpha } from '@mui/material';
import { fieldLabel, plainValue } from '@/lib/ethics-versions';

export const PURPLE = '#8b6cbc';
export const INK = '#1e293b';
export const cardSx = { p: { xs: 2, md: 2.5 }, borderRadius: 2.5, border: '1px solid', borderColor: 'divider', boxShadow: 'none' };
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const short = (v, n = 140) => {
  const t = plainValue(v);
  return t.length > n ? `${t.slice(0, n)}…` : t || '—';
};

/** Version number pill: green for the version in force. */
export function VersionTag({ label, live = false, sx }) {
  return (
    <Box component="span" sx={{ fontFamily: 'monospace', fontWeight: 800, fontSize: '0.8rem', px: 0.9, py: 0.2, borderRadius: 1, whiteSpace: 'nowrap', bgcolor: live ? '#d1fae5' : alpha(PURPLE, 0.12), color: live ? '#065f46' : '#5b3d99', ...sx }}>
      {label}
    </Box>
  );
}

/** The review route of one version, as a row of stages. */
export function StageTrack({ stages = [] }) {
  if (!stages.length) return <Typography variant="body2" color="text.secondary">No review route recorded.</Typography>;
  const tone = { DONE: '#10b981', CURRENT: '#f59e0b', RETURNED: '#ef4444', REJECTED: '#ef4444', PENDING: '#cbd5e1' };
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))`, gap: 0.5 }}>
      {stages.map((s, i) => (
        <Box key={`${s.name}-${i}`} sx={{ minWidth: 0 }}>
          <Box sx={{ height: 5, borderRadius: 3, bgcolor: tone[s.state] || tone.PENDING, mb: 0.75 }} />
          <Typography variant="caption" sx={{ display: 'block', fontWeight: 700, color: s.state === 'CURRENT' ? '#92400e' : s.state === 'RETURNED' || s.state === 'REJECTED' ? '#b91c1c' : INK, lineHeight: 1.3 }}>
            {i + 1}. {s.name}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.3 }}>
            {s.role}
            {s.decidedAt ? ` · ${fmtDate(s.decidedAt)}` : s.state === 'CURRENT' ? ' · now' : ''}
          </Typography>
          {s.decidedByName ? <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.3 }}>{s.decidedByName}</Typography> : null}
        </Box>
      ))}
    </Box>
  );
}

/** "What changed" list: field, old value struck through, new value. */
export function ChangeList({ changes = [] }) {
  if (!changes.length) return <Typography variant="body2" color="text.secondary">No protocol fields changed (documents only).</Typography>;
  return (
    <Stack spacing={1}>
      {changes.map((c) => (
        <Box key={c.field} sx={{ p: 1.25, borderRadius: 1.5, bgcolor: '#fffbeb', border: '1px solid #fde68a' }}>
          <Typography variant="caption" sx={{ fontWeight: 800, color: '#92400e', display: 'block' }}>{c.label || fieldLabel(c.field)}</Typography>
          <Typography variant="body2" sx={{ color: '#64748b', textDecoration: 'line-through', whiteSpace: 'pre-wrap' }}>{short(c.from)}</Typography>
          <Typography variant="body2" sx={{ color: INK, fontWeight: 600, whiteSpace: 'pre-wrap' }}>{short(c.to, 400)}</Typography>
        </Box>
      ))}
    </Stack>
  );
}

