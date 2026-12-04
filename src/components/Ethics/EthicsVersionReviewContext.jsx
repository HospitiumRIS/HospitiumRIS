'use client';

import React from 'react';
import { Alert, Box, Paper, Stack, Typography, alpha } from '@mui/material';
import StatusPill from '@/components/common/StatusPill';
import { ChangeList, INK, PURPLE, StageTrack, VersionTag, cardSx, fmtDate } from '@/components/Ethics/EthicsVersionParts';
import {
  KIND_LABELS,
  currentStageIndex,
  diffSnapshots,
  inForceVersion,
  isContentVersion,
  isExternalKind,
  sortVersions,
  versionLabel,
} from '@/lib/ethics-versions';

/**
 * What the reviewer is deciding: which version, what kind of change, where it is in the
 * institution's route, and only what changed against the version it was built on.
 */
export default function EthicsVersionReviewContext({ app, version, policies }) {
  if (!version) return null;
  const versions = sortVersions(app?.versions || []);
  const force = inForceVersion(versions);
  const base = version.baseVersionId ? versions.find((v) => v.id === version.baseVersionId) : null;
  const i = currentStageIndex(version);
  const stage = version.stages?.[i];
  const changes = isContentVersion(version) && base
    ? (Array.isArray(version.changes) && version.changes.length ? version.changes : diffSnapshots(base.snapshot || {}, version.snapshot || {}))
    : [];
  const external = isExternalKind(version.kind);
  const r = version.progressReport;

  return (
    <Paper sx={{ ...cardSx, mb: 3, borderLeft: `5px solid ${PURPLE}` }}>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} justifyContent="space-between" sx={{ mb: 2 }}>
        <Box>
          <Typography variant="caption" sx={{ fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>You are deciding</Typography>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }}>
            <VersionTag label={versionLabel(version)} sx={{ fontSize: '1rem' }} />
            <StatusPill label={KIND_LABELS[version.kind]} tone={version.kind.startsWith('AMENDMENT') ? 'progress' : external ? 'warning' : 'info'} />
            <Typography variant="body2" color="text.secondary">submitted {fmtDate(version.submittedAt || version.createdAt)}</Typography>
          </Stack>
          <Typography sx={{ fontWeight: 700, color: INK, mt: 1 }}>{app.title}</Typography>
          <Typography variant="body2" color="text.secondary">{[app.referenceNumber, app.principalInvestigator, app.committeeName].filter(Boolean).join(' · ')}</Typography>
        </Box>
        <Box sx={{ minWidth: 220 }}>
          <Typography variant="caption" sx={{ fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Current stage</Typography>
          <Typography sx={{ fontWeight: 800, color: '#92400e' }}>{stage ? `${i + 1} of ${version.stages.length}: ${stage.name}` : '—'}</Typography>
          {stage ? <Typography variant="body2" color="text.secondary">Approver: {stage.role}</Typography> : null}
        </Box>
      </Stack>

      <StageTrack stages={version.stages || []} />

      {force && force.id !== version.id && isContentVersion(version) ? (
        <Alert severity="info" sx={{ mt: 2 }}>
          {policies?.keepInForce === false
            ? `The protocol is on hold until you decide; ${versionLabel(force)} is the last approved version.`
            : `${versionLabel(force)} stays in force while you decide. Approving at the last stage replaces it.`}
        </Alert>
      ) : null}

      {version.justification ? (
        <Box sx={{ mt: 2 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 800, mb: 0.75 }}>{version.kind === 'REVISION' ? 'Researcher\'s response' : 'Reason for this version'}</Typography>
          <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: alpha(PURPLE, 0.06), borderLeft: `3px solid ${PURPLE}` }}>
            <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{version.justification}</Typography>
          </Box>
        </Box>
      ) : null}

      {base?.decisionComment && base.status === 'RETURNED' ? (
        <Box sx={{ mt: 2 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 800, mb: 0.75 }}>Earlier comments on {versionLabel(base)}</Typography>
          <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: '#fef2f2', borderLeft: '3px solid #ef4444' }}>
            <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{base.decisionComment}</Typography>
          </Box>
        </Box>
      ) : null}

      {r ? (
        <Box sx={{ mt: 2 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 800, mb: 0.75 }}>Progress report</Typography>
          <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(5, minmax(0,1fr))' } }}>
            {[['Enrolled', r.enrolled], ['Deviations', r.deviations || '0'], ['Serious adverse events', r.seriousAdverseEvents || '0'], ['Valid to now', fmtDate(app.expiryDate)], ['Requested valid to', fmtDate(version.requestedValidTo)]].map(([k, v]) => (
              <Box key={k}><Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontWeight: 700 }}>{k}</Typography><Typography variant="body2" sx={{ fontWeight: 700 }}>{v || '—'}</Typography></Box>
            ))}
          </Box>
          {r.summary ? <Typography variant="body2" sx={{ mt: 1, whiteSpace: 'pre-wrap' }}>{r.summary}</Typography> : null}
        </Box>
      ) : null}

      {isContentVersion(version) && base ? (
        <Box sx={{ mt: 2 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 800, mb: 0.75 }}>Changes against {versionLabel(base)}{force?.id === base.id ? ' (in force)' : ''}</Typography>
          <ChangeList changes={changes} />
        </Box>
      ) : null}

      {external && !base ? (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
          Check the certificate against the issuing committee ({app.committeeName || 'not given'}). Approval date {fmtDate(version.snapshot?.approvalDate || app.approvalDate)}, valid to {fmtDate(version.snapshot?.expiryDate || app.expiryDate)}.
        </Typography>
      ) : null}
    </Paper>
  );
}
