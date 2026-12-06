'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Alert, Box, Button, CircularProgress, Container, Paper, Stack, Tooltip, Typography } from '@mui/material';
import {
  ArrowBack as ArrowBackIcon,
  Assignment as ProposalIcon,
  Edit as EditIcon,
  Flag as StatusIcon,
  Home as HomeIcon,
  ViewSidebar as PanelIcon,
} from '@mui/icons-material';
import PageHeader from '@/components/common/PageHeader';
import StatusPill, { humanizeStatus } from '@/components/common/StatusPill';
import ProposalOverview, { ProposalHeaderMeta } from '@/components/Proposals/ProposalOverview';
import { PROPOSAL_STATUS_TONE } from '@/components/Proposals/ProposalStatusCell';
import { ProposalVersionsCard, useProposalVersions } from '@/components/Proposals/ProposalVersions';
import {
  CardHead,
  LatestDecision,
  PURPLE,
  PipelineCard,
  ProposalReviewLayout,
  ReviewHistoryCard,
  cardSx,
  useReviewPanel,
} from '@/components/Proposals/ProposalReviewLayout';

const isProposalEditable = (status) => status === 'DRAFT' || status === 'REVISION_REQUESTED';
const whiteBtn = { bgcolor: 'white', color: PURPLE, textTransform: 'none', fontWeight: 700, '&:hover': { bgcolor: '#f5f5f5' } };
const ghostBtn = { color: 'white', borderColor: 'rgba(255,255,255,0.6)', textTransform: 'none', fontWeight: 700, '&:hover': { borderColor: 'white', bgcolor: 'rgba(255,255,255,0.1)' }, '&.Mui-disabled': { borderColor: 'rgba(255,255,255,0.35)', color: 'rgba(255,255,255,0.55)' } };

const NEXT_STEP = {
  DRAFT: 'Draft. Submit it when it is ready for review.',
  SUBMITTED: 'Submitted. The research office will review it.',
  UNDER_REVIEW: 'With the research office for review.',
  REVISION_REQUESTED: 'The research office asked for changes. Edit the proposal, respond to each point and resubmit.',
  APPROVED: 'Approved.',
  REJECTED: 'Not approved.',
};

/**
 * A researcher's proposal / project. Same layout as the research office's review page:
 * the proposal on the left, a read-only review panel (status, pipeline, versions,
 * decisions) on the right.
 */
