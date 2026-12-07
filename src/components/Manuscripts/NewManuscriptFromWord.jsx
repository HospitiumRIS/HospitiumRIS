'use client';

/**
 * Start a manuscript from a Word document (#270).
 *
 * NewManuscriptChooser: "New Manuscript" → Blank manuscript (today's flow) or Upload a
 * Word document. ManuscriptFromWordDialog: upload the .docx → the server converts it
 * and creates a draft → check the title, type and field → import the references into
 * the library (#271) → open the editor.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  Chip,
  Collapse,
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
  Edit as EditIcon,
  ArrowUpward as UpIcon,
  ArrowDownward as DownIcon,
  Star as StarIcon,
  StarBorder as StarOffIcon,
  DeleteOutline as RemoveIcon,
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


const STATUS_CHIP = {
  manager: { label: 'From reference manager', bg: '#dcfce7', fg: '#166534' },
  doi: { label: 'Matched by DOI', bg: '#dbeafe', fg: '#1e40af' },
  title: { label: 'Matched by title', bg: '#e0f2fe', fg: '#075985' },
  review: { label: 'Needs review', bg: '#fef3c7', fg: '#92400e' },
};
const MANAGER_NAME = { zotero: 'Zotero', mendeley: 'Mendeley', endnote: 'EndNote' };

function ReferenceRow({ item, onChange }) {
  const [editing, setEditing] = useState(false);
  const chip = item.inLibrary ? { label: 'Already in your library', bg: '#f1f5f9', fg: '#334155' } : STATUS_CHIP[item.status] || STATUS_CHIP.review;
  const label = item.status === 'manager' && item.manager ? `From ${MANAGER_NAME[item.manager] || 'reference manager'}` : chip.label;
  const authors = item.authors?.length ? `${item.authors.slice(0, 3).join(', ')}${item.authors.length > 3 ? ' et al.' : ''}` : 'No authors found';
  const set = (patch) => onChange({ ...item, ...patch });
  return (
    <Box sx={{ py: 1.25, borderBottom: '1px solid', borderColor: 'divider', opacity: item.include ? 1 : 0.55 }}>
      <Stack direction="row" spacing={1} alignItems="flex-start">
        <Checkbox size="small" checked={item.include} onChange={(e) => set({ include: e.target.checked })} sx={{ mt: -0.5, color: PURPLE, '&.Mui-checked': { color: PURPLE } }} inputProps={{ 'aria-label': `Import reference ${item.number}` }} />
        <Typography variant="body2" sx={{ fontWeight: 800, color: '#64748b', minWidth: 22, pt: 0.25 }}>{item.number}.</Typography>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 700, color: INK }}>{item.title || item.text}</Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            {[authors, item.journal, item.year, item.doi ? `doi:${item.doi}` : null].filter(Boolean).join(' · ')}
          </Typography>
          {item.status !== 'manager' && item.text && item.status !== 'review' ? (
            <Typography variant="caption" sx={{ display: 'block', color: '#94a3b8', fontStyle: 'italic' }} noWrap title={item.text}>Typed: {item.text}</Typography>
          ) : null}
        </Box>
        <Chip size="small" label={label} sx={{ fontWeight: 700, bgcolor: chip.bg, color: chip.fg, flexShrink: 0 }} />
        {!item.inLibrary ? (
          <IconButton size="small" onClick={() => setEditing((v) => !v)} aria-label="Edit reference"><EditIcon sx={{ fontSize: 18 }} /></IconButton>
        ) : <Box sx={{ width: 30 }} />}
      </Stack>
      <Collapse in={editing} unmountOnExit>
        <Box sx={{ pl: 7, pr: 1, pt: 1.5 }}>
          {item.text ? <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>As typed: {item.text}</Typography> : null}
          <Stack spacing={1.25}>
            <TextField size="small" label="Title" fullWidth value={item.title || ''} onChange={(e) => set({ title: e.target.value })} />
            <TextField size="small" label="Authors (separate with ;)" fullWidth value={(item.authors || []).join('; ')} onChange={(e) => set({ authors: e.target.value.split(';').map((a) => a.trim()).filter(Boolean) })} />
            <Stack direction="row" spacing={1.25}>
              <TextField size="small" label="Journal or source" fullWidth value={item.journal || ''} onChange={(e) => set({ journal: e.target.value })} />
              <TextField size="small" label="Year" sx={{ width: 110 }} value={item.year || ''} onChange={(e) => set({ year: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
            </Stack>
            <Stack direction="row" spacing={1.25}>
              <TextField size="small" label="Volume" sx={{ width: 110 }} value={item.volume || ''} onChange={(e) => set({ volume: e.target.value })} />
              <TextField size="small" label="Pages" sx={{ width: 130 }} value={item.pages || ''} onChange={(e) => set({ pages: e.target.value })} />
              <TextField size="small" label="DOI" fullWidth value={item.doi || ''} onChange={(e) => set({ doi: e.target.value })} />
            </Stack>
          </Stack>
        </Box>
      </Collapse>
    </Box>
  );
}

/** Step 3: import the references into the library and link the citations (#271). */
function ReferencesStep({ manuscriptId, state, setState }) {
  // Load once per manuscript; the dialog keeps the state, so going back and forth does not look up again.
  const started = useRef(null);
  useEffect(() => {
    if (started.current === manuscriptId || state.loaded) return;
    started.current = manuscriptId;
    setState((s) => ({ ...s, loading: true, error: '' }));
    fetch(`/api/manuscripts/${manuscriptId}/import/references`, { credentials: 'include' })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'The references could not be read.');
        return json;
      })
      .then((json) => {
        setState((s) => ({
          ...s,
          loading: false,
          loaded: true,
          data: json,
          items: json.references.map((r) => ({ ...r, include: true })),
          folderMode: 'new',
          folderName: json.defaultFolderName || '',
          folderId: json.folders?.[0]?.id || '',
        }));
      })
      .catch((e) => setState((s) => ({ ...s, loading: false, loaded: true, error: e.message })));
  }, [manuscriptId, state.loaded, setState]);

  const items = useMemo(() => state.items || [], [state.items]);
  const counts = useMemo(() => ({
    total: items.length,
    chosen: items.filter((i) => i.include).length,
    newOnes: items.filter((i) => i.include && !i.inLibrary).length,
    inLibrary: items.filter((i) => i.include && i.inLibrary).length,
    review: items.filter((i) => i.include && !i.inLibrary && i.status === 'review').length,
  }), [items]);

  if (state.loading) {
    return (
      <Box sx={{ py: 5, textAlign: 'center' }}>
        <CircularProgress sx={{ color: PURPLE }} />
        <Typography sx={{ fontWeight: 700, mt: 2 }}>Looking up the references…</Typography>
        <Typography variant="body2" color="text.secondary">Checking DOIs and titles against Crossref and OpenAlex. This can take up to a minute for a long list.</Typography>
      </Box>
    );
  }
  if (!state.data) return null;
  const d = state.data;
  const setItem = (next) => setState((s) => ({ ...s, items: s.items.map((i) => (i.key === next.key ? next : i)) }));
  const allOn = items.every((i) => i.include);

  return (
    <Stack spacing={2}>
      <Box>
        <Typography variant="body2" sx={{ color: INK }}>
          {d.source && d.source !== 'typed'
            ? `These references come from the ${MANAGER_NAME[d.source] || 'reference manager'} citations in the document, so the details are exact.`
            : 'These references were read from the reference list in the document and checked against Crossref and OpenAlex.'}
          {' '}They will be added to your library and the citations in the text will be linked to them.
        </Typography>
        <Typography variant="body2" sx={{ fontWeight: 800, mt: 1, color: INK }}>
          {[
            `${counts.total} found`,
            `${counts.newOnes} new`,
            counts.inLibrary ? `${counts.inLibrary} already in your library` : null,
            counts.review ? `${counts.review} need${counts.review === 1 ? 's' : ''} review` : null,
            counts.chosen < counts.total ? `${counts.total - counts.chosen} left out` : null,
          ].filter(Boolean).join(' · ')}
        </Typography>
        {counts.review ? (
          <Typography variant="caption" sx={{ color: '#92400e', display: 'block', mt: 0.5 }}>
            &quot;Needs review&quot; references could not be matched; they will be imported as typed. Open one with the pencil to correct it or paste its DOI.
          </Typography>
        ) : null}
      </Box>

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
        <TextField select size="small" label="Add to library folder" value={state.folderMode} onChange={(e) => setState((s) => ({ ...s, folderMode: e.target.value }))} sx={{ minWidth: 220 }}>
          <MenuItem value="new">A new folder</MenuItem>
          {d.folders?.length ? <MenuItem value="existing">An existing folder</MenuItem> : null}
          <MenuItem value="none">No folder (library only)</MenuItem>
        </TextField>
        {state.folderMode === 'new' ? (
          <TextField size="small" label="Folder name" fullWidth value={state.folderName} onChange={(e) => setState((s) => ({ ...s, folderName: e.target.value }))} helperText="Shared with the co-authors you invite next." />
        ) : null}
        {state.folderMode === 'existing' ? (
          <TextField select size="small" label="Folder" fullWidth value={state.folderId} onChange={(e) => setState((s) => ({ ...s, folderId: e.target.value }))}>
            {d.folders.map((f) => <MenuItem key={f.id} value={f.id}>{f.name}</MenuItem>)}
          </TextField>
        ) : null}
      </Stack>

      <Box>
        <Stack direction="row" alignItems="center" sx={{ borderBottom: '1px solid', borderColor: 'divider', pb: 0.5 }}>
          <Checkbox size="small" checked={allOn} indeterminate={!allOn && counts.chosen > 0} onChange={(e) => setState((s) => ({ ...s, items: s.items.map((i) => ({ ...i, include: e.target.checked })) }))} sx={{ color: PURPLE, '&.Mui-checked, &.MuiCheckbox-indeterminate': { color: PURPLE } }} inputProps={{ 'aria-label': 'Import all references' }} />
          <Typography variant="caption" sx={{ fontWeight: 800, color: '#64748b' }}>Import all</Typography>
        </Stack>
        <Box sx={{ maxHeight: 380, overflowY: 'auto' }}>
          {items.map((item) => <ReferenceRow key={item.key} item={item} onChange={setItem} />)}
        </Box>
      </Box>
    </Stack>
  );
}

