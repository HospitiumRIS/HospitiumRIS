'use client';

import React, { useMemo, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem, Paper,
  Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { Add as AddIcon, Close as CloseIcon, History as HistoryIcon, Timeline as PlanIcon } from '@mui/icons-material';
import { BUDGET_CATEGORIES } from '@/lib/project-budget';
import { REQUEST_STATUS_LABELS } from '@/lib/project-plan';
import { PURPLE, btn, fmtDate, money } from './BudgetParts';

const STATE = {
  ON_PLAN: { label: 'On plan', sx: { bgcolor: '#dcfce7', color: '#166534' } },
  MOVED: { label: 'Moved', sx: { bgcolor: '#fef3c7', color: '#92400e' } },
  ADDED: { label: 'Added', sx: { bgcolor: '#e0f2fe', color: '#075985' } },
  REMOVED: { label: 'Removed', sx: { bgcolor: '#f1f5f9', color: '#475569' } },
};
const REQ_SX = { PENDING: { bgcolor: '#fef3c7', color: '#92400e' }, APPROVED: { bgcolor: '#dcfce7', color: '#166534' }, REJECTED: { bgcolor: '#fee2e2', color: '#b91c1c' }, WITHDRAWN: { bgcolor: '#f1f5f9', color: '#475569' } };
const shift = (d) => (d > 0 ? `${d} day${d === 1 ? '' : 's'} later` : d < 0 ? `${-d} day${d === -1 ? '' : 's'} earlier` : 'same date');

function Head({ icon, title, action }) {
  return (
    <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ px: 2, py: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
      <Stack direction="row" spacing={1} alignItems="center">{icon}<Typography sx={{ fontWeight: 700 }}>{title}</Typography></Stack>
      {action}
    </Stack>
  );
}

/** Original plan against now (#230): budget, end date and milestones. */
export function PlanComparison({ comparison: c, currency }) {
  const m = (v) => money(v, currency);
  return (
    <Paper variant="outlined" sx={{ borderRadius: 2 }}>
      <Head icon={<PlanIcon sx={{ color: PURPLE }} />} title="Original plan and now" />
      {!c ? (
        <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
          The original plan (budget, dates and milestones) is recorded when the grant is awarded, or before the first change to the budget or milestones.
        </Typography>
      ) : (
        <Box sx={{ p: 2 }}>
          <Typography variant="caption" color="text.secondary">
            Recorded {fmtDate(c.takenAt)} {c.source === 'AWARD' ? 'at award' : 'before the first change'}{c.takenBy ? ` by ${c.takenBy}` : ''}
          </Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mt: 1.5, mb: 2 }}>
            <Box sx={{ flex: 1 }}>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>BUDGET</Typography>
              <Typography variant="body2">Planned {m(c.budget.planned)} · now {m(c.budget.current)}</Typography>
              {c.budget.change ? <Typography variant="body2" sx={{ fontWeight: 700, color: c.budget.change > 0 ? '#92400e' : '#075985' }}>{c.budget.change > 0 ? '+' : ''}{m(c.budget.change)}</Typography> : <Typography variant="body2" color="text.secondary">No change</Typography>}
            </Box>
            <Box sx={{ flex: 1 }}>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>END DATE</Typography>
              <Typography variant="body2">Planned {fmtDate(c.dates.plannedEnd)} · now {fmtDate(c.dates.currentEnd)}</Typography>
              <Typography variant="body2" sx={{ fontWeight: c.dates.endShiftDays ? 700 : 400, color: c.dates.endShiftDays > 0 ? '#92400e' : 'text.secondary' }}>{shift(c.dates.endShiftDays)}</Typography>
            </Box>
            <Box sx={{ flex: 1 }}>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>MILESTONES</Typography>
              <Typography variant="body2">{c.counts.onPlan} on plan · {c.counts.moved} moved · {c.counts.added} added · {c.counts.removed} removed</Typography>
            </Box>
          </Stack>
          {c.milestones.length ? (
            <Table size="small">
              <TableHead><TableRow><TableCell>Milestone</TableCell><TableCell>Planned</TableCell><TableCell>Now</TableCell><TableCell /></TableRow></TableHead>
              <TableBody>
                {c.milestones.map((x, i) => (
                  <TableRow key={`${x.title}-${i}`}>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{x.title}</Typography>
                      {x.plannedTitle ? <Typography variant="caption" color="text.secondary">Was: {x.plannedTitle}</Typography> : null}
                    </TableCell>
                    <TableCell>{fmtDate(x.plannedDue)}</TableCell>
                    <TableCell>{fmtDate(x.currentDue)}{x.state === 'MOVED' && x.days ? <Typography variant="caption" color="text.secondary" component="div">{shift(x.days)}</Typography> : null}</TableCell>
                    <TableCell align="right"><Chip size="small" label={STATE[x.state].label} sx={{ fontWeight: 700, height: 22, ...STATE[x.state].sx }} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : <Typography variant="body2" color="text.secondary">No milestones in the plan.</Typography>}
        </Box>
      )}
    </Paper>
  );
}

/** Propose budget line changes (researcher on the project). */
export function BudgetChangeDialog({ open, projectId, lines = [], currency, onClose, onSaved }) {
  const [edits, setEdits] = useState({}); // lineId -> { amount, category, remove }
  const [added, setAdded] = useState([]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const m = (v) => money(v, currency);

  const changes = useMemo(() => {
    const out = [];
    for (const l of lines) {
      const e = edits[l.id];
      if (!e) continue;
      if (e.remove) out.push({ op: 'REMOVE', lineId: l.id });
      else if (Number(e.amount) !== Number(l.amount) || (e.category && e.category !== l.category)) out.push({ op: 'UPDATE', lineId: l.id, category: e.category || l.category, description: l.description, amount: Number(e.amount) });
    }
    for (const a of added) if (a.category || a.amount) out.push({ op: 'ADD', category: a.category, description: a.description || null, amount: Number(a.amount) });
    return out;
  }, [edits, added, lines]);
  const newTotal = useMemo(() => lines.reduce((s, l) => {
    const e = edits[l.id];
    if (e?.remove) return s;
    return s + Number(e ? e.amount : l.amount || 0);
  }, 0) + added.reduce((s, a) => s + (Number(a.amount) || 0), 0), [lines, edits, added]);
  const current = lines.reduce((s, l) => s + Number(l.amount || 0), 0);

  const reset = () => { setEdits({}); setAdded([]); setReason(''); setError(''); };
  const submit = async () => {
    setBusy(true); setError('');
    try {
      const res = await fetch(`/api/projects/${projectId}/budget/requests`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason, changes }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not send the budget change');
      reset();
      onSaved?.('Budget change sent to the research office.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ fontWeight: 800 }}>Propose a budget change</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>Change amounts, remove lines or add new ones. The research office approves or rejects the change; nothing changes until then.</Typography>
        {error ? <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert> : null}
        <Stack spacing={1.25}>
          {lines.map((l) => {
            const e = edits[l.id] || {};
            const set = (patch) => setEdits((x) => ({ ...x, [l.id]: { amount: l.amount, category: l.category, ...x[l.id], ...patch } }));
            return (
              <Stack key={l.id} direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }} sx={{ opacity: e.remove ? 0.5 : 1 }}>
                <TextField select size="small" label="Category" value={e.category || l.category} disabled={e.remove} onChange={(ev) => set({ category: ev.target.value })} sx={{ flex: 2 }}>
                  {[...new Set([l.category, ...BUDGET_CATEGORIES])].map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
                </TextField>
                <TextField size="small" type="number" label={`Amount (was ${m(l.amount)})`} value={e.amount ?? l.amount} disabled={e.remove} onChange={(ev) => set({ amount: ev.target.value })} sx={{ flex: 1 }} />
                <FormControlLabel control={<Checkbox size="small" checked={Boolean(e.remove)} onChange={(ev) => set({ remove: ev.target.checked })} />} label="Remove" />
              </Stack>
            );
          })}
          {added.map((a, i) => (
            <Stack key={`new-${i}`} direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
              <TextField select size="small" label="New line" value={a.category} onChange={(ev) => setAdded((x) => x.map((y, j) => (j === i ? { ...y, category: ev.target.value } : y)))} sx={{ flex: 2 }}>
                {BUDGET_CATEGORIES.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
              </TextField>
              <TextField size="small" type="number" label="Amount" value={a.amount} onChange={(ev) => setAdded((x) => x.map((y, j) => (j === i ? { ...y, amount: ev.target.value } : y)))} sx={{ flex: 1 }} />
              <IconButton aria-label="Remove new line" onClick={() => setAdded((x) => x.filter((_, j) => j !== i))}><CloseIcon fontSize="small" /></IconButton>
            </Stack>
          ))}
          <Button size="small" startIcon={<AddIcon />} onClick={() => setAdded((x) => [...x, { category: '', amount: '' }])} sx={{ ...btn, color: PURPLE, alignSelf: 'flex-start' }}>Add a line</Button>
          <Typography variant="body2" sx={{ fontWeight: 700 }}>Lines total: {m(current)} → {m(newTotal)}</Typography>
          <TextField label="Why does the budget need to change? *" multiline minRows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => { reset(); onClose?.(); }} sx={btn}>Cancel</Button>
        <Button variant="contained" disableElevation disabled={busy || !changes.length || !reason.trim()} onClick={submit} sx={{ ...btn, bgcolor: PURPLE }}>Send to the research office</Button>
      </DialogActions>
    </Dialog>
  );
}

/** Budget change requests: the office approves or rejects; the sender may withdraw. */
export function ChangeRequests({ projectId, requests = [], perms, onPropose, onDone, onError }) {
  const [deciding, setDeciding] = useState(null); // { request, action }
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  if (!requests.length && !perms.requestChange) return null;

  const act = async (request, action, text = '') => {
    setBusy(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/budget/requests/${request.id}`, { method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, note: text }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Could not update the budget change');
      setDeciding(null); setNote('');
      onDone?.(action === 'approve' ? 'Budget change approved and applied.' : action === 'reject' ? 'Budget change rejected.' : 'Budget change withdrawn.');
    } catch (e) {
      onError?.(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Paper variant="outlined" sx={{ borderRadius: 2 }}>
      <Head
        icon={<PlanIcon sx={{ color: PURPLE }} />}
        title="Budget changes"
        action={perms.requestChange ? <Button size="small" startIcon={<AddIcon />} onClick={onPropose} sx={{ ...btn, color: PURPLE }}>Propose a change</Button> : null}
      />
      {requests.length ? (
        <Stack divider={<Box sx={{ borderTop: '1px solid', borderColor: 'divider' }} />}>
          {requests.map((r) => (
            <Box key={r.id} sx={{ p: 2 }}>
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                <Chip size="small" label={REQUEST_STATUS_LABELS[r.status] || r.status} sx={{ fontWeight: 700, height: 22, ...(REQ_SX[r.status] || {}) }} />
                <Typography variant="caption" color="text.secondary">{r.requestedBy || 'A researcher'} · {fmtDate(r.createdAt)}</Typography>
              </Stack>
              <Box component="ul" sx={{ m: 0, mt: 1, pl: 2.5 }}>{r.summary.map((s, i) => <li key={i}><Typography variant="body2">{s}</Typography></li>)}</Box>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}><strong>Why:</strong> {r.reason}</Typography>
              {r.decisionNote ? <Typography variant="body2" color="text.secondary"><strong>{r.decidedBy || 'Research office'}:</strong> {r.decisionNote}</Typography> : null}
              {r.status === 'PENDING' ? (
                <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                  {perms.decide && !r.mine ? <Button size="small" variant="contained" disableElevation disabled={busy} onClick={() => setDeciding({ request: r, action: 'approve' })} sx={{ ...btn, bgcolor: PURPLE }}>Approve</Button> : null}
                  {perms.decide && !r.mine ? <Button size="small" color="error" disabled={busy} onClick={() => setDeciding({ request: r, action: 'reject' })} sx={btn}>Reject</Button> : null}
                  {r.mine ? <Button size="small" disabled={busy} onClick={() => act(r, 'withdraw')} sx={btn}>Withdraw</Button> : null}
                </Stack>
              ) : null}
            </Box>
          ))}
        </Stack>
      ) : <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>Need more for travel or less for equipment? Propose a change and the research office will review it.</Typography>}

      <Dialog open={Boolean(deciding)} onClose={() => setDeciding(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>{deciding?.action === 'approve' ? 'Approve this budget change?' : 'Reject this budget change?'}</DialogTitle>
        <DialogContent>
          <Box component="ul" sx={{ mt: 0, pl: 2.5 }}>{deciding?.request.summary.map((s, i) => <li key={i}><Typography variant="body2">{s}</Typography></li>)}</Box>
          <TextField fullWidth multiline minRows={2} label={deciding?.action === 'reject' ? 'Reason (sent to the researcher) *' : 'Note (optional)'} value={note} onChange={(e) => setNote(e.target.value)} />
          {deciding?.action === 'approve' ? <Typography variant="caption" color="text.secondary">The budget lines change as listed, and the change is logged.</Typography> : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeciding(null)} sx={btn}>Cancel</Button>
          <Button variant="contained" disableElevation color={deciding?.action === 'reject' ? 'error' : 'primary'} disabled={busy || (deciding?.action === 'reject' && !note.trim())} onClick={() => act(deciding.request, deciding.action, note)} sx={{ ...btn, ...(deciding?.action === 'approve' ? { bgcolor: PURPLE } : {}) }}>
            {deciding?.action === 'approve' ? 'Approve' : 'Reject'}
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}

/** Who changed what on the project's plan. */
export function ChangeHistory({ history = [] }) {
  const [all, setAll] = useState(false);
  if (!history.length) return null;
  const shown = all ? history : history.slice(0, 8);
  return (
    <Paper variant="outlined" sx={{ borderRadius: 2 }}>
      <Head icon={<HistoryIcon sx={{ color: PURPLE }} />} title="Change history" />
      <Stack sx={{ p: 2 }} spacing={1.25}>
        {shown.map((h) => (
          <Box key={h.id}>
            <Typography variant="body2">{h.summary}</Typography>
            <Typography variant="caption" color="text.secondary">{h.by || 'System'} · {fmtDate(h.at)}</Typography>
          </Box>
        ))}
        {history.length > 8 ? <Button size="small" onClick={() => setAll((x) => !x)} sx={{ ...btn, color: PURPLE, alignSelf: 'flex-start' }}>{all ? 'Show fewer' : `Show all ${history.length}`}</Button> : null}
      </Stack>
    </Paper>
  );
}
