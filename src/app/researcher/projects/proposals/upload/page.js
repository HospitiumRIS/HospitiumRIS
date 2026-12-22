'use client';

/**
 * /researcher/projects/proposals/upload: submit a project proposal as a document (PDF or
 * Word) with a short form (#229). The title is read from the document when it has one.
 * The institution's own questions (#228) are asked here too. ?id= reopens a draft or a
 * proposal returned for revisions.
 */

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Alert, Autocomplete, Box, Button, Chip, CircularProgress, Container, FormControlLabel, IconButton, InputAdornment, MenuItem, Paper,
  Radio, RadioGroup, Snackbar, Stack, TextField, Typography, alpha,
} from '@mui/material';
import {
  Add as AddIcon,
  CheckCircle as DoneIcon,
  Close as RemoveIcon,
  CloudUpload as UploadIcon,
  Description as FileIcon,
  Home as HomeIcon,
  Save as SaveIcon,
  Send as SubmitIcon,
} from '@mui/icons-material';
import PageHeader from '@/components/common/PageHeader';
import { useAuth } from '@/components/AuthProvider';
import { ProposalQuestionFields } from '@/components/Proposals/ProposalQuestions';
import { ProposalFormsFields, useProposalForms } from '@/components/Forms/ProposalForms';
import { applicableForms, checkFormsInBrowser, proposalFacts, replaceSentFiles, takeOutAllFiles } from '@/lib/forms/proposal';
import { CURRENCIES, DEPARTMENTS, FUNDING_SOURCES } from '@/lib/proposal-options';
import { validateAnswers } from '@/lib/proposal-questions';
import { UPLOAD_DOCUMENT_ACCEPT, checkProposalDocument, validateUploadSubmission } from '@/lib/proposal-upload';
import { extractDocumentTitle } from '@/lib/proposal-document-title';
import { RevisionChecklist, useProposalVersions } from '@/components/Proposals/ProposalVersions';
import { itemStatuses } from '@/lib/revision-items';