const ROLES = [
  { value: 'EDITOR', label: 'Editor' },
  { value: 'CONTRIBUTOR', label: 'Contributor' },
  { value: 'REVIEWER', label: 'Reviewer' },
];

function matchChip(row) {
  if (row.isSelf) return { label: 'You (owner)', bg: alpha(PURPLE, 0.12), fg: '#5b3f8f' };
  if (row.alreadyInvited) return { label: 'Already invited', bg: '#f1f5f9', fg: '#334155' };
  if (row.userId) return { label: 'Hospitium user', bg: '#dcfce7', fg: '#166534' };
  if (row.orcid) return { label: 'ORCID record', bg: '#dbeafe', fg: '#1e40af' };
  return { label: 'Not on Hospitium', bg: '#fef3c7', fg: '#92400e' };
}

function AuthorRow({ row, index, count, onChange, onMove, onRemove }) {
  const chip = matchChip(row);
  const set = (patch) => onChange({ ...row, ...patch });
  const canInvite = !row.isSelf && !row.alreadyInvited;
  const pickUser = (userId) => {
    const u = row.userCandidates.find((c) => c.userId === userId);
    set({ userId: u ? u.userId : null, matchedName: u?.name || null, institution: u?.institution || null, invite: Boolean(u) || row.invite });
  };
  const pickOrcid = (orcid) => {
    const c = row.orcidCandidates.find((x) => x.orcid === orcid);
    set({ orcid: c ? c.orcid : null, institution: c?.institution || row.institution });
  };
  return (
    <Box sx={{ py: 1.25, borderBottom: '1px solid', borderColor: 'divider', opacity: canInvite && !row.invite ? 0.7 : 1 }}>
      <Stack direction="row" spacing={1} alignItems="flex-start">
        <Stack sx={{ mt: -0.5 }}>
          <IconButton size="small" disabled={index === 0} onClick={() => onMove(-1)} aria-label={`Move ${row.name} up`}><UpIcon sx={{ fontSize: 16 }} /></IconButton>
          <IconButton size="small" disabled={index === count - 1} onClick={() => onMove(1)} aria-label={`Move ${row.name} down`}><DownIcon sx={{ fontSize: 16 }} /></IconButton>
        </Stack>
        <Typography variant="body2" sx={{ fontWeight: 800, color: '#64748b', minWidth: 20, pt: 0.5 }}>{index + 1}.</Typography>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography sx={{ fontWeight: 800, color: INK }}>{row.name}</Typography>
            <Chip size="small" label={chip.label} sx={{ fontWeight: 700, bgcolor: chip.bg, color: chip.fg }} />
            {row.matchedName && row.matchedName !== row.name ? <Typography variant="caption" color="text.secondary">as {row.matchedName}</Typography> : null}
            {row.orcid ? <Typography variant="caption" color="text.secondary">ORCID {row.orcid}</Typography> : null}
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            {row.affiliations?.length ? row.affiliations.join(' · ') : row.institution || 'No affiliation found'}
          </Typography>
          {canInvite && !row.userId && row.userCandidates?.length ? (
            <TextField select size="small" label="Which Hospitium researcher is this?" value={row.userId || ''} onChange={(e) => pickUser(e.target.value)} sx={{ mt: 1, minWidth: 320 }}>
              <MenuItem value="">None of these</MenuItem>
              {row.userCandidates.map((c) => <MenuItem key={c.userId} value={c.userId}>{c.name}{c.institution ? ` · ${c.institution}` : ''}</MenuItem>)}
            </TextField>
          ) : null}
          {canInvite && !row.userId && !row.orcid && row.orcidCandidates?.length ? (
            <TextField select size="small" label="Matching ORCID record (optional)" value={row.orcid || ''} onChange={(e) => pickOrcid(e.target.value)} sx={{ mt: 1, minWidth: 320 }}>
              <MenuItem value="">None</MenuItem>
              {row.orcidCandidates.map((c) => <MenuItem key={c.orcid} value={c.orcid}>{c.name} · {c.orcid}{c.institution ? ` · ${c.institution}` : ''}</MenuItem>)}
            </TextField>
          ) : null}
          {canInvite && !row.userId && row.invite ? (
            <TextField
              size="small"
              label="Institution email"
              value={row.email || ''}
              onChange={(e) => set({ email: e.target.value, inviteError: null })}
              sx={{ mt: 1, minWidth: 320 }}
              helperText={row.emailFromDocument ? 'From the document. The invitation is sent here.' : 'Needed to invite someone who is not on Hospitium yet.'}
            />
          ) : null}
          {row.inviteError ? <Typography variant="caption" sx={{ display: 'block', color: '#b91c1c', mt: 0.5 }}>{row.inviteError}</Typography> : null}
        </Box>
        <IconButton size="small" onClick={() => set({ corresponding: !row.corresponding })} aria-label={row.corresponding ? 'Corresponding author' : 'Make corresponding author'} title={row.corresponding ? 'Corresponding author' : 'Make corresponding author'}>
          {row.corresponding ? <StarIcon sx={{ fontSize: 20, color: '#f59e0b' }} /> : <StarOffIcon sx={{ fontSize: 20, color: '#94a3b8' }} />}
        </IconButton>
        {canInvite ? (
          <Stack alignItems="flex-end" spacing={0.5}>
            <Stack direction="row" alignItems="center">
              <Checkbox size="small" checked={row.invite} onChange={(e) => set({ invite: e.target.checked, inviteError: null })} sx={{ color: PURPLE, '&.Mui-checked': { color: PURPLE } }} inputProps={{ 'aria-label': `Invite ${row.name}` }} />
              <Typography variant="caption" sx={{ fontWeight: 700 }}>Invite</Typography>
            </Stack>
            {row.invite ? (
              <TextField select size="small" value={row.role} onChange={(e) => set({ role: e.target.value })} sx={{ width: 140 }} inputProps={{ 'aria-label': 'Role' }}>
                {ROLES.map((r) => <MenuItem key={r.value} value={r.value}>{r.label}</MenuItem>)}
              </TextField>
            ) : null}
          </Stack>
        ) : <Box sx={{ width: 90 }} />}
        {!row.isSelf ? <IconButton size="small" onClick={onRemove} aria-label={`Remove ${row.name} from the author list`}><RemoveIcon sx={{ fontSize: 18 }} /></IconButton> : <Box sx={{ width: 30 }} />}
      </Stack>
    </Box>
  );
}

