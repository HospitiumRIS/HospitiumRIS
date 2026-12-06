'use client';

/**
 * Administration → Proposal form (#228): the research office adds the institution's own
 * questions to project proposals. Researchers answer them in the proposal form's Review
 * step; required ones must be answered before submitting. Proposals already submitted
 * keep the questions they were asked.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, CircularProgress, Container, FormControlLabel, IconButton, MenuItem, Paper, Stack, Switch, TextField,
  Tooltip, Typography, alpha,
} from '@mui/material';
import {
  Add as AddIcon,
  ArrowDownward as DownIcon,
  ArrowUpward as UpIcon,
  DeleteOutline as RemoveIcon,
  Home as HomeIcon,
  QuestionAnswer as QuestionsIcon,
  RestartAlt as ResetIcon,
  Save as SaveIcon,
} from '@mui/icons-material';
import PageHeader from '@/components/common/PageHeader';
import { ProposalQuestionFields } from '@/components/Proposals/ProposalQuestions';
import { MAX_QUESTIONS, QUESTION_TYPES, QUESTION_TYPE_LABELS, normalizeQuestions, questionSetErrors } from '@/lib/proposal-questions';

const PURPLE = '#8b6cbc';
const INK = '#1e293b';
const btn = { textTransform: 'none', fontWeight: 700 };
const whiteBtn = { ...btn, bgcolor: 'white', color: PURPLE, '&:hover': { bgcolor: '#f5f5f5' } };
const cardSx = { p: { xs: 2, md: 2.5 }, borderRadius: 2.5, border: '1px solid', borderColor: 'divider', boxShadow: 'none' };
const focusSx = { '& .MuiOutlinedInput-root.Mui-focused fieldset': { borderColor: PURPLE }, '& .MuiInputLabel-root.Mui-focused': { color: PURPLE } };
const newId = () => `q_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const blank = () => ({ id: newId(), label: '', help: '', type: 'text', required: false, options: [], followUp: null });

function QuestionEditor({ q, index, count, onChange, onMove, onRemove }) {
  const set = (patch) => onChange({ ...q, ...patch });
  return (
    <Paper sx={{ ...cardSx, p: 2 }}>
      <Stack spacing={1.75}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} alignItems={{ md: 'flex-start' }}>
          <TextField label={`Question ${index + 1}`} value={q.label} onChange={(e) => set({ label: e.target.value })} fullWidth sx={focusSx} inputProps={{ maxLength: 200 }} />
          <TextField
            select label="Answer type" value={q.type} sx={{ ...focusSx, minWidth: 200 }}
            onChange={(e) => set({ type: e.target.value, options: e.target.value === 'select' ? (q.options.length ? q.options : ['', '']) : [], followUp: e.target.value === 'yesno' ? q.followUp : null })}
          >
            {QUESTION_TYPES.map((t) => <MenuItem key={t} value={t}>{QUESTION_TYPE_LABELS[t]}</MenuItem>)}
          </TextField>
          <Stack direction="row" spacing={0.25} alignItems="center" sx={{ pt: { md: 1 } }}>
            <Tooltip title="Move up"><span><IconButton size="small" disabled={index === 0} onClick={() => onMove(-1)} aria-label="Move up"><UpIcon fontSize="small" /></IconButton></span></Tooltip>
            <Tooltip title="Move down"><span><IconButton size="small" disabled={index === count - 1} onClick={() => onMove(1)} aria-label="Move down"><DownIcon fontSize="small" /></IconButton></span></Tooltip>
            <Tooltip title="Remove question"><IconButton size="small" onClick={onRemove} aria-label="Remove question" sx={{ color: '#b91c1c' }}><RemoveIcon fontSize="small" /></IconButton></Tooltip>
          </Stack>
        </Stack>
        <TextField label="Help text (optional)" value={q.help} onChange={(e) => set({ help: e.target.value })} fullWidth size="small" sx={focusSx} inputProps={{ maxLength: 500 }} />

        {q.type === 'select' ? (
          <Box>
            <Typography variant="body2" sx={{ fontWeight: 700, color: INK, mb: 1 }}>Options</Typography>
            <Stack spacing={1}>
              {q.options.map((o, i) => (
                <Stack key={i} direction="row" spacing={1} alignItems="center">
                  <TextField size="small" value={o} placeholder={`Option ${i + 1}`} onChange={(e) => set({ options: q.options.map((x, j) => (j === i ? e.target.value : x)) })} sx={{ ...focusSx, flex: 1 }} />
                  <IconButton size="small" aria-label="Remove option" onClick={() => set({ options: q.options.filter((_, j) => j !== i) })}><RemoveIcon fontSize="small" /></IconButton>
                </Stack>
              ))}
              <Button size="small" startIcon={<AddIcon />} onClick={() => set({ options: [...q.options, ''] })} sx={{ ...btn, color: PURPLE, alignSelf: 'flex-start' }}>Add option</Button>
            </Stack>
          </Box>
        ) : null}

        {q.type === 'yesno' ? (
          <Box>
            <FormControlLabel
              control={<Checkbox checked={Boolean(q.followUp)} onChange={(e) => set({ followUp: e.target.checked ? { label: '', required: true } : null })} sx={{ '&.Mui-checked': { color: PURPLE } }} />}
              label="When the answer is Yes, ask a follow-up question"
            />
            {q.followUp ? (
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }} sx={{ pl: { sm: 4 } }}>
                <TextField size="small" label="Follow-up question" value={q.followUp.label} onChange={(e) => set({ followUp: { ...q.followUp, label: e.target.value } })} sx={{ ...focusSx, flex: 1 }} />
                <FormControlLabel control={<Checkbox checked={q.followUp.required} onChange={(e) => set({ followUp: { ...q.followUp, required: e.target.checked } })} sx={{ '&.Mui-checked': { color: PURPLE } }} />} label="Required" />
              </Stack>
            ) : null}
          </Box>
        ) : null}

        <FormControlLabel
          control={<Switch checked={q.required} onChange={(e) => set({ required: e.target.checked })} sx={{ '& .Mui-checked': { color: `${PURPLE} !important` }, '& .Mui-checked + .MuiSwitch-track': { bgcolor: `${PURPLE} !important` } }} />}
          label={q.required ? 'Required: researchers must answer before submitting' : 'Optional'}
        />
      </Stack>
    </Paper>
  );
}

export default function ProposalFormSettingsPage() {
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [institutionName, setInstitutionName] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [previewAnswers, setPreviewAnswers] = useState({});
  // Ways researchers may submit (#229)
  const [savedRoutes, setSavedRoutes] = useState(null);
  const [routes, setRoutes] = useState(null);
  // Ethics gate (#232): WARN or BLOCK approval without ethics clearance.
  const [savedGate, setSavedGate] = useState('WARN');
  const [ethicsGate, setEthicsGate] = useState('WARN');

  const load = useCallback(async () => {
    try {
      setError('');
      const res = await fetch('/api/institution/proposal-form', { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Could not load the proposal questions');
      setSaved(json.questions);
      setDraft(json.questions);
      setSavedRoutes(json.routes);
      setRoutes(json.routes);
      setSavedGate(json.ethicsGate || 'WARN');
      setEthicsGate(json.ethicsGate || 'WARN');
      setInstitutionName(json.institution?.name || null);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const dirty = useMemo(() => Boolean(draft && saved && (JSON.stringify(draft) !== JSON.stringify(saved) || JSON.stringify(routes) !== JSON.stringify(savedRoutes) || ethicsGate !== savedGate)), [draft, saved, routes, savedRoutes, ethicsGate, savedGate]);
  const noRoute = routes && !routes.form && !routes.upload;
  const cleaned = useMemo(() => normalizeQuestions(draft || []), [draft]);
  const problems = useMemo(() => questionSetErrors(cleaned), [cleaned]);
  const unnamed = (draft || []).filter((q) => !q.label.trim()).length;

  const save = async () => {
    setSaving(true); setError(''); setNotice('');
    try {
      const res = await fetch('/api/institution/proposal-form', {
        method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ questions: cleaned, routes, ethicsGate }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Could not save');
      setSaved(json.questions);
      setDraft(json.questions);
      setSavedRoutes(json.routes);
      setRoutes(json.routes);
      setSavedGate(json.ethicsGate || 'WARN');
      setEthicsGate(json.ethicsGate || 'WARN');
      setNotice(json.message || 'Saved.');
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const update = (i, q) => setDraft((d) => d.map((x, j) => (j === i ? q : x)));
  const move = (i, dir) => setDraft((d) => { const a = [...d]; const j = i + dir; [a[i], a[j]] = [a[j], a[i]]; return a; });
  const remove = (i) => setDraft((d) => d.filter((_, j) => j !== i));

  return (
    <Box sx={{ bgcolor: '#f8fafc', minHeight: '100vh' }}>
      <PageHeader
        title="Proposal form"
        description="Choose how researchers submit project proposals, and add your institution's own questions."
        icon={<QuestionsIcon sx={{ fontSize: 32 }} />}
        breadcrumbs={[
          { label: 'Home', icon: <HomeIcon sx={{ fontSize: 16 }} />, path: '/institution' },
          { label: 'Administration' },
        ]}
        actionButton={(
          <Stack direction="row" spacing={1}>
            <Button variant="contained" startIcon={<ResetIcon />} disabled={!dirty || saving} onClick={() => { setDraft(saved); setRoutes(savedRoutes); setEthicsGate(savedGate); }} sx={whiteBtn}>Discard changes</Button>
            <Button variant="contained" startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <SaveIcon />} disabled={!dirty || saving || problems.length > 0 || noRoute} onClick={save} sx={whiteBtn}>Save</Button>
          </Stack>
        )}
      />

      <Container maxWidth={false} sx={{ py: 4, maxWidth: '1400px', mx: 'auto' }}>
        {error ? <Alert severity="error" sx={{ mb: 2 }} action={<Button size="small" onClick={load}>Retry</Button>}>{error}</Alert> : null}
        {notice ? <Alert severity="success" sx={{ mb: 2 }} onClose={() => setNotice('')}>{notice}</Alert> : null}
        {!draft && !error ? <Box sx={{ py: 10, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box> : null}

        {draft ? (
          <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 420px' }, alignItems: 'start' }}>
            <Stack spacing={2}>
              {routes ? (
                <Paper sx={cardSx}>
                  <Typography sx={{ fontWeight: 800, color: INK }}>How researchers can submit</Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>Both go to the same review. Drafts already started keep the way they were started.</Typography>
                  {[
                    { key: 'form', title: 'Fill in the form', text: 'The full 7-step proposal form in Hospitium.' },
                    { key: 'upload', title: 'Upload a proposal file', text: 'A PDF or Word document plus a short form: title, summary, department, dates, team, funding and ethics.' },
                  ].map((r) => (
                    <FormControlLabel
                      key={r.key}
                      sx={{ display: 'flex', alignItems: 'flex-start', ml: 0, py: 0.75 }}
                      control={<Switch checked={Boolean(routes[r.key])} onChange={(e) => setRoutes((x) => ({ ...x, [r.key]: e.target.checked }))} sx={{ mt: -0.5, '& .Mui-checked': { color: `${PURPLE} !important` }, '& .Mui-checked + .MuiSwitch-track': { bgcolor: `${PURPLE} !important` } }} />}
                      label={<Box><Typography sx={{ fontWeight: 700, color: INK }}>{r.title}</Typography><Typography variant="body2" color="text.secondary">{r.text}</Typography></Box>}
                    />
                  ))}
                  {noRoute ? <Alert severity="error" sx={{ mt: 1 }}>Keep at least one way to submit.</Alert> : null}
                </Paper>
              ) : null}

              <Paper sx={cardSx}>
                <Typography sx={{ fontWeight: 800, color: INK }}>Ethics clearance and approval</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                  Proposals and projects always show a warning when ethics approval is missing, pending, has open conditions, has expired or expires within 60 days.
                </Typography>
                <FormControlLabel
                  sx={{ display: 'flex', alignItems: 'flex-start', ml: 0, py: 0.75 }}
                  control={<Switch checked={ethicsGate === 'BLOCK'} onChange={(e) => setEthicsGate(e.target.checked ? 'BLOCK' : 'WARN')} sx={{ mt: -0.5, '& .Mui-checked': { color: `${PURPLE} !important` }, '& .Mui-checked + .MuiSwitch-track': { bgcolor: `${PURPLE} !important` } }} />}
                  label={<Box><Typography sx={{ fontWeight: 700, color: INK }}>Require ethics clearance before approval</Typography><Typography variant="body2" color="text.secondary">When on, the research office cannot approve a proposal until an approved ethics application is linked or the study is marked as not requiring ethics review. When off, it only warns.</Typography></Box>}
                />
              </Paper>

              <Paper sx={cardSx}>
                <Typography sx={{ fontWeight: 800, color: INK }}>Your questions</Typography>
                <Typography variant="body2" color="text.secondary">
                  {draft.length ? `${draft.length} question${draft.length === 1 ? '' : 's'} · ${draft.filter((q) => q.required).length} required. ` : 'No questions yet. '}
                  They appear in the Review step of the proposal form and on the upload form. Changes apply to drafts and new proposals; proposals already submitted keep the questions they were asked.
                </Typography>
              </Paper>

              {draft.map((q, i) => (
                <QuestionEditor key={q.id} q={q} index={i} count={draft.length} onChange={(next) => update(i, next)} onMove={(dir) => move(i, dir)} onRemove={() => remove(i)} />
              ))}

              {problems.length ? <Alert severity="warning">{problems.join(' ')}</Alert> : null}
              {unnamed ? <Alert severity="info">{unnamed} question{unnamed === 1 ? ' has' : 's have'} no wording yet and will not be saved.</Alert> : null}

              <Button
                variant="outlined" startIcon={<AddIcon />} disabled={draft.length >= MAX_QUESTIONS}
                onClick={() => setDraft((d) => [...d, blank()])}
                sx={{ ...btn, alignSelf: 'flex-start', color: PURPLE, borderColor: alpha(PURPLE, 0.5), borderStyle: 'dashed' }}
              >
                Add question
              </Button>
            </Stack>

            <Box sx={{ position: { lg: 'sticky' }, top: { lg: 16 } }}>
              <Typography variant="caption" sx={{ display: 'block', fontWeight: 800, letterSpacing: '0.08em', color: PURPLE, mb: 1 }}>PREVIEW: WHAT RESEARCHERS SEE</Typography>
              {cleaned.length ? (
                <ProposalQuestionFields questions={cleaned} institutionName={institutionName} answers={previewAnswers} onChange={setPreviewAnswers} />
              ) : (
                <Paper sx={cardSx}><Typography variant="body2" color="text.secondary">Add a question to see how it looks in the proposal form.</Typography></Paper>
              )}
            </Box>
          </Box>
        ) : null}
      </Container>
    </Box>
  );
}