export default function ProposalViewPage() {
  const router = useRouter();
  const params = useParams();
  const [proposal, setProposal] = useState(null);
  const [tracking, setTracking] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [error, setError] = useState('');
  const { versions } = useProposalVersions(params.id);
  const reviewPanel = useReviewPanel();
  const { panelOpen, setPanelOpen } = reviewPanel;

  useEffect(() => {
    if (!params.id) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const [proposalRes, trackingRes, reviewsRes] = await Promise.all([
          fetch(`/api/proposals/${params.id}`),
          fetch(`/api/proposals/${params.id}/review-status`),
          fetch(`/api/proposals/${params.id}/review`),
        ]);
        const data = await proposalRes.json();
        if (!proposalRes.ok || !data.success) throw new Error(data.error || 'Failed to load proposal');
        if (!cancelled) setProposal(data.proposal);
        if (trackingRes.ok) {
          const t = await trackingRes.json();
          if (!cancelled) setTracking(t.tracking || null);
        }
        if (reviewsRes.ok) {
          const r = await reviewsRes.json();
          if (!cancelled) setReviews(r.reviews || []);
        }
      } catch (err) {
        if (!cancelled) setError(err.message || 'Failed to load proposal');
      }
    })();
    return () => { cancelled = true; };
  }, [params.id]);

  const back = () => router.push('/researcher/projects/proposals/list');
  const crumbs = [{ label: 'Home', icon: <HomeIcon sx={{ fontSize: 16 }} />, path: '/researcher' }, { label: 'My proposals', path: '/researcher/projects/proposals/list' }];

  if (!proposal) {
    return (
      <Box sx={{ bgcolor: '#f8fafc', minHeight: '100vh' }}>
        <PageHeader compact title="Proposal details" icon={<ProposalIcon sx={{ fontSize: 28 }} />} breadcrumbs={crumbs} />
        <Container maxWidth={false} sx={{ py: 4, maxWidth: '1600px', mx: 'auto' }}>
          {error ? (
            <Stack spacing={2} alignItems="flex-start">
              <Alert severity="error">{error}</Alert>
              <Button startIcon={<ArrowBackIcon />} onClick={back} sx={{ color: PURPLE, textTransform: 'none', fontWeight: 700 }}>Back to proposals</Button>
            </Stack>
          ) : <Box sx={{ py: 10, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box>}
        </Container>
      </Box>
    );
  }

  const canEdit = isProposalEditable(proposal.status);
  const editHref = proposal?.submissionRoute === 'UPLOAD' ? `/researcher/projects/proposals/upload?id=${params.id}` : `/researcher/projects/proposals/create?id=${params.id}`;
  const sorted = [...reviews].sort((a, b) => new Date(b.reviewDate || 0) - new Date(a.reviewDate || 0));
  const latest = sorted[0] || null;
  const nextStep = NEXT_STEP[proposal.status] || humanizeStatus(proposal.status);
  const revising = proposal.status === 'REVISION_REQUESTED';
  const decided = proposal.status === 'APPROVED' || proposal.status === 'REJECTED';

  const panelContent = (
    <Stack spacing={2}>
      <Paper sx={{ ...cardSx, borderTop: `4px solid ${decided ? (proposal.status === 'APPROVED' ? '#10b981' : '#ef4444') : revising ? '#f59e0b' : PURPLE}` }}>
        <CardHead icon={<StatusIcon />} title="Status" subtitle={nextStep} />
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.5 }}>
          <Typography variant="body2" color="text.secondary">Status</Typography>
          <StatusPill label={humanizeStatus(proposal.status)} tone={PROPOSAL_STATUS_TONE[proposal.status] || 'neutral'} />
        </Stack>
        {latest ? <LatestDecision review={latest} /> : proposal.status !== 'DRAFT' ? <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>No decision recorded yet.</Typography> : null}
        {canEdit ? (
          <Button fullWidth variant="contained" startIcon={<EditIcon />} onClick={() => router.push(editHref)} sx={{ textTransform: 'none', fontWeight: 700, bgcolor: revising ? '#d97706' : PURPLE, boxShadow: 'none', '&:hover': { bgcolor: revising ? '#b45309' : '#7a5cb0', boxShadow: 'none' } }}>
            {revising ? 'Revise and resubmit' : 'Continue editing'}
          </Button>
        ) : null}
      </Paper>

      {proposal.status !== 'DRAFT' ? <PipelineCard tracking={tracking} /> : null}
      <ProposalVersionsCard versions={versions} compact />
      <ReviewHistoryCard reviews={sorted} />
    </Stack>
  );

  return (
    <Box sx={{ bgcolor: '#f8fafc', minHeight: '100vh' }}>
      <PageHeader
        compact
        clampTitle
        title={proposal.title}
        crumbLabel="Proposal details"
        description={`PI: ${proposal.principalInvestigator || 'not set'}`}
        meta={<ProposalHeaderMeta proposal={proposal} />}
        icon={<ProposalIcon sx={{ fontSize: 28 }} />}
        breadcrumbs={crumbs}
        actionButton={(
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <Button variant="contained" startIcon={<ArrowBackIcon />} onClick={back} sx={whiteBtn}>Back</Button>
            <Button variant="outlined" startIcon={<PanelIcon />} onClick={() => setPanelOpen((o) => !o)} sx={ghostBtn}>{panelOpen ? 'Hide review panel' : 'Review panel'}</Button>
            <Tooltip title={canEdit ? 'Edit proposal' : 'Submitted proposals cannot be edited'}>
              <span>
                <Button variant="outlined" startIcon={<EditIcon />} disabled={!canEdit} onClick={() => router.push(editHref)} sx={ghostBtn}>Edit</Button>
              </span>
            </Tooltip>
          </Stack>
        )}
      />
      <Container maxWidth={false} sx={{ py: 3, maxWidth: '1800px', mx: 'auto' }}>
        <ProposalReviewLayout
          review={reviewPanel}
          panel={panelContent}
          statusBar={(
            <Paper sx={{ ...cardSx, p: 1.5, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
              <StatusIcon sx={{ color: PURPLE }} />
              <StatusPill label={humanizeStatus(proposal.status)} tone={PROPOSAL_STATUS_TONE[proposal.status] || 'neutral'} />
              <Typography variant="body2" color="text.secondary" sx={{ flex: 1, minWidth: 200 }}>{nextStep}</Typography>
              <Button size="small" variant="contained" startIcon={<PanelIcon />} onClick={() => setPanelOpen(true)} sx={{ textTransform: 'none', fontWeight: 700, bgcolor: PURPLE, boxShadow: 'none' }}>Open review panel</Button>
            </Paper>
          )}
        >
          <ProposalOverview
            proposal={proposal}
            audience="researcher"
            showReviewProgress={false}
            ethicsHref={(id) => `/researcher/ethics/applications/view/${id}`}
            budgetHref={`/researcher/projects/budget/view/${proposal.id}`}
            profileHref={(userId) => `/researcher/profile/${userId}`}
            canMarkDeliverables
            onDeliverablesChange={(deliverables) => setProposal((p) => ({ ...p, deliverables }))}
          />
        </ProposalReviewLayout>
      </Container>
    </Box>
  );
}
