'use client';

/**
 * Shared layout for a proposal page with a review panel: the proposal on the left, a
 * sticky review panel on the right on wide screens, a drawer on smaller ones. Used by
 * the research office's review page and the researcher's proposal page so both look
 * the same; only what goes into the panel differs.
 */
import React, { useState } from 'react';
import {
  Box,
  Chip,
  Drawer,
  IconButton,
  Paper,
  Stack,
  Tooltip,
  Typography,
  alpha,
  useMediaQuery,
} from '@mui/material';
import {
  Close as CloseIcon,
  History as HistoryIcon,
  RateReview as ReviewIcon,
} from '@mui/icons-material';
import StatusPill, { humanizeStatus } from '@/components/common/StatusPill';
import { DECISIONS } from '@/components/Proposals/ProposalReviewPanels';
import { VersionChip } from '@/components/Proposals/ProposalVersions';

export const PURPLE = '#8b6cbc';
export const INK = '#1e293b';
export const cardSx = { p: { xs: 2, md: 2.5 }, borderRadius: 2.5, border: '1px solid', borderColor: 'divider', boxShadow: 'none', minWidth: 0 };
export const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const DONE_LABEL = { approved: 'Approved', requires_revision: 'Revision requested', rejected: 'Rejected' };
export const decisionMeta = (value) => DECISIONS.find((d) => d.value === String(value || '').toLowerCase()) || null;
export const decisionLabel = (value) => DONE_LABEL[String(value || '').toLowerCase()] || humanizeStatus(value);
const STAGE_TONE = { APPROVED: 'success', APPROVED_WITH_CONTINGENCIES: 'warning', DISAPPROVED: 'danger', DEFERRED: 'warning', IN_PROGRESS: 'info', SKIPPED: 'neutral', NOT_STARTED: 'neutral' };

/** Open/closed state of the review panel: open by default on wide screens. */
export function useReviewPanel() {
  const wide = useMediaQuery('(min-width:1400px)', { noSsr: true });
  const [choice, setChoice] = useState(null);
  const panelOpen = choice ?? wide;
  const setPanelOpen = (next) => setChoice((prev) => (typeof next === 'function' ? next(prev ?? wide) : next));
  return { wide, panelOpen, setPanelOpen };
}

export function CardHead({ icon, title, subtitle, action }) {
  return (
    <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 1.75 }}>
      <Box sx={{ width: 32, height: 32, borderRadius: 1.5, bgcolor: alpha(PURPLE, 0.1), color: PURPLE, display: 'grid', placeItems: 'center', flexShrink: 0, '& svg': { fontSize: 18 } }}>{icon}</Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 800, color: INK, lineHeight: 1.2 }}>{title}</Typography>
        {subtitle ? <Typography variant="caption" color="text.secondary">{subtitle}</Typography> : null}
      </Box>
      {action}
    </Stack>
  );
}