/** Step 4: the authors on the title page, matched and invited (#272). */
function AuthorsStep({ manuscriptId, state, setState }) {
  const started = useRef(null);
  useEffect(() => {
    if (started.current === manuscriptId || state.loaded) return;
    started.current = manuscriptId;
    setState((s) => ({ ...s, loading: true }));
    fetch(`/api/manuscripts/${manuscriptId}/import/authors`, { credentials: 'include' })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || 'The authors could not be read.');
        return json;
      })
      .then((json) => setState((s) => ({
        ...s,
        loading: false,
        loaded: true,
        rows: json.authors.map((a) => {
          const m = a.match || {};
          const isSelf = m.type === 'self';
          const userId = m.type === 'user' ? m.userId : null;
          return {
            ...a,
            isSelf,
            userId,
            matchedName: m.type === 'user' ? m.name : null,
            institution: m.institution || null,
            orcid: a.orcid || m.orcid || null,
            emailFromDocument: Boolean(a.email),
            role: 'EDITOR',
            // Matched people are ticked; others once they have an email.
            invite: !isSelf && !a.alreadyInvited && Boolean(userId || a.email),
          };
        }),
      })))
      .catch((e) => setState((s) => ({ ...s, loading: false, loaded: true, rows: [], error: e.message })));
  }, [manuscriptId, state.loaded, setState]);

  if (state.loading) {
    return (
      <Box sx={{ py: 5, textAlign: 'center' }}>
        <CircularProgress sx={{ color: PURPLE }} />
        <Typography sx={{ fontWeight: 700, mt: 2 }}>Looking for the authors on Hospitium and ORCID…</Typography>
      </Box>
    );
  }
  if (state.error) return <Alert severity="error">{state.error}</Alert>;
  const rows = state.rows || [];
  const update = (next) => setState((s) => ({ ...s, rows: s.rows.map((r) => (r.key === next.key ? next : r)) }));
  const move = (i, d) => setState((s) => {
    const list = [...s.rows];
    const [r] = list.splice(i, 1);
    list.splice(i + d, 0, r);
    return { ...s, rows: list };
  });
  const remove = (key) => setState((s) => ({ ...s, rows: s.rows.filter((r) => r.key !== key) }));
  const matched = rows.filter((r) => r.userId).length;

  return (
    <Stack spacing={1.5}>
      <Typography variant="body2" sx={{ color: INK }}>
        {rows.length} author{rows.length === 1 ? '' : 's'} found{matched ? `, ${matched} already on Hospitium` : ''}. Check the order and the corresponding author (★); they are saved with the manuscript for the title page and submissions.
        Invited co-authors join as <strong>Editor</strong> unless you choose another role, and get the references folder too.
      </Typography>
      <Box>
        {rows.map((row, i) => (
          <AuthorRow key={row.key} row={row} index={i} count={rows.length} onChange={update} onMove={(d) => move(i, d)} onRemove={() => remove(row.key)} />
        ))}
      </Box>
    </Stack>
  );
}

