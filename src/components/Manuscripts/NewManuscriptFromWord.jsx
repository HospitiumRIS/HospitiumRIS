'use client';

/**
 * Start a manuscript from a Word document (#270).
 *
 * NewManuscriptChooser: "New Manuscript" → Blank manuscript (today's flow) or Upload a
 * Word document. ManuscriptFromWordDialog: upload the .docx → the server converts it
 * and creates a draft → check the title, type and field → open the editor.
 */
import React, { useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  MenuItem,
  Stack,
  TextField,
  Typography,
  alpha,
} from '@mui/material';
import {
  Close as CloseIcon,
  Description as WordIcon,
  NoteAdd as BlankIcon,
  UploadFile as UploadIcon,
  WarningAmber as WarnIcon,
} from '@mui/icons-material';

const PURPLE = '#8b6cbc';
const INK = '#1e293b';
const MAX_BYTES = 25 * 1024 * 1024;

function ChoiceCard({ icon, title, text, onClick }) {
  return (
    <Box
      component="button"
      type="button"
      onClick={onClick}
      sx={{
        flex: 1, textAlign: 'left', p: 2.5, borderRadius: 2.5, cursor: 'pointer', bgcolor: 'white',
        border: '1px solid', borderColor: 'divider', font: 'inherit',
        transition: 'all 0.15s', '&:hover': { borderColor: PURPLE, boxShadow: `0 6px 18px ${alpha(PURPLE, 0.15)}` },
        '&:focus-visible': { outline: `2px solid ${PURPLE}`, outlineOffset: 2 },
      }}
    >
      <Box sx={{ width: 44, height: 44, borderRadius: 2, display: 'grid', placeItems: 'center', bgcolor: alpha(PURPLE, 0.1), color: PURPLE, mb: 1.5 }}>{icon}</Box>
      <Typography sx={{ fontWeight: 800, color: INK }}>{title}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{text}</Typography>
    </Box>
  );
}

/** "New Manuscript": blank or from a Word document. */
export function NewManuscriptChooser({ open, onClose, onBlank, onUpload }) {
  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', fontWeight: 800 }}>
        <Box sx={{ flex: 1 }}>New manuscript</Box>
        <IconButton onClick={onClose} aria-label="Close"><CloseIcon /></IconButton>
      </DialogTitle>
      <DialogContent>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ pb: 1 }}>
          <ChoiceCard icon={<BlankIcon />} title="Blank manuscript" text="Start writing from an empty document and invite co-authors." onClick={onBlank} />
          <ChoiceCard icon={<WordIcon />} title="Upload a Word document" text="Bring in a .docx you have been working on; the title, text and figures come with it." onClick={onUpload} />
        </Stack>
      </DialogContent>
    </Dialog>
  );
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function ReportChips({ report }) {
  if (!report) return null;
  const items = [
    [report.words, 'word'],
    [report.headings, 'heading'],
    [report.tables, 'table'],
    [report.images, 'figure'],
    [report.footnotes, 'footnote'],
    [report.references, 'reference'],
  ].filter(([n]) => n > 0);
  const rm = report.referenceManager || {};
  const manager = rm.zotero ? 'Zotero' : rm.mendeley ? 'Mendeley' : rm.endnote ? 'EndNote' : null;
  return (
    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
      {items.map(([n, label]) => <Chip key={label} size="small" label={plural(Number(n).toLocaleString('en-US'), label)} sx={{ fontWeight: 700, bgcolor: alpha(PURPLE, 0.08), color: INK }} />)}
      {manager ? <Chip size="small" label={`Citations from ${manager}`} sx={{ fontWeight: 700, bgcolor: '#dcfce7', color: '#166534' }} /> : null}
    </Stack>
  );
}

