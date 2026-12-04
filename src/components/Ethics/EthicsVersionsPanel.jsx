'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Alert,
  Box,
  Button,
  LinearProgress,
  Paper,
  Stack,
  Tooltip,
  Typography,
  alpha,
} from '@mui/material';
import {
  Autorenew as RenewIcon,
  CompareArrows as CompareIcon,
  Description as FileIcon,
  EditNote as AmendIcon,
  RateReview as ReviewIcon,
  UploadFile as LetterIcon,
} from '@mui/icons-material';
import StatusPill from '@/components/common/StatusPill';
import { ChangeList, INK, PURPLE, StageTrack, VersionTag, cardSx, fmtDate, short } from '@/components/Ethics/EthicsVersionParts';
import {
  KIND_LABELS,
  canStartChange,
  diffSnapshots,
  fieldLabel,
  inForceVersion,
  isContentVersion,
  isExternalKind,
  latestRenewal,
  nextVersionLabel,
  plainValue,
  sortVersions,
  versionLabel,
  versionState,
} from '@/lib/ethics-versions';

const docHref = (d, appId) => d?.url || (d?.fileId ? `/api/files/${d.fileId}` : d?.fileName ? `/api/ethics/applications/${appId}/file?name=${encodeURIComponent(d.fileName)}` : null);

/**
 * Protocol versions on the ethics record: version in force and expiry, what is open,
 * the actions a researcher can take, and the version history with each version's route,
 * comments, changes and documents.
 */
