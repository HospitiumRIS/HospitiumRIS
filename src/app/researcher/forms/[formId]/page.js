'use client';

/**
 * Researcher → Forms → one standalone form (#254): fill it in, save to finish later,
 * and send it. This page is the form's own link, shared by the research office.
 * Sent answers are final and keep the form version they were given on.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  Alert, Box, Button, CircularProgress, Container, Dialog, DialogActions, DialogContent, DialogTitle, Paper, Stack, Typography,
} from '@mui/material';
import { DynamicForm as FormIcon, Home as HomeIcon, Save as SaveIcon, Send as SendIcon } from '@mui/icons-material';
import PageHeader from '@/components/common/PageHeader';
import FormRenderer from '@/components/Forms/FormRenderer';
import { FormResponsesList } from '@/components/Forms/ProposalForms';
import { checkFormsInBrowser, replaceSentFiles, takeOutAllFiles } from '@/lib/forms/proposal';
import { day, isoDay } from '@/lib/forms/standalone';

const PURPLE = '#8b6cbc';
const btn = { textTransform: 'none', fontWeight: 700, borderRadius: 2 };

export default function StandaloneFormPage() {
  const { formId } = useParams();
  const [form, setForm] = useState(null);
  const [answers, setAnswers] = useState({});
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/forms/${encodeURIComponent(formId)}`, { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'This form could not be opened.');
      setForm(json.form);
      setAnswers(json.form.answers || {});
      setDirty(false);
    } catch (e) {
      setError(e.message);
    }
  }, [formId]);
  useEffect(() => { load(); }, [load]);

  // Leaving with unsaved answers asks first.
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const send = async (submit) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const sent = takeOutAllFiles({ answers });
      const body = new FormData();
      body.append('answers', JSON.stringify(sent.formAnswers.answers));
      if (submit) body.append('submit', '1');
      sent.files.forEach(({ token, file }) => body.append(`formFile_${token}`, file));
      const res = await fetch(`/api/forms/${encodeURIComponent(formId)}`, { method: 'PUT', body, credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (json.formErrors?.[formId]) setErrors(json.formErrors[formId]);
      if (!res.ok || !json.success) throw new Error(json.error || 'Your answers could not be saved.');
      if (submit) {
        await load();
      } else {
        setAnswers((a) => replaceSentFiles(a, json.answers));
        setDirty(false);
      }
      setNotice(json.message || 'Saved.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  const trySubmit = () => {
    const errs = checkFormsInBrowser([{ formId, definition: form.definition }], { [formId]: answers })[formId] || {};
    setErrors(errs);
    const n = Object.keys(errs).length;
    if (n) {
      setError(`${n === 1 ? 'One answer needs' : `${n} answers need`} attention before you send the form.`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setError('');
    setConfirming(true);
  };

  const state = form?.window?.state;
  const editable = form && !form.locked && state === 'OPEN';
  const crumbs = [{ label: 'Home', icon: <HomeIcon sx={{ fontSize: 16 }} />, path: '/researcher' }, { label: 'Forms', path: '/researcher/forms' }];

  return (
    <Box sx={{ bgcolor: '#f8fafc', minHeight: '100vh', pb: editable ? 12 : 4 }}>
      <PageHeader
        title={form?.name || 'Form'}
        description={form?.description || 'From your research office.'}
        icon={<FormIcon sx={{ fontSize: 32 }} />}
        breadcrumbs={[...crumbs, { label: form?.name || 'Form' }]}
      />
      <Container maxWidth="md" sx={{ py: 4 }}>
        {error ? <Alert severity={form ? 'warning' : 'error'} sx={{ mb: 2 }} onClose={form ? () => setError('') : undefined}>{error}</Alert> : null}
        {notice ? <Alert severity="success" sx={{ mb: 2 }} onClose={() => setNotice('')}>{notice}</Alert> : null}
        {!form && !error ? <Box sx={{ py: 8, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box> : null}

        {form?.locked ? (
          <Stack spacing={2}>
            <Alert severity="success">You sent your answers on {day(form.submittedAt)}. They can no longer be changed.</Alert>
            <FormResponsesList
              responses={[{ formId: form.formId, name: form.name, version: form.version, definition: form.definition, answers: form.answers }]}
              fileHref={(f) => (f?.fileId ? `/api/files/${f.fileId}` : f?.url || null)}
              audience="researcher"
            />
          </Stack>
        ) : null}

        {form && !form.locked && state === 'NOT_OPEN' ? <Alert severity="info">This form opens on {isoDay(form.window.opensAt)}.</Alert> : null}
        {form && !form.locked && state === 'CLOSED' ? <Alert severity="info">This form closed on {isoDay(form.window.closesAt)}.{Object.keys(answers || {}).length ? ' Your saved answers were not sent.' : ''}</Alert> : null}

        {editable ? (
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">
              Fields marked * must be answered before you send the form. Save to finish later.{form.window.closesAt ? ` Open until ${isoDay(form.window.closesAt)}.` : ''}
            </Typography>
            <FormRenderer
              definition={form.definition}
              answers={answers}
              onChange={(next) => { setAnswers(next); setDirty(true); }}
              errors={errors}
              disabled={busy}
            />
          </Stack>
        ) : null}
      </Container>

      {editable ? (
        <Paper square elevation={0} sx={{ position: 'fixed', left: 0, right: 0, bottom: 0, borderTop: '1px solid', borderColor: 'divider', zIndex: 10 }}>
          <Container maxWidth="md" sx={{ py: 1.5, display: 'flex', alignItems: 'center', gap: 1.25 }}>
            <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>{dirty ? 'Unsaved changes' : 'All changes saved'}</Typography>
            <Button variant="outlined" startIcon={<SaveIcon />} disabled={busy || !dirty} onClick={() => send(false)} sx={{ ...btn, color: PURPLE, borderColor: PURPLE }}>Save</Button>
            <Button variant="contained" disableElevation startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <SendIcon />} disabled={busy} onClick={trySubmit} sx={{ ...btn, bgcolor: PURPLE, '&:hover': { bgcolor: '#7a5aad' } }}>Send</Button>
          </Container>
        </Paper>
      ) : null}

      <Dialog open={confirming} onClose={() => (busy ? null : setConfirming(false))} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>Send your answers?</DialogTitle>
        <DialogContent><Typography variant="body2">Once you send them, your answers can&apos;t be changed.</Typography></DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirming(false)} disabled={busy} sx={{ ...btn, color: '#475569' }}>Keep editing</Button>
          <Button variant="contained" disableElevation onClick={() => send(true)} disabled={busy} sx={{ ...btn, bgcolor: PURPLE, '&:hover': { bgcolor: '#7a5aad' } }}>Send</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
