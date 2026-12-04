'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, Chip, Collapse, Dialog, DialogActions, DialogContent, DialogTitle,
  Divider, MenuItem, Paper, Stack, TextField, Typography,
} from '@mui/material';
import StatusPill from '@/components/common/StatusPill';
import { INK, PURPLE, cardSx, fmtDate } from '@/components/Ethics/EthicsVersionParts';
import { RATING_LABELS, REVIEW_SECTIONS } from '@/lib/ethics-review';

const STATUS_TONES = { PENDING: 'warning', ACCEPTED: 'progress', SUBMITTED: 'success', DECLINED: 'danger', WITHDRAWN: 'neutral' };
const btn = { textTransform: 'none', fontWeight: 700, borderRadius: 2 };
const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
const inDays = (n) => isoDay(Date.now() + n * 86400000);

function AssignmentRow({ a, candidates, onAction, busy }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState(null); // 'reassign' | 'extend'
  const [reviewerId, setReviewerId] = useState('');
  const [dueDate, setDueDate] = useState(a.dueDate ? isoDay(a.dueDate) : inDays(14));
  const openStatus = a.status === 'PENDING' || a.status === 'ACCEPTED';
  return (
    <Box sx={{ py: 1.5 }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }} justifyContent="space-between">
        <Box>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography sx={{ fontWeight: 700, color: INK }}>{a.reviewer?.name || 'Reviewer'}</Typography>
            <StatusPill label={a.statusLabel} tone={STATUS_TONES[a.status] || 'neutral'} />
            {a.overdue ? <StatusPill label="Overdue" tone="danger" /> : null}
            {a.recommendationLabel && a.status === 'SUBMITTED' ? <Chip size="small" label={`Recommends: ${a.recommendationLabel}`} /> : null}
          </Stack>
          <Typography variant="body2" color="text.secondary">
            {[a.dueDate && openStatus ? `Due ${fmtDate(a.dueDate)}` : null, a.submittedAt ? `Submitted ${fmtDate(a.submittedAt)}` : null,
              a.declineReason ? `Declined: ${a.declineReason}` : null, a.withdrawReason ? a.withdrawReason : null].filter(Boolean).join(' · ')}
          </Typography>
        </Box>
        <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
          {a.status === 'SUBMITTED' ? <Button size="small" sx={btn} onClick={() => setOpen(!open)}>{open ? 'Hide review' : 'Read review'}</Button> : null}
          {openStatus || a.status === 'DECLINED' ? <Button size="small" sx={btn} disabled={busy} onClick={() => setMode(mode === 'reassign' ? null : 'reassign')}>Reassign</Button> : null}
          {openStatus ? <Button size="small" sx={btn} disabled={busy} onClick={() => setMode(mode === 'extend' ? null : 'extend')}>Change due date</Button> : null}
          {openStatus ? <Button size="small" color="error" sx={btn} disabled={busy} onClick={() => onAction(a, { action: 'withdraw' })}>Withdraw</Button> : null}
        </Stack>
      </Stack>

      {mode === 'reassign' ? (
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mt: 1 }}>
          <TextField select size="small" label="New reviewer" value={reviewerId} onChange={(e) => setReviewerId(e.target.value)} sx={{ minWidth: 240 }}>
            {candidates.filter((c) => c.id !== a.reviewer?.id).map((c) => <MenuItem key={c.id} value={c.id}>{c.name} ({c.openReviews} open)</MenuItem>)}
          </TextField>
          <TextField size="small" type="date" label="Due" value={dueDate} onChange={(e) => setDueDate(e.target.value)} InputLabelProps={{ shrink: true }} />
          <Button variant="contained" sx={{ ...btn, bgcolor: PURPLE }} disabled={!reviewerId || busy} onClick={() => onAction(a, { action: 'reassign', reviewerId, dueDate }).then((ok) => ok && setMode(null))}>Reassign</Button>
        </Stack>
      ) : null}
      {mode === 'extend' ? (
        <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
          <TextField size="small" type="date" label="New due date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} InputLabelProps={{ shrink: true }} />
          <Button variant="contained" sx={{ ...btn, bgcolor: PURPLE }} disabled={busy} onClick={() => onAction(a, { action: 'extend', dueDate }).then((ok) => ok && setMode(null))}>Save</Button>
        </Stack>
      ) : null}

      <Collapse in={open} unmountOnExit>
        <Box sx={{ mt: 1.5, p: 2, borderRadius: 2, bgcolor: '#f8fafc' }}>
          <Stack spacing={0.75}>
            {REVIEW_SECTIONS.map((s) => (
              <Box key={s.key}>
                <Typography variant="body2"><strong>{s.label}:</strong> {RATING_LABELS[a.ratings?.[s.key]] || '—'}</Typography>
                {a.sectionComments?.[s.key] ? <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap' }}>{a.sectionComments[s.key]}</Typography> : null}
              </Box>
            ))}
          </Stack>
          <Divider sx={{ my: 1.5 }} />
          <Typography variant="subtitle2">Comments to the researcher</Typography>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', mb: 1 }}>{a.commentsToResearcher || '—'}</Typography>
          <Typography variant="subtitle2">Confidential comments to the board</Typography>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{a.confidentialComments || '—'}</Typography>
        </Box>
      </Collapse>
    </Box>
  );
}