export default function EthicsVersionsPanel({ app, summary, workflow, audience = 'researcher', onPreview, changeActions = false }) {
  const router = useRouter();
  const researcher = audience === 'researcher';
  // Amend / renew / new-letter buttons (their forms ship separately).
  const actions = researcher && changeActions;
  const versions = useMemo(() => sortVersions(app?.versions || []), [app]);
  const newestFirst = useMemo(() => [...versions].reverse(), [versions]);
  const policies = workflow?.policies || {};
  const external = summary?.external;
  const force = inForceVersion(versions);
  const renewal = latestRenewal(versions);
  const defaultSel = summary?.open?.id || summary?.returned?.id || versions[versions.length - 1]?.id || null;
  const [selId, setSelId] = useState(defaultSel);
  useEffect(() => { setSelId(defaultSel); }, [defaultSel]);
  const sel = versions.find((v) => v.id === selId) || null;

  if (!versions.length) return null;

  const base = sel?.baseVersionId ? versions.find((v) => v.id === sel.baseVersionId) : null;
  const changes = sel && isContentVersion(sel) ? (Array.isArray(sel.changes) && sel.changes.length ? sel.changes : base ? diffSnapshots(base.snapshot || {}, sel.snapshot || {}) : []) : [];
  const reviews = (app.reviews || []).filter((r) => r.versionId === sel?.id);
  const viewBase = researcher ? `/researcher/ethics/applications/view/${app.id}` : `/institution/ethics/review/${app.id}`;
  const days = summary?.daysLeft;
  const total = force && app.expiryDate ? Math.max(1, (new Date(app.expiryDate) - new Date((renewal || force).decidedAt || force.decidedAt || app.approvalDate || Date.now())) / 86400000) : 1;
  const pct = days !== null && days !== undefined ? Math.max(0, Math.min(100, (100 * days) / total)) : 0;
  const amendCheck = canStartChange({ external, versions, policies, kind: external ? 'EXTERNAL_RENEWAL' : 'AMENDMENT_MINOR' });
  const contentCount = versions.filter(isContentVersion).length;

  let banner = null;
  if (summary?.returned) {
    const r = summary.returned;
    banner = { severity: 'error', text: `The committee returned ${versionLabel(r)} for revision.${force ? ` ${versionLabel(force)} stays in force.` : ''}`, action: researcher && (changeActions || summary.nextStep?.key === 'revise') ? { label: `Respond and resubmit as ${nextVersionLabel(versions, isContentVersion(r) ? 'REVISION' : 'RENEWAL')}`, to: summary.nextStep?.key === 'revise' ? `/researcher/ethics/applications/edit/${app.id}` : `${viewBase}/${external ? 'letter?resubmit=1' : r.kind === 'RENEWAL' ? 'renew?resubmit=1' : 'amend?resubmit=1'}` } : null };
  } else if (summary?.open) {
    const o = summary.open;
    const waiting = o.status === 'AWAITING_VERIFICATION' ? 'awaiting verification by the research office' : 'in review';
    banner = {
      severity: force && !summary.onHold ? 'warning' : force ? 'error' : 'info',
      text: `${versionLabel(o)} (${(KIND_LABELS[o.kind] || '').toLowerCase()}) is ${waiting}. ${force ? (summary.onHold ? `Your institution puts the protocol on hold until it is decided.` : `${researcher ? 'You can keep working' : 'The researcher can keep working'} under ${versionLabel(force)} until it is decided.`) : 'No version is in force yet.'}`,
      action: !researcher ? { label: `Review ${versionLabel(o)}`, to: `/institution/ethics/review/${app.id}/review` } : null,
    };
  } else if (summary?.renewalDue && force) {
    banner = { severity: 'warning', text: summary.expired ? 'This clearance has expired. Work with participants must pause until it is renewed.' : `Renewal is due: ${days} day${days === 1 ? '' : 's'} left.`, action: actions ? { label: external ? 'Upload renewal letter' : 'Renew clearance', to: `${viewBase}/${external ? 'letter' : 'renew'}` } : null };
  }

  return (
    <Stack spacing={2}>
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) 320px' } }}>
        <Paper sx={cardSx}>
          <Typography sx={{ fontWeight: 800, color: INK, mb: 0.5 }}>Protocol versions</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            Each submission, amendment, renewal or letter is kept as its own version. Nothing that was reviewed is overwritten.
          </Typography>
          <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap sx={{ color: '#475569' }}>
            <Typography variant="caption"><b>v2.0</b> major change</Typography>
            <Typography variant="caption"><b>v2.1</b> minor change or resubmission</Typography>
            <Typography variant="caption"><b>R1</b> renewal of the same version</Typography>
          </Stack>
          {actions || versions.length > 1 ? (
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 2 }} alignItems="center">
              {actions && !external ? (
                <>
                  <Button size="small" variant="outlined" startIcon={<AmendIcon />} disabled={!amendCheck.ok} onClick={() => router.push(`${viewBase}/amend`)} sx={{ textTransform: 'none', fontWeight: 700, borderColor: PURPLE, color: PURPLE }}>Request amendment</Button>
                  <Button size="small" variant="outlined" startIcon={<RenewIcon />} disabled={!amendCheck.ok} onClick={() => router.push(`${viewBase}/renew`)} sx={{ textTransform: 'none', fontWeight: 700, borderColor: PURPLE, color: PURPLE }}>Renew clearance</Button>
                </>
              ) : null}
              {actions && external ? (
                <Button size="small" variant="outlined" startIcon={<LetterIcon />} disabled={!amendCheck.ok} onClick={() => router.push(`${viewBase}/letter`)} sx={{ textTransform: 'none', fontWeight: 700, borderColor: PURPLE, color: PURPLE }}>Upload new letter</Button>
              ) : null}
              <Button size="small" startIcon={<CompareIcon />} disabled={contentCount < 2} onClick={() => router.push(`${viewBase}/compare`)} sx={{ textTransform: 'none', fontWeight: 700, color: PURPLE }}>Compare versions</Button>
              {actions && !amendCheck.ok && force ? <Typography variant="caption" color="text.secondary">{amendCheck.reason}</Typography> : null}
            </Stack>
          ) : null}
        </Paper>
        <Paper sx={{ ...cardSx, borderLeft: `5px solid ${force ? '#10b981' : '#cbd5e1'}` }}>
          <Typography variant="caption" sx={{ fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Version in force</Typography>
          {force ? (
            <>
              <Typography sx={{ fontWeight: 800, fontSize: '1.9rem', color: '#047857', lineHeight: 1.15 }}>{summary?.inForceLabel || versionLabel(force)}</Typography>
              {app.expiryDate ? (
                <>
                  <LinearProgress variant="determinate" value={pct} sx={{ my: 1, height: 7, borderRadius: 4, bgcolor: '#e2e8f0', '& .MuiLinearProgress-bar': { bgcolor: summary?.renewalDue ? '#f59e0b' : '#10b981' } }} />
                  <Typography variant="body2">Valid to <b>{fmtDate(app.expiryDate)}</b> · {summary?.expired ? 'expired' : `${days} day${days === 1 ? '' : 's'} left`}</Typography>
                </>
              ) : <Typography variant="body2" color="text.secondary">No expiry date recorded.</Typography>}
            </>
          ) : (
            <>
              <Typography sx={{ fontWeight: 800, fontSize: '1.6rem', color: '#94a3b8', lineHeight: 1.2 }}>None yet</Typography>
              <Typography variant="body2" color="text.secondary">Shows here once a version is approved{external ? ' or verified' : ''}.</Typography>
            </>
          )}
        </Paper>
      </Box>

      {banner ? (
        <Alert severity={banner.severity} action={banner.action ? <Button size="small" variant="contained" onClick={() => router.push(banner.action.to)} sx={{ textTransform: 'none', fontWeight: 700, bgcolor: PURPLE, '&:hover': { bgcolor: '#7a5caa' }, whiteSpace: 'nowrap' }}>{banner.action.label}</Button> : null} sx={{ alignItems: 'center' }}>
          {banner.text}
        </Alert>
      ) : null}

      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: '340px minmax(0, 1fr)' }, alignItems: 'start' }}>
        <Paper sx={{ ...cardSx, p: 1 }}>
          <Typography variant="caption" sx={{ display: 'block', px: 1.25, pt: 0.75, pb: 0.5, color: '#64748b', fontWeight: 700 }}>Version history, newest first</Typography>
          <Stack component="ol" sx={{ listStyle: 'none', m: 0, p: 0, position: 'relative', '&::before': { content: '""', position: 'absolute', left: 21, top: 18, bottom: 18, width: 2, bgcolor: '#e2e8f0' } }}>
            {newestFirst.map((v) => {
              const st = versionState(v, versions);
              const live = force?.id === v.id;
              const dot = v.status === 'APPROVED' ? (live ? '#10b981' : isContentVersion(v) ? '#cbd5e1' : '#6ee7b7') : v.status === 'RETURNED' || v.status === 'REJECTED' ? '#ef4444' : '#f59e0b';
              return (
                <Box component="li" key={v.id}>
                  <Box component="button" type="button" onClick={() => setSelId(v.id)} aria-pressed={v.id === selId} sx={{ all: 'unset', boxSizing: 'border-box', cursor: 'pointer', display: 'grid', gridTemplateColumns: '24px minmax(0,1fr)', gap: 1.25, width: '100%', p: 1.25, borderRadius: 2, bgcolor: v.id === selId ? alpha(PURPLE, 0.1) : 'transparent', '&:hover': { bgcolor: v.id === selId ? alpha(PURPLE, 0.12) : '#f8fafc' }, '&:focus-visible': { outline: `2px solid ${PURPLE}` } }}>
                    <Box sx={{ width: 18, height: 18, mt: 0.25, borderRadius: '50%', border: `3px solid ${dot}`, bgcolor: live ? dot : 'white', position: 'relative', zIndex: 1 }} />
                    <Box sx={{ minWidth: 0 }}>
                      <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
                        <VersionTag label={versionLabel(v)} live={live} />
                        <StatusPill label={st.label} tone={st.tone} />
                      </Stack>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.4 }}>
                        {KIND_LABELS[v.kind]} · {v.submittedAt ? `submitted ${fmtDate(v.submittedAt)}` : 'not submitted'}
                      </Typography>
                    </Box>
                  </Box>
                </Box>
              );
            })}
          </Stack>
        </Paper>

        {sel ? (
          <Paper sx={cardSx}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} justifyContent="space-between" alignItems={{ sm: 'flex-start' }} sx={{ mb: 2 }}>
              <Box>
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                  <Typography sx={{ fontWeight: 800, fontSize: '1.25rem', color: INK }}>{versionLabel(sel)}</Typography>
                  <StatusPill label={versionState(sel, versions).label} tone={versionState(sel, versions).tone} />
                </Stack>
                <Typography variant="body2" color="text.secondary">
                  {KIND_LABELS[sel.kind]}{base ? ` · based on ${versionLabel(base)}` : ''}{sel.decidedAt ? ` · decided ${fmtDate(sel.decidedAt)}` : ''}{sel.validTo && sel.status === 'APPROVED' ? ` · valid to ${fmtDate(sel.validTo)}` : ''}
                </Typography>
              </Box>
              <Stack direction="row" spacing={1}>
                {base && isContentVersion(sel) ? (
                  <Button size="small" variant="outlined" startIcon={<CompareIcon />} onClick={() => router.push(`${viewBase}/compare?a=${base.id}&b=${sel.id}`)} sx={{ textTransform: 'none', fontWeight: 700, borderColor: PURPLE, color: PURPLE, whiteSpace: 'nowrap' }}>Compare with {versionLabel(base)}</Button>
                ) : null}
                {!researcher && summary?.open?.id === sel.id ? (
                  <Button size="small" variant="contained" startIcon={<ReviewIcon />} onClick={() => router.push(`/institution/ethics/review/${app.id}/review`)} sx={{ textTransform: 'none', fontWeight: 700, bgcolor: PURPLE, '&:hover': { bgcolor: '#7a5caa' } }}>Review</Button>
                ) : null}
              </Stack>
            </Stack>

            <Section title="Review route"><StageTrack stages={sel.stages || []} /></Section>

            {sel.decisionComment ? (
              <Section title={sel.status === 'RETURNED' || sel.status === 'REJECTED' ? 'Committee comments' : 'Decision note'}>
                <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: sel.status === 'APPROVED' ? '#f0fdf4' : '#fef2f2', borderLeft: `3px solid ${sel.status === 'APPROVED' ? '#10b981' : '#ef4444'}` }}>
                  <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{sel.decisionComment}</Typography>
                </Box>
              </Section>
            ) : null}

            {sel.justification ? (
              <Section title={sel.kind === 'REVISION' || (base && base.status === 'RETURNED') ? 'Response to the committee' : 'Reason for this version'}>
                <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: alpha(PURPLE, 0.06), borderLeft: `3px solid ${PURPLE}` }}>
                  <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{sel.justification}</Typography>
                </Box>
              </Section>
            ) : null}

            {sel.progressReport ? (
              <Section title="Progress report">
                <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, minmax(0,1fr))' } }}>
                  {[['Enrolled', sel.progressReport.enrolled], ['Protocol deviations', sel.progressReport.deviations || '0'], ['Serious adverse events', sel.progressReport.seriousAdverseEvents || '0'], ['Requested valid to', fmtDate(sel.requestedValidTo)]].map(([k, val]) => (
                    <Box key={k}><Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontWeight: 700 }}>{k}</Typography><Typography variant="body2" sx={{ fontWeight: 700 }}>{val || '—'}</Typography></Box>
                  ))}
                </Box>
                {sel.progressReport.summary ? <Typography variant="body2" sx={{ mt: 1, color: '#334155', whiteSpace: 'pre-wrap' }}>{sel.progressReport.summary}</Typography> : null}
              </Section>
            ) : null}

            {isContentVersion(sel) ? (
              <Section title={base ? `What changed from ${versionLabel(base)}` : isExternalKind(sel.kind) ? 'Clearance details' : 'Protocol at this version'}>
                {base ? <ChangeList changes={changes} /> : (
                  <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: { xs: '1fr', sm: '200px minmax(0,1fr)' } }}>
                    {Object.entries(sel.snapshot || {}).filter(([, val]) => plainValue(val)).slice(0, 12).map(([k, val]) => (
                      <React.Fragment key={k}>
                        <Typography variant="body2" color="text.secondary">{fieldLabel(k)}</Typography>
                        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{/Date$/.test(k) ? fmtDate(val) : short(val, 220)}</Typography>
                      </React.Fragment>
                    ))}
                  </Box>
                )}
              </Section>
            ) : null}

            <Section title="Documents in this version">
              {(sel.documents || []).length ? (
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                  {sel.documents.map((d, i) => {
                    const href = docHref(d, app.id);
                    const name = d?.originalName || d?.name || `Document ${i + 1}`;
                    return (
                      <Tooltip key={`${name}-${i}`} title={d?.type || ''}>
                        <span>
                          <Button size="small" variant="outlined" startIcon={<FileIcon />} disabled={!href} onClick={() => onPreview?.({ ...d, url: href, name })} sx={{ textTransform: 'none', borderColor: 'divider', color: INK, maxWidth: 280, justifyContent: 'flex-start' }}>
                            <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</Box>
                          </Button>
                        </span>
                      </Tooltip>
                    );
                  })}
                </Stack>
              ) : <Typography variant="body2" color="text.secondary">No documents attached to this version.</Typography>}
            </Section>

            {reviews.length ? (
              <Section title={`Reviews on this version (${reviews.length})`}>
                <Stack spacing={1}>
                  {reviews.map((r) => (
                    <Box key={r.id} sx={{ p: 1.25, borderRadius: 1.5, bgcolor: '#f8fafc', border: '1px solid', borderColor: 'divider' }}>
                      <Typography variant="body2" sx={{ fontWeight: 700 }}>{r.reviewerName}{r.reviewerRole ? ` · ${r.reviewerRole}` : ''} · {fmtDate(r.reviewDate || r.createdAt)}</Typography>
                      {r.overallComments ? <Typography variant="body2" sx={{ color: '#334155', whiteSpace: 'pre-wrap' }}>{r.overallComments}</Typography> : null}
                    </Box>
                  ))}
                </Stack>
              </Section>
            ) : null}
          </Paper>
        ) : null}
      </Box>
    </Stack>
  );
}

function Section({ title, children }) {
  return (
    <Box sx={{ py: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
      <Typography variant="subtitle2" sx={{ fontWeight: 800, color: '#475569', mb: 1 }}>{title}</Typography>
      {children}
    </Box>
  );
}
