'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Container,
  Paper,
  Stack,
  Tab,
  Tabs,
  TablePagination,
  Typography,
  alpha,
} from '@mui/material';
import {
  Add as AddIcon,
  Autorenew as RenewIcon,
  CloudUpload as UploadIcon,
  Delete as DeleteIcon,
  Download as DownloadIcon,
  Edit as EditIcon,
  EditNote as AmendIcon,
  HourglassTop as ReviewIcon,
  Home as HomeIcon,
  NotificationImportant as ActionIcon,
  Send as SubmitIcon,
  Shield as EthicsIcon,
  UploadFile as LetterIcon,
  Verified as InForceIcon,
  Event as ExpiryIcon,
  Visibility as ViewIcon,
  WarningAmber as WarningIcon,
} from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import PageHeader from '../../../../components/common/PageHeader';
import { useAuth } from '../../../../components/AuthProvider';
import UploadCertificateDialog from '../../../../components/Ethics/UploadCertificateDialog';
import RowActions from '../../../../components/common/RowActions';
import StatusPill from '../../../../components/common/StatusPill';
import { FilterBar, StatCards, paginationSx } from '../../../../components/common/ListPage';
import { VersionTag, fmtDate } from '../../../../components/Ethics/EthicsVersionParts';
import {
  InstitutionModal,
  InstitutionModalBody,
  InstitutionModalFooter,
  InstitutionModalHeader,
} from '../../../../components/GlobalAdmin/InstitutionModalShell';
import { KIND_LABELS, PROTOCOL_STATE_LABELS, PROTOCOL_STATE_TONES, currentStageIndex, versionLabel } from '../../../../lib/ethics-versions';

const PURPLE = '#8b6cbc';
const INK = '#1e293b';
const btn = { textTransform: 'none', fontWeight: 700 };

const isExternal = (a) => a?.source === 'EXTERNAL_CERTIFICATE'
  || (Array.isArray(a?.documents) && a.documents.some((d) => d?.type === 'Ethics Clearance Certificate' || d?.source === 'EXTERNAL_CERTIFICATE'));
const certificateUrl = (a) => {
  const docs = Array.isArray(a?.documents) ? a.documents : [];
  return (docs.find((d) => d.type === 'Ethics Clearance Certificate') || docs[0])?.url || null;
};

/** Where the researcher's next step leads. */
function nextStepPath(app, key) {
  const view = `/researcher/ethics/applications/view/${app.id}`;
  if (key === 'continue' || key === 'revise') return `/researcher/ethics/applications/edit/${app.id}`;
  if (key === 'resubmit') return `${view}/${app.summary?.returned?.kind === 'RENEWAL' ? 'renew' : 'amend'}?resubmit=1`;
  if (key === 'reupload') return `${view}/letter?resubmit=1`;
  if (key === 'renew') return `${view}/renew`;
  if (key === 'letter') return `${view}/letter`;
  return view;
}

function StartCard({ icon, title, text, onClick }) {
  return (
    <Paper component="button" type="button" onClick={onClick} elevation={0} sx={{ all: 'unset', boxSizing: 'border-box', cursor: 'pointer', display: 'grid', gap: 0.5, p: 2.25, borderRadius: 3, border: '1px solid', borderColor: 'divider', bgcolor: 'white', transition: 'border-color .15s, box-shadow .15s', '&:hover': { borderColor: PURPLE, boxShadow: `0 6px 18px ${alpha(PURPLE, 0.14)}` }, '&:focus-visible': { outline: `2px solid ${PURPLE}`, outlineOffset: 2 } }}>
      <Box sx={{ width: 40, height: 40, borderRadius: 2, display: 'grid', placeItems: 'center', bgcolor: alpha(PURPLE, 0.12), color: PURPLE, mb: 0.75 }}>{icon}</Box>
      <Typography sx={{ fontWeight: 800, color: INK }}>{title}</Typography>
      <Typography variant="body2" color="text.secondary">{text}</Typography>
    </Paper>
  );
}