export function PipelineStages({ tracking }) {
  const stages = [...(tracking?.pipeline?.stages || [])].sort((a, b) => a.order - b.order);
  const progress = new Map((tracking?.stageProgress || []).map((p) => [p.stageId, p]));
  if (!stages.length) return <Typography variant="body2" color="text.secondary">This pipeline has no stages.</Typography>;
  return (
    <Stack spacing={0}>
      {stages.map((st, i) => {
        const pr = progress.get(st.id);
        const status = pr?.status || 'NOT_STARTED';
        const current = tracking.overallStatus !== 'COMPLETED' && st.order === tracking.currentStageOrder;
        const done = ['APPROVED', 'APPROVED_WITH_CONTINGENCIES', 'SKIPPED'].includes(status);
        return (
          <Stack key={st.id} direction="row" spacing={1.25}>
            <Stack alignItems="center" sx={{ width: 20 }}>
              <Box sx={{ width: 20, height: 20, borderRadius: '50%', mt: 0.25, display: 'grid', placeItems: 'center', fontSize: '0.65rem', fontWeight: 800, color: done || current ? 'white' : '#64748b', bgcolor: done ? '#10b981' : current ? PURPLE : 'white', border: `2px solid ${done ? '#10b981' : current ? PURPLE : '#cbd5e1'}` }}>{done ? '✓' : i + 1}</Box>
              {i < stages.length - 1 ? <Box sx={{ width: 2, flex: 1, minHeight: 14, bgcolor: done ? '#a7f3d0' : '#e5e7eb' }} /> : null}
            </Stack>
            <Box sx={{ flex: 1, minWidth: 0, pb: i < stages.length - 1 ? 1.25 : 0 }}>
              <Stack direction="row" spacing={1} alignItems="center">
                <Typography variant="body2" sx={{ fontWeight: current ? 800 : 600, color: INK, flex: 1, minWidth: 0 }} noWrap>{st.name}</Typography>
                <StatusPill label={humanizeStatus(status)} tone={STAGE_TONE[status] || 'neutral'} dot={false} />
              </Stack>
              {pr?.completedAt || pr?.reviewedAt ? <Typography variant="caption" color="text.secondary">{fmt(pr.completedAt || pr.reviewedAt)}</Typography> : current ? <Typography variant="caption" sx={{ color: PURPLE, fontWeight: 700 }}>Current stage</Typography> : null}
            </Box>
          </Stack>
        );
      })}
    </Stack>
  );
}

/** Review pipeline card. */
export function PipelineCard({ tracking, emptyText = 'No review pipeline assigned yet.' }) {
  return (
    <Paper sx={cardSx}>
      <CardHead icon={<ReviewIcon />} title="Review pipeline" subtitle={tracking?.pipeline?.name || 'Stages this proposal goes through'} />
      {tracking?.pipeline ? <PipelineStages tracking={tracking} /> : <Typography variant="body2" color="text.secondary">{emptyText}</Typography>}
    </Paper>
  );
}

/** The latest decision, in a tinted box. */
export function LatestDecision({ review }) {
  if (!review) return null;
  const m = decisionMeta(review.decision);
  return (
    <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: m?.bg || '#f8fafc', border: '1px solid', borderColor: 'divider', mb: 1.5 }}>
      <Stack direction="row" spacing={1} alignItems="center">
        <Typography variant="body2" sx={{ fontWeight: 800, color: m?.color || INK }}>{decisionLabel(review.decision)}</Typography>
        <VersionChip version={review.proposalVersion} />
      </Stack>
      <Typography variant="caption" color="text.secondary">{review.reviewerName || 'Research administrator'} · {fmt(review.reviewDate)}</Typography>
      {review.overallComments ? <Typography variant="body2" sx={{ mt: 0.75, color: '#334155', display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 3, overflow: 'hidden' }}>{review.overallComments}</Typography> : null}
    </Box>
  );
}

