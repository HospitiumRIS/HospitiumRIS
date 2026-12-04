'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Container,
  IconButton,
  MenuItem,
  Paper,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
  alpha,
} from '@mui/material';
import {
  Add as AddIcon,
  ArrowDownward as DownIcon,
  ArrowUpward as UpIcon,
  Close as RemoveIcon,
  Home as HomeIcon,
  RestartAlt as ResetIcon,
  Save as SaveIcon,
  Settings as SettingsIcon,
} from '@mui/icons-material';
import PageHeader from '@/components/common/PageHeader';
import { MAX_STAGES, ROUTE_KEYS, ROUTE_LABELS, STAGE_TYPES, STAGE_TYPE_LABELS, STAGE_TYPE_ROLES, stageType } from '@/lib/ethics-versions';

const PURPLE = '#8b6cbc';
const INK = '#1e293b';
const btn = { textTransform: 'none', fontWeight: 700 };
const cardSx = { p: { xs: 2, md: 2.5 }, borderRadius: 2.5, border: '1px solid', borderColor: 'divider', boxShadow: 'none' };
const ROUTE_HINTS = {
  INITIAL: 'A new protocol (v1.0).',
  REVISION: 'A protocol resubmitted after the committee asked for changes (v1.1, v1.2…).',
  AMENDMENT_MINOR: 'Small changes to an approved protocol (+0.1).',
  AMENDMENT_MAJOR: 'Changes to sites, sample, population, procedures or risk (next whole number).',
  RENEWAL: 'Continuing review with a progress report (R1, R2…).',
  EXTERNAL: 'Clearances and letters from other committees, uploaded by researchers.',
};