function ProtocolRow({ app, onOpen, actions }) {
  const router = useRouter();
  const s = app.summary || {};
  const external = isExternal(app);
  const open = s.open;
  const stage = open ? open.stages?.[currentStageIndex(open)] : null;
  const days = s.daysLeft;
  const expiryColor = s.expired ? '#b91c1c' : s.renewalDue ? '#b45309' : INK;
  return (
    <Paper elevation={0} onClick={onOpen} sx={{ cursor: 'pointer', p: 2, borderRadius: 2.5, border: '1px solid', borderColor: 'divider', display: 'grid', gap: 2, alignItems: 'center', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1.6fr) minmax(0, 1fr) 130px 270px' }, '&:hover': { borderColor: alpha(PURPLE, 0.5) } }}>
      <Box sx={{ minWidth: 0 }}>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <Typography variant="caption" sx={{ fontFamily: 'monospace', color: '#64748b' }}>{app.referenceNumber || 'No reference yet'}</Typography>
          <Box component="span" sx={{ fontSize: '0.7rem', fontWeight: 700, px: 1, py: 0.1, borderRadius: 5, bgcolor: external ? alpha(PURPLE, 0.12) : '#f1f5f9', color: external ? '#5b3d99' : '#475569' }}>{external ? 'External' : 'Internal'}</Box>
        </Stack>
        <Typography sx={{ fontWeight: 700, color: INK, mt: 0.25, display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden' }}>{app.title}</Typography>
        <Typography variant="caption" color="text.secondary">{[app.committeeName, s.versionCount ? `${s.versionCount} version${s.versionCount === 1 ? '' : 's'}` : 'not submitted yet'].filter(Boolean).join(' · ')}</Typography>
      </Box>
      <Stack spacing={0.5} sx={{ minWidth: 0 }}>
        {s.inForceLabel ? <Typography variant="body2"><VersionTag label={s.inForceLabel} live /> in force</Typography> : null}
        {open ? <Typography variant="body2"><VersionTag label={versionLabel(open)} /> {open.status === 'AWAITING_VERIFICATION' ? 'awaiting verification' : 'in review'}</Typography> : null}
        {s.returned ? <Typography variant="body2"><VersionTag label={versionLabel(s.returned)} /> returned to you</Typography> : null}
        {s.state === 'DRAFT' ? <Typography variant="body2"><VersionTag label="v1.0" /> draft, not submitted</Typography> : null}
      </Stack>
      <Box>
        {s.inForceLabel && app.expiryDate ? (
          <>
            <Typography variant="body2" sx={{ fontWeight: 700, color: expiryColor }}>{fmtDate(app.expiryDate)}</Typography>
            <Typography variant="caption" color="text.secondary">{s.expired ? 'expired' : `${days} day${days === 1 ? '' : 's'} left`}</Typography>
          </>
        ) : <Typography variant="caption" color="text.secondary">Not yet approved</Typography>}
      </Box>
      <Stack direction="row" spacing={1} alignItems="center" justifyContent={{ md: 'space-between' }} onClick={(e) => e.stopPropagation()}>
        <Stack spacing={0.75} alignItems="flex-start">
          <StatusPill label={PROTOCOL_STATE_LABELS[s.state] || '—'} tone={PROTOCOL_STATE_TONES[s.state] || 'neutral'} />
          {s.nextStep ? (
            <Button size="small" variant="contained" onClick={() => router.push(nextStepPath(app, s.nextStep.key))} sx={{ ...btn, bgcolor: PURPLE, '&:hover': { bgcolor: '#7a5caa' }, py: 0.25, whiteSpace: 'nowrap' }}>{s.nextStep.label}</Button>
          ) : stage ? <Typography variant="caption" color="text.secondary">Now at: {stage.name}</Typography> : null}
        </Stack>
        <RowActions actions={actions.actions} menuItems={actions.menuItems} />
      </Stack>
    </Paper>
  );
}

function ChangePicker({ open, onClose, protocols }) {
  const router = useRouter();
  const approved = protocols.filter((p) => p.summary?.inForce || p.summary?.inForceLabel);
  return (
    <InstitutionModal open={open} onClose={onClose} maxWidth="sm">
      <InstitutionModalHeader icon={AmendIcon} title="Amend or renew a protocol" subtitle="Each change creates a new version. The current version stays in force until it is decided." onClose={onClose} />
      <InstitutionModalBody>
        {approved.length ? (
          <Stack divider={<Box sx={{ borderTop: '1px solid', borderColor: 'divider' }} />}>
            {approved.map((p) => {
              const external = isExternal(p);
              const busy = p.summary?.open || p.summary?.returned;
              const go = (path) => { onClose(); router.push(`/researcher/ethics/applications/view/${p.id}/${path}`); };
              return (
                <Stack key={p.id} direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }} justifyContent="space-between" sx={{ py: 1.5 }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>{p.referenceNumber || '—'} · <VersionTag label={p.summary?.inForceLabel || 'v1.0'} live /></Typography>
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>{p.title}</Typography>
                    {busy ? <Typography variant="caption" sx={{ color: '#b45309' }}>{versionLabel(busy)} {p.summary?.open ? 'is still in review' : 'is waiting for your revisions'}</Typography> : null}
                  </Box>
                  <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
                    {external ? (
                      <Button size="small" variant="outlined" startIcon={<LetterIcon />} disabled={Boolean(busy)} onClick={() => go('letter')} sx={{ ...btn, borderColor: PURPLE, color: PURPLE }}>New letter</Button>
                    ) : (
                      <>
                        <Button size="small" variant="outlined" startIcon={<AmendIcon />} disabled={Boolean(busy)} onClick={() => go('amend')} sx={{ ...btn, borderColor: PURPLE, color: PURPLE }}>Amend</Button>
                        <Button size="small" variant="outlined" startIcon={<RenewIcon />} disabled={Boolean(busy)} onClick={() => go('renew')} sx={{ ...btn, borderColor: PURPLE, color: PURPLE }}>Renew</Button>
                      </>
                    )}
                  </Stack>
                </Stack>
              );
            })}
          </Stack>
        ) : (
          <Alert severity="info">You have no approved protocol yet. Amendments and renewals become available once a protocol is approved or an uploaded clearance is verified.</Alert>
        )}
      </InstitutionModalBody>
      <InstitutionModalFooter>
        <Button onClick={onClose} sx={{ ...btn, color: PURPLE }}>Close</Button>
      </InstitutionModalFooter>
    </InstitutionModal>
  );
}

function ConfirmDialog({ confirm, onCancel, onConfirm, busy }) {
  if (!confirm) return null;
  return (
    <InstitutionModal open onClose={onCancel} disableClose={busy} maxWidth="xs">
      <InstitutionModalHeader icon={confirm.danger ? WarningIcon : SubmitIcon} title={confirm.title} subtitle={confirm.danger ? 'This action cannot be undone' : undefined} onClose={onCancel} disableClose={busy} />
      <InstitutionModalBody>
        <Alert severity={confirm.danger ? 'warning' : 'info'}>{confirm.text}</Alert>
      </InstitutionModalBody>
      <InstitutionModalFooter>
        <Button onClick={onCancel} disabled={busy} sx={{ ...btn, color: PURPLE }}>Cancel</Button>
        <Button variant="contained" onClick={onConfirm} disabled={busy} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : null} sx={{ ...btn, bgcolor: confirm.danger ? '#dc2626' : PURPLE, '&:hover': { bgcolor: confirm.danger ? '#b91c1c' : '#7a5caa' } }}>{confirm.action}</Button>
      </InstitutionModalFooter>
    </InstitutionModal>
  );
}

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'internal', label: 'Internal' },
  { key: 'external', label: 'External' },
  { key: 'action', label: 'Needs action' },
];

