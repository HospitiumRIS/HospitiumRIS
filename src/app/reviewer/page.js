'use client';

/**
 * /reviewer: home of the ethics committee accounts (#217, #219).
 *
 * Ethics Reviewers see the protocols assigned to them: reviews to accept, in progress,
 * due soon or overdue, completed, and their history. The Head of Ethics also gets the
 * board area for the institution: protocols awaiting reviewers, with reviewers, ready
 * for the Ethics Board's verdict, and recent verdicts.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import {
  Alert, Badge, Box, Button, Card, CardContent, CircularProgress, Container, LinearProgress, Paper, Stack, Tab, Tabs, Typography,
} from '@mui/material';
import {
  Gavel as EthicsIcon, FactCheck as ReviewIcon, Inbox as InboxIcon, ChevronRight as OpenIcon, Refresh as RefreshIcon,
} from '@mui/icons-material';
import PageHeader from '@/components/common/PageHeader';
import StatusPill, { humanizeStatus } from '@/components/common/StatusPill';
import { useAuth } from '@/components/AuthProvider';
import { INK, PURPLE, cardSx, fmtDate } from '@/components/Ethics/EthicsVersionParts';
import { accountTypeLabel, dashboardRouteFor, isEthicsAccountType } from '@/lib/account-types';

const STATUS_TONES = { PENDING: 'warning', ACCEPTED: 'progress', SUBMITTED: 'success', DECLINED: 'danger', WITHDRAWN: 'neutral' };
const VERDICT_TONES = { APPROVED: 'success', CONDITIONAL_APPROVAL: 'success', REVISION_REQUESTED: 'warning', REJECTED: 'danger' };
const VERDICT_LABELS = { APPROVED: 'Approved', CONDITIONAL_APPROVAL: 'Conditional approval', REVISION_REQUESTED: 'Revisions requested', REJECTED: 'Not approved' };
const workspace = (applicationId) => `/reviewer/ethics/${applicationId}`;

function dueText(r) {
  if (r.daysUntilDue === null || r.daysUntilDue === undefined) return r.dueDate ? `Due ${fmtDate(r.dueDate)}` : null;
  if (r.daysUntilDue < 0) return `Overdue by ${-r.daysUntilDue} day${r.daysUntilDue === -1 ? '' : 's'}`;
  if (r.daysUntilDue === 0) return 'Due today';
  return `Due in ${r.daysUntilDue} day${r.daysUntilDue === 1 ? '' : 's'} (${fmtDate(r.dueDate)})`;
}

function Row({ onOpen, title, subtitle, meta, right }) {
  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={1.5}
      alignItems={{ sm: 'center' }}
      onClick={onOpen}
      sx={{ p: 1.75, borderRadius: 2, border: '1px solid', borderColor: 'divider', bgcolor: 'white', cursor: 'pointer', '&:hover': { borderColor: PURPLE, bgcolor: '#faf8fd' } }}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 700, color: INK }} noWrap title={title}>{title}</Typography>
        <Typography variant="body2" color="text.secondary" noWrap>{subtitle}</Typography>
        {meta ? <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ mt: 0.75 }}>{meta}</Stack> : null}
      </Box>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ flexShrink: 0 }}>
        {right}
        <OpenIcon sx={{ color: 'text.disabled' }} />
      </Stack>
    </Stack>
  );
}

function Empty({ text }) {
  return (
    <Box sx={{ textAlign: 'center', py: 5 }}>
      <InboxIcon sx={{ fontSize: 40, color: 'text.disabled', mb: 1 }} />
      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 520, mx: 'auto' }}>{text}</Typography>
    </Box>
  );
}

const subtitleOf = (app, versionLabel) => [app.referenceNumber, versionLabel, app.principalInvestigator ? `PI ${app.principalInvestigator}` : null].filter(Boolean).join(' · ');

function AssignmentList({ rows, empty, router }) {
  if (!rows.length) return <Empty text={empty} />;
  return (
    <Stack spacing={1}>
      {rows.map((r) => (
        <Row
          key={r.id}
          onOpen={() => router.push(workspace(r.applicationId))}
          title={r.application.title}
          subtitle={subtitleOf(r.application, r.version?.label)}
          meta={[
            <StatusPill key="s" label={r.bucket === 'HISTORY' && ['PENDING', 'ACCEPTED'].includes(r.status) ? 'Closed' : r.statusLabel} tone={r.bucket === 'HISTORY' && ['PENDING', 'ACCEPTED'].includes(r.status) ? 'neutral' : STATUS_TONES[r.status]} />,
            r.dueState ? <StatusPill key="d" label={dueText(r)} tone={r.dueState === 'OVERDUE' ? 'danger' : 'warning'} /> : null,
            !r.dueState && r.bucket !== 'COMPLETED' && r.bucket !== 'HISTORY' && r.dueDate ? <Typography key="d2" variant="caption" color="text.secondary">{dueText(r)}</Typography> : null,
            r.status === 'ACCEPTED' && r.draftSavedAt ? <Typography key="dr" variant="caption" color="text.secondary">Draft saved {fmtDate(r.draftSavedAt)}</Typography> : null,
            r.submittedAt ? <Typography key="sub" variant="caption" color="text.secondary">Submitted {fmtDate(r.submittedAt)}{r.recommendationLabel ? ` · You recommended: ${r.recommendationLabel}` : ''}</Typography> : null,
            r.declineReason ? <Typography key="dec" variant="caption" color="text.secondary">Declined: {r.declineReason}</Typography> : null,
            r.withdrawReason ? <Typography key="w" variant="caption" color="text.secondary">{r.withdrawReason}</Typography> : null,
          ].filter(Boolean)}
          right={r.bucket === 'TO_ACCEPT' ? <Button size="small" variant="contained" sx={{ textTransform: 'none', fontWeight: 700, bgcolor: PURPLE }}>Respond</Button>
            : r.bucket === 'IN_PROGRESS' ? <Button size="small" variant="outlined" sx={{ textTransform: 'none', fontWeight: 700, color: PURPLE, borderColor: PURPLE }}>Continue review</Button> : null}
        />
      ))}
    </Stack>
  );
}

function BoardList({ rows, empty, router, kind }) {
  if (!rows.length) return <Empty text={empty} />;
  return (
    <Stack spacing={1}>
      {rows.map((r) => (
        <Row
          key={r.versionId}
          onOpen={() => router.push(workspace(r.applicationId))}
          title={r.application.title}
          subtitle={subtitleOf(r.application, r.versionLabel)}
          meta={[
            r.stage ? <StatusPill key="st" label={`Stage ${r.stage.index + 1} of ${r.stage.of}: ${r.stage.name}`} tone={r.stage.type === 'BOARD' ? 'warning' : 'progress'} /> : null,
            r.submittedAt ? <Typography key="sub" variant="caption" color="text.secondary">Submitted {fmtDate(r.submittedAt)}</Typography> : null,
            r.overdue ? <StatusPill key="o" label={`${r.overdue} overdue`} tone="danger" /> : null,
          ].filter(Boolean)}
          right={kind === 'with' && r.progress.active ? (
            <Box sx={{ width: 150 }}>
              <Typography variant="caption" color="text.secondary">{r.progress.submitted} of {r.progress.active} reviews in</Typography>
              <LinearProgress variant="determinate" value={(100 * r.progress.submitted) / r.progress.active} sx={{ height: 6, borderRadius: 3, bgcolor: '#ede9fe', '& .MuiLinearProgress-bar': { bgcolor: PURPLE } }} />
            </Box>
          ) : kind === 'verdict' ? <Button size="small" variant="contained" sx={{ textTransform: 'none', fontWeight: 700, bgcolor: PURPLE }}>Record verdict</Button>
            : kind === 'awaiting' ? <Button size="small" variant="outlined" sx={{ textTransform: 'none', fontWeight: 700, color: PURPLE, borderColor: PURPLE }}>Assign reviewers</Button> : null}
        />
      ))}
    </Stack>
  );
}

function DecidedList({ rows, router }) {
  if (!rows.length) return <Empty text="Verdicts the Ethics Board records appear here." />;
  return (
    <Stack spacing={1}>
      {rows.map((r) => (
        <Row
          key={r.id}
          onOpen={() => router.push(workspace(r.applicationId))}
          title={r.application.title}
          subtitle={subtitleOf(r.application, null)}
          meta={[
            <StatusPill key="v" label={VERDICT_LABELS[r.decision] || humanizeStatus(r.decision)} tone={VERDICT_TONES[r.decision] || 'neutral'} />,
            <Typography key="d" variant="caption" color="text.secondary">
              {[r.decidedAt ? `Recorded ${fmtDate(r.decidedAt)}` : null, r.meetingDate ? `meeting ${fmtDate(r.meetingDate)}` : null, r.minutesReference ? `minutes ${r.minutesReference}` : null, r.recordedBy].filter(Boolean).join(' · ')}
            </Typography>,
          ]}
        />
      ))}
    </Stack>
  );
}

const tabLabel = (label, n, alert = false) => (
  <Badge color={alert ? 'error' : 'default'} badgeContent={n || null} max={99} sx={{ '& .MuiBadge-badge': alert ? {} : { bgcolor: '#ede9fe', color: '#5b21b6', fontWeight: 700 }, pr: n ? 1.5 : 0 }}>
    <span>{label}</span>
  </Badge>
);

function Stat({ label, value, tone }) {
  return (
    <Paper sx={{ ...cardSx, flex: 1, minWidth: 140 }}>
      <Typography variant="caption" sx={{ fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{label}</Typography>
      <Typography sx={{ fontWeight: 800, fontSize: '1.75rem', color: tone || INK, lineHeight: 1.2 }}>{value}</Typography>
    </Paper>
  );
}

export default function ReviewerHome() {
  const { t } = useTranslation();
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [area, setArea] = useState('mine');
  const [mineTab, setMineTab] = useState(null);
  const [boardTab, setBoardTab] = useState('verdict');

  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    if (!isEthicsAccountType(user.accountType)) {
      router.replace(dashboardRouteFor(user.accountType));
    }
  }, [isLoading, user, router]);

  const load = useCallback(async () => {
    try {
      setError('');
      const res = await fetch('/api/reviewer/ethics', { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Could not load your reviews');
      setData(json);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  const ready = !isLoading && user && isEthicsAccountType(user.accountType);
  useEffect(() => { if (ready) load(); }, [ready, load]);

  if (!ready) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}>
        <CircularProgress />
      </Box>
    );
  }

  const isChair = user.accountType === 'ETHICS_CHAIR';
  const institutionName = user.secondaryInstitution?.name || user.institution?.name || user.primaryInstitution || '';
  const reviews = data?.reviews;
  const board = data?.board;
  const counts = reviews?.counts || {};
  // Open on the first tab with something to do.
  const mine = mineTab || (counts.toAccept ? 'accept' : counts.inProgress ? 'progress' : counts.completed ? 'completed' : 'accept');
  const showBoard = isChair && area === 'board';

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: '#f8f9fa' }}>
      <PageHeader
        title={t('reviewer.page_title', 'Ethics reviews')}
        description={
          isChair
            ? t('reviewer.chair_description', 'Ethics protocols of your institution, reviewer assignments and Ethics Board verdicts.')
            : t('reviewer.reviewer_description', 'Ethics protocols assigned to you for review.')
        }
        icon={<EthicsIcon sx={{ fontSize: 32 }} />}
        breadcrumbs={[
          { label: t('reviewer.breadcrumb_home', 'Home'), path: '/reviewer' },
          { label: t('reviewer.breadcrumb_reviews', 'Ethics reviews') },
        ]}
        gradient="linear-gradient(135deg, #8b6cbc 0%, #a084d1 50%, #b794f4 100%)"
      />

      <Container maxWidth="lg" sx={{ py: 4 }}>
        <Stack spacing={3}>
          <Card variant="outlined" sx={{ borderRadius: 2 }}>
            <CardContent>
              <Stack direction="row" spacing={2} alignItems="center">
                <ReviewIcon sx={{ color: PURPLE, fontSize: 32 }} />
                <Box sx={{ flex: 1 }}>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>
                    {[user.givenName, user.familyName].filter(Boolean).join(' ')}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {accountTypeLabel(user.accountType)}
                    {institutionName ? ` · ${institutionName}` : ''}
                  </Typography>
                </Box>
                <Button startIcon={<RefreshIcon />} onClick={load} sx={{ textTransform: 'none', fontWeight: 700, color: PURPLE }}>Refresh</Button>
              </Stack>
            </CardContent>
          </Card>

          {error ? <Alert severity="error" action={<Button size="small" onClick={load}>Retry</Button>}>{error}</Alert> : null}
          {!data && !error ? <Box sx={{ py: 6, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box> : null}

          {data ? (
            <>
              <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap>
                <Stat label="To accept" value={counts.toAccept || 0} />
                <Stat label="In progress" value={counts.inProgress || 0} />
                <Stat label="Overdue" value={counts.overdue || 0} tone={counts.overdue ? '#b91c1c' : undefined} />
                {isChair ? <Stat label="Ready for verdict" value={board?.counts?.readyForVerdict || 0} tone={board?.counts?.readyForVerdict ? '#92400e' : undefined} /> : <Stat label="Completed" value={counts.completed || 0} />}
              </Stack>

              {isChair ? (
                <Tabs value={area} onChange={(_, v) => setArea(v)} sx={{ borderBottom: 1, borderColor: 'divider', '& .Mui-selected': { color: `${PURPLE} !important` }, '& .MuiTabs-indicator': { bgcolor: PURPLE } }}>
                  <Tab value="mine" label={tabLabel('My reviews', (counts.toAccept || 0) + (counts.inProgress || 0))} sx={{ textTransform: 'none', fontWeight: 700 }} />
                  <Tab value="board" label={tabLabel('Ethics Board', board?.counts?.readyForVerdict || 0, Boolean(board?.counts?.readyForVerdict))} sx={{ textTransform: 'none', fontWeight: 700 }} />
                </Tabs>
              ) : null}

              {!showBoard ? (
                <Paper sx={cardSx}>
                  {reviews.dueSoon.length ? (
                    <Alert severity={counts.overdue ? 'error' : 'warning'} sx={{ mb: 2 }}>
                      {counts.overdue ? `${counts.overdue} review${counts.overdue === 1 ? ' is' : 's are'} overdue. ` : ''}
                      {reviews.dueSoon.length - counts.overdue ? `${reviews.dueSoon.length - counts.overdue} due in the next few days. ` : ''}
                      {reviews.dueSoon.slice(0, 3).map((r) => r.application.title).join('; ')}
                    </Alert>
                  ) : null}
                  <Tabs value={mine} onChange={(_, v) => setMineTab(v)} variant="scrollable" sx={{ mb: 2, '& .Mui-selected': { color: `${PURPLE} !important` }, '& .MuiTabs-indicator': { bgcolor: PURPLE } }}>
                    <Tab value="accept" label={tabLabel('To accept', counts.toAccept)} sx={{ textTransform: 'none', fontWeight: 700 }} />
                    <Tab value="progress" label={tabLabel('In progress', counts.inProgress)} sx={{ textTransform: 'none', fontWeight: 700 }} />
                    <Tab value="due" label={tabLabel('Due soon', counts.dueSoon, Boolean(counts.overdue))} sx={{ textTransform: 'none', fontWeight: 700 }} />
                    <Tab value="completed" label={tabLabel('Completed', counts.completed)} sx={{ textTransform: 'none', fontWeight: 700 }} />
                    <Tab value="history" label={tabLabel('History', counts.history)} sx={{ textTransform: 'none', fontWeight: 700 }} />
                  </Tabs>
                  {mine === 'accept' ? (
                    <AssignmentList rows={reviews.toAccept} router={router} empty={isChair ? t('reviewer.chair_empty', 'When the research office screens a protocol, you can assign Ethics Reviewers to it and record the Ethics Board verdict here.') : t('reviewer.reviewer_empty', 'When the research office or the Head of Ethics assigns you a protocol, it will appear here for your review.')} />
                  ) : null}
                  {mine === 'progress' ? <AssignmentList rows={reviews.inProgress} router={router} empty="Reviews you have accepted and not yet submitted appear here." /> : null}
                  {mine === 'due' ? <AssignmentList rows={reviews.dueSoon} router={router} empty="Nothing is overdue or due in the next three days." /> : null}
                  {mine === 'completed' ? <AssignmentList rows={reviews.completed} router={router} empty="Reviews you have submitted appear here." /> : null}
                  {mine === 'history' ? <AssignmentList rows={reviews.history} router={router} empty="Declined and withdrawn reviews, and reviews of versions that left review before you finished, appear here." /> : null}
                </Paper>
              ) : (
                <Paper sx={cardSx}>
                  <Tabs value={boardTab} onChange={(_, v) => setBoardTab(v)} variant="scrollable" sx={{ mb: 2, '& .Mui-selected': { color: `${PURPLE} !important` }, '& .MuiTabs-indicator': { bgcolor: PURPLE } }}>
                    <Tab value="verdict" label={tabLabel('Ready for verdict', board.counts.readyForVerdict, Boolean(board.counts.readyForVerdict))} sx={{ textTransform: 'none', fontWeight: 700 }} />
                    <Tab value="awaiting" label={tabLabel('Awaiting reviewers', board.counts.awaitingReviewers)} sx={{ textTransform: 'none', fontWeight: 700 }} />
                    <Tab value="with" label={tabLabel('With reviewers', board.counts.withReviewers)} sx={{ textTransform: 'none', fontWeight: 700 }} />
                    <Tab value="decided" label={tabLabel('Decided', board.decided.length)} sx={{ textTransform: 'none', fontWeight: 700 }} />
                  </Tabs>
                  {boardTab === 'verdict' ? <BoardList kind="verdict" rows={board.readyForVerdict} router={router} empty="When every assigned review is in, the protocol comes here for the Ethics Board's verdict." /> : null}
                  {boardTab === 'awaiting' ? <BoardList kind="awaiting" rows={board.awaitingReviewers} router={router} empty="Protocols in review with nobody assigned yet appear here." /> : null}
                  {boardTab === 'with' ? <BoardList kind="with" rows={board.withReviewers} router={router} empty="Protocols whose assigned reviewers are still working appear here." /> : null}
                  {boardTab === 'decided' ? <DecidedList rows={board.decided} router={router} /> : null}
                </Paper>
              )}
            </>
          ) : null}
        </Stack>
      </Container>
    </Box>
  );
}