/** Upload a .docx, check the details, import the references, open the editor. */
export function ManuscriptFromWordDialog({ open, onClose, onCreated, types = [] }) {
  const inputRef = useRef(null);
  const [phase, setPhase] = useState('upload'); // upload → reading → details → references
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState(null);
  const [form, setForm] = useState({ title: '', type: 'Article', field: '', description: '', keywords: [] });
  const [authors, setAuthors] = useState({});
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [refs, setRefs] = useState({});

  const reset = () => { setPhase('upload'); setError(''); setFileName(''); setResult(null); setForm({ title: '', type: 'Article', field: '', description: '', keywords: [] }); setSaving(false); setRefs({}); setAuthors({}); };
  const close = async (discard) => {
    if (discard && result?.manuscript?.id) {
      await fetch(`/api/manuscripts/${result.manuscript.id}`, { method: 'DELETE', credentials: 'include' }).catch(() => {});
    }
    reset();
    onClose?.();
  };
  const openEditor = () => {
    const id = result.manuscript.id;
    reset();
    onCreated?.(id);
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
      setForm({
        title: json.manuscript.title,
        type: json.manuscript.type || 'Article',
        // Picked up from the document when it has them
        field: json.manuscript.field || '',
        description: json.manuscript.description || '',
        keywords: json.manuscript.keywords || [],
      });
      setPhase('details');
    } catch (e) {
      setError(e.message);
      setPhase('upload');
    }
  };

  const hasReferences = Boolean(result?.report?.references);
  const hasAuthors = Boolean(result?.report?.authors);
  // details → references (if any) → authors (if any) → editor
  const afterReferences = () => (hasAuthors ? setPhase('authors') : openEditor());

  const saveDetails = async () => {
    if (!form.title.trim()) { setError('Add a title.'); return; }
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`/api/manuscripts/${result.manuscript.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: form.title.trim(), type: form.type, field: form.field.trim() || null, description: form.description.trim() || null, keywords: form.keywords }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'The details could not be saved.');
      setSaving(false);
      if (hasReferences) setPhase('references');
      else afterReferences();
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  };

  const importReferences = async () => {
    const chosen = (refs.items || []).filter((i) => i.include);
    if (!chosen.length) { afterReferences(); return; }
    if (refs.folderMode === 'new' && !String(refs.folderName || '').trim()) { setError('Name the new folder, or choose another option.'); return; }
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`/api/manuscripts/${result.manuscript.id}/import/references`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: chosen.map(({ key, title, authors, year, journal, volume, issue, pages, doi }) => ({ key, title, authors, year, journal, volume, issue, pages, doi })),
          folder: refs.folderMode === 'existing' ? { mode: 'existing', id: refs.folderId } : refs.folderMode === 'none' ? { mode: 'none' } : { mode: 'new', name: refs.folderName.trim() },
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'The references could not be imported.');
      setSaving(false);
      afterReferences();
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  };

  // Save the author list, then send the invitations one by one through the usual
  // invitation endpoint. Nothing is sent before this (#272).
  const inviteAuthors = async () => {
    const rows = authors.rows || [];
    const toInvite = rows.filter((r) => r.invite && !r.isSelf && !r.alreadyInvited);
    const missing = toInvite.filter((r) => !r.userId && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(r.email || '').trim()));
    if (missing.length) { setError(`Add an institution email for ${missing.map((r) => r.name).join(', ')}, or untick them.`); return; }
    setSaving(true);
    setError('');
    const id = result.manuscript.id;
    try {
      const res = await fetch(`/api/manuscripts/${id}/import/authors`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ authors: rows.map(({ name, given, family, affiliations, email, orcid, corresponding, userId, isSelf }) => ({ name, given, family, affiliations, email: userId ? null : email, orcid, corresponding, userId, isSelf })) }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'The author list could not be saved.');
      const outcome = {};
      for (const r of toInvite) {
        const inv = await fetch('/api/manuscripts/invitations', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            manuscriptId: id,
            role: r.role,
            ...(r.userId ? { inviteeUserId: r.userId } : { email: String(r.email).trim(), orcidId: r.orcid || undefined, givenName: r.given, familyName: r.family, affiliation: r.affiliations?.[0] || undefined }),
          }),
        });
        const json = await inv.json().catch(() => ({}));
        outcome[r.key] = inv.ok ? { ok: true } : { ok: false, error: json.error || 'Not sent' };
      }
      const failed = Object.values(outcome).filter((o) => !o.ok).length;
      if (!failed) { openEditor(); return; }
      setAuthors((st) => ({ ...st, rows: st.rows.map((r) => (outcome[r.key]?.ok ? { ...r, invite: false, alreadyInvited: true } : outcome[r.key] ? { ...r, inviteError: outcome[r.key].error } : r)) }));
      setError(`${failed} invitation${failed === 1 ? ' was' : 's were'} not sent; see below. Fix and press Invite again, or open the editor and invite later.`);
      setSaving(false);
    } catch (e) {
      setError(e.message);
      setSaving(false);
    }
  };
  const inviteCount = (authors.rows || []).filter((r) => r.invite && !r.isSelf && !r.alreadyInvited).length;

  const report = result?.report;
  const fromDocument = { description: Boolean(result?.manuscript?.description), keywords: Boolean(result?.manuscript?.keywords?.length) };
  const chosenCount = (refs.items || []).filter((i) => i.include).length;
  const referencesButton = chosenCount
    ? `Import ${chosenCount} reference${chosenCount === 1 ? '' : 's'} & ${hasAuthors ? 'continue' : 'open editor'}`
    : hasAuthors ? 'Continue' : 'Open in editor';
  const titles = {
    details: ['Check the details', `From ${fileName}`],
    references: ['Import the references', `${report?.references || 0} found in ${fileName}`],
    authors: ['Invite the authors', 'Found on the title page. Nothing is sent until you press Invite.'],
  };
  const [heading, sub] = titles[phase] || ['Upload a Word document', '.docx up to 25 MB, figures included. Tracked changes are accepted; comments are not imported.'];
  const busy = phase === 'reading' || saving || refs.loading || authors.loading;

  return (
    <Dialog open={open} onClose={() => (busy ? null : close(phase === 'details'))} maxWidth="md" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', fontWeight: 800 }}>
        <Box sx={{ flex: 1 }}>
          {heading}
          <Typography variant="body2" color="text.secondary">{sub}</Typography>
        </Box>
        {!busy ? <IconButton onClick={() => close(phase === 'details')} aria-label="Close"><CloseIcon /></IconButton> : null}
      </DialogTitle>
      <DialogContent dividers>
        {error || refs.error ? <Alert severity="error" sx={{ mb: 2 }}>{error || refs.error}</Alert> : null}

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
            <TextField
              label="Description (optional)"
              fullWidth
              multiline
              minRows={3}
              maxRows={8}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              helperText={fromDocument.description ? 'Taken from the abstract; edit it if needed.' : 'A short summary; the abstract works well.'}
            />
            <Autocomplete
              multiple
              freeSolo
              options={[]}
              value={form.keywords}
              onChange={(e, value) => setForm((f) => ({ ...f, keywords: [...new Set(value.map((v) => String(v).trim()).filter(Boolean))].slice(0, 15) }))}
              renderTags={(value, getTagProps) => value.map((option, index) => {
                const { key, ...tagProps } = getTagProps({ index });
                return <Chip key={key} size="small" label={option} {...tagProps} />;
              })}
              renderInput={(params) => (
                <TextField {...params} label="Keywords (optional)" placeholder={form.keywords.length ? '' : 'Type a keyword and press Enter'} helperText={fromDocument.keywords ? 'Taken from the document.' : 'Press Enter after each keyword.'} />
              )}
            />
          </Stack>
        ) : null}

        {phase === 'references' && result ? (
          <ReferencesStep manuscriptId={result.manuscript.id} state={refs} setState={setRefs} />
        ) : null}

        {phase === 'authors' && result ? (
          <AuthorsStep manuscriptId={result.manuscript.id} state={authors} setState={setAuthors} />
        ) : null}
      </DialogContent>
      {phase === 'details' ? (
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => close(true)} disabled={saving} sx={{ textTransform: 'none', color: '#64748b' }}>Discard</Button>
          <Box sx={{ flex: 1 }} />
          <Button variant="contained" onClick={saveDetails} disabled={saving} sx={{ textTransform: 'none', fontWeight: 700, bgcolor: PURPLE, boxShadow: 'none', '&:hover': { bgcolor: '#7a5cb0' } }}>
            {saving ? 'Saving…' : hasReferences ? 'Next: references' : 'Open in editor'}
          </Button>
        </DialogActions>
      ) : null}
      {phase === 'authors' ? (
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={openEditor} disabled={busy} sx={{ textTransform: 'none', color: '#64748b' }}>Skip, invite later</Button>
          <Box sx={{ flex: 1 }} />
          <Button variant="contained" onClick={inviteAuthors} disabled={busy || !authors.loaded} sx={{ textTransform: 'none', fontWeight: 700, bgcolor: PURPLE, boxShadow: 'none', '&:hover': { bgcolor: '#7a5cb0' } }}>
            {saving ? 'Sending…' : inviteCount ? `Invite ${inviteCount} co-author${inviteCount === 1 ? '' : 's'} & open editor` : 'Save authors & open editor'}
          </Button>
        </DialogActions>
      ) : null}
      {phase === 'references' ? (
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={afterReferences} disabled={busy} sx={{ textTransform: 'none', color: '#64748b' }}>Skip, keep the list as text</Button>
          <Box sx={{ flex: 1 }} />
          <Button variant="contained" onClick={importReferences} disabled={busy || !refs.loaded || Boolean(refs.error)} sx={{ textTransform: 'none', fontWeight: 700, bgcolor: PURPLE, boxShadow: 'none', '&:hover': { bgcolor: '#7a5cb0' } }}>
            {saving ? 'Importing…' : referencesButton}
          </Button>
        </DialogActions>
      ) : null}
    </Dialog>
  );
}
