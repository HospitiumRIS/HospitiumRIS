'use client';

import Link from 'next/link';
import { Box, Typography } from '@mui/material';
import StatusPill, { StageBar, humanizeStatus } from '../common/StatusPill';
import { proposalNextStep } from '../../lib/proposal-next-step';

export const PROPOSAL_STATUS_TONE = {
  DRAFT: 'neutral',
  SUBMITTED: 'info',
  UNDER_REVIEW: 'progress',
  REVISION_REQUESTED: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
};

const CAPTION_COLOR = { warning: '#92400e', danger: '#b91c1c' };

/**
 * Proposal status for list tables: soft pill, thin review-stage bar and one line on
 * what's next (#231). `review` is the summary from GET /api/proposals?include=review;
 * `proposal` (with latestVersion) drives the line. `commentsHref` is where a
 * "revisions requested" line links to.
 */
export default function ProposalStatusCell({ status, review, proposal = null, audience = 'researcher', commentsHref = null }) {
  const tone = PROPOSAL_STATUS_TONE[status] || 'neutral';
  const total = review?.stageCount || 0;
  const decided = status === 'APPROVED' || status === 'REJECTED';
  const filled = decided || review?.overallStatus === 'COMPLETED' ? total : Math.min(total, review?.stageOrder || 0);
  const next = proposalNextStep({ ...(proposal || {}), status }, { review, latestVersion: proposal?.latestVersion || null, audience });
  const captionSx = { color: CAPTION_COLOR[next.tone] || '#6b7280', fontSize: '0.72rem', lineHeight: 1.3, fontWeight: next.tone === 'warning' || next.tone === 'danger' ? 600 : 400 };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 180 }}>
      <StatusPill label={humanizeStatus(status)} tone={tone} />
      {status !== 'DRAFT' && total > 0 && <StageBar filled={filled} total={total} tone={tone} maxWidth={140} />}
      {next.link === 'comments' && commentsHref ? (
        <Typography
          variant="caption"
          component={Link}
          href={commentsHref}
          onClick={(e) => e.stopPropagation()}
          sx={{ ...captionSx, textDecoration: 'underline', textUnderlineOffset: 2, '&:hover': { color: '#8b6cbc' } }}
        >
          {next.text}
        </Typography>
      ) : (
        <Typography variant="caption" sx={captionSx}>{next.text}</Typography>
      )}
    </Box>
  );
}
