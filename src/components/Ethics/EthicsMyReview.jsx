'use client';

import React, { useState } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Divider, FormControlLabel, Paper, Radio, RadioGroup,
  Stack, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import StatusPill from '@/components/common/StatusPill';
import { INK, PURPLE, cardSx, fmtDate } from '@/components/Ethics/EthicsVersionParts';
import { RATINGS, RATING_LABELS, RECOMMENDATIONS, RECOMMENDATION_LABELS, REVIEW_SECTIONS } from '@/lib/ethics-review';

const btn = { textTransform: 'none', fontWeight: 700, borderRadius: 2 };
const STATUS_TONES = { PENDING: 'warning', ACCEPTED: 'progress', SUBMITTED: 'success', DECLINED: 'danger', WITHDRAWN: 'neutral' };
const RATING_COLORS = { SATISFACTORY: '#10b981', MINOR_CONCERNS: '#f59e0b', MAJOR_CONCERNS: '#ef4444', NOT_APPLICABLE: '#64748b' };

/** Read-only view of a submitted review (the reviewer's own). */
export function ReviewReadOnly({ a }) {
  return (
    <Box>
      <Stack spacing={1}>
        {REVIEW_SECTIONS.map((s) => (
          <Box key={s.key}>
            <Typography variant="body2"><strong>{s.label}:</strong> {RATING_LABELS[a.ratings?.[s.key]] || '—'}</Typography>
            {a.sectionComments?.[s.key] ? <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap' }}>{a.sectionComments[s.key]}</Typography> : null}
          </Box>
        ))}
      </Stack>
      <Divider sx={{ my: 1.5 }} />
      <Typography variant="body2"><strong>Recommendation:</strong> {a.recommendationLabel || '—'}</Typography>
      <Typography variant="subtitle2" sx={{ mt: 1.5 }}>Comments to the researcher</Typography>
      <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{a.commentsToResearcher || '—'}</Typography>
      <Typography variant="subtitle2" sx={{ mt: 1.5 }}>Confidential comments to the board</Typography>
      <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{a.confidentialComments || '—'}</Typography>
    </Box>
  );
}

function Respond({ a, busy, act }) {
  const [conflict, setConflict] = useState('');
  const [details, setDetails] = useState('');
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <Stack spacing={2}>
      <Typography variant="body2">
        You have been asked to review this version{a.dueDate ? ` by ${fmtDate(a.dueDate)}` : ''}. Read the protocol below, then declare whether you have a conflict of interest.
      </Typography>
      <RadioGroup value={conflict} onChange={(e) => setConflict(e.target.value)}>
        <FormControlLabel value="no" control={<Radio sx={{ '&.Mui-checked': { color: PURPLE } }} />} label="I have no conflict of interest with this study, its investigators or its sponsor." />
        <FormControlLabel value="yes" control={<Radio sx={{ '&.Mui-checked': { color: PURPLE } }} />} label="I have a conflict of interest." />
      </RadioGroup>
      {conflict === 'yes' ? (
        <TextField label="Describe the conflict (shared with the research office and Head of Ethics, never the researcher)" multiline minRows={2} value={details} onChange={(e) => setDetails(e.target.value)} />
      ) : null}
      {declining && conflict !== 'yes' ? (
        <TextField label="Why are you declining?" multiline minRows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      ) : null}
      <Stack direction="row" spacing={1}>
        <Button variant="contained" disabled={busy || conflict !== 'no'} onClick={() => act({ action: 'accept', conflictOfInterest: false })} sx={{ ...btn, bgcolor: PURPLE }}>Accept review</Button>
        {conflict === 'yes' ? (
          <Button variant="outlined" color="error" disabled={busy} onClick={() => act({ action: 'decline', conflictOfInterest: true, conflictDetails: details, reason: 'Conflict of interest' })} sx={btn}>Decline: conflict of interest</Button>
        ) : declining ? (
          <Button variant="outlined" color="error" disabled={busy || !reason.trim()} onClick={() => act({ action: 'decline', conflictOfInterest: false, reason })} sx={btn}>Decline review</Button>
        ) : (
          <Button color="error" disabled={busy} onClick={() => setDeclining(true)} sx={btn}>Decline for another reason</Button>
        )}
      </Stack>
    </Stack>
  );
}

