'use client';

/**
 * /reviewer/ethics/[id]: review workspace for one protocol (#219).
 *
 * Ethics Reviewers: the protocol at the version under review, what changed, its
 * documents, and their own assignment (accept or decline with a conflict-of-interest
 * declaration, then the structured review with save-as-draft and submit).
 * Head of Ethics: also assigns and manages reviewers, compares submitted reviews side by
 * side, and records the Ethics Board's verdict with the meeting and the letter.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Alert, Box, Button, Chip, CircularProgress, Container, Stack } from '@mui/material';
import { ArrowBack as BackIcon, Gavel as EthicsIcon } from '@mui/icons-material';
import PageHeader from '@/components/common/PageHeader';
import StatusPill, { humanizeStatus } from '@/components/common/StatusPill';
import { useAuth } from '@/components/AuthProvider';
import { PURPLE } from '@/components/Ethics/EthicsVersionParts';
import EthicsVersionReviewContext from '@/components/Ethics/EthicsVersionReviewContext';
import EthicsReviewerAssignments from '@/components/Ethics/EthicsReviewerAssignments';
import EthicsProtocolSnapshot from '@/components/Ethics/EthicsProtocolSnapshot';
import EthicsMyReview from '@/components/Ethics/EthicsMyReview';
import { EthicsBoardVerdictForm, EthicsReviewComparison } from '@/components/Ethics/EthicsBoardPanel';
import ProposalDocumentPreviewModal from '@/components/Proposals/ProposalDocumentPreviewModal';
import { dashboardRouteFor, isEthicsAccountType } from '@/lib/account-types';
import { currentStage } from '@/lib/ethics-review';
import { OPEN_STATUSES, sortVersions, versionLabel } from '@/lib/ethics-versions';

const btn = { textTransform: 'none', fontWeight: 700, borderRadius: 2 };

export default function ReviewWorkspace() {
  const router = useRouter();
  const params = useParams();
  const { user, isLoading } = useAuth();
  const [app, setApp] = useState(null);
  const [summary, setSummary] = useState(null);
  const [workflow, setWorkflow] = useState(null);
  const [review, setReview] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [picked, setPicked] = useState(null);
  const [preview, setPreview] = useState(null);
  const [assignKey, setAssignKey] = useState(0);

  useEffect(() => {
    if (isLoading) return;
    if (!user) router.replace('/login');
    else if (!isEthicsAccountType(user.accountType)) router.replace(dashboardRouteFor(user.accountType));
  }, [isLoading, user, router]);

  const load = useCallback(async () => {
    try {
      setError('');
      const [a, r] = await Promise.all([
        fetch(`/api/ethics/applications/${params.id}`, { credentials: 'include' }).then((res) => res.json().catch(() => ({}))),
        fetch(`/api/ethics/applications/${params.id}/assignments`, { credentials: 'include' }).then((res) => res.json().catch(() => ({}))),
      ]);
      if (!a.success) throw new Error(a.error === 'Not found' ? 'This protocol is not assigned to you, or it does not exist.' : a.error || 'Could not load the protocol');
      setApp(a.application);
      setSummary(a.summary || null);
      setWorkflow(a.workflow || null);
      setReview(r.success ? r : null);
    } catch (e) {
      setError(e.message);
    }
  }, [params.id]);

  const ready = !isLoading && user && isEthicsAccountType(user.accountType);
  useEffect(() => { if (ready && params.id) load(); }, [ready, params.id, load]);

  const versions = useMemo(() => sortVersions(app?.versions || []), [app]);
  const open = summary?.open || null;
  const staff = review?.view === 'staff';
  const assignments = useMemo(() => review?.assignments || [], [review]);
  const mine = useMemo(() => assignments.filter((a) => a.reviewer?.id === user?.id), [assignments, user]);
  // The reviewer's assignment on the open version, else their latest one.
  const myDefault = mine.filter((a) => a.versionId === open?.id).pop() || mine[mine.length - 1] || null;
  const reviewedVersionIds = [...new Set(mine.map((a) => a.versionId))];
  const versionId = picked || myDefault?.versionId || open?.id || versions[versions.length - 1]?.id || null;
  const version = versions.find((v) => v.id === versionId) || null;
  const myAssignment = mine.filter((a) => a.versionId === versionId).pop() || null;
  const isOpen = Boolean(version && OPEN_STATUSES.includes(version.status));
  const stage = version && isOpen ? currentStage(version) : { index: -1, type: null };
  const canVerdict = Boolean(staff && review?.permissions?.canRecordVerdict && isOpen && version?.id === open?.id && stage.type === 'BOARD');
  const lastStage = version ? stage.index >= (version.stages?.length || 1) - 1 : true;
  const onAssignmentsLoaded = useCallback((json) => setReview((prev) => (prev && json?.view === prev.view ? { ...prev, ...json } : prev)), []);

  if (!ready || (!app && !error)) {
    return <Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}><CircularProgress sx={{ color: PURPLE }} /></Box>;
  }

  const crumbs = [{ label: 'Ethics reviews', path: '/reviewer' }, { label: app?.referenceNumber || 'Protocol' }];

  return (
    <Box sx={{ bgcolor: '#f8fafc', minHeight: '100vh' }}>
      <PageHeader
        compact
        clampTitle
        title={app?.title || 'Ethics protocol'}
        crumbLabel="Review"
        description={app ? `PI: ${app.principalInvestigator || 'not set'}${app.department ? ` · ${app.department}` : ''}` : ''}
        meta={app ? (
          <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
            <StatusPill label={humanizeStatus(app.status)} tone="progress" />
            {version ? <Chip size="small" label={versionLabel(version)} sx={{ height: 24, fontWeight: 700, bgcolor: 'rgba(255,255,255,0.18)', color: 'white' }} /> : null}
          </Stack>
        ) : null}
        icon={<EthicsIcon sx={{ fontSize: 28 }} />}
        breadcrumbs={crumbs}
        actionButton={<Button variant="contained" startIcon={<BackIcon />} onClick={() => router.push('/reviewer')} sx={{ bgcolor: 'white', color: PURPLE, ...btn, '&:hover': { bgcolor: '#f5f5f5' } }}>My reviews</Button>}
      />

      <Container maxWidth={false} sx={{ py: 4, maxWidth: '1600px', mx: 'auto' }}>
        {error ? (
          <Stack spacing={2} alignItems="flex-start">
            <Alert severity="error" action={<Button size="small" onClick={load}>Retry</Button>}>{error}</Alert>
            <Button startIcon={<BackIcon />} onClick={() => router.push('/reviewer')} sx={{ ...btn, color: PURPLE }}>Back to my reviews</Button>
          </Stack>
        ) : (
          <Stack spacing={3}>
            {notice ? <Alert severity="success" onClose={() => setNotice('')}>{notice}</Alert> : null}
            {reviewedVersionIds.length > 1 ? (
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                {reviewedVersionIds.map((id) => {
                  const v = versions.find((x) => x.id === id);
                  return v ? <Chip key={id} label={versionLabel(v)} onClick={() => setPicked(id)} color={id === versionId ? 'secondary' : 'default'} variant={id === versionId ? 'filled' : 'outlined'} sx={{ fontWeight: 700 }} /> : null;
                })}
              </Stack>
            ) : null}

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 7fr) minmax(0, 5fr)' }, gap: 3, alignItems: 'start' }}>
              <Box sx={{ minWidth: 0 }}>
                {version ? <EthicsVersionReviewContext app={app} version={version} policies={workflow?.policies} /> : null}
                {version ? <EthicsProtocolSnapshot app={app} version={version} onPreview={setPreview} /> : <Alert severity="info">No version of this protocol has been submitted.</Alert>}
              </Box>

              <Stack spacing={3} sx={{ minWidth: 0, position: { lg: 'sticky' }, top: { lg: 16 } }}>
                {myAssignment ? <EthicsMyReview applicationId={app.id} assignment={myAssignment} versionOpen={isOpen} onChanged={load} /> : null}
                {staff && version?.id === open?.id ? (
                  <EthicsReviewerAssignments key={assignKey} applicationId={app.id} onLoaded={onAssignmentsLoaded} />
                ) : null}
                {canVerdict ? (
                  <EthicsBoardVerdictForm
                    applicationId={app.id}
                    version={version}
                    assignments={assignments}
                    lastStage={lastStage}
                    onDone={async (message) => { setNotice(message); setPicked(null); await load(); setAssignKey((k) => k + 1); }}
                  />
                ) : null}
                {staff && stage.type === 'BOARD' && !review?.permissions?.canRecordVerdict ? (
                  <Alert severity="info">This protocol is waiting for the Ethics Board&apos;s verdict.</Alert>
                ) : null}
                {!myAssignment && !staff ? <Alert severity="info">You have no review assignment on {versionLabel(version) || 'this protocol'}.</Alert> : null}
              </Stack>
            </Box>

            {staff && version ? <EthicsReviewComparison assignments={assignments} versionId={version.id} /> : null}
          </Stack>
        )}
      </Container>

      <ProposalDocumentPreviewModal open={Boolean(preview)} file={preview} onClose={() => setPreview(null)} title={preview?.name || 'Document preview'} />
    </Box>
  );
}