function Policy({ title, text, children }) {
  return (
    <Stack direction="row" spacing={2} alignItems="center" justifyContent="space-between" sx={{ py: 1.5, '&:not(:last-of-type)': { borderBottom: '1px solid', borderColor: 'divider' } }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography sx={{ fontWeight: 700, color: INK }}>{title}</Typography>
        <Typography variant="body2" color="text.secondary">{text}</Typography>
      </Box>
      <Box sx={{ flexShrink: 0 }}>{children}</Box>
    </Stack>
  );
}

/**
 * Ethics workflow settings: each institution sets the review route (stages and
 * approvers) for every type of change, and its version policies.
 */
export default function EthicsWorkflowSettingsPage() {
  const router = useRouter();
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [defaults, setDefaults] = useState(null);
  const [routeKey, setRouteKey] = useState('INITIAL');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [updatedAt, setUpdatedAt] = useState(null);

  const apply = (json) => {
    setSaved(json.workflow);
    setDraft(JSON.parse(JSON.stringify(json.workflow)));
    setDefaults(json.defaults);
    setUpdatedAt(json.customised ? json.updatedAt : null);
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/institution/ethics/workflow', { credentials: 'include', cache: 'no-store' });
      if (res.status === 401) { router.replace('/login'); return; }
      const json = await res.json().catch(() => ({}));
      if (res.status === 403) throw new Error('You do not have access to the ethics workflow settings.');
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to load the workflow');
      apply(json);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [router]);
  useEffect(() => { load(); }, [load]);

  const dirty = useMemo(() => JSON.stringify(saved) !== JSON.stringify(draft), [saved, draft]);
  const stages = draft?.routes?.[routeKey] || [];
  const setStages = (next) => setDraft((d) => ({ ...d, routes: { ...d.routes, [routeKey]: next } }));
  const setPolicy = (k, v) => setDraft((d) => ({ ...d, policies: { ...d.policies, [k]: v } }));
  const move = (i, d) => { const a = [...stages]; [a[i], a[i + d]] = [a[i + d], a[i]]; setStages(a); };
  const emptyName = stages.some((s) => !String(s.name || '').trim());

  const save = async () => {
    const bad = ROUTE_KEYS.find((k) => (draft.routes[k] || []).some((s) => !String(s.name || '').trim()));
    if (bad) { setRouteKey(bad); setError(`Give every stage in “${ROUTE_LABELS[bad]}” a name.`); return; }
    setSaving(true);
    try {
      const res = await fetch('/api/institution/ethics/workflow', { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to save');
      apply(json);
      setNotice('Saved. New submissions use these routes; versions already in review keep the route they started with.');
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const p = draft?.policies || {};
  return (
    <Box sx={{ bgcolor: '#f8fafc', minHeight: '100vh' }}>
      <PageHeader
        title="Ethics workflow settings"
        description="Decide who reviews each type of change, and how protocol versions behave at your institution."
        icon={<SettingsIcon sx={{ fontSize: 32 }} />}
        breadcrumbs={[
          { label: 'Home', icon: <HomeIcon sx={{ fontSize: 16 }} />, path: '/institution' },
          { label: 'Administration' },
        ]}
        actionButton={(
          <Stack direction="row" spacing={1}>
            <Button variant="contained" startIcon={<ResetIcon />} disabled={!draft || saving} onClick={() => setDraft(JSON.parse(JSON.stringify(saved)))} sx={{ ...btn, bgcolor: 'white', color: PURPLE, '&:hover': { bgcolor: '#f5f5f5' } }}>Discard changes</Button>
            <Button variant="contained" startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <SaveIcon />} disabled={!dirty || saving} onClick={save} sx={{ ...btn, bgcolor: 'white', color: PURPLE, '&:hover': { bgcolor: '#f5f5f5' } }}>Save</Button>
          </Stack>
        )}
      />
      <Container maxWidth={false} sx={{ py: 3, maxWidth: '1400px', mx: 'auto' }}>
        <Stack spacing={2}>
          {error ? <Alert severity="error" onClose={() => setError('')}>{error}</Alert> : null}
          {notice ? <Alert severity="success" onClose={() => setNotice('')}>{notice}</Alert> : null}
          {loading && !draft ? <Box sx={{ py: 8, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box> : null}
          {draft ? (
            <>
              <Typography variant="body2" color="text.secondary">
                {updatedAt ? `Last saved ${new Date(updatedAt).toLocaleString('en-GB')}.` : 'Using the default routes. Save to make them your own.'}
                {dirty ? ' You have unsaved changes.' : ''}
              </Typography>
              <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '280px minmax(0, 1fr)' }, alignItems: 'start' }}>
                <Paper sx={{ ...cardSx, p: 1 }}>
                  <Typography variant="caption" sx={{ display: 'block', px: 1.25, py: 0.75, color: '#64748b', fontWeight: 700 }}>Type of change</Typography>
                  {ROUTE_KEYS.map((k) => (
                    <Box key={k} component="button" type="button" onClick={() => setRouteKey(k)} aria-pressed={k === routeKey} sx={{ all: 'unset', boxSizing: 'border-box', cursor: 'pointer', width: '100%', display: 'flex', justifyContent: 'space-between', gap: 1, px: 1.5, py: 1.1, borderRadius: 1.5, bgcolor: k === routeKey ? alpha(PURPLE, 0.1) : 'transparent', color: k === routeKey ? '#5b3d99' : INK, fontWeight: k === routeKey ? 700 : 500, '&:hover': { bgcolor: alpha(PURPLE, 0.06) }, '&:focus-visible': { outline: `2px solid ${PURPLE}` } }}>
                      <span>{ROUTE_LABELS[k]}</span>
                      <Box component="span" sx={{ color: '#64748b' }}>{draft.routes[k]?.length || 0}</Box>
                    </Box>
                  ))}
                </Paper>

                <Stack spacing={2}>
                  <Paper sx={cardSx}>
                    <Typography sx={{ fontWeight: 800, color: INK }}>{ROUTE_LABELS[routeKey]}: review stages</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{ROUTE_HINTS[routeKey]} A version moves to the next stage each time it is approved; approval at the last stage puts it in force.</Typography>
                    <Stack spacing={1.25}>
                      {stages.map((s, i) => (
                        <Stack key={i} direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
                          <Box sx={{ width: 28, height: 28, flexShrink: 0, borderRadius: '50%', display: 'grid', placeItems: 'center', bgcolor: alpha(PURPLE, 0.12), color: '#5b3d99', fontWeight: 800, fontSize: '0.85rem' }}>{i + 1}</Box>
                          <TextField size="small" label="Stage" value={s.name} error={!String(s.name || '').trim()} onChange={(e) => setStages(stages.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} sx={{ flex: 1 }} inputProps={{ maxLength: 120 }} />
                          <TextField select size="small" label="Who acts" value={stageType(s, routeKey)} onChange={(e) => setStages(stages.map((x, j) => (j === i ? { ...x, type: e.target.value, role: STAGE_TYPE_ROLES[e.target.value] } : x)))} sx={{ width: { xs: '100%', sm: 260 } }}>
                            {STAGE_TYPES.map((t) => <MenuItem key={t} value={t}>{STAGE_TYPE_LABELS[t]}</MenuItem>)}
                          </TextField>
                          <Stack direction="row">
                            <Tooltip title="Move up"><span><IconButton size="small" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><UpIcon fontSize="small" /></IconButton></span></Tooltip>
                            <Tooltip title="Move down"><span><IconButton size="small" aria-label="Move down" disabled={i === stages.length - 1} onClick={() => move(i, 1)}><DownIcon fontSize="small" /></IconButton></span></Tooltip>
                            <Tooltip title="Remove stage"><span><IconButton size="small" aria-label="Remove stage" disabled={stages.length < 2} onClick={() => setStages(stages.filter((_, j) => j !== i))}><RemoveIcon fontSize="small" /></IconButton></span></Tooltip>
                          </Stack>
                        </Stack>
                      ))}
                    </Stack>
                    <Stack direction="row" spacing={1} sx={{ mt: 2 }} flexWrap="wrap" useFlexGap alignItems="center">
                      <Button size="small" startIcon={<AddIcon />} disabled={stages.length >= MAX_STAGES} onClick={() => setStages([...stages, { name: '', role: STAGE_TYPE_ROLES.BOARD, type: 'BOARD' }])} sx={{ ...btn, color: PURPLE }}>Add stage</Button>
                      <Button size="small" startIcon={<ResetIcon />} disabled={!defaults} onClick={() => setStages(defaults.routes[routeKey].map((x) => ({ ...x })))} sx={{ ...btn, color: '#64748b' }}>Use the default route</Button>
                      {emptyName ? <Typography variant="caption" color="error">Every stage needs a name.</Typography> : null}
                    </Stack>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5 }}>
                      Research office stages are decided by your research office. A reviewer stage passes when every assigned Ethics Reviewer has submitted. The Ethics Board verdict is recorded by the Head of Ethics, or by the research office if you have none.
                    </Typography>
                  </Paper>

                  <Paper sx={cardSx}>
                    <Typography sx={{ fontWeight: 800, color: INK, mb: 0.5 }}>Version policies</Typography>
                    <Policy title="Approved version stays in force during review" text="Researchers keep working under the approved version while an amendment is reviewed. Turn off to show the protocol as on hold until the amendment is decided.">
                      <Switch checked={Boolean(p.keepInForce)} onChange={(e) => setPolicy('keepInForce', e.target.checked)} inputProps={{ 'aria-label': 'Approved version stays in force during review' }} />
                    </Policy>
                    <Policy title="One open change per protocol" text="A researcher waits for an amendment or renewal to be decided before starting another.">
                      <Switch checked={Boolean(p.oneOpenChange)} onChange={(e) => setPolicy('oneOpenChange', e.target.checked)} inputProps={{ 'aria-label': 'One open change per protocol' }} />
                    </Policy>
                    <Policy title="Verify uploaded clearances" text="Clearances and letters from other committees count only after the research office verifies them. Turn off to accept uploads straight away.">
                      <Switch checked={Boolean(p.verifyExternal)} onChange={(e) => setPolicy('verifyExternal', e.target.checked)} inputProps={{ 'aria-label': 'Verify uploaded clearances' }} />
                    </Policy>
                    <Policy title="Renewal reminder window" text="Protocols show “Renewal due” this many days before they expire.">
                      <TextField size="small" type="number" value={p.renewalWindowDays ?? ''} onChange={(e) => setPolicy('renewalWindowDays', Number(e.target.value))} inputProps={{ min: 7, max: 365, 'aria-label': 'Renewal reminder window in days' }} sx={{ width: 110 }} InputProps={{ endAdornment: <Typography variant="caption" color="text.secondary">days</Typography> }} />
                    </Policy>
                    <Policy title="Renewal period" text="How long a first approval runs, and the default new expiry researchers are offered when they renew.">
                      <TextField select size="small" value={p.renewalYears ?? 1} onChange={(e) => setPolicy('renewalYears', Number(e.target.value))} sx={{ width: 110 }} inputProps={{ 'aria-label': 'Renewal period' }}>
                        {[1, 2, 3, 4, 5].map((y) => <MenuItem key={y} value={y}>{y} year{y > 1 ? 's' : ''}</MenuItem>)}
                      </TextField>
                    </Policy>
                    <Policy title="Version numbering" text="v1.0 first submission · +0.1 resubmission or minor amendment · next whole number for a major amendment · renewals add R1, R2 to the version in force.">
                      <Typography variant="caption" sx={{ fontWeight: 700, color: '#64748b' }}>Fixed</Typography>
                    </Policy>
                  </Paper>
                </Stack>
              </Box>
            </>
          ) : null}
        </Stack>
      </Container>
    </Box>
  );
}
