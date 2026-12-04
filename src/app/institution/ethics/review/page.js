'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Container,
  InputAdornment,
  Paper,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Typography,
  alpha,
} from '@mui/material';
import {
  Gavel as EthicsIcon,
  Home as HomeIcon,
  Refresh as RefreshIcon,
  Search as SearchIcon,
  Settings as SettingsIcon,
} from '@mui/icons-material';
import { useTranslation } from 'react-i18next';
import PageHeader from '@/components/common/PageHeader';
import { KpiCard, PURPLE, btn } from '@/components/Training/admin/analytics/AnalyticsParts';
import { VersionTag } from '@/components/Ethics/EthicsVersionParts';

const whiteBtn = { ...btn, bgcolor: 'white', color: PURPLE, '&:hover': { bgcolor: '#f5f5f5' } };
const fmt = (v) => (v ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const daysSince = (v) => (v ? Math.max(0, Math.floor((Date.now() - new Date(v).getTime()) / 86400000)) : null);

const GROUPS = [
  { key: 'all', label: 'All' },
  { key: 'first', label: 'First submissions', test: (k) => k === 'INITIAL' },
  { key: 'resubmissions', label: 'Resubmissions', test: (k) => k === 'REVISION' },
  { key: 'amendments', label: 'Amendments', test: (k) => k === 'AMENDMENT_MINOR' || k === 'AMENDMENT_MAJOR' },
  { key: 'renewals', label: 'Renewals', test: (k) => k === 'RENEWAL' },
  { key: 'external', label: 'External verification', test: (k) => String(k).startsWith('EXTERNAL') },
];
const KIND_SX = {
  INITIAL: { bgcolor: '#e0e7ff', color: '#3730a3' },
  REVISION: { bgcolor: '#fef3c7', color: '#92400e' },
  AMENDMENT_MINOR: { bgcolor: '#ede9fe', color: '#5b21b6' },
  AMENDMENT_MAJOR: { bgcolor: '#ede9fe', color: '#5b21b6' },
  RENEWAL: { bgcolor: '#dcfce7', color: '#166534' },
};

/**
 * Research office ethics review queue: every protocol version waiting for a decision
 * (first submissions, resubmissions, amendments, renewals, external clearances to
 * verify), with its current stage in the institution's route.
 */
export default function InstitutionEthicsReviewPage() {
  const { t } = useTranslation();
  const router = useRouter();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [group, setGroup] = useState('all');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/institution/ethics/applications', { credentials: 'include', cache: 'no-store' });
      if (res.status === 401) { router.replace('/login'); return; }
      const json = await res.json().catch(() => ({}));
      if (res.status === 403) throw new Error('You do not have access to ethics review for this institution.');
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to load the review queue');
      setData(json);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [router]);
  useEffect(() => { load(); }, [load]);

  const queue = useMemo(() => (data?.applications || [])
    .filter((r) => r.openVersion)
    .sort((a, b) => new Date(a.openVersion.submittedAt || 0) - new Date(b.openVersion.submittedAt || 0)), [data]);
  const counts = useMemo(() => Object.fromEntries(GROUPS.map((g) => [g.key, g.test ? queue.filter((r) => g.test(r.openVersion.kind)).length : queue.length])), [queue]);
  const rows = useMemo(() => {
    const g = GROUPS.find((x) => x.key === group);
    const q = search.trim().toLowerCase();
    return queue.filter((r) => (!g?.test || g.test(r.openVersion.kind))
      && (!q || `${r.title} ${r.referenceNumber || ''} ${r.principalInvestigator} ${r.department || ''} ${r.committeeName || ''}`.toLowerCase().includes(q)));
  }, [queue, group, search]);
  const oldest = queue.length ? daysSince(queue[0].openVersion.submittedAt) : null;

  return (
    <Box sx={{ bgcolor: '#f8fafc', minHeight: '100vh' }}>
      <PageHeader
        title={t('institution.review_ethics', 'Ethics review')}
        description="Every protocol version waiting for a decision, with the kind of change and where it is in your review route."
        icon={<EthicsIcon sx={{ fontSize: 32 }} />}
        breadcrumbs={[{ label: 'Home', icon: <HomeIcon sx={{ fontSize: 16 }} />, path: '/institution' }]}
        actionButton={(
          <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            <Button variant="contained" onClick={() => router.push('/institution/ethics/applications')} sx={whiteBtn}>Protocol register</Button>
            <Button variant="contained" startIcon={<SettingsIcon />} onClick={() => router.push('/institution/ethics/settings')} sx={whiteBtn}>Workflow settings</Button>
            <Button variant="contained" startIcon={<RefreshIcon />} onClick={load} sx={whiteBtn}>Refresh</Button>
          </Stack>
        )}
      />
      <Container maxWidth={false} sx={{ py: 3, maxWidth: '1600px', mx: 'auto' }}>
        <Stack spacing={2}>
          {error ? <Alert severity="error" action={<Button size="small" onClick={load}>Retry</Button>}>{error}</Alert> : null}
          {loading && !data ? <Box sx={{ py: 8, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box> : null}

          {data ? (
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(5, 1fr)' } }}>
              <KpiCard label="Waiting for a decision" value={counts.all} hint={oldest !== null ? `Oldest waiting ${oldest} day${oldest === 1 ? '' : 's'}` : 'Nothing waiting'} onClick={() => setGroup('all')} />
              <KpiCard label="First submissions" value={counts.first + counts.resubmissions} hint={`${counts.resubmissions} resubmission(s)`} onClick={() => setGroup('first')} />
              <KpiCard label="Amendments" value={counts.amendments} hint="Changes to approved protocols" onClick={() => setGroup('amendments')} />
              <KpiCard label="Renewals" value={counts.renewals} hint="Continuing review" onClick={() => setGroup('renewals')} />
              <KpiCard label="External to verify" value={counts.external} hint="Uploaded clearances and letters" onClick={() => setGroup('external')} />
            </Box>
          ) : null}

          {data ? (
            <Paper sx={{ borderRadius: 2, border: '1px solid', borderColor: 'divider', overflow: 'hidden' }} elevation={0}>
              <Tabs value={group} onChange={(_, v) => setGroup(v)} variant="scrollable" sx={{ px: 1, borderBottom: '1px solid', borderColor: 'divider', '& .MuiTab-root': { ...btn, minHeight: 50 }, '& .Mui-selected': { color: `${PURPLE} !important` }, '& .MuiTabs-indicator': { bgcolor: PURPLE, height: 3 } }}>
                {GROUPS.map((g) => <Tab key={g.key} value={g.key} label={`${g.label} (${counts[g.key] ?? 0})`} />)}
              </Tabs>
              <Box sx={{ p: 2 }}>
                <TextField size="small" fullWidth placeholder="Search title, reference, investigator, department, committee" value={search} onChange={(e) => setSearch(e.target.value)} InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }} />
              </Box>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow sx={{ bgcolor: alpha(PURPLE, 0.06) }}>
                      {['Protocol', 'Version', 'Type of change', 'Current stage', 'Submitted', ''].map((h) => <TableCell key={h} sx={{ fontWeight: 700, py: 1.25 }}>{h}</TableCell>)}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rows.map((r) => {
                      const v = r.openVersion;
                      const waited = daysSince(v.submittedAt);
                      return (
                        <TableRow key={r.id} hover onClick={() => router.push(`/institution/ethics/review/${r.id}/review`)} sx={{ cursor: 'pointer', verticalAlign: 'top' }}>
                          <TableCell sx={{ maxWidth: 420 }}>
                            <Typography variant="caption" sx={{ fontFamily: 'monospace', color: 'text.secondary' }}>{r.referenceNumber || '—'}</Typography>
                            <Typography variant="body2" sx={{ fontWeight: 800 }}>{r.title}</Typography>
                            <Typography variant="caption" color="text.secondary">{[r.principalInvestigator, r.department].filter(Boolean).join(' · ')}</Typography>
                          </TableCell>
                          <TableCell>
                            <VersionTag label={v.label} />
                            {r.inForceLabel ? <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>{r.inForceLabel} in force</Typography> : null}
                          </TableCell>
                          <TableCell><Chip size="small" label={v.kindLabel} sx={{ fontWeight: 700, ...(KIND_SX[v.kind] || { bgcolor: '#fef3c7', color: '#92400e' }) }} /></TableCell>
                          <TableCell>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>{v.stageName || '—'}</Typography>
                            <Typography variant="caption" color="text.secondary">{v.stageCount ? `Stage ${v.stageNumber} of ${v.stageCount}` : ''}{v.stageRole ? ` · ${v.stageRole}` : ''}</Typography>
                          </TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>
                            <Typography variant="body2">{fmt(v.submittedAt)}</Typography>
                            {waited !== null ? <Typography variant="caption" sx={{ color: waited > 30 ? '#b45309' : 'text.secondary', fontWeight: waited > 30 ? 700 : 400 }}>{waited} day{waited === 1 ? '' : 's'} waiting</Typography> : null}
                          </TableCell>
                          <TableCell align="right">
                            <Button size="small" variant="outlined" onClick={(e) => { e.stopPropagation(); router.push(`/institution/ethics/review/${r.id}/review`); }} sx={{ ...btn, borderColor: PURPLE, color: PURPLE }}>
                              {String(v.kind).startsWith('EXTERNAL') ? 'Verify' : 'Review'}
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    {!rows.length ? (
                      <TableRow><TableCell colSpan={6} sx={{ py: 5, textAlign: 'center', color: 'text.secondary' }}>{queue.length ? 'Nothing matches these filters.' : 'Nothing is waiting for a decision.'}</TableCell></TableRow>
                    ) : null}
                  </TableBody>
                </Table>
              </TableContainer>
            </Paper>
          ) : null}
        </Stack>
      </Container>
    </Box>
  );
}