/**
 * Reviewer assignments of the version in review (#218): who is reviewing, where each
 * review stands, and (for the research office and Head of Ethics) assigning, reassigning
 * and withdrawing reviewers. Calls onLoaded({ stage, progress, permissions }) after each load.
 */
export default function EthicsReviewerAssignments({ applicationId, onLoaded }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState([]);
  const [dueDate, setDueDate] = useState(inDays(14));
  const [confirm, setConfirm] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/ethics/applications/${applicationId}/assignments`);
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Could not load reviewers');
      setData(json);
      onLoaded?.(json);
    } catch (e) {
      setError(e.message);
    }
  }, [applicationId, onLoaded]);

  useEffect(() => { load(); }, [load]);

  const call = async (url, method, body) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Something went wrong');
      setNotice(json.message || 'Saved.');
      await load();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const assign = async () => {
    const ok = await call(`/api/ethics/applications/${applicationId}/assignments`, 'POST', { reviewerIds: picked.map((p) => p.id), dueDate, versionId: data?.stage?.versionId });
    if (ok) setPicked([]);
  };
  const onAction = (a, body) => {
    if (body.action === 'withdraw') { setConfirm(a); return Promise.resolve(false); }
    return call(`/api/ethics/applications/${applicationId}/assignments/${a.id}`, 'PATCH', body);
  };

  if (!data || data.view !== 'staff' || !data.stage) return error ? <Alert severity="error" sx={{ mb: 3 }}>{error}</Alert> : null;
  const { stage, progress, permissions, candidates = [] } = data;
  const current = data.assignments.filter((a) => a.versionId === stage.versionId);
  if (!stage.reviewStagePending && !current.length) return null;
  const taken = new Set(current.filter((a) => ['PENDING', 'ACCEPTED', 'SUBMITTED'].includes(a.status)).map((a) => a.reviewer?.id));

  return (
    <Paper sx={{ ...cardSx, mb: 3 }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" spacing={1} sx={{ mb: 1 }}>
        <Box>
          <Typography sx={{ fontWeight: 800, color: INK }}>Assigned reviewers · {stage.versionLabel}</Typography>
          <Typography variant="body2" color="text.secondary">
            {progress.active
              ? `${progress.submitted} of ${progress.active} review${progress.active === 1 ? '' : 's'} submitted.`
              : 'No reviewers assigned yet.'}
            {' '}The reviewer stage passes when every assigned reviewer has submitted. Researchers never see reviewer names or confidential comments.
          </Typography>
        </Box>
        {stage.type === 'REVIEW' ? <StatusPill label={progress.complete ? 'Reviews complete' : 'At reviewer stage'} tone={progress.complete ? 'success' : 'progress'} /> : null}
      </Stack>

      {error ? <Alert severity="error" sx={{ my: 1 }} onClose={() => setError('')}>{error}</Alert> : null}
      {notice ? <Alert severity="success" sx={{ my: 1 }} onClose={() => setNotice('')}>{notice}</Alert> : null}

      {current.length ? (
        <Box>
          {current.map((a, i) => (
            <React.Fragment key={a.id}>
              {i ? <Divider /> : null}
              <AssignmentRow a={a} candidates={candidates.filter((c) => !taken.has(c.id))} onAction={onAction} busy={busy} />
            </React.Fragment>
          ))}
        </Box>
      ) : null}

      {permissions?.canAssign ? (
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} sx={{ mt: 2 }} alignItems={{ md: 'center' }}>
          <Autocomplete
            multiple
            size="small"
            options={candidates.filter((c) => !taken.has(c.id))}
            getOptionLabel={(o) => `${o.name}${o.accountType === 'ETHICS_CHAIR' ? ' (Head of Ethics)' : ''} · ${o.openReviews} open`}
            isOptionEqualToValue={(o, v) => o.id === v.id}
            value={picked}
            onChange={(_, v) => setPicked(v)}
            noOptionsText="No Ethics Reviewers available. Institution admins create them in Users."
            renderInput={(params) => <TextField {...params} label="Assign reviewers" />}
            sx={{ flex: 1, minWidth: 260 }}
          />
          <TextField size="small" type="date" label="Due" value={dueDate} onChange={(e) => setDueDate(e.target.value)} InputLabelProps={{ shrink: true }} />
          <Button variant="contained" disabled={!picked.length || busy} onClick={assign} sx={{ ...btn, bgcolor: PURPLE }}>Assign</Button>
        </Stack>
      ) : null}

      <Dialog open={Boolean(confirm)} onClose={() => setConfirm(null)}>
        <DialogTitle>Withdraw {confirm?.reviewer?.name}?</DialogTitle>
        <DialogContent>
          <Typography variant="body2">Their review will no longer be needed. If every other assigned review is in, the reviewer stage passes.</Typography>
        </DialogContent>
        <DialogActions>
          <Button sx={btn} onClick={() => setConfirm(null)}>Cancel</Button>
          <Button color="error" sx={btn} onClick={async () => { const a = confirm; setConfirm(null); await call(`/api/ethics/applications/${applicationId}/assignments/${a.id}`, 'PATCH', { action: 'withdraw' }); }}>Withdraw</Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}
