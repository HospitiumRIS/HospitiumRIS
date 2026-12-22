'use client';

/**
 * Administration → Proposal form: how researchers submit (#229), whether ethics blocks
 * approval (#232), and the institution's forms on proposals (#254). The questions that
 * used to be added here (#228) are a form now ("Proposal questions"), built and
 * published in Administration → Forms.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Alert, Box, Button, Chip, CircularProgress, Container, FormControlLabel, Paper, Stack, Switch, Typography, alpha,
} from '@mui/material';
import {
  DynamicForm as FormIcon,
  Home as HomeIcon,
  QuestionAnswer as QuestionsIcon,
  RestartAlt as ResetIcon,
  Save as SaveIcon,
} from '@mui/icons-material';
import PageHeader from '@/components/common/PageHeader';

const PURPLE = '#8b6cbc';
const INK = '#1e293b';
const btn = { textTransform: 'none', fontWeight: 700 };
const whiteBtn = { ...btn, bgcolor: 'white', color: PURPLE, '&:hover': { bgcolor: '#f5f5f5' } };
const cardSx = { p: { xs: 2, md: 2.5 }, borderRadius: 2.5, border: '1px solid', borderColor: 'divider', boxShadow: 'none' };
export default function ProposalFormSettingsPage() {
  const [loaded, setLoaded] = useState(false);
  const [forms, setForms] = useState({ questionsFormId: null, forms: [] });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  // Ways researchers may submit (#229)
  const [savedRoutes, setSavedRoutes] = useState(null);
  const [routes, setRoutes] = useState(null);
  // Ethics gate (#232): WARN or BLOCK approval without ethics clearance.
  const [savedGate, setSavedGate] = useState('WARN');
  const [ethicsGate, setEthicsGate] = useState('WARN');

  const load = useCallback(async () => {
    try {
      setError('');
      const res = await fetch('/api/institution/proposal-form', { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Could not load the proposal settings');
      setForms({ questionsFormId: json.questionsFormId || null, forms: json.forms || [] });
      setLoaded(true);
      setSavedRoutes(json.routes);
      setRoutes(json.routes);
      setSavedGate(json.ethicsGate || 'WARN');
      setEthicsGate(json.ethicsGate || 'WARN');
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const dirty = useMemo(() => Boolean(loaded && (JSON.stringify(routes) !== JSON.stringify(savedRoutes) || ethicsGate !== savedGate)), [loaded, routes, savedRoutes, ethicsGate, savedGate]);
  const noRoute = routes && !routes.form && !routes.upload;

  const save = async () => {
    setSaving(true); setError(''); setNotice('');
    try {
      const res = await fetch('/api/institution/proposal-form', {
        method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ routes, ethicsGate }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Could not save');
      setSavedRoutes(json.routes);
      setRoutes(json.routes);
      setSavedGate(json.ethicsGate || 'WARN');
      setEthicsGate(json.ethicsGate || 'WARN');
      setNotice(json.message || 'Saved.');
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Box sx={{ bgcolor: '#f8fafc', minHeight: '100vh' }}>
      <PageHeader
        title="Proposal form"
        description="Choose how researchers submit project proposals. Your own questions are forms: build them in Forms."
        icon={<QuestionsIcon sx={{ fontSize: 32 }} />}
        breadcrumbs={[
          { label: 'Home', icon: <HomeIcon sx={{ fontSize: 16 }} />, path: '/institution' },
          { label: 'Administration' },
        ]}
        actionButton={(
          <Stack direction="row" spacing={1}>
            <Button variant="contained" startIcon={<ResetIcon />} disabled={!dirty || saving} onClick={() => { setRoutes(savedRoutes); setEthicsGate(savedGate); }} sx={whiteBtn}>Discard changes</Button>
            <Button variant="contained" startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <SaveIcon />} disabled={!dirty || saving || noRoute} onClick={save} sx={whiteBtn}>Save</Button>
          </Stack>
        )}
      />

      <Container maxWidth={false} sx={{ py: 4, maxWidth: '1400px', mx: 'auto' }}>
        {error ? <Alert severity="error" sx={{ mb: 2 }} action={<Button size="small" onClick={load}>Retry</Button>}>{error}</Alert> : null}
        {notice ? <Alert severity="success" sx={{ mb: 2 }} onClose={() => setNotice('')}>{notice}</Alert> : null}
        {!loaded && !error ? <Box sx={{ py: 10, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box> : null}

        {loaded ? (
          <Box sx={{ maxWidth: 880 }}>
            <Stack spacing={2}>
              {routes ? (
                <Paper sx={cardSx}>
                  <Typography sx={{ fontWeight: 800, color: INK }}>How researchers can submit</Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Both go to the same review. Drafts already started keep the way they were started.</Typography>
                  {[
                    { key: 'form', title: 'Fill in the form', text: 'The full 7-step proposal form in Hospitium.' },
                    { key: 'upload', title: 'Upload a proposal file', text: 'A PDF or Word document plus a short form: title, summary, department, dates, team, funding and ethics.' },
                  ].map((r) => (
                    <FormControlLabel
                      key={r.key}
                      sx={{ display: 'flex', alignItems: 'flex-start', ml: 0, py: 0.75 }}
                      control={<Switch checked={Boolean(routes[r.key])} onChange={(e) => setRoutes((x) => ({ ...x, [r.key]: e.target.checked }))} sx={{ mt: -0.5, '& .Mui-checked': { color: `${PURPLE} !important` }, '& .Mui-checked + .MuiSwitch-track': { bgcolor: `${PURPLE} !important` } }} />}
                      label={<Box><Typography sx={{ fontWeight: 700, color: INK }}>{r.title}</Typography><Typography variant="body2" color="text.secondary">{r.text}</Typography></Box>}
                    />
                  ))}
                  {noRoute ? <Alert severity="error" sx={{ mt: 1 }}>Keep at least one way to submit.</Alert> : null}
                </Paper>
              ) : null}

              <Paper sx={cardSx}>
                <Typography sx={{ fontWeight: 800, color: INK }}>Ethics clearance and approval</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                  Proposals and projects always show a warning when ethics approval is missing, pending, has open conditions, has expired or expires within 60 days.
                </Typography>
                <FormControlLabel
                  sx={{ display: 'flex', alignItems: 'flex-start', ml: 0, py: 0.75 }}
                  control={<Switch checked={ethicsGate === 'BLOCK'} onChange={(e) => setEthicsGate(e.target.checked ? 'BLOCK' : 'WARN')} sx={{ mt: -0.5, '& .Mui-checked': { color: `${PURPLE} !important` }, '& .Mui-checked + .MuiSwitch-track': { bgcolor: `${PURPLE} !important` } }} />}
                  label={<Box><Typography sx={{ fontWeight: 700, color: INK }}>Require ethics clearance before approval</Typography><Typography variant="body2" color="text.secondary">When on, the research office cannot approve a proposal until an approved ethics application is linked or the study is marked as not requiring ethics review. When off, it only warns.</Typography></Box>}
                />
              </Paper>

              <Paper sx={cardSx}>
                <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 0.5 }}>
                  <Box sx={{ width: 32, height: 32, borderRadius: 1.5, bgcolor: alpha(PURPLE, 0.1), color: PURPLE, display: 'grid', placeItems: 'center' }}><FormIcon sx={{ fontSize: 18 }} /></Box>
                  <Typography sx={{ fontWeight: 800, color: INK }}>Your questions on proposals</Typography>
                </Stack>
                <Typography variant="body2" color="text.secondary">
                  Questions are asked with forms. Build a form in Forms, choose where it is used (the full form, the upload form, or both; for some funding sources or departments), and publish it.
                  {forms.questionsFormId ? ' The questions you added here before are now the form "Proposal questions", with every answer researchers gave.' : ''}
                </Typography>
                {forms.forms.length ? (
                  <Stack spacing={0.75} sx={{ mt: 1.5 }}>
                    {forms.forms.map((f) => (
                      <Stack key={f.id} direction="row" spacing={1} alignItems="center">
                        <Button component={Link} href={`/institution/administration/forms/${f.id}`} sx={{ ...btn, color: PURPLE, px: 0.5, minWidth: 0 }}>{f.name}</Button>
                        <Chip size="small" label={f.status === 'PUBLISHED' ? 'Published' : 'Draft'} sx={{ height: 20, fontSize: '0.7rem', fontWeight: 700, bgcolor: f.status === 'PUBLISHED' ? '#dcfce7' : '#f1f5f9', color: f.status === 'PUBLISHED' ? '#166534' : '#475569' }} />
                      </Stack>
                    ))}
                  </Stack>
                ) : null}
                <Button component={Link} href="/institution/administration/forms" variant="outlined" startIcon={<FormIcon />} sx={{ ...btn, mt: 1.5, color: PURPLE, borderColor: alpha(PURPLE, 0.5) }}>
                  {forms.forms.length ? 'Open Forms' : 'Build a form'}
                </Button>
              </Paper>
            </Stack>
          </Box>
        ) : null}
      </Container>
    </Box>
  );
}
