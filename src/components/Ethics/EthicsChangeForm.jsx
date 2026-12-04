'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Container,
  FormControlLabel,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
  alpha,
} from '@mui/material';
import {
  Autorenew as RenewIcon,
  EditNote as AmendIcon,
  ExpandMore as ExpandMoreIcon,
  Home as HomeIcon,
  Send as SendIcon,
  UploadFile as LetterIcon,
} from '@mui/icons-material';
import PageHeader from '@/components/common/PageHeader';
import RichTextEditor from '@/components/common/RichTextEditor';
import FileUploadZone from '@/components/common/FileUploadZone';
import { INK, PURPLE, cardSx, fmtDate } from '@/components/Ethics/EthicsVersionParts';
import {
  AMENDABLE_FIELDS,
  KIND_LABELS,
  MAJOR_CHANGE_FIELDS,
  canStartChange,
  inForceVersion,
  isContentVersion,
  nextVersionLabel,
  plainValue,
  returnedVersion,
  routeKeyForKind,
  sortVersions,
  versionLabel,
} from '@/lib/ethics-versions';

const RISK_LEVELS = ['MINIMAL', 'LOW', 'MODERATE', 'HIGH'];
const GROUPS = ['Study', 'Participants', 'Risks', 'Consent', 'Data protection'];
const toDateInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const addYears = (d, n) => {
  const x = d ? new Date(d) : new Date();
  x.setFullYear(x.getFullYear() + Number(n || 1));
  return x;
};
const btnSx = { textTransform: 'none', fontWeight: 700 };
/** Has a field changed? Yes/no fields compare as booleans (missing = no). */
const differs = (f, a, b) => (f.type === 'bool' ? Boolean(a) !== Boolean(b) : plainValue(a) !== plainValue(b));

const TITLES = {
  amend: { title: 'Request amendment', icon: <AmendIcon sx={{ fontSize: 28 }} />, resubmit: 'Respond to revision request' },
  renew: { title: 'Renew clearance', icon: <RenewIcon sx={{ fontSize: 28 }} />, resubmit: 'Resubmit renewal' },
  letter: { title: 'Upload a new letter', icon: <LetterIcon sx={{ fontSize: 28 }} />, resubmit: 'Upload a corrected document' },
};

function Field({ f, value, base, onChange }) {
  const changed = differs(f, value, base);
  const label = `${f.label}${changed ? '  · changed' : ''}`;
  const wrap = (child) => (
    <Box sx={{ mb: 2, p: changed ? 1.25 : 0, borderRadius: 1.5, bgcolor: changed ? '#fffbeb' : 'transparent', border: changed ? '1px solid #fde68a' : '1px solid transparent' }}>
      {child}
      {changed ? <Typography variant="caption" sx={{ color: '#92400e', display: 'block', mt: 0.5 }}>Was: {f.type === 'bool' ? (base ? 'Yes' : 'No') : plainValue(base).slice(0, 160) || '—'}</Typography> : null}
    </Box>
  );
  if (f.type === 'bool') return wrap(<FormControlLabel control={<Checkbox checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} sx={{ color: PURPLE, '&.Mui-checked': { color: PURPLE } }} />} label={label} />);
  if (f.type === 'risk') {
    return wrap(
      <TextField select fullWidth size="small" label={label} value={value || ''} onChange={(e) => onChange(e.target.value)}>
        {RISK_LEVELS.map((r) => <MenuItem key={r} value={r}>{r.charAt(0) + r.slice(1).toLowerCase()}</MenuItem>)}
      </TextField>,
    );
  }
  if (f.rich) return wrap(<RichTextEditor label={label} value={value || ''} onChange={(v) => onChange(typeof v === 'object' && v?.target ? v.target.value : v)} minRows={3} />);
  return wrap(<TextField fullWidth size="small" type={f.type === 'int' ? 'number' : 'text'} label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />);
}