const PURPLE = '#8b6cbc';
const INK = '#1e293b';
const btn = { textTransform: 'none', fontWeight: 700, borderRadius: 2 };
const cardSx = { p: { xs: 2, md: 3 }, borderRadius: 2.5, border: '1px solid', borderColor: 'divider', boxShadow: 'none' };
const focusSx = { '& .MuiOutlinedInput-root.Mui-focused fieldset': { borderColor: PURPLE }, '& .MuiInputLabel-root.Mui-focused': { color: PURPLE } };
const isFile = (v) => typeof File !== 'undefined' && v instanceof File;
const day = (v) => (v ? String(v).slice(0, 10) : '');
const sizeLabel = (n) => (n ? (n > 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`) : '');
const ETHICS_CHOICES = [
  { value: 'link', label: 'Link an ethics application' },
  { value: 'pending', label: 'Not applied yet' },
  { value: 'none', label: 'Not needed for this project' },
];
const EMPTY = {
  title: '', abstract: '', departments: [], startDate: '', endDate: '', coInvestigators: [],
  fundingSource: '', fundingInstitution: '', totalBudgetAmount: '', budgetCurrency: 'USD',
  ethicsChoice: 'pending', linkedEthicsApplicationId: '', customAnswers: {},
};

function Section({ n, title, hint, children }) {
  return (
    <Paper sx={cardSx}>
      <Typography sx={{ fontWeight: 800, color: INK, fontSize: '1.05rem' }}>{n}. {title}</Typography>
      {hint ? <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>{hint}</Typography> : null}
      <Stack spacing={2.25} sx={{ mt: 2.25 }}>{children}</Stack>
    </Paper>
  );
}

function UploadProposalPage() {
  const router = useRouter();
  const search = useSearchParams();
  const { user, isLoading } = useAuth();
  const [id, setId] = useState(search?.get('id') || null);
  const [form, setForm] = useState(EMPTY);
  const [doc, setDoc] = useState(null); // File (chosen) or saved metadata
  const [status, setStatus] = useState('DRAFT');
  const [questions, setQuestions] = useState({ list: [], institutionName: null, routes: null, snapshot: false });
  const [ethicsApps, setEthicsApps] = useState([]);
  const [errors, setErrors] = useState({});
  const [questionErrors, setQuestionErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(Boolean(search?.get('id')));
  const [reading, setReading] = useState(false);
  const [titleHint, setTitleHint] = useState('');
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [submitted, setSubmitted] = useState(null);
  const [coName, setCoName] = useState('');
  const [coEmail, setCoEmail] = useState('');
  // The institution's forms placed on the upload route (#254)
  const [initialId] = useState(() => search?.get('id') || null);
  const proposalForms = useProposalForms(initialId);
  const [formErrors, setFormErrors] = useState({});
  const formFacts = useMemo(() => proposalFacts({ fundingSource: form.fundingSource, departments: form.departments, submissionRoute: 'UPLOAD' }), [form.fundingSource, form.departments]);
  const placedForms = useMemo(() => applicableForms(proposalForms.forms, formFacts), [proposalForms.forms, formFacts]);
  const setFormAnswers = (formId, next) => {
    setForm((f) => ({ ...f, formAnswers: { ...(f.formAnswers || {}), [formId]: next } }));
    setFormErrors((e) => (e[formId] ? { ...e, [formId]: undefined } : e));
  };

  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined })); };
  const piName = `${user?.givenName || ''} ${user?.familyName || ''}`.trim();

  // Institution questions and the ways it accepts proposals.
  useEffect(() => {
    fetch('/api/proposals/questions', { credentials: 'include' }).then((r) => r.json()).then((json) => {
      if (!json?.success) return;
      setQuestions((q) => (q.snapshot
        ? { ...q, institutionName: json.institutionName, routes: json.routes }
        : { list: json.questions || [], institutionName: json.institutionName, routes: json.routes, snapshot: false }));
    }).catch(() => {});
    fetch('/api/ethics/applications?mine=1', { credentials: 'include' }).then((r) => r.json()).then((json) => {
      if (json?.success) setEthicsApps((json.applications || []).filter((a) => a.status !== 'DRAFT' && a.status !== 'WITHDRAWN'));
    }).catch(() => {});
  }, []);

  // Revision versions (#239): what the office asked for, and the researcher's answers.
  const revision = useProposalVersions(status === 'REVISION_REQUESTED' ? id : null);
  const [responses, setResponses] = useState(null);
  useEffect(() => {
    if (revision.pendingRevision) setResponses((r) => r ?? (revision.draftResponses || {}));
  }, [revision.pendingRevision]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reopen a draft or a proposal returned for revisions.
  const load = useCallback(async (pid) => {
    try {
      const res = await fetch(`/api/proposals/${pid}`, { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Could not open this proposal');
      const p = json.proposal;
      if (p.submissionRoute !== 'UPLOAD') { router.replace(`/researcher/projects/proposals/create?id=${pid}`); return; }
      if (!['DRAFT', 'REVISION_REQUESTED'].includes(p.status)) { router.replace(`/researcher/projects/proposals/view/${pid}`); return; }
      setForm({
        title: p.title || '', abstract: p.abstract || '', departments: p.departments || [], startDate: day(p.startDate), endDate: day(p.endDate),
        coInvestigators: Array.isArray(p.coInvestigators) ? p.coInvestigators : [],
        fundingSource: p.fundingSource || '', fundingInstitution: p.fundingInstitution || '',
        totalBudgetAmount: p.totalBudgetAmount ?? '', budgetCurrency: p.budgetCurrency || 'USD',
        ethicsChoice: p.linkedEthicsApplicationId ? 'link' : p.ethicsApprovalStatus === 'Not Required' ? 'none' : 'pending',
        linkedEthicsApplicationId: p.linkedEthicsApplicationId || '',
        ethicsExemptionReason: p.ethicsExemptionReason || '',
        customAnswers: p.customAnswers && typeof p.customAnswers === 'object' ? p.customAnswers : {},
      });
      setDoc(p.proposalDocument || null);
      setStatus(p.status);
      if (p.status !== 'DRAFT' && Array.isArray(p.customQuestions)) {
        setQuestions((q) => ({ ...q, list: p.customQuestions, snapshot: true }));
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [router]);
  useEffect(() => { if (id && loading) load(id); }, [id, loading, load]);

  const chooseFile = async (file) => {
    if (!file) return;
    const check = checkProposalDocument(file.name, file.size);
    if (!check.ok) { setErrors((e) => ({ ...e, document: check.error })); return; }
    setErrors((e) => ({ ...e, document: undefined }));
    setDoc(file);
    setReading(true);
    try {
      const title = await extractDocumentTitle(await file.arrayBuffer(), file.name);
      if (title && !form.title.trim()) { set('title', title); setTitleHint('Filled from your document. Check it.'); }
      else if (!title && !form.title.trim()) setTitleHint('We could not find a title in the document. Type it here.');
    } finally {
      setReading(false);
    }
  };

  const ethicsApp = ethicsApps.find((a) => a.id === form.linkedEthicsApplicationId);
  const proposalData = useMemo(() => ({
    submissionRoute: 'UPLOAD',
    title: form.title.trim(),
    abstract: form.abstract,
    principalInvestigator: piName || user?.email || '',
    principalInvestigatorOrcid: user?.orcidId || null,
    coInvestigators: form.coInvestigators,
    departments: form.departments,
    startDate: form.startDate || null,
    endDate: form.endDate || null,
    fundingSource: form.fundingSource || null,
    fundingInstitution: form.fundingInstitution || null,
    totalBudgetAmount: form.totalBudgetAmount === '' ? null : form.totalBudgetAmount,
    budgetCurrency: form.budgetCurrency || 'USD',
    ethicsApprovalStatus: form.ethicsChoice === 'link' ? (ethicsApp?.status === 'APPROVED' ? 'Approved' : 'Submitted') : form.ethicsChoice === 'none' ? 'Not Required' : 'Pending',
    linkedEthicsApplicationId: form.ethicsChoice === 'link' ? form.linkedEthicsApplicationId || null : null,
    ethicsExemptionReason: form.ethicsChoice === 'none' ? (form.ethicsExemptionReason || '').trim() : null,
    milestones: [], deliverables: [], researchAreas: [],
    customAnswers: Object.fromEntries(Object.entries(form.customAnswers || {}).filter(([, v]) => !isFile(v))),
    revisionResponses: responses || undefined,
  }), [form, piName, user, ethicsApp, responses]);

  const save = async (nextStatus) => {
    const body = new FormData();
    // Institution forms (#254): files chosen in them go as formFile_<token>.
    const sentForms = form.formAnswers ? takeOutAllFiles(form.formAnswers) : null;
    body.append('proposalData', JSON.stringify({ ...proposalData, status: nextStatus, formAnswers: sentForms?.formAnswers }));
    (sentForms?.files || []).forEach(({ token, file }) => body.append(`formFile_${token}`, file));
    if (isFile(doc)) body.append('proposalDocument', doc);
    Object.entries(form.customAnswers || {}).forEach(([qid, v]) => { if (isFile(v)) body.append(`customFile_${qid}`, v); });
    const res = await fetch(id ? `/api/proposals/${id}` : '/api/proposals', { method: id ? 'PUT' : 'POST', body, credentials: 'include' });
    const json = await res.json().catch(() => ({}));
    if (json.formErrors) setFormErrors(json.formErrors);
    if (!res.ok || json.success === false) throw new Error(json.error || 'Could not save the proposal');
    const pid = json.proposal?.id || id;
    const stored = json.proposal?.formAnswers;
    if (stored) {
      setForm((f) => (f.formAnswers ? { ...f, formAnswers: Object.fromEntries(Object.entries(f.formAnswers).map(([fid, a]) => [fid, replaceSentFiles(a, stored[fid])])) } : f));
    }
    if (!id && pid) { setId(pid); router.replace(`/researcher/projects/proposals/upload?id=${pid}`); }
    // Files are stored now: reload what the server saved.
    const fresh = await fetch(`/api/proposals/${pid}`, { credentials: 'include' }).then((r) => r.json()).catch(() => null);
    if (fresh?.proposal) {
      setDoc(fresh.proposal.proposalDocument || null);
      setForm((f) => ({ ...f, customAnswers: fresh.proposal.customAnswers || {} }));
    }
    return pid;
  };

  const saveDraft = async () => {
    if (!form.title.trim()) { setErrors({ title: 'Add a title to save a draft.' }); return; }
    setBusy(true); setError('');
    try { await save(status === 'REVISION_REQUESTED' ? 'REVISION_REQUESTED' : 'DRAFT'); setToast('Draft saved.'); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  // Requested changes (#264), ticked off from the edits against the version sent back.
  const base = revision.pendingRevision?.baseSnapshot || {};
  const revisionStatuses = revision.pendingRevision
    ? itemStatuses(revision.pendingRevision.items || [], base, {
      ...base,
      title: form.title,
      abstract: form.abstract,
      departments: form.departments,
      startDate: form.startDate,
      endDate: form.endDate,
      coInvestigators: form.coInvestigators,
      fundingSource: form.fundingSource,
      fundingInstitution: form.fundingInstitution,
      totalBudgetAmount: form.totalBudgetAmount === '' ? null : form.totalBudgetAmount,
      budgetCurrency: form.budgetCurrency,
      ethicsApprovalStatus: form.ethicsChoice === 'none' ? 'Not Required' : form.ethicsChoice === 'pending' ? 'Pending' : base.ethicsApprovalStatus,
      ethicsExemptionReason: form.ethicsChoice === 'none' ? form.ethicsExemptionReason : '',
      customAnswers: form.customAnswers,
      proposalDocument: doc || base.proposalDocument,
    })
    : [];

  const submit = async () => {
    const v = validateUploadSubmission({ ...form, hasDocument: Boolean(doc) });
    const asSaved = Object.fromEntries(Object.entries(form.customAnswers || {}).map(([k, x]) => [k, isFile(x) ? { fileName: x.name } : x]));
    const q = validateAnswers(questions.list || [], asSaved);
    setErrors(Object.fromEntries(v.errors.map((e) => [e.field, e.message])));
    setQuestionErrors(Object.fromEntries(q.errors.map((e) => [e.id, e.message])));
    const fErr = checkFormsInBrowser(placedForms, form.formAnswers, formFacts);
    setFormErrors(fErr);
    const formProblems = placedForms.filter((f) => fErr[f.formId]).map((f) => `Complete "${f.name}" (${Object.keys(fErr[f.formId]).length} to fix).`);
    if (!v.ok || !q.ok || formProblems.length) {
      setError(`Before submitting: ${[...v.errors.map((e) => e.message), ...q.errors.map((e) => e.message), ...formProblems].join(' ')}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setBusy(true); setError('');
    try {
      const pid = await save('UNDER_REVIEW');
      const res = await fetch(`/api/proposals/${pid}/submit`, { method: 'POST', credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Saved, but it could not be sent for review. Try Submit again.');
      fetch('/api/notifications', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'PROPOSAL_REVIEW_REQUEST', title: 'New Proposal Submitted for Review',
          message: `A new proposal "${form.title}" has been submitted by ${piName || 'a researcher'} and requires review.`,
          recipientRole: 'RESEARCH_ADMIN', metadata: { proposalId: pid, proposalTitle: form.title, submitterId: user?.id },
        }),
      }).catch(() => {});
      setSubmitted({ id: pid, title: form.title });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const addCo = () => {
    if (!coName.trim()) return;
    set('coInvestigators', [...form.coInvestigators, { name: coName.trim(), email: coEmail.trim() || null, role: 'Co-investigator' }]);
    setCoName(''); setCoEmail('');
  };

  const crumbs = [{ label: 'Home', icon: <HomeIcon sx={{ fontSize: 16 }} />, path: '/researcher' }, { label: 'Proposals', path: '/researcher/projects/proposals/list' }];
  const uploadClosed = questions.routes && questions.routes.upload === false && !id;

  if (isLoading || loading) return <Box sx={{ py: 10, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box>;

  return (
    <Box sx={{ bgcolor: '#f8fafc', minHeight: '100vh', pb: submitted ? 4 : 12 }}>
      <PageHeader
        title={submitted ? 'Proposal submitted' : id ? 'Uploaded proposal' : 'New proposal: upload a file'}
        description={submitted ? 'What happens next' : 'Upload your proposal and answer a few questions.'}
        icon={<UploadIcon sx={{ fontSize: 30 }} />}
        breadcrumbs={crumbs}
      />
      <Container maxWidth="md" sx={{ py: 4 }}>
        {submitted ? (
          <Paper sx={cardSx}>
            <Stack direction="row" spacing={2} alignItems="center">
              <DoneIcon sx={{ fontSize: 52, color: '#047857' }} />
              <Box>
                <Typography sx={{ fontWeight: 800, fontSize: '1.4rem', color: INK }}>Proposal submitted for review</Typography>
                <Typography color="text.secondary">{submitted.title}</Typography>
              </Box>
            </Stack>
            <Box component="ol" sx={{ pl: 2.5, mt: 3, mb: 3, '& li': { mb: 1.25 } }}>
              <li><strong>Research office screening.</strong> They check the document and your answers.</li>
              <li><strong>Review.</strong> Reviewers read the uploaded proposal. You get a notification at each step.</li>
              <li><strong>Decision.</strong> Once approved, it moves to the Grant Tracker.</li>
            </Box>
            <Stack direction="row" spacing={1.25}>
              <Button variant="contained" disableElevation onClick={() => router.push(`/researcher/projects/proposals/view/${submitted.id}`)} sx={{ ...btn, bgcolor: PURPLE }}>View proposal</Button>
              <Button variant="outlined" onClick={() => router.push('/researcher/projects/proposals/list')} sx={{ ...btn, color: PURPLE, borderColor: PURPLE }}>Back to my proposals</Button>
            </Stack>
          </Paper>
        ) : uploadClosed ? (
          <Alert severity="info" action={<Button size="small" onClick={() => router.push('/researcher/projects/proposals/create')}>Open the form</Button>}>
            Your institution asks for proposals to be written in the proposal form.
          </Alert>
        ) : (
          <Stack spacing={2.5}>
            {error ? <Alert severity="error" onClose={() => setError('')}>{error}</Alert> : null}
            {status === 'REVISION_REQUESTED' && !revision.pendingRevision ? <Alert severity="warning">The research office asked for revisions. Update the document or the details, then submit again.</Alert> : null}
            <RevisionChecklist
              pending={revision.pendingRevision}
              statuses={revisionStatuses}
              notes={responses || {}}
              onNotesChange={setResponses}
            />

            <Section n={1} title="Proposal document" hint="The full proposal reviewers will read. PDF or Word, up to 25 MB.">
              {doc ? (
                <Stack direction="row" spacing={1.5} alignItems="center" sx={{ p: 1.5, borderRadius: 2, border: `1px solid ${alpha(PURPLE, 0.35)}`, bgcolor: alpha(PURPLE, 0.04) }}>
                  <FileIcon sx={{ color: PURPLE, fontSize: 32 }} />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 700 }} noWrap>{isFile(doc) ? doc.name : doc.originalName || doc.fileName}</Typography>
                    <Typography variant="caption" color="text.secondary">{[sizeLabel(doc.size), isFile(doc) ? 'uploads when you save or submit' : 'saved'].filter(Boolean).join(' · ')}</Typography>
                  </Box>
                  {reading ? <CircularProgress size={18} sx={{ color: PURPLE }} /> : null}
                  <Button component="label" sx={{ ...btn, color: PURPLE }}>Replace<input hidden type="file" accept={UPLOAD_DOCUMENT_ACCEPT} onChange={(e) => { chooseFile(e.target.files?.[0]); e.target.value = ''; }} /></Button>
                </Stack>
              ) : (
                <Box
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); chooseFile(e.dataTransfer.files?.[0]); }}
                  sx={{ border: `2px dashed ${errors.document ? '#ef4444' : '#cbd5e1'}`, borderRadius: 2.5, p: 4, textAlign: 'center' }}
                >
                  <UploadIcon sx={{ fontSize: 36, color: alpha(PURPLE, 0.7) }} />
                  <Typography color="text.secondary" sx={{ my: 1 }}>Drag the file here, or</Typography>
                  <Button component="label" variant="contained" disableElevation sx={{ ...btn, bgcolor: PURPLE }}>
                    Choose file<input hidden type="file" accept={UPLOAD_DOCUMENT_ACCEPT} onChange={(e) => { chooseFile(e.target.files?.[0]); e.target.value = ''; }} />
                  </Button>
                </Box>
              )}
              {errors.document ? <Typography variant="body2" color="error">{errors.document}</Typography> : null}
            </Section>

            <Section n={2} title="About the project">
              <TextField label="Project title *" value={form.title} onChange={(e) => { set('title', e.target.value); setTitleHint(''); }} error={Boolean(errors.title)} helperText={errors.title || titleHint || ' '} sx={focusSx} />
              <TextField label="Short summary" helperText="Shown on the review queue. A few sentences." multiline minRows={3} value={form.abstract} onChange={(e) => set('abstract', e.target.value)} sx={focusSx} />
              <TextField label="Principal investigator" value={piName || user?.email || ''} disabled helperText="You. To submit for someone else, use the proposal form." />
              <Autocomplete
                multiple freeSolo options={DEPARTMENTS} value={form.departments}
                onChange={(_, v) => set('departments', [...new Set(v.map((x) => String(x).trim()).filter(Boolean))])}
                renderTags={(value, getTagProps) => value.map((option, index) => <Chip {...getTagProps({ index })} key={option} label={option} size="small" />)}
                renderInput={(params) => <TextField {...params} label="Department *" error={Boolean(errors.departments)} helperText={errors.departments || 'Pick or type one'} sx={focusSx} />}
              />
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField type="date" label="Start date *" InputLabelProps={{ shrink: true }} value={form.startDate} onChange={(e) => set('startDate', e.target.value)} error={Boolean(errors.startDate)} helperText={errors.startDate || ' '} sx={{ ...focusSx, flex: 1 }} />
                <TextField type="date" label="End date *" InputLabelProps={{ shrink: true }} value={form.endDate} onChange={(e) => set('endDate', e.target.value)} error={Boolean(errors.endDate)} helperText={errors.endDate || ' '} sx={{ ...focusSx, flex: 1 }} />
              </Stack>
              <Box>
                <Typography variant="body2" sx={{ fontWeight: 700, color: INK, mb: 1 }}>Co-investigators</Typography>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: form.coInvestigators.length ? 1.5 : 0 }}>
                  {form.coInvestigators.map((c, i) => (
                    <Chip key={`${c.name}-${i}`} label={c.email ? `${c.name} · ${c.email}` : c.name} onDelete={() => set('coInvestigators', form.coInvestigators.filter((_, j) => j !== i))} deleteIcon={<RemoveIcon />} />
                  ))}
                </Stack>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                  <TextField size="small" label="Name" value={coName} onChange={(e) => setCoName(e.target.value)} sx={{ ...focusSx, flex: 1 }} />
                  <TextField size="small" label="Email (optional)" value={coEmail} onChange={(e) => setCoEmail(e.target.value)} sx={{ ...focusSx, flex: 1 }} />
                  <Button startIcon={<AddIcon />} onClick={addCo} disabled={!coName.trim()} sx={{ ...btn, color: PURPLE }}>Add</Button>
                </Stack>
              </Box>
            </Section>

            <Section n={3} title="Funding and ethics">
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField select label="Funding type" value={form.fundingSource} onChange={(e) => set('fundingSource', e.target.value)} sx={{ ...focusSx, flex: 1 }}>
                  <MenuItem value="">Not decided yet</MenuItem>
                  {FUNDING_SOURCES.map((f) => <MenuItem key={f} value={f}>{f}</MenuItem>)}
                </TextField>
                <TextField label="Funder" placeholder="e.g. the funding body's name" value={form.fundingInstitution} onChange={(e) => set('fundingInstitution', e.target.value)} sx={{ ...focusSx, flex: 1 }} />
              </Stack>
              <Stack direction="row" spacing={2}>
                <TextField
                  label="Total budget" type="number" value={form.totalBudgetAmount} onChange={(e) => set('totalBudgetAmount', e.target.value)} sx={{ ...focusSx, flex: 2 }}
                  InputProps={{ startAdornment: <InputAdornment position="start">{CURRENCIES.find((c) => c.code === form.budgetCurrency)?.symbol || ''}</InputAdornment> }}
                />
                <TextField select label="Currency" value={form.budgetCurrency} onChange={(e) => set('budgetCurrency', e.target.value)} sx={{ ...focusSx, flex: 1 }}>
                  {CURRENCIES.map((c) => <MenuItem key={c.code} value={c.code}>{c.code}</MenuItem>)}
                </TextField>
              </Stack>
              <Box>
                <Typography variant="body2" sx={{ fontWeight: 700, color: INK }}>Ethics approval</Typography>
                <RadioGroup row value={form.ethicsChoice} onChange={(e) => set('ethicsChoice', e.target.value)}>
                  {ETHICS_CHOICES.map((c) => <FormControlLabel key={c.value} value={c.value} control={<Radio sx={{ '&.Mui-checked': { color: PURPLE } }} />} label={c.label} />)}
                </RadioGroup>
                {form.ethicsChoice === 'none' ? (
                  <TextField
                    fullWidth
                    multiline
                    minRows={2}
                    label="Why is ethics review not needed?"
                    placeholder="e.g. desk review of published, anonymised data; no participants or personal data"
                    value={form.ethicsExemptionReason || ''}
                    onChange={(e) => set('ethicsExemptionReason', e.target.value)}
                    helperText="The research office sees this reason and may ask for an ethics review anyway."
                    sx={{ ...focusSx, mt: 1 }}
                  />
                ) : null}
                {form.ethicsChoice === 'link' ? (
                  <TextField select fullWidth label="Ethics application" value={form.linkedEthicsApplicationId} onChange={(e) => set('linkedEthicsApplicationId', e.target.value)} helperText={ethicsApps.length ? ' ' : 'You have no submitted ethics applications yet.'} sx={{ ...focusSx, mt: 1 }}>
                    {ethicsApps.map((a) => <MenuItem key={a.id} value={a.id}>{[a.referenceNumber, a.title].filter(Boolean).join(' · ')} ({String(a.status).toLowerCase().replace(/_/g, ' ')})</MenuItem>)}
                  </TextField>
                ) : null}
              </Box>
            </Section>

            {placedForms.length ? (
              <ProposalFormsFields forms={placedForms} answers={form.formAnswers || {}} onChange={setFormAnswers} errors={formErrors} facts={formFacts} />
            ) : null}

            {questions.list.length ? (
              <ProposalQuestionFields
                questions={questions.list} institutionName={questions.institutionName} answers={form.customAnswers} errors={questionErrors}
                onChange={(next) => { set('customAnswers', next); if (Object.keys(questionErrors).length) setQuestionErrors({}); }}
              />
            ) : null}
          </Stack>
        )}
      </Container>

      {!submitted && !uploadClosed ? (
        <Box sx={{ position: 'fixed', left: 0, right: 0, bottom: 0, bgcolor: 'white', borderTop: '1px solid', borderColor: 'divider', boxShadow: '0 -8px 24px rgba(15,23,42,0.06)', zIndex: 10 }}>
          <Container maxWidth="md" sx={{ py: 1.5, display: 'flex', alignItems: 'center', gap: 1.25 }}>
            <Button onClick={() => router.push('/researcher/projects/proposals/list')} sx={{ ...btn, color: '#475569' }}>Cancel</Button>
            <Box sx={{ flex: 1 }} />
            <Button variant="outlined" startIcon={<SaveIcon />} disabled={busy} onClick={saveDraft} sx={{ ...btn, color: PURPLE, borderColor: PURPLE }}>Save draft</Button>
            <Button variant="contained" disableElevation startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <SubmitIcon />} disabled={busy} onClick={submit} sx={{ ...btn, bgcolor: PURPLE, '&:hover': { bgcolor: '#7a5aad' } }}>Submit for review</Button>
          </Container>
        </Box>
      ) : null}

      <Snackbar open={Boolean(toast)} autoHideDuration={3000} onClose={() => setToast('')} message={toast} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} />
    </Box>
  );
}

export default function UploadProposalPageWrapper() {
  return (
    <Suspense fallback={<Box sx={{ py: 10, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box>}>
      <UploadProposalPage />
    </Suspense>
  );
}
