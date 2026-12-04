'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Container,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { ArrowBack as BackIcon, CompareArrows as CompareIcon, Home as HomeIcon } from '@mui/icons-material';
import PageHeader from '@/components/common/PageHeader';
import { PURPLE, cardSx, fmtDate } from '@/components/Ethics/EthicsVersionParts';
import { KIND_LABELS, fieldLabel, isContentVersion, plainValue, sortVersions, versionLabel } from '@/lib/ethics-versions';

const show = (k, v) => (/Date$/.test(k) && v ? fmtDate(v) : plainValue(v) || '—');
const docName = (d) => d?.originalName || d?.name || d?.fileName || 'Document';

function CompareBody({ audience }) {
  const router = useRouter();
  const params = useParams();
  const search = useSearchParams();
  const researcher = audience === 'researcher';
  const recordPath = researcher ? `/researcher/ethics/applications/view/${params.id}` : `/institution/ethics/review/${params.id}`;
  const [app, setApp] = useState(null);
  const [error, setError] = useState('');
  const [a, setA] = useState(search.get('a') || '');
  const [b, setB] = useState(search.get('b') || '');

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/ethics/applications/${params.id}`, { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Ethics record not found');
      setApp(json.application);
    } catch (err) {
      setError(err.message);
    }
  }, [params.id]);
  useEffect(() => { load(); }, [load]);

  const versions = useMemo(() => sortVersions(app?.versions || []).filter(isContentVersion), [app]);
  useEffect(() => {
    if (!versions.length) return;
    if (!versions.some((v) => v.id === a)) setA(versions[0].id);
    if (!versions.some((v) => v.id === b)) setB(versions[versions.length - 1].id);
  }, [versions, a, b]);

  const va = versions.find((v) => v.id === a);
  const vb = versions.find((v) => v.id === b);
  const keys = useMemo(() => {
    if (!va || !vb) return [];
    return [...new Set([...Object.keys(va.snapshot || {}), ...Object.keys(vb.snapshot || {})])];
  }, [va, vb]);
  const changed = keys.filter((k) => plainValue(va?.snapshot?.[k]) !== plainValue(vb?.snapshot?.[k]));
  const docsA = new Set((va?.documents || []).map(docName));

  const crumbs = researcher
    ? [{ label: 'Home', icon: <HomeIcon sx={{ fontSize: 16 }} />, path: '/researcher' }, { label: 'My Protocols', path: '/researcher/ethics/applications' }, { label: app?.referenceNumber || 'Protocol', path: recordPath }]
    : [{ label: 'Home', icon: <HomeIcon sx={{ fontSize: 16 }} />, path: '/institution' }, { label: 'Ethics register', path: '/institution/ethics/applications' }, { label: app?.referenceNumber || 'Protocol', path: recordPath }];

  return (
    <Box sx={{ bgcolor: '#f8fafc', minHeight: '100vh' }}>
      <PageHeader compact clampTitle title="Compare versions" crumbLabel="Compare" description={app?.title || ''} icon={<CompareIcon sx={{ fontSize: 28 }} />} breadcrumbs={crumbs}
        actionButton={<Button variant="contained" startIcon={<BackIcon />} onClick={() => router.push(recordPath)} sx={{ bgcolor: 'white', color: PURPLE, textTransform: 'none', fontWeight: 700, '&:hover': { bgcolor: '#f5f5f5' } }}>Back to protocol</Button>} />
      <Container maxWidth={false} sx={{ py: 3, maxWidth: '1400px', mx: 'auto' }}>
        {error ? <Alert severity="error" action={<Button size="small" onClick={load}>Retry</Button>}>{error}</Alert> : null}
        {!app && !error ? <Box sx={{ py: 10, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box> : null}
        {app && versions.length < 2 ? <Alert severity="info">This protocol has only one version, so there is nothing to compare yet.</Alert> : null}
        {app && va && vb && versions.length >= 2 ? (
          <Paper sx={cardSx}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }} sx={{ mb: 2 }}>
              {[[a, setA, 'From'], [b, setB, 'To']].map(([val, set, label]) => (
                <TextField key={label} select size="small" label={label} value={val} onChange={(e) => set(e.target.value)} sx={{ minWidth: 260 }}>
                  {versions.map((v) => <MenuItem key={v.id} value={v.id}>{versionLabel(v)} · {KIND_LABELS[v.kind]} · {fmtDate(v.submittedAt)}</MenuItem>)}
                </TextField>
              ))}
              <Chip label={`${changed.length} field${changed.length === 1 ? '' : 's'} changed`} sx={{ fontWeight: 700, bgcolor: changed.length ? '#fef3c7' : '#f1f5f9', color: changed.length ? '#92400e' : '#475569' }} />
            </Stack>
            <Box sx={{ overflowX: 'auto' }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ fontWeight: 700, width: 220 }}>Field</TableCell>
                    <TableCell sx={{ fontWeight: 700 }}>{versionLabel(va)}</TableCell>
                    <TableCell sx={{ fontWeight: 700 }}>{versionLabel(vb)}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {keys.map((k) => {
                    const c = changed.includes(k);
                    return (
                      <TableRow key={k} sx={{ bgcolor: c ? '#fffbeb' : undefined, verticalAlign: 'top' }}>
                        <TableCell sx={{ color: '#475569' }}>
                          {fieldLabel(k)}
                          {c ? <Chip size="small" label="changed" sx={{ ml: 1, height: 18, fontSize: '0.65rem', fontWeight: 700, bgcolor: '#fde68a', color: '#92400e' }} /> : null}
                        </TableCell>
                        <TableCell sx={{ whiteSpace: 'pre-wrap', color: c ? '#64748b' : undefined, textDecoration: c ? 'line-through' : undefined, textDecorationColor: '#d4a5a5' }}>{show(k, va.snapshot?.[k])}</TableCell>
                        <TableCell sx={{ whiteSpace: 'pre-wrap', fontWeight: c ? 600 : 400 }}>{show(k, vb.snapshot?.[k])}</TableCell>
                      </TableRow>
                    );
                  })}
                  <TableRow sx={{ verticalAlign: 'top' }}>
                    <TableCell sx={{ color: '#475569' }}>Documents</TableCell>
                    <TableCell>{(va.documents || []).map((d, i) => <Typography key={i} variant="body2">{docName(d)}</Typography>)}</TableCell>
                    <TableCell>
                      {(vb.documents || []).map((d, i) => (
                        <Typography key={i} variant="body2" sx={{ fontWeight: docsA.has(docName(d)) ? 400 : 700 }}>
                          {docName(d)}{docsA.has(docName(d)) ? '' : <Chip size="small" label="new" sx={{ ml: 1, height: 18, fontSize: '0.65rem', fontWeight: 700, bgcolor: '#ede9fe', color: '#5b21b6' }} />}
                        </Typography>
                      ))}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </Box>
          </Paper>
        ) : null}
      </Container>
    </Box>
  );
}

/** Two versions of a protocol side by side; changed fields highlighted, new documents flagged. */
export default function EthicsVersionCompare({ audience = 'researcher' }) {
  return (
    <Suspense fallback={<Box sx={{ py: 10, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box>}>
      <CompareBody audience={audience} />
    </Suspense>
  );
}
