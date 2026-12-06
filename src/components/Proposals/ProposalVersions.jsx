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

function Responses({ responses }) {
  if (!responses?.length) return null;
  return (
    <Stack spacing={1}>
      {responses.map((r, i) => (
        <Box key={i} sx={{ p: 1.25, borderRadius: 1.5, bgcolor: '#f8fafc', border: '1px solid', borderColor: 'divider' }}>
          <Typography variant="caption" sx={{ fontWeight: 800, color: '#92400e' }}>Asked: {r.requirement}</Typography>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', color: '#334155', mt: 0.25 }}>{r.response || '—'}</Typography>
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
                  <Typography variant="subtitle2" sx={{ fontWeight: 800, mb: 0.75 }}>Researcher&apos;s response to the requested changes</Typography>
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

/**
 * For the researcher, on the edit pages: what the office asked for, with a box to say
 * what was changed for each. value is { "0": "...", ... }.
 */
export function RevisionResponsePanel({ pending, value = {}, onChange, missing = [], sx }) {
  if (!pending?.requirements?.length) return null;
  const set = (i, text) => onChange({ ...value, [i]: text });
  return (
    <Paper id="revision-responses" sx={{ p: 2.5, borderRadius: 2.5, border: '1px solid #fcd34d', bgcolor: '#fffbeb', boxShadow: 'none', ...sx }}>
      <Typography sx={{ fontWeight: 800, color: '#92400e' }}>Respond to the requested changes</Typography>
      <Typography variant="body2" sx={{ color: '#78350f', mb: 1.5 }}>
        {pending.requestedBy ? `${pending.requestedBy} asked for revisions` : 'The research office asked for revisions'}{pending.requestedAt ? ` on ${fmt(pending.requestedAt)}` : ''}.
        {' '}Make the changes in the proposal, then say what you changed for each point. Your resubmission becomes v{pending.versionNumber + 1}.
      </Typography>
      {missing.length ? <Alert severity="warning" sx={{ mb: 1.5 }}>Add a response to each point before resubmitting ({missing.length} missing).</Alert> : null}
      <Stack spacing={1.5}>
        {pending.requirements.map((req, i) => (
          <Box key={i} sx={{ p: 1.5, borderRadius: 1.5, bgcolor: 'white', border: '1px solid', borderColor: missing.includes(i) ? '#f59e0b' : 'divider' }}>
            <Typography variant="body2" sx={{ fontWeight: 700, color: INK, mb: 1 }}>{pending.requirements.length > 1 ? `${i + 1}. ` : ''}{req}</Typography>
            <TextField
              fullWidth
              multiline
              minRows={2}
              size="small"
              placeholder="What you changed, and where"
              value={value?.[i] ?? ''}
              onChange={(e) => set(i, e.target.value)}
              error={missing.includes(i)}
            />
          </Box>
        ))}
      </Stack>
    </Paper>
  );
}