function FormBody({ mode }) {
  const router = useRouter();
  const params = useParams();
  const search = useSearchParams();
  const wantResubmit = search.get('resubmit') === '1';
  const recordPath = `/researcher/ethics/applications/view/${params.id}`;

  const [app, setApp] = useState(null);
  const [workflow, setWorkflow] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [kind, setKind] = useState(mode === 'letter' ? 'EXTERNAL_RENEWAL' : mode === 'renew' ? 'RENEWAL' : 'AMENDMENT_MINOR');
  const [values, setValues] = useState({});
  const [justification, setJustification] = useState('');
  const [files, setFiles] = useState([]);
  const [report, setReport] = useState({ enrolled: '', deviations: '0', seriousAdverseEvents: '0', summary: '' });
  const [requestedValidTo, setRequestedValidTo] = useState('');
  const [letter, setLetter] = useState({ letterReference: '', validTo: '', approvedScope: '' });

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/ethics/applications/${params.id}`, { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Ethics record not found');
      setApp(json.application);
      setWorkflow(json.workflow);
    } catch (err) {
      setLoadError(err.message);
    }
  }, [params.id]);
  useEffect(() => { load(); }, [load]);

  const versions = useMemo(() => sortVersions(app?.versions || []), [app]);
  const external = app?.source === 'EXTERNAL_CERTIFICATE';
  const force = inForceVersion(versions);
  const returned = returnedVersion(versions);
  const resubmit = wantResubmit && Boolean(returned);
  const base = resubmit ? returned : force;
  const effectiveKind = resubmit ? (external ? returned.kind : isContentVersion(returned) ? 'REVISION' : 'RENEWAL') : kind;
  const numberKind = resubmit && returned?.kind === 'EXTERNAL' ? 'REVISION' : effectiveKind;
  const policies = workflow?.policies || {};
  const route = workflow?.routes?.[routeKeyForKind(effectiveKind)] || [];

  // Prefill from the version the change is built on, and sensible dates.
  useEffect(() => {
    if (!base) return;
    if (mode === 'amend') setValues(Object.fromEntries(AMENDABLE_FIELDS.map((f) => [f.key, base.snapshot?.[f.key] ?? (f.type === 'bool' ? false : '')])));
    if (mode === 'renew') {
      setRequestedValidTo(toDateInput(resubmit && returned?.requestedValidTo ? returned.requestedValidTo : addYears(app?.expiryDate, policies.renewalYears || 1)));
      if (resubmit && returned?.progressReport) setReport({ ...returned.progressReport });
    }
    if (mode === 'letter') {
      setLetter((l) => ({ ...l, validTo: toDateInput(kind === 'EXTERNAL_RENEWAL' ? addYears(app?.expiryDate, 1) : app?.expiryDate), approvedScope: base.snapshot?.approvedScope || '' }));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base?.id, mode, kind]);

  const baseSnap = base?.snapshot || {};
  const changedKeys = mode === 'amend' ? AMENDABLE_FIELDS.filter((f) => differs(f, values[f.key], baseSnap[f.key])).map((f) => f.key) : [];
  const majorTouched = changedKeys.some((k) => MAJOR_CHANGE_FIELDS.includes(k));
  const blocked = !resubmit ? canStartChange({ external, versions, policies, kind: mode === 'letter' ? kind : mode === 'renew' ? 'RENEWAL' : kind }) : { ok: true };
  const label = nextVersionLabel(versions, numberKind);
  const conf = TITLES[mode];
  const pageTitle = resubmit ? conf.resubmit : conf.title;

  const submit = async () => {
    setError('');
    if (mode === 'amend' && !resubmit && !changedKeys.length) { setError('Change at least one field. To extend validity without changes, renew the clearance instead.'); return; }
    if ((resubmit || mode === 'amend') && !justification.trim()) { setError(resubmit ? 'Write a short response to the committee.' : 'Explain why the change is needed.'); return; }
    if (mode === 'renew' && (!report.enrolled.trim() || !report.summary.trim())) { setError('Give the number enrolled so far and a short progress summary.'); return; }
    if (mode === 'letter' && !files.length) { setError('Attach the letter from the issuing committee.'); return; }
    const payload = { kind: effectiveKind, resubmit, justification };
    if (mode === 'amend') payload.changes = Object.fromEntries(changedKeys.map((k) => [k, values[k]]));
    if (mode === 'renew') Object.assign(payload, { progressReport: report, requestedValidTo });
    if (mode === 'letter') Object.assign(payload, letter);
    const body = new FormData();
    body.append('payload', JSON.stringify(payload));
    files.forEach((f) => body.append(mode === 'letter' ? 'letter' : 'documents', f));
    setSubmitting(true);
    try {
      const res = await fetch(`/api/ethics/applications/${params.id}/versions`, { method: 'POST', body, credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Could not submit this version');
      router.push(recordPath);
    } catch (err) {
      setError(err.message);
      setSubmitting(false);
    }
  };

  const crumbs = [
    { label: 'Home', icon: <HomeIcon sx={{ fontSize: 16 }} />, path: '/researcher' },
    { label: 'My Protocols', path: '/researcher/ethics/applications' },
    { label: app?.referenceNumber || 'Protocol', path: recordPath },
  ];

  const wrongMode = app && ((mode === 'letter') !== external);
  return (
    <Box sx={{ bgcolor: '#f8fafc', minHeight: '100vh' }}>
      <PageHeader compact clampTitle title={pageTitle} crumbLabel={pageTitle} description={app ? `${app.title}${base ? ` · changes are made on top of ${versionLabel(base)}` : ''}` : ''} icon={conf.icon} breadcrumbs={crumbs} />
      <Container maxWidth={false} sx={{ py: 3, maxWidth: '1400px', mx: 'auto' }}>
        {loadError ? <Alert severity="error" action={<Button size="small" onClick={load}>Retry</Button>}>{loadError}</Alert> : null}
        {!app && !loadError ? <Box sx={{ py: 10, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box> : null}
        {wrongMode ? (
          <Alert severity="info" action={<Button size="small" onClick={() => router.push(recordPath)}>Open protocol</Button>}>
            {external ? 'This is an external clearance: upload a new letter from the issuing committee instead.' : 'This protocol is reviewed here: request an amendment or renew it instead.'}
          </Alert>
        ) : null}
        {app && !wrongMode && !base ? <Alert severity="info">Only an approved protocol can be {mode === 'renew' ? 'renewed' : 'changed'}.</Alert> : null}
        {app && !wrongMode && base && !blocked.ok ? (
          <Alert severity="warning" action={<Button size="small" onClick={() => router.push(recordPath)}>Open protocol</Button>}>{blocked.reason}</Alert>
        ) : null}

        {app && !wrongMode && base && blocked.ok ? (
          <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 340px' }, alignItems: 'start' }}>
            <Paper sx={cardSx}>
              {resubmit && returned?.decisionComment ? (
                <Box sx={{ mb: 2.5, p: 1.5, borderRadius: 1.5, bgcolor: '#fef2f2', borderLeft: '3px solid #ef4444' }}>
                  <Typography variant="caption" sx={{ fontWeight: 800, display: 'block', color: '#991b1b' }}>Committee comments on {versionLabel(returned)}</Typography>
                  <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{returned.decisionComment}</Typography>
                </Box>
              ) : null}

              {mode === 'amend' && !resubmit ? (
                <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, mb: 2.5 }}>
                  {[['AMENDMENT_MINOR', 'Minor amendment', 'Staff changes, extending duration, wording in tools or forms. Usually expedited.'], ['AMENDMENT_MAJOR', 'Major amendment', 'New sites, sample size, population, procedures or risk. Full review.']].map(([k, t, d]) => (
                    <Box key={k} component="button" type="button" onClick={() => setKind(k)} aria-pressed={kind === k} sx={{ all: 'unset', boxSizing: 'border-box', cursor: 'pointer', p: 1.75, borderRadius: 2, border: '2px solid', borderColor: kind === k ? PURPLE : 'divider', bgcolor: kind === k ? alpha(PURPLE, 0.05) : 'white', '&:focus-visible': { outline: `2px solid ${PURPLE}` } }}>
                      <Typography sx={{ fontWeight: 800, color: INK }}>{t}</Typography>
                      <Typography variant="body2" color="text.secondary">{d}</Typography>
                    </Box>
                  ))}
                </Box>
              ) : null}

              {mode === 'letter' && !resubmit ? (
                <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, mb: 2.5 }}>
                  {[['EXTERNAL_RENEWAL', 'Renewal letter', 'The committee extended the approval period.'], ['EXTERNAL_AMENDMENT', 'Amendment approval', 'The committee approved changes to the protocol.']].map(([k, t, d]) => (
                    <Box key={k} component="button" type="button" onClick={() => setKind(k)} aria-pressed={kind === k} sx={{ all: 'unset', boxSizing: 'border-box', cursor: 'pointer', p: 1.75, borderRadius: 2, border: '2px solid', borderColor: kind === k ? PURPLE : 'divider', bgcolor: kind === k ? alpha(PURPLE, 0.05) : 'white', '&:focus-visible': { outline: `2px solid ${PURPLE}` } }}>
                      <Typography sx={{ fontWeight: 800, color: INK }}>{t}</Typography>
                      <Typography variant="body2" color="text.secondary">{d}</Typography>
                    </Box>
                  ))}
                </Box>
              ) : null}

              {mode === 'amend' ? (
                <>
                  <Typography sx={{ fontWeight: 800, color: INK, mb: 0.5 }}>Edit the protocol</Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>Prefilled from {versionLabel(base)}. Change only what this {resubmit ? 'resubmission' : 'amendment'} covers; changed fields are highlighted.</Typography>
                  {GROUPS.map((g, gi) => {
                    const fields = AMENDABLE_FIELDS.filter((f) => f.group === g);
                    const n = fields.filter((f) => changedKeys.includes(f.key)).length;
                    return (
                      <Accordion key={g} defaultExpanded={gi === 0} disableGutters elevation={0} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: '10px !important', mb: 1, '&::before': { display: 'none' } }}>
                        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                          <Typography sx={{ fontWeight: 700 }}>{g}</Typography>
                          {n ? <Chip size="small" label={`${n} changed`} sx={{ ml: 1, height: 20, fontWeight: 700, bgcolor: '#fef3c7', color: '#92400e' }} /> : null}
                        </AccordionSummary>
                        <AccordionDetails>
                          {fields.map((f) => <Field key={f.key} f={f} value={values[f.key]} base={baseSnap[f.key]} onChange={(v) => setValues((p) => ({ ...p, [f.key]: v }))} />)}
                        </AccordionDetails>
                      </Accordion>
                    );
                  })}
                  {kind === 'AMENDMENT_MINOR' && majorTouched && !resubmit ? (
                    <Alert severity="warning" sx={{ my: 1.5 }} action={<Button size="small" onClick={() => setKind('AMENDMENT_MAJOR')}>Make it major</Button>}>
                      Changes to the population, sample size, risk, methods or investigator usually need a <b>major</b> amendment. The secretariat may reclassify it.
                    </Alert>
                  ) : null}
                </>
              ) : null}

              {mode === 'renew' ? (
                <>
                  <Typography sx={{ fontWeight: 800, color: INK, mb: 1.5 }}>Progress report</Typography>
                  <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, mb: 1.5 }}>
                    <TextField size="small" label="Participants enrolled so far" required value={report.enrolled} onChange={(e) => setReport({ ...report, enrolled: e.target.value })} />
                    <TextField size="small" type="date" label="Requested new expiry" InputLabelProps={{ shrink: true }} value={requestedValidTo} onChange={(e) => setRequestedValidTo(e.target.value)} helperText={`Currently valid to ${fmtDate(app.expiryDate)}`} />
                    <TextField size="small" label="Protocol deviations this period" value={report.deviations} onChange={(e) => setReport({ ...report, deviations: e.target.value })} />
                    <TextField size="small" label="Serious adverse events this period" value={report.seriousAdverseEvents} onChange={(e) => setReport({ ...report, seriousAdverseEvents: e.target.value })} />
                  </Box>
                  <TextField fullWidth multiline minRows={3} label="Progress summary" required value={report.summary} onChange={(e) => setReport({ ...report, summary: e.target.value })} sx={{ mb: 1.5 }} />
                  <Alert severity="info" sx={{ mb: 1.5 }}>A renewal keeps the protocol exactly as {versionLabel(force)}. To change anything, request an amendment instead.</Alert>
                </>
              ) : null}

              {mode === 'letter' ? (
                <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, mb: 1.5 }}>
                  <TextField size="small" label="Letter reference" value={letter.letterReference} onChange={(e) => setLetter({ ...letter, letterReference: e.target.value })} />
                  <TextField size="small" type="date" label="Valid to" InputLabelProps={{ shrink: true }} required={effectiveKind === 'EXTERNAL_RENEWAL'} value={letter.validTo} onChange={(e) => setLetter({ ...letter, validTo: e.target.value })} helperText={`Currently valid to ${fmtDate(app.expiryDate)}`} />
                  {effectiveKind !== 'EXTERNAL_RENEWAL' ? (
                    <TextField size="small" label="Approved scope after this letter" required={effectiveKind === 'EXTERNAL_AMENDMENT'} value={letter.approvedScope} onChange={(e) => setLetter({ ...letter, approvedScope: e.target.value })} sx={{ gridColumn: { sm: '1 / -1' } }} />
                  ) : null}
                </Box>
              ) : null}

              <TextField fullWidth multiline minRows={3} required={resubmit || mode === 'amend'} sx={{ mt: 1, mb: 2 }}
                label={resubmit ? 'Your response to the committee' : mode === 'amend' ? 'Why is this change needed?' : 'Note for the reviewers (optional)'}
                value={justification} onChange={(e) => setJustification(e.target.value)} />

              <FileUploadZone
                label={mode === 'letter' ? 'Letter from the issuing committee (PDF or image)' : mode === 'renew' ? 'Progress report or supporting documents (optional)' : 'Updated protocol, forms or tools (optional)'}
                acceptedTypes={mode === 'letter' ? '.pdf,.png,.jpg,.jpeg,.webp' : '.pdf,.doc,.docx,.png,.jpg,.jpeg'}
                maxSize={mode === 'letter' ? 15 * 1024 * 1024 : 25 * 1024 * 1024}
                files={files}
                onChange={setFiles}
                multiple={mode !== 'letter'}
                required={mode === 'letter'}
                compact
              />

              {error ? <Alert severity="error" sx={{ mt: 2 }} onClose={() => setError('')}>{error}</Alert> : null}
              <Stack direction="row" spacing={1} justifyContent="flex-end" sx={{ mt: 2 }}>
                <Button onClick={() => router.push(recordPath)} disabled={submitting} sx={{ ...btnSx, color: PURPLE }}>Cancel</Button>
                <Button variant="contained" startIcon={submitting ? <CircularProgress size={18} color="inherit" /> : <SendIcon />} disabled={submitting} onClick={submit} sx={{ ...btnSx, bgcolor: PURPLE, '&:hover': { bgcolor: '#7a5caa' } }}>
                  {mode === 'letter' ? `Upload as ${label}` : `Submit ${label}`}
                </Button>
              </Stack>
            </Paper>

            <Paper sx={{ ...cardSx, bgcolor: '#2a2438', color: 'white', borderColor: '#2a2438', position: { lg: 'sticky' }, top: { lg: 88 } }}>
              <Typography variant="caption" sx={{ color: '#c4b8dc' }}>This will be submitted as</Typography>
              <Stack direction="row" spacing={1} alignItems="center" sx={{ my: 0.75 }}>
                <Box component="span" sx={{ fontFamily: 'monospace', fontWeight: 800, fontSize: '1.05rem', px: 1, py: 0.25, borderRadius: 1, bgcolor: 'rgba(255,255,255,0.14)' }}>{label}</Box>
                <Typography sx={{ fontWeight: 700 }}>{KIND_LABELS[effectiveKind]}</Typography>
              </Stack>
              {mode === 'amend' ? <Typography variant="body2" sx={{ color: '#d7d0e6' }}>{changedKeys.length} field{changedKeys.length === 1 ? '' : 's'} changed from {versionLabel(base)}</Typography> : null}
              {mode === 'renew' ? <Typography variant="body2" sx={{ color: '#d7d0e6' }}>The protocol stays at {versionLabel(force)}; validity moves to {fmtDate(requestedValidTo)} once approved.</Typography> : null}
              <Typography variant="body2" sx={{ color: '#d7d0e6', mt: 1.5 }}>{external ? 'Checked by:' : 'Review route set by your institution:'}</Typography>
              <Box component="ol" sx={{ m: 0, mt: 0.5, pl: 2.5, color: '#d7d0e6' }}>
                {route.map((s, i) => <Typography component="li" variant="body2" key={i}>{s.name} <Box component="span" sx={{ opacity: 0.7 }}>· {s.role}</Box></Typography>)}
              </Box>
              <Typography variant="body2" sx={{ color: '#d7d0e6', mt: 1.5 }}>
                {force ? (policies.keepInForce === false ? 'Your institution puts the protocol on hold until this is decided.' : `${versionLabel(force)} stays in force until this version is ${external ? 'verified' : 'approved'}.`) : 'No version is in force yet.'}
              </Typography>
              {external && policies.verifyExternal === false ? <Typography variant="body2" sx={{ color: '#d7d0e6', mt: 1 }}>Your institution records letters without verification, so it takes effect straight away.</Typography> : null}
            </Paper>
          </Box>
        ) : null}
      </Container>
    </Box>
  );
}

/**
 * New version of an approved protocol: amendment (mode "amend"), renewal ("renew") or a
 * letter from the issuing committee for an external clearance ("letter"). With
 * ?resubmit=1 it answers a version the committee returned.
 */
export default function EthicsChangeForm({ mode = 'amend' }) {
  return (
    <Suspense fallback={<Box sx={{ py: 10, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box>}>
      <FormBody mode={mode} />
    </Suspense>
  );
}
