'use client';

/**
 * Proposal revision versions (#239): version history, what changed between versions,
 * the researcher's responses to requested changes, and a read-only view of any version.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Collapse,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  Paper,
  Stack,
  TextField,
  Typography,
  alpha,
} from '@mui/material';
import {
  Close as CloseIcon,
  ExpandLess as LessIcon,
  ExpandMore as MoreIcon,
  History as HistoryIcon,
  Visibility as ViewIcon,
} from '@mui/icons-material';
import StatusPill from '@/components/common/StatusPill';
import {
  PROPOSAL_VERSION_FIELDS,
  VERSION_STATUS_LABELS,
  VERSION_STATUS_TONE,
  displayValue,
} from '@/lib/proposal-versions';

const PURPLE = '#8b6cbc';
const INK = '#1e293b';
const fmt = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const DECISION_TEXT = { approved: 'Approved', rejected: 'Rejected', requires_revision: 'Revisions requested' };

/** Load a proposal's versions. */
export function useProposalVersions(proposalId) {
  const [data, setData] = useState({ versions: [], pendingRevision: null, draftResponses: {}, loaded: false });
  const load = useCallback(async () => {
    if (!proposalId) return;
    try {
      const res = await fetch(`/api/proposals/${proposalId}/versions`, { credentials: 'include' });
      if (!res.ok) { setData((d) => ({ ...d, loaded: true })); return; }
      const json = await res.json();
      setData({ versions: json.versions || [], pendingRevision: json.pendingRevision || null, draftResponses: json.draftResponses || {}, loaded: true });
    } catch {
      setData((d) => ({ ...d, loaded: true }));
    }
  }, [proposalId]);
  useEffect(() => { load(); }, [load]);
  return { ...data, reload: load };
}

/** Small "v2" chip for a review or decision. */
export function VersionChip({ version, sx }) {
  if (!version) return null;
  return <Chip size="small" label={`v${version}`} sx={{ height: 20, fontWeight: 800, bgcolor: alpha(PURPLE, 0.12), color: PURPLE, ...sx }} />;
}

function Changes({ changes }) {
  if (!changes?.length) return <Typography variant="body2" color="text.secondary">No fields changed.</Typography>;
  return (
    <Stack spacing={1}>
      {changes.map((c) => (
        <Box key={c.field} sx={{ p: 1.25, borderRadius: 1.5, border: '1px solid', borderColor: 'divider' }}>
          <Typography variant="caption" sx={{ fontWeight: 800, color: INK }}>{c.label}</Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1, mt: 0.5 }}>
            <Box sx={{ p: 1, borderRadius: 1, bgcolor: '#fef2f2' }}>
              <Typography variant="caption" sx={{ color: '#991b1b', fontWeight: 700 }}>Before</Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', color: c.from ? '#334155' : 'text.disabled', textDecoration: c.from ? 'line-through' : 'none', maxHeight: 160, overflow: 'auto' }}>{c.from || 'Empty'}</Typography>
            </Box>
            <Box sx={{ p: 1, borderRadius: 1, bgcolor: '#f0fdf4' }}>
              <Typography variant="caption" sx={{ color: '#166534', fontWeight: 700 }}>Now</Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', color: c.to ? '#334155' : 'text.disabled', maxHeight: 160, overflow: 'auto' }}>{c.to || 'Empty'}</Typography>
            </Box>
          </Box>
        </Box>
      ))}
    </Stack>
  );
}

const ITEM_STATUS = {
  changed: { label: 'Changed', bg: '#dcfce7', fg: '#166534' },
  unchanged: { label: 'Not changed', bg: '#fef3c7', fg: '#92400e' },
  general: { label: 'General', bg: '#f1f5f9', fg: '#475569' },
};

function ItemStatusChip({ status, sx }) {
  const m = ITEM_STATUS[status];
  if (!m) return null;
  return <Chip size="small" label={m.label} sx={{ height: 20, fontWeight: 700, bgcolor: m.bg, color: m.fg, ...sx }} />;
}

