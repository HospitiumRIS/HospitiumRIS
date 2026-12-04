'use client';

import React, { useState } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Paper, Radio, RadioGroup, Stack,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { INK, PURPLE, cardSx, fmtDate } from '@/components/Ethics/EthicsVersionParts';
import { RATING_LABELS, REVIEW_SECTIONS, applicantReviewView } from '@/lib/ethics-review';
import { isExternalKind, versionLabel } from '@/lib/ethics-versions';

const btn = { textTransform: 'none', fontWeight: 700, borderRadius: 2 };
const RATING_COLORS = { SATISFACTORY: '#065f46', MINOR_CONCERNS: '#92400e', MAJOR_CONCERNS: '#991b1b', NOT_APPLICABLE: '#64748b' };
const RATING_BG = { SATISFACTORY: '#d1fae5', MINOR_CONCERNS: '#fef3c7', MAJOR_CONCERNS: '#fee2e2', NOT_APPLICABLE: '#f3f4f6' };
const cell = { verticalAlign: 'top', minWidth: 220 };
const head = { fontWeight: 800, color: INK, bgcolor: '#f8fafc', verticalAlign: 'top' };

/**
 * Submitted reviews of one version side by side (#219): ratings per section, the
 * recommendation, comments to the researcher and confidential comments. For the
 * research office and the Head of Ethics only.
 */