function MyProtocols() {
  const { t } = useTranslation();
  const router = useRouter();
  const search = useSearchParams();
  const { user, isLoading: authLoading } = useAuth();
  const [protocols, setProtocols] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('all');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);

  // Menu links: ?upload=1 opens the upload dialog, ?change=1 the amend/renew picker.
  useEffect(() => {
    if (search.get('upload') === '1') setUploadOpen(true);
    if (search.get('change') === '1') setPickerOpen(true);
  }, [search]);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/ethics/applications?mine=1', { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Could not load your protocols');
      setProtocols(json.applications || []);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (user?.id) load(); else setLoading(false);
  }, [user?.id, authLoading, load]);

  const counts = useMemo(() => {
    const s = (p) => p.summary || {};
    return {
      inForce: protocols.filter((p) => s(p).inForceLabel && !s(p).expired).length,
      action: protocols.filter((p) => s(p).needsAction).length,
      review: protocols.filter((p) => s(p).open).length,
      due: protocols.filter((p) => s(p).renewalDue).length,
      internal: protocols.filter((p) => !isExternal(p)).length,
      external: protocols.filter(isExternal).length,
    };
  }, [protocols]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return protocols.filter((p) => {
      if (tab === 'internal' && isExternal(p)) return false;
      if (tab === 'external' && !isExternal(p)) return false;
      if (tab === 'action' && !p.summary?.needsAction) return false;
      return !q || `${p.title} ${p.referenceNumber || ''} ${p.principalInvestigator || ''} ${p.committeeName || ''}`.toLowerCase().includes(q);
    });
  }, [protocols, tab, query]);
  const lastPage = Math.max(0, Math.ceil(filtered.length / rowsPerPage) - 1);
  const current = Math.min(page, lastPage);
  const paged = filtered.slice(current * rowsPerPage, current * rowsPerPage + rowsPerPage);

  const run = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      const res = await fetch(confirm.url, { method: confirm.method, credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.success === false) throw new Error(json.error || 'Something went wrong');
      setNotice(confirm.done);
      setConfirm(null);
      load();
    } catch (err) {
      setError(err.message);
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  };

  const rowActions = (app) => {
    const external = isExternal(app);
    const view = () => router.push(`/researcher/ethics/applications/view/${app.id}`);
    const actions = [{ key: 'view', label: t('common.view'), icon: <ViewIcon fontSize="small" />, onClick: view }];
    const editable = !external && ['DRAFT', 'REVISION_REQUESTED'].includes(app.status);
    if (editable) actions.push({ key: 'edit', label: t('common.edit'), icon: <EditIcon fontSize="small" />, onClick: () => router.push(`/researcher/ethics/applications/edit/${app.id}`) });
    const menuItems = [];
    if (external && certificateUrl(app)) menuItems.push({ key: 'download', label: t('researcher.ethics_download_certificate', 'Download Certificate'), icon: <DownloadIcon fontSize="small" />, onClick: () => window.open(certificateUrl(app), '_blank') });
    if (app.status === 'DRAFT' && !external) {
      menuItems.push({ key: 'submit', label: 'Submit as v1.0', icon: <SubmitIcon fontSize="small" />, onClick: () => setConfirm({ title: 'Submit for review?', text: `“${app.title}” goes to the ethics committee as version 1.0.`, action: 'Submit v1.0', method: 'POST', url: `/api/ethics/applications/${app.id}/submit`, done: 'Submitted as v1.0.' }) });
    }
    if (app.status === 'DRAFT' || (external && (app.summary?.versionCount || 0) <= 1)) {
      menuItems.push({ key: 'delete', danger: true, label: t('common.delete'), icon: <DeleteIcon fontSize="small" />, onClick: () => setConfirm({ danger: true, title: external ? 'Remove uploaded clearance?' : 'Delete draft?', text: `“${app.title}” will be removed from your records.`, action: external ? 'Remove' : 'Delete', method: 'DELETE', url: `/api/ethics/applications/${app.id}`, done: external ? 'Uploaded clearance removed.' : 'Draft deleted.' }) });
    }
    return { actions, menuItems };
  };

  return (
    <Box>
      <PageHeader
        title={t('researcher.ethics_applications', 'My Protocols')}
        description="Every ethics clearance you hold, internal and external, and every version of it."
        icon={<EthicsIcon sx={{ fontSize: 32 }} />}
        breadcrumbs={[
          { label: 'Home', icon: <HomeIcon sx={{ fontSize: 16 }} />, path: '/researcher' },
          { label: 'Ethics', path: '/researcher/ethics/applications' },
        ]}
        actionButton={(
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button variant="outlined" startIcon={<UploadIcon />} onClick={() => setUploadOpen(true)} sx={{ ...btn, borderColor: 'white', color: 'white', '&:hover': { borderColor: 'white', bgcolor: 'rgba(255,255,255,0.12)' } }}>
              {t('researcher.ethics_upload_certificate', 'Upload existing clearance')}
            </Button>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => router.push('/researcher/ethics/applications/create')} sx={{ ...btn, bgcolor: 'white', color: PURPLE, '&:hover': { bgcolor: 'rgba(255,255,255,0.9)' } }}>
              {t('researcher.ethics_create', 'Apply for internal clearance')}
            </Button>
          </Box>
        )}
      />

      <Container maxWidth="xl" sx={{ mt: 4, mb: 4 }}>
        {notice ? <Alert severity="success" sx={{ mb: 3 }} onClose={() => setNotice('')}>{notice}</Alert> : null}
        {error ? <Alert severity="error" sx={{ mb: 3 }} onClose={() => setError('')} action={<Button size="small" onClick={load}>Retry</Button>}>{error}</Alert> : null}

        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'repeat(3, minmax(0, 1fr))' }, mb: 3 }}>
          <StartCard icon={<AddIcon />} title={t('researcher.ethics_create', 'Apply for internal clearance')} text="A new study reviewed by your institution's ethics committee. It starts as version 1.0." onClick={() => router.push('/researcher/ethics/applications/create')} />
          <StartCard icon={<UploadIcon />} title={t('researcher.ethics_upload_certificate', 'Upload existing clearance')} text="Already approved by another committee? Record it here; the research office verifies it." onClick={() => setUploadOpen(true)} />
          <StartCard icon={<AmendIcon />} title={t('researcher.ethics_change', 'Amend or renew a protocol')} text="Change an approved protocol or extend its validity. Each change becomes a new version." onClick={() => setPickerOpen(true)} />
        </Box>

        <StatCards cards={[
          { label: 'Clearances in force', value: counts.inForce, sub: 'Approved or verified, not expired', icon: <InForceIcon /> },
          { label: 'Need your action', value: counts.action, sub: 'Drafts, revisions, renewals due', icon: <ActionIcon /> },
          { label: 'Versions in review', value: counts.review, sub: 'With the committee or research office', icon: <ReviewIcon /> },
          { label: 'Renewal due', value: counts.due, sub: 'Expiring soon or expired', icon: <ExpiryIcon /> },
        ]} />

        <FilterBar search={query} onSearchChange={(v) => { setQuery(v); setPage(0); }} searchPlaceholder="Search by title, reference, investigator or committee..." onClear={() => { setQuery(''); setTab('all'); setPage(0); }} />

        <Tabs value={tab} onChange={(_, v) => { setTab(v); setPage(0); }} variant="scrollable" sx={{ mb: 2, '& .MuiTab-root': { ...btn, minHeight: 44 }, '& .Mui-selected': { color: `${PURPLE} !important` }, '& .MuiTabs-indicator': { bgcolor: PURPLE, height: 3 } }}>
          {TABS.map((x) => <Tab key={x.key} value={x.key} label={`${x.label} (${x.key === 'all' ? protocols.length : x.key === 'action' ? counts.action : counts[x.key]})`} />)}
        </Tabs>

        {loading ? (
          <Box sx={{ py: 8, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box>
        ) : !filtered.length ? (
          <Paper sx={{ p: 6, textAlign: 'center', bgcolor: alpha(PURPLE, 0.02), border: `2px dashed ${alpha(PURPLE, 0.3)}`, borderRadius: 3 }} elevation={0}>
            <EthicsIcon sx={{ fontSize: 56, color: PURPLE, opacity: 0.5, mb: 1.5 }} />
            <Typography variant="h6" sx={{ fontWeight: 700, color: INK, mb: 1 }}>{protocols.length ? 'No protocols match' : 'No protocols yet'}</Typography>
            <Typography variant="body2" color="text.secondary">
              {protocols.length ? 'Try another tab or search.' : 'Apply for internal clearance, or upload a clearance you already have from another committee.'}
            </Typography>
          </Paper>
        ) : (
          <Stack spacing={1.25}>
            {paged.map((app) => (
              <ProtocolRow key={app.id} app={app} actions={rowActions(app)} onOpen={() => router.push(`/researcher/ethics/applications/view/${app.id}`)} />
            ))}
            {filtered.length > rowsPerPage || rowsPerPage !== 10 ? (
              <TablePagination component="div" count={filtered.length} page={current} onPageChange={(_, p) => setPage(p)} rowsPerPage={rowsPerPage} onRowsPerPageChange={(e) => { setRowsPerPage(parseInt(e.target.value, 10)); setPage(0); }} rowsPerPageOptions={[10, 25, 50]} sx={paginationSx} />
            ) : null}
          </Stack>
        )}

        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 3 }}>
          Versions: <b>v1.0</b> first submission · <b>v1.1</b> resubmission or minor amendment · <b>v2.0</b> major amendment · <b>R1</b> renewal. {KIND_LABELS.EXTERNAL}s follow the same numbering.
        </Typography>
      </Container>

      <UploadCertificateDialog
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={() => { setNotice('Clearance uploaded as v1.0. Its status shows below.'); load(); }}
        user={user}
      />
      <ChangePicker open={pickerOpen} onClose={() => setPickerOpen(false)} protocols={protocols} />
      <ConfirmDialog confirm={confirm} busy={busy} onCancel={() => !busy && setConfirm(null)} onConfirm={run} />
    </Box>
  );
}

/** My Protocols: internal applications and uploaded clearances, with their versions. */
export default function EthicsProtocolsPage() {
  return (
    <Suspense fallback={<Box sx={{ py: 10, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box>}>
      <MyProtocols />
    </Suspense>
  );
}