function ReviewForm({ a, busy, act }) {
  const [form, setForm] = useState({
    ratings: a.ratings || {},
    sectionComments: a.sectionComments || {},
    recommendation: a.recommendation || '',
    commentsToResearcher: a.commentsToResearcher || '',
    confidentialComments: a.confidentialComments || '',
  });
  const [confirm, setConfirm] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setIn = (k, key, v) => setForm((f) => ({ ...f, [k]: { ...f[k], [key]: v } }));
  const body = { ...form, recommendation: form.recommendation || null };
  const rated = REVIEW_SECTIONS.filter((s) => form.ratings[s.key]).length;

  return (
    <Stack spacing={2.5}>
      <Typography variant="body2" color="text.secondary">
        Rate each section, then give your recommendation. Comments to the researcher are shared with them without your name; confidential comments go to the Ethics Board only.
        {a.draftSavedAt ? ` Draft last saved ${fmtDate(a.draftSavedAt)}.` : ''}
      </Typography>
      {REVIEW_SECTIONS.map((s) => (
        <Box key={s.key} sx={{ p: 1.5, borderRadius: 2, border: '1px solid', borderColor: 'divider' }}>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} justifyContent="space-between" alignItems={{ md: 'center' }} sx={{ mb: 1 }}>
            <Typography sx={{ fontWeight: 700, color: INK }}>{s.label}</Typography>
            <ToggleButtonGroup size="small" exclusive value={form.ratings[s.key] || null} onChange={(_, v) => v && setIn('ratings', s.key, v)}>
              {RATINGS.map((r) => (
                <ToggleButton key={r} value={r} sx={{ textTransform: 'none', fontWeight: 600, px: 1.25, '&.Mui-selected': { bgcolor: `${RATING_COLORS[r]}22`, color: RATING_COLORS[r], borderColor: RATING_COLORS[r] } }}>
                  {RATING_LABELS[r]}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Stack>
          <TextField fullWidth size="small" multiline minRows={1} placeholder="Comments on this section (optional)" value={form.sectionComments[s.key] || ''} onChange={(e) => setIn('sectionComments', s.key, e.target.value)} />
        </Box>
      ))}

      <Box>
        <Typography sx={{ fontWeight: 700, color: INK, mb: 0.5 }}>Recommendation</Typography>
        <RadioGroup row value={form.recommendation} onChange={(e) => set('recommendation', e.target.value)}>
          {RECOMMENDATIONS.map((r) => <FormControlLabel key={r} value={r} control={<Radio sx={{ '&.Mui-checked': { color: PURPLE } }} />} label={RECOMMENDATION_LABELS[r]} />)}
        </RadioGroup>
      </Box>
      <TextField
        label={`Comments to the researcher${form.recommendation && form.recommendation !== 'APPROVE' ? ' (required)' : ''}`}
        helperText="What should change, and why. Shared with the researcher as 'Reviewer 1', 'Reviewer 2'…"
        multiline minRows={4} value={form.commentsToResearcher} onChange={(e) => set('commentsToResearcher', e.target.value)}
      />
      <TextField label="Confidential comments to the Ethics Board" helperText="Never shown to the researcher." multiline minRows={3} value={form.confidentialComments} onChange={(e) => set('confidentialComments', e.target.value)} />

      {declining ? (
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <TextField size="small" label="Why are you declining?" value={reason} onChange={(e) => setReason(e.target.value)} sx={{ flex: 1 }} />
          <Button color="error" variant="outlined" disabled={busy || !reason.trim()} onClick={() => act({ action: 'decline', conflictOfInterest: false, reason })} sx={btn}>Decline review</Button>
        </Stack>
      ) : null}

      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
        <Button variant="outlined" disabled={busy} onClick={() => act({ action: 'save', ...body })} sx={{ ...btn, color: PURPLE, borderColor: PURPLE }}>Save draft</Button>
        <Button variant="contained" disabled={busy} onClick={() => setConfirm(true)} sx={{ ...btn, bgcolor: PURPLE }}>Submit review</Button>
        <Typography variant="caption" color="text.secondary">{rated} of {REVIEW_SECTIONS.length} sections rated</Typography>
        <Box sx={{ flex: 1 }} />
        {!declining ? <Button color="error" size="small" disabled={busy} onClick={() => setDeclining(true)} sx={btn}>Decline instead</Button> : null}
      </Stack>

      <Dialog open={confirm} onClose={() => setConfirm(false)}>
        <DialogTitle>Submit your review?</DialogTitle>
        <DialogContent>
          <Typography variant="body2">You cannot change it after submitting. The Head of Ethics and the research office will see it; the researcher sees only your comments to them, without your name.</Typography>
        </DialogContent>
        <DialogActions>
          <Button sx={btn} onClick={() => setConfirm(false)}>Keep editing</Button>
          <Button variant="contained" sx={{ ...btn, bgcolor: PURPLE }} onClick={async () => { setConfirm(false); await act({ action: 'submit', ...body }); }}>Submit</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

/**
 * The signed-in reviewer's own assignment on a protocol (#219): respond (accept with a
 * conflict-of-interest declaration, or decline), then the structured review with
 * save-as-draft and submit. onChanged() reloads the page data.
 */
export default function EthicsMyReview({ applicationId, assignment: a, versionOpen = true, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const act = async (body) => {
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await fetch(`/api/ethics/applications/${applicationId}/assignments/${a.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!json.success) throw new Error(json.error || 'Something went wrong');
      setNotice(json.message || 'Saved.');
      await onChanged?.();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const open = versionOpen && ['PENDING', 'ACCEPTED'].includes(a.status);
  return (
    <Paper sx={{ ...cardSx, borderLeft: `5px solid ${PURPLE}` }}>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.5 }} flexWrap="wrap" useFlexGap>
        <Typography sx={{ fontWeight: 800, color: INK }}>Your review</Typography>
        <StatusPill label={!open && ['PENDING', 'ACCEPTED'].includes(a.status) ? 'Closed' : a.statusLabel} tone={!open && ['PENDING', 'ACCEPTED'].includes(a.status) ? 'neutral' : STATUS_TONES[a.status]} />
        {a.overdue ? <StatusPill label="Overdue" tone="danger" /> : null}
        {a.dueDate && open ? <Typography variant="body2" color="text.secondary">Due {fmtDate(a.dueDate)}</Typography> : null}
      </Stack>
      {error ? <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert> : null}
      {notice ? <Alert severity="success" sx={{ mb: 2 }} onClose={() => setNotice('')}>{notice}</Alert> : null}

      {open && a.status === 'PENDING' ? <Respond a={a} busy={busy} act={act} /> : null}
      {open && a.status === 'ACCEPTED' ? <ReviewForm key={a.id} a={a} busy={busy} act={act} /> : null}
      {a.status === 'SUBMITTED' ? (
        <>
          <Alert severity="success" sx={{ mb: 2 }}>Submitted {fmtDate(a.submittedAt)}. Thank you.</Alert>
          <ReviewReadOnly a={a} />
        </>
      ) : null}
      {a.status === 'DECLINED' ? <Alert severity="info">You declined this review{a.declineReason ? `: ${a.declineReason}` : ''}.</Alert> : null}
      {a.status === 'WITHDRAWN' ? <Alert severity="info">This review was withdrawn{a.withdrawReason ? `: ${a.withdrawReason}` : ''}. Nothing more is needed from you.</Alert> : null}
      {!open && ['PENDING', 'ACCEPTED'].includes(a.status) ? <Alert severity="info">This version is no longer in review, so your review is no longer needed.</Alert> : null}
    </Paper>
  );
}