export function EthicsReviewComparison({ assignments = [], versionId }) {
  const reviews = assignments.filter((a) => a.status === 'SUBMITTED' && (!versionId || a.versionId === versionId));
  return (
    <Paper sx={cardSx}>
      <Typography sx={{ fontWeight: 800, color: INK }}>Reviews side by side</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        {reviews.length ? `${reviews.length} submitted review${reviews.length === 1 ? '' : 's'}.` : 'No reviews submitted on this version yet.'}
      </Typography>
      {reviews.length ? (
        <TableContainer sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 2 }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell sx={{ ...head, minWidth: 180 }} />
                {reviews.map((a) => (
                  <TableCell key={a.id} sx={{ ...head, ...cell }}>
                    {a.reviewer?.name || 'Reviewer'}
                    <Typography variant="caption" color="text.secondary" component="div">Submitted {fmtDate(a.submittedAt)}</Typography>
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              <TableRow>
                <TableCell sx={head}>Recommendation</TableCell>
                {reviews.map((a) => <TableCell key={a.id} sx={{ ...cell, fontWeight: 800, color: PURPLE }}>{a.recommendationLabel || '—'}</TableCell>)}
              </TableRow>
              {REVIEW_SECTIONS.map((s) => (
                <TableRow key={s.key}>
                  <TableCell sx={head}>{s.label}</TableCell>
                  {reviews.map((a) => {
                    const r = a.ratings?.[s.key];
                    return (
                      <TableCell key={a.id} sx={cell}>
                        {r ? <Box component="span" sx={{ px: 1, py: 0.25, borderRadius: 1, fontSize: '0.75rem', fontWeight: 700, bgcolor: RATING_BG[r], color: RATING_COLORS[r] }}>{RATING_LABELS[r]}</Box> : '—'}
                        {a.sectionComments?.[s.key] ? <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap', mt: 0.5 }}>{a.sectionComments[s.key]}</Typography> : null}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
              <TableRow>
                <TableCell sx={head}>Comments to the researcher</TableCell>
                {reviews.map((a) => <TableCell key={a.id} sx={cell}><Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{a.commentsToResearcher || '—'}</Typography></TableCell>)}
              </TableRow>
              <TableRow>
                <TableCell sx={head}>Confidential to the board</TableCell>
                {reviews.map((a) => <TableCell key={a.id} sx={cell}><Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{a.confidentialComments || '—'}</Typography></TableCell>)}
              </TableRow>
            </TableBody>
          </Table>
        </TableContainer>
      ) : null}
    </Paper>
  );
}

/** The researcher-facing comments of the submitted reviews, numbered without names. */
export const anonymisedComments = (assignments = [], versionId) => applicantReviewView(assignments.filter((a) => !versionId || a.versionId === versionId))
  .map((r) => `${r.label}:\n${String(r.comments).trim()}`)
  .join('\n\n');

/**
 * Record the Ethics Board's verdict on the version at the BOARD stage (#219): decision,
 * meeting date, minutes reference and the consolidated letter to the researcher.
 */
export function EthicsBoardVerdictForm({ applicationId, version, assignments = [], lastStage = true, onDone }) {
  const external = isExternalKind(version?.kind);
  const [form, setForm] = useState({ decision: '', meetingDate: '', minutesReference: '', conditions: '', letter: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const options = [
    { value: 'APPROVED', label: lastStage ? `Approve and issue ${versionLabel(version)}` : 'Approve: pass to the next stage' },
    ...(external ? [] : [{ value: 'CONDITIONAL_APPROVAL', label: 'Approve with conditions' }]),
    { value: 'REVISION_REQUESTED', label: 'Return to the researcher for revisions' },
    { value: 'REJECTED', label: 'Not approved' },
  ];
  const insertComments = () => {
    const text = anonymisedComments(assignments, version?.id);
    if (text) setForm((f) => ({ ...f, letter: f.letter.trim() ? `${f.letter.trim()}\n\n${text}` : text }));
  };
  const ready = form.decision && form.letter.trim() && (form.decision !== 'CONDITIONAL_APPROVAL' || form.conditions.trim());

  const submit = async () => {
    setBusy(true); setError('');
    try {
      const res = await fetch(`/api/ethics/applications/${applicationId}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision: form.decision,
          versionId: version?.id,
          letter: form.letter,
          meetingDate: form.meetingDate || null,
          minutesReference: form.minutesReference,
          conditions: form.decision === 'CONDITIONAL_APPROVAL' ? form.conditions : null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!json.success) throw new Error(json.error || 'Could not record the verdict');
      await onDone?.(json.message || 'Verdict recorded.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Paper sx={{ ...cardSx, borderLeft: '5px solid #f59e0b' }}>
      <Typography sx={{ fontWeight: 800, color: INK }}>Ethics Board verdict · {versionLabel(version)}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        The letter goes to the researcher with the verdict. Reviewer names and confidential comments are never shared with them.
      </Typography>
      {error ? <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert> : null}
      <Stack spacing={2}>
        <RadioGroup value={form.decision} onChange={set('decision')}>
          {options.map((o) => <FormControlLabel key={o.value} value={o.value} control={<Radio sx={{ '&.Mui-checked': { color: PURPLE } }} />} label={o.label} />)}
        </RadioGroup>
        {form.decision === 'CONDITIONAL_APPROVAL' ? (
          <TextField label="Conditions (required)" multiline minRows={2} value={form.conditions} onChange={set('conditions')} />
        ) : null}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField type="date" label="Board meeting date" value={form.meetingDate} onChange={set('meetingDate')} InputLabelProps={{ shrink: true }} />
          <TextField label="Minutes reference" value={form.minutesReference} onChange={set('minutesReference')} sx={{ flex: 1 }} />
        </Stack>
        <Box>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 0.5 }}>
            <Typography sx={{ fontWeight: 700, color: INK }}>Consolidated letter to the researcher</Typography>
            <Button size="small" onClick={insertComments} sx={{ ...btn, color: PURPLE }}>Insert reviewers' comments (anonymised)</Button>
          </Stack>
          <TextField fullWidth multiline minRows={8} value={form.letter} onChange={set('letter')} placeholder="The Board's decision and what the researcher must do next." />
        </Box>
        <Box>
          <Button variant="contained" disabled={!ready || busy} onClick={() => setConfirm(true)} sx={{ ...btn, bgcolor: PURPLE }}>Record verdict</Button>
        </Box>
      </Stack>

      <Dialog open={confirm} onClose={() => setConfirm(false)}>
        <DialogTitle>Record this verdict?</DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            {options.find((o) => o.value === form.decision)?.label}. The researcher is notified and receives the letter. This cannot be undone.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button sx={btn} onClick={() => setConfirm(false)}>Cancel</Button>
          <Button variant="contained" sx={{ ...btn, bgcolor: PURPLE }} onClick={async () => { setConfirm(false); await submit(); }}>Record verdict</Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}