/** Upload a .docx, check the details, open the editor. */
export function ManuscriptFromWordDialog({ open, onClose, onCreated, types = [] }) {
  const inputRef = useRef(null);
  const [phase, setPhase] = useState('upload'); // upload → reading → details
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState(null);
  const [form, setForm] = useState({ title: '', type: 'Article', field: '' });
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);

  const reset = () => { setPhase('upload'); setError(''); setFileName(''); setResult(null); setForm({ title: '', type: 'Article', field: '' }); setSaving(false); };
  const close = async (discard) => {
    if (discard && result?.manuscript?.id) {
      await fetch(`/api/manuscripts/${result.manuscript.id}`, { method: 'DELETE', credentials: 'include' }).catch(() => {});
    }
    reset();
    onClose?.();
  };

  const upload = async (file) => {
    setError('');
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.doc')) { setError('This is an older Word file (.doc). Open it in Word, choose Save As → Word Document (.docx), then upload that.'); return; }
    if (!lower.endsWith('.docx')) { setError('Upload a Word document (.docx). Other formats, including PDF, are not supported yet.'); return; }
    if (file.size > MAX_BYTES) { setError(`The file is ${(file.size / (1024 * 1024)).toFixed(1)} MB; the limit is 25 MB including figures.`); return; }
    setFileName(file.name);
    setPhase('reading');
    try {
      const body = new FormData();
      body.append('file', file);
      const res = await fetch('/api/manuscripts/import', { method: 'POST', body, credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'The document could not be imported.');
      setResult(json);
      setForm({ title: json.manuscript.title, type: json.manuscript.type || 'Article', field: '' });
      setPhase('details');
    } catch (e) {
      setError(e.message);
      setPhase('upload');
    }
  };

  const finish = async () => {
    if (!form.title.trim()) { setError('Add a title.'); return; }
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`/api/manuscripts/${result.manuscript.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: form.title.trim(), type: form.type, field: form.field.trim() || null }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'The details could not be saved.');
      const id = result.manuscript.id;
      reset();
      onCreated?.(id);
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  };

  const report = result?.report;
  return (
    <Dialog open={open} onClose={() => (phase === 'reading' ? null : close(phase === 'details'))} maxWidth="md" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', fontWeight: 800 }}>
        <Box sx={{ flex: 1 }}>
          {phase === 'details' ? 'Check the details' : 'Upload a Word document'}
          <Typography variant="body2" color="text.secondary">
            {phase === 'details' ? `From ${fileName}` : '.docx up to 25 MB, figures included. Tracked changes are accepted; comments are not imported.'}
          </Typography>
        </Box>
        {phase !== 'reading' ? <IconButton onClick={() => close(phase === 'details')} aria-label="Close"><CloseIcon /></IconButton> : null}
      </DialogTitle>
      <DialogContent dividers>
        {error ? <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert> : null}

        {phase === 'upload' ? (
          <Box
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); upload(e.dataTransfer.files?.[0]); }}
            onClick={() => inputRef.current?.click()}
            sx={{ p: 5, textAlign: 'center', borderRadius: 3, cursor: 'pointer', border: '2px dashed', borderColor: dragging ? PURPLE : alpha(PURPLE, 0.35), bgcolor: dragging ? alpha(PURPLE, 0.06) : alpha(PURPLE, 0.02) }}
          >
            <UploadIcon sx={{ fontSize: 44, color: PURPLE }} />
            <Typography sx={{ fontWeight: 800, color: INK, mt: 1 }}>Drop your Word document here, or click to choose</Typography>
            <Typography variant="body2" color="text.secondary">Headings, lists, tables, figures and footnotes come across; fonts and spacing use the editor&apos;s style.</Typography>
            <input ref={inputRef} type="file" hidden accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
          </Box>
        ) : null}

        {phase === 'reading' ? (
          <Box sx={{ py: 5, textAlign: 'center' }}>
            <CircularProgress sx={{ color: PURPLE }} />
            <Typography sx={{ fontWeight: 700, mt: 2 }}>Reading {fileName}…</Typography>
            <Typography variant="body2" color="text.secondary">Converting the text and saving the figures. This takes a few seconds.</Typography>
            <LinearProgress sx={{ mt: 2, maxWidth: 320, mx: 'auto', bgcolor: alpha(PURPLE, 0.1), '& .MuiLinearProgress-bar': { bgcolor: PURPLE } }} />
          </Box>
        ) : null}

        {phase === 'details' && report ? (
          <Stack spacing={2.5}>
            <Box>
              <Typography variant="subtitle2" sx={{ fontWeight: 800, mb: 1 }}>Found in the document</Typography>
              <ReportChips report={report} />
              {report.warnings?.length ? (
                <Stack spacing={0.5} sx={{ mt: 1.5 }}>
                  {report.warnings.map((w) => (
                    <Stack key={w} direction="row" spacing={1} alignItems="center">
                      <WarnIcon sx={{ fontSize: 16, color: '#b45309' }} />
                      <Typography variant="body2" sx={{ color: '#92400e' }}>{w}</Typography>
                    </Stack>
                  ))}
                </Stack>
              ) : null}
              {report.references ? (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                  The reference list is kept as text for now; importing references into your library is coming next (#271).
                </Typography>
              ) : null}
            </Box>
            <TextField
              label="Title"
              fullWidth
              multiline
              maxRows={3}
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              helperText={result?.titleFromDocument ? 'Picked up from the document; edit it if needed.' : 'No title found in the document; check this one.'}
            />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField select label="Manuscript type" value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))} sx={{ minWidth: 240 }}>
                {[...new Set([form.type, ...types])].filter(Boolean).map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
              </TextField>
              <TextField label="Research field (optional)" fullWidth value={form.field} onChange={(e) => setForm((f) => ({ ...f, field: e.target.value }))} />
            </Stack>
          </Stack>
        ) : null}
      </DialogContent>
      {phase === 'details' ? (
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => close(true)} disabled={saving} sx={{ textTransform: 'none', color: '#64748b' }}>Discard</Button>
          <Box sx={{ flex: 1 }} />
          <Button variant="contained" onClick={finish} disabled={saving} sx={{ textTransform: 'none', fontWeight: 700, bgcolor: PURPLE, boxShadow: 'none', '&:hover': { bgcolor: '#7a5cb0' } }}>
            {saving ? 'Saving…' : 'Open in editor'}
          </Button>
        </DialogActions>
      ) : null}
    </Dialog>
  );
}