/** Decisions recorded on the proposal, newest first. */
export function ReviewHistoryCard({ reviews = [] }) {
  if (!reviews.length) return null;
  return (
    <Paper sx={cardSx}>
      <CardHead icon={<HistoryIcon />} title="Review history" subtitle={`${reviews.length} review${reviews.length === 1 ? '' : 's'} and decisions, newest first`} />
      <Stack spacing={1.25}>
        {reviews.map((r) => {
          const m = decisionMeta(r.decision);
          return (
            <Box key={r.id} sx={{ p: 1.75, border: '1px solid', borderColor: 'divider', borderLeft: `4px solid ${m?.color || PURPLE}`, borderRadius: 1.5 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2} flexWrap="wrap" useFlexGap>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Chip size="small" label={decisionLabel(r.decision)} sx={{ fontWeight: 700, bgcolor: m?.bg || alpha(PURPLE, 0.1), color: m?.color || PURPLE }} />
                  <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>{r.reviewerName || 'Reviewer'}</Typography>
                  <VersionChip version={r.proposalVersion} />
                </Stack>
                <Typography variant="caption" color="text.secondary">{fmt(r.reviewDate)}</Typography>
              </Stack>
              {r.overallComments ? <Typography variant="body2" sx={{ mt: 1, color: '#334155', whiteSpace: 'pre-wrap' }}>{r.overallComments}</Typography> : null}
              {r.revisionRequirements ? (
                <Box sx={{ mt: 1, p: 1.25, borderRadius: 1, bgcolor: '#fffbeb' }}>
                  <Typography variant="caption" sx={{ fontWeight: 800, color: '#92400e' }}>Changes requested</Typography>
                  <Typography variant="body2" sx={{ color: '#334155', whiteSpace: 'pre-wrap' }}>{r.revisionRequirements}</Typography>
                </Box>
              ) : null}
              {r.rejectionReason ? (
                <Box sx={{ mt: 1, p: 1.25, borderRadius: 1, bgcolor: '#fef2f2' }}>
                  <Typography variant="caption" sx={{ fontWeight: 800, color: '#991b1b' }}>Reason for rejection</Typography>
                  <Typography variant="body2" sx={{ color: '#334155', whiteSpace: 'pre-wrap' }}>{r.rejectionReason}</Typography>
                </Box>
              ) : null}
            </Box>
          );
        })}
      </Stack>
    </Paper>
  );
}

/**
 * Page body: main column plus the review panel (sticky rail when wide, drawer otherwise).
 * statusBar is shown above the main column when the rail is not visible.
 */
export function ProposalReviewLayout({ review: { wide, panelOpen, setPanelOpen }, statusBar, panel, children }) {
  const rail = wide && panelOpen;
  return (
    <>
      <Box sx={{ display: 'grid', gap: 2.5, alignItems: 'start', gridTemplateColumns: rail ? 'minmax(0, 1fr) 420px' : '1fr' }}>
        <Stack spacing={2.5} sx={{ minWidth: 0 }}>
          {!rail ? statusBar : null}
          {children}
        </Stack>
        {rail ? (
          <Box component="aside" aria-label="Review panel" sx={{ position: 'sticky', top: 16, maxHeight: 'calc(100vh - 32px)', overflowY: 'auto', pr: 0.5, '&::-webkit-scrollbar': { width: 6 }, '&::-webkit-scrollbar-thumb': { bgcolor: alpha(PURPLE, 0.25), borderRadius: 3 } }}>
            <Stack direction="row" alignItems="center" sx={{ mb: 1 }}>
              <Typography variant="overline" sx={{ flex: 1, color: '#64748b', fontWeight: 800, letterSpacing: '0.08em' }}>Review</Typography>
              <Tooltip title="Hide review panel"><IconButton size="small" onClick={() => setPanelOpen(false)}><CloseIcon fontSize="small" /></IconButton></Tooltip>
            </Stack>
            {panel}
          </Box>
        ) : null}
      </Box>

      <Drawer anchor="right" open={!wide && panelOpen} onClose={() => setPanelOpen(false)} PaperProps={{ sx: { width: { xs: '100%', sm: 440 }, bgcolor: '#f8fafc' } }}>
        <Stack direction="row" alignItems="center" sx={{ px: 2, py: 1.5, bgcolor: 'white', borderBottom: '1px solid', borderColor: 'divider', position: 'sticky', top: 0, zIndex: 1 }}>
          <ReviewIcon sx={{ color: PURPLE, mr: 1 }} />
          <Typography sx={{ fontWeight: 800, flex: 1 }}>Review</Typography>
          <IconButton size="small" onClick={() => setPanelOpen(false)} aria-label="Close review panel"><CloseIcon /></IconButton>
        </Stack>
        <Box sx={{ p: 2 }}>{panel}</Box>
      </Drawer>
    </>
  );
}