/** The requested changes on a resubmitted version: tracked status, and any note (#264). */
function Responses({ responses }) {
  if (!responses?.length) return null;
  return (
    <Stack spacing={1}>
      {responses.map((r, i) => (
        <Box key={i} sx={{ p: 1.25, borderRadius: 1.5, bgcolor: '#f8fafc', border: '1px solid', borderColor: 'divider' }}>
          <Stack direction="row" spacing={1} alignItems="flex-start" justifyContent="space-between">
            <Typography variant="body2" sx={{ fontWeight: 700, color: INK }}>{r.requirement}</Typography>
            <ItemStatusChip status={r.status} sx={{ flexShrink: 0 }} />
          </Stack>
          {r.changedFields?.length ? <Typography variant="caption" color="text.secondary">Changed: {r.changedFields.join(', ')}</Typography> : null}
          {r.response ? <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', color: '#334155', mt: 0.5, pl: 1, borderLeft: '3px solid #e2e8f0' }}>{r.response}</Typography> : null}
        </Box>
      ))}
    </Stack>
  );
}

/** Read-only view of one version's snapshot. */
export function VersionSnapshotDialog({ version, onClose }) {
  const snap = version?.snapshot || {};
  const fields = PROPOSAL_VERSION_FIELDS.filter((f) => displayValue(f.key, snap[f.key]));
  return (
    <Dialog open={Boolean(version)} onClose={onClose} fullWidth maxWidth="md" scroll="paper">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h6" sx={{ fontWeight: 800 }}>Version {version?.versionNumber}</Typography>
          <Typography variant="caption" color="text.secondary">Submitted {fmt(version?.submittedAt)} · read only</Typography>
        </Box>
        <IconButton onClick={onClose} aria-label="Close"><CloseIcon /></IconButton>
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.5}>
          {fields.map((f) => (
            <Box key={f.key}>
              <Typography variant="caption" sx={{ fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{f.label}</Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', color: '#334155' }}>{displayValue(f.key, snap[f.key])}</Typography>
            </Box>
          ))}
          {!fields.length ? <Typography color="text.secondary">This version has no recorded content.</Typography> : null}
        </Stack>
      </DialogContent>
    </Dialog>
  );
}

function VersionRow({ version, open, onToggle, onView, latest }) {
  const d = version.decision;
  const hasDetail = (version.changes?.length || 0) > 0 || (version.responses?.length || 0) > 0 || version.versionNumber > 1;
  return (
    <Box sx={{ p: 1.5, borderRadius: 1.5, border: '1px solid', borderColor: latest ? alpha(PURPLE, 0.5) : 'divider', borderLeft: `4px solid ${latest ? PURPLE : '#cbd5e1'}` }}>
      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
        <Typography sx={{ fontWeight: 800, color: INK }}>v{version.versionNumber}</Typography>
        <StatusPill label={VERSION_STATUS_LABELS[version.status] || version.status} tone={VERSION_STATUS_TONE[version.status] || 'neutral'} />
        {latest ? <Chip size="small" label="Current" sx={{ height: 20, fontWeight: 700 }} /> : null}
        <Box sx={{ flex: 1 }} />
        <Button size="small" startIcon={<ViewIcon />} onClick={() => onView(version)} sx={{ textTransform: 'none', fontWeight: 700, color: PURPLE }}>View</Button>
      </Stack>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
        {version.versionNumber === 1 ? 'Submitted' : 'Resubmitted'} {fmt(version.submittedAt)}
        {version.versionNumber > 1 ? ` · ${version.changes?.length || 0} field${version.changes?.length === 1 ? '' : 's'} changed` : ''}
      </Typography>
      {d ? (
        <Box sx={{ mt: 1, p: 1, borderRadius: 1, bgcolor: version.status === 'REVISION_REQUESTED' ? '#fffbeb' : version.status === 'APPROVED' ? '#f0fdf4' : '#fef2f2' }}>
          <Typography variant="caption" sx={{ fontWeight: 800 }}>{DECISION_TEXT[d.decision] || d.decision}{d.byName ? ` by ${d.byName}` : ''} · {fmt(version.decidedAt || d.at)}</Typography>
          {d.requirements ? <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', color: '#334155' }}>{d.requirements}</Typography> : null}
          {!d.requirements && (d.reason || d.comments) ? <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', color: '#334155' }}>{d.reason || d.comments}</Typography> : null}
        </Box>
      ) : null}
      {hasDetail && version.versionNumber > 1 ? (
        <>
          <Button size="small" onClick={onToggle} endIcon={open ? <LessIcon /> : <MoreIcon />} sx={{ mt: 0.75, textTransform: 'none', fontWeight: 700, color: PURPLE, px: 0 }}>
            {open ? 'Hide' : 'Show'} responses and changes
          </Button>
          <Collapse in={open} unmountOnExit>
            <Stack spacing={1.5} sx={{ mt: 1 }}>
              {version.responses?.length ? (
                <Box>
                  <Typography variant="subtitle2" sx={{ fontWeight: 800, mb: 0.75 }}>Requested changes</Typography>
                  <Responses responses={version.responses} />
                </Box>
              ) : null}
              <Box>
                <Typography variant="subtitle2" sx={{ fontWeight: 800, mb: 0.75 }}>What changed since v{version.versionNumber - 1}</Typography>
                <Changes changes={version.changes} />
              </Box>
            </Stack>
          </Collapse>
        </>
      ) : null}
    </Box>
  );
}

/** Version history card. Newest version first; the newest resubmission opens expanded. */
export function ProposalVersionsCard({ versions = [], sx, title = 'Versions', compact = false }) {
  const sorted = [...versions].sort((a, b) => b.versionNumber - a.versionNumber);
  const newest = sorted[0]?.versionNumber;
  const [openId, setOpenId] = useState(null);
  const [viewing, setViewing] = useState(null);
  useEffect(() => { if (sorted[0]?.versionNumber > 1) setOpenId(sorted[0].id); }, [sorted[0]?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!versions.length) return null;
  return (
    <Paper sx={{ p: compact ? 2 : 2.5, borderRadius: 2.5, border: '1px solid', borderColor: 'divider', boxShadow: 'none', ...sx }}>
      <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 1.5 }}>
        <Box sx={{ width: 34, height: 34, borderRadius: 1.5, display: 'grid', placeItems: 'center', bgcolor: alpha(PURPLE, 0.12), color: PURPLE }}><HistoryIcon fontSize="small" /></Box>
        <Box>
          <Typography sx={{ fontWeight: 800, color: INK }}>{title}</Typography>
          <Typography variant="caption" color="text.secondary">{versions.length === 1 ? 'Submitted once' : `${versions.length} submissions, newest first`}</Typography>
        </Box>
      </Stack>
      <Stack spacing={1.25}>
        {sorted.map((v) => (
          <VersionRow key={v.id} version={v} latest={v.versionNumber === newest} open={openId === v.id} onToggle={() => setOpenId(openId === v.id ? null : v.id)} onView={setViewing} />
        ))}
      </Stack>
      <VersionSnapshotDialog version={viewing} onClose={() => setViewing(null)} />
    </Paper>
  );
}

/** One requested change, with its tracked status and an optional note (#264). */
function RevisionItemRow({ item, index, note, onNote, onGoToStep, stepLabel, compact = false }) {
  const [noteOpen, setNoteOpen] = useState(Boolean(note));
  return (
    <Box sx={{ p: compact ? 1.25 : 1.5, borderRadius: 1.5, bgcolor: 'white', border: '1px solid', borderColor: item.status === 'unchanged' ? '#fcd34d' : 'divider' }}>
      <Stack direction="row" spacing={1} alignItems="flex-start">
        <Typography variant="body2" sx={{ fontWeight: 700, color: INK, flex: 1 }}>{item.text}</Typography>
        <ItemStatusChip status={item.status} sx={{ flexShrink: 0 }} />
      </Stack>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
        {item.status === 'changed' ? `Changed: ${item.changedFields.join(', ')}`
          : item.status === 'unchanged' ? 'Make this change in the proposal; it is ticked off automatically.'
            : 'Not tied to a field: make the change, and add a note if it helps the reviewer.'}
      </Typography>
      <Stack direction="row" spacing={1.5} sx={{ mt: 0.5 }} flexWrap="wrap" useFlexGap>
        {onGoToStep && stepLabel ? (
          <Button size="small" onClick={onGoToStep} sx={{ px: 0, minWidth: 0, textTransform: 'none', fontWeight: 700, color: PURPLE }}>Go to {stepLabel}</Button>
        ) : null}
        {!noteOpen ? (
          <Button size="small" onClick={() => setNoteOpen(true)} sx={{ px: 0, minWidth: 0, textTransform: 'none', fontWeight: 700, color: '#64748b' }}>Add a note for the reviewer</Button>
        ) : null}
      </Stack>
      {noteOpen ? (
        <TextField
          fullWidth
          multiline
          minRows={2}
          size="small"
          placeholder="Optional: explain the change, or why you did it differently"
          value={note || ''}
          onChange={(e) => onNote(index, e.target.value)}
          sx={{ mt: 0.75 }}
        />
      ) : null}
    </Box>
  );
}

/**
 * For the researcher, on the edit pages (#264): a slim bar with the requested changes
 * and how many are done, expanding to the list. Status comes from the edits; notes are
 * optional. statuses: itemStatuses(...); notes: { [index]: text }.
 */
export function RevisionChecklist({ pending, statuses = [], notes = {}, onNotesChange, onGoToStep, stepLabels = [], sx }) {
  const storageKey = pending ? `hospitium_revision_open_${pending.versionNumber}` : null;
  const [open, setOpen] = useState(() => {
    try { return !storageKey || sessionStorage.getItem(storageKey) !== 'closed'; } catch { return true; }
  });
  if (!pending || !statuses.length) return null;
  const tracked = statuses.filter((s) => s.status !== 'general');
  const done = tracked.filter((s) => s.status === 'changed').length;
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try { if (storageKey) sessionStorage.setItem(storageKey, next ? 'open' : 'closed'); } catch { /* storage unavailable */ }
  };
  const setNote = (i, text) => onNotesChange?.({ ...notes, [i]: text });
  return (
    <Paper id="revision-responses" sx={{ borderRadius: 2.5, border: '1px solid #fcd34d', bgcolor: '#fffbeb', boxShadow: 'none', overflow: 'hidden', ...sx }}>
      <Stack direction="row" spacing={1.5} alignItems="center" sx={{ px: 2, py: 1.25, cursor: 'pointer' }} onClick={toggle}>
        <HistoryIcon sx={{ color: '#b45309' }} fontSize="small" />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 800, color: '#92400e' }}>
            Revisions requested{pending.requestedBy ? ` by ${pending.requestedBy}` : ''} · {statuses.length} change{statuses.length === 1 ? '' : 's'}
            {tracked.length ? ` · ${done} of ${tracked.length} done` : ''}
          </Typography>
          <Typography variant="caption" sx={{ color: '#78350f' }}>
            Make the changes in the proposal; they are tracked automatically. Your resubmission becomes v{pending.versionNumber + 1}.
          </Typography>
        </Box>
        <Button size="small" endIcon={open ? <LessIcon /> : <MoreIcon />} sx={{ textTransform: 'none', fontWeight: 700, color: '#92400e', flexShrink: 0 }}>
          {open ? 'Hide' : 'Show'}
        </Button>
      </Stack>
      <Collapse in={open} unmountOnExit>
        <Stack spacing={1} sx={{ px: 2, pb: 2 }}>
          {statuses.map((item, i) => {
            const step = item.steps?.[0];
            return (
              <RevisionItemRow
                key={i}
                item={item}
                index={i}
                note={notes?.[i]}
                onNote={setNote}
                stepLabel={step !== undefined ? stepLabels[step] : null}
                onGoToStep={step !== undefined && onGoToStep ? () => onGoToStep(step) : null}
              />
            );
          })}
        </Stack>
      </Collapse>
    </Paper>
  );
}

/** The requested changes that belong to one step, shown above its fields (#264). */
export function StepRevisionNotes({ statuses = [], step, notes = {}, onNotesChange, sx }) {
  const here = statuses.map((s, i) => ({ s, i })).filter(({ s }) => (s.steps || []).includes(step));
  if (!here.length) return null;
  const setNote = (i, text) => onNotesChange?.({ ...notes, [i]: text });
  return (
    <Box sx={{ p: 1.5, mb: 2.5, borderRadius: 2, bgcolor: '#fffbeb', border: '1px solid #fcd34d', ...sx }}>
      <Typography variant="caption" sx={{ fontWeight: 800, color: '#92400e', display: 'block', mb: 1 }}>
        Requested in this step
      </Typography>
      <Stack spacing={1}>
        {here.map(({ s, i }) => <RevisionItemRow key={i} item={s} index={i} note={notes?.[i]} onNote={setNote} compact />)}
      </Stack>
    </Box>
  );
}
