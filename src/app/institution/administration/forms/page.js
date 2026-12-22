'use client';

/**
 * Administration → Forms (#252): the research office's library of custom forms. Create,
 * open in the builder, duplicate, archive or restore, and delete forms never published.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Alert, Box, Button, Chip, CircularProgress, Container, Dialog, DialogActions, DialogContent, DialogTitle, IconButton,
  ListItemIcon, Menu, MenuItem, Paper, Stack, Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs, TextField, Typography,
} from '@mui/material';
import {
  Add as AddIcon,
  Archive as ArchiveIcon,
  ContentCopy as CopyIcon,
  DeleteOutline as DeleteIcon,
  DynamicForm as FormsIcon,
  Edit as EditIcon,
  Home as HomeIcon,
  MoreVert as MoreIcon,
  Unarchive as RestoreIcon,
  TableChart as ResponsesIcon,
} from '@mui/icons-material';
import PageHeader from '@/components/common/PageHeader';
import { PURPOSES } from '@/lib/forms/definition';

const PURPLE = '#8b6cbc';
const INK = '#1e293b';
const btn = { textTransform: 'none', fontWeight: 700 };
const whiteBtn = { ...btn, bgcolor: 'white', color: PURPLE, '&:hover': { bgcolor: '#f5f5f5' } };
const focusSx = { '& .MuiOutlinedInput-root.Mui-focused fieldset': { borderColor: PURPLE }, '& .MuiInputLabel-root.Mui-focused': { color: PURPLE } };
const STATUS_CHIP = {
  DRAFT: { label: 'Draft', bg: '#f1f5f9', fg: '#334155' },
  PUBLISHED: { label: 'Published', bg: '#dcfce7', fg: '#166534' },
  ARCHIVED: { label: 'Archived', bg: '#fef3c7', fg: '#92400e' },
};
const when = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

export default function FormsLibraryPage() {
  const router = useRouter();
  const [forms, setForms] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('active');
  const [creating, setCreating] = useState(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await fetch('/api/institution/forms', { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'The forms could not be loaded.');
      setForms(json.forms);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const call = async (url, options, after) => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(url, { credentials: 'include', headers: { 'Content-Type': 'application/json' }, ...options });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'That did not work.');
      await after?.(json);
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const create = () => call('/api/institution/forms', { method: 'POST', body: JSON.stringify(creating) }, (json) => {
    setCreating(null);
    router.push(`/institution/administration/forms/${json.form.id}`);
  });

  const shown = (forms || []).filter((f) => (tab === 'archived' ? f.status === 'ARCHIVED' : f.status !== 'ARCHIVED'));
  const archivedCount = (forms || []).filter((f) => f.status === 'ARCHIVED').length;
  const menuForm = menu?.form;

  return (
    <Box sx={{ bgcolor: '#f8fafc', minHeight: '100vh' }}>
      <PageHeader
        title="Forms"
        description="Build your own forms to collect the information your research office needs."
        icon={<FormsIcon sx={{ fontSize: 32 }} />}
        breadcrumbs={[
          { label: 'Home', icon: <HomeIcon sx={{ fontSize: 16 }} />, path: '/institution' },
          { label: 'Administration' },
        ]}
        actionButton={(
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating({ name: '', purpose: 'STANDALONE', description: '' })} sx={whiteBtn}>
            New form
          </Button>
        )}
      />

      <Container maxWidth={false} sx={{ py: 4, maxWidth: '1400px', mx: 'auto' }}>
        {error ? <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert> : null}
        <Paper sx={{ borderRadius: 3, border: '1px solid', borderColor: 'divider', boxShadow: 'none', overflow: 'hidden' }}>
          <Tabs value={tab} onChange={(e, v) => setTab(v)} sx={{ px: 2, borderBottom: '1px solid', borderColor: 'divider', '& .Mui-selected': { color: `${PURPLE} !important` }, '& .MuiTabs-indicator': { bgcolor: PURPLE } }}>
            <Tab value="active" label={`Forms${forms ? ` (${forms.length - archivedCount})` : ''}`} sx={btn} />
            <Tab value="archived" label={`Archived${forms ? ` (${archivedCount})` : ''}`} sx={btn} />
          </Tabs>
          {!forms && !error ? <Box sx={{ py: 8, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box> : null}
          {forms && !shown.length ? (
            <Box sx={{ py: 8, textAlign: 'center', px: 2 }}>
              <FormsIcon sx={{ fontSize: 44, color: '#cbd5e1' }} />
              <Typography sx={{ fontWeight: 800, color: INK, mt: 1 }}>{tab === 'archived' ? 'No archived forms' : 'No forms yet'}</Typography>
              {tab !== 'archived' ? (
                <>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>Create a form with sections, any field types, repeating tables and research-office-only fields.</Typography>
                  <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating({ name: '', purpose: 'STANDALONE', description: '' })} sx={{ ...btn, bgcolor: PURPLE, boxShadow: 'none', '&:hover': { bgcolor: '#7a5cb0' } }}>New form</Button>
                </>
              ) : null}
            </Box>
          ) : null}
          {shown.length ? (
            <Box sx={{ overflowX: 'auto' }}>
              <Table>
                <TableHead>
                  <TableRow sx={{ '& th': { fontWeight: 800, color: '#475569', bgcolor: '#f8fafc' } }}>
                    <TableCell>Name</TableCell>
                    <TableCell>Where it is used</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell align="right">Version</TableCell>
                    <TableCell align="right">Fields</TableCell>
                    <TableCell>Last edited</TableCell>
                    <TableCell align="right">Responses</TableCell>
                    <TableCell width={48} />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {shown.map((f) => {
                    const chip = STATUS_CHIP[f.status] || STATUS_CHIP.DRAFT;
                    return (
                      <TableRow key={f.id} hover sx={{ cursor: 'pointer' }} onClick={() => router.push(`/institution/administration/forms/${f.id}`)}>
                        <TableCell>
                          <Typography sx={{ fontWeight: 700, color: INK }}>{f.name}</Typography>
                          {f.description ? <Typography variant="caption" color="text.secondary" sx={{ display: 'block', maxWidth: 420 }} noWrap>{f.description}</Typography> : null}
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2">{f.status === 'PUBLISHED' ? f.placementText : f.purposeLabel}</Typography>
                          {f.status !== 'PUBLISHED' && f.status !== 'ARCHIVED' ? <Typography variant="caption" color="text.secondary">Not used until published</Typography> : null}
                        </TableCell>
                        <TableCell><Chip size="small" label={chip.label} sx={{ fontWeight: 700, bgcolor: chip.bg, color: chip.fg }} /></TableCell>
                        <TableCell align="right">
                          {f.version ? `v${f.version}` : '—'}
                          {f.unpublishedChanges ? <Typography variant="caption" sx={{ display: 'block', color: '#92400e', fontWeight: 700 }}>unpublished changes</Typography> : null}
                        </TableCell>
                        <TableCell align="right">{f.fieldCount}</TableCell>
                        <TableCell>{when(f.updatedAt)}</TableCell>
                        <TableCell align="right" onClick={f.responseCount ? (e) => { e.stopPropagation(); router.push(`/institution/administration/forms/${f.id}/responses`); } : undefined}>
                          {f.responseCount ? <Box component="span" sx={{ color: '#8b6cbc', fontWeight: 700, textDecoration: 'underline' }}>{f.responseCount}</Box> : 0}
                        </TableCell>
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <IconButton size="small" onClick={(e) => setMenu({ anchor: e.currentTarget, form: f })} aria-label={`Actions for ${f.name}`}><MoreIcon /></IconButton>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </Box>
          ) : null}
        </Paper>
      </Container>

      <Menu anchorEl={menu?.anchor} open={Boolean(menu)} onClose={() => setMenu(null)}>
        <MenuItem onClick={() => { setMenu(null); router.push(`/institution/administration/forms/${menuForm.id}`); }}><ListItemIcon><EditIcon fontSize="small" /></ListItemIcon>Open in builder</MenuItem>
        <MenuItem disabled={!menuForm?.version} onClick={() => { setMenu(null); router.push(`/institution/administration/forms/${menuForm.id}/responses`); }}><ListItemIcon><ResponsesIcon fontSize="small" /></ListItemIcon>Responses</MenuItem>
        <MenuItem onClick={() => { setMenu(null); call('/api/institution/forms', { method: 'POST', body: JSON.stringify({ duplicateOf: menuForm.id }) }); }}><ListItemIcon><CopyIcon fontSize="small" /></ListItemIcon>Duplicate</MenuItem>
        {menuForm?.status === 'ARCHIVED' ? (
          <MenuItem onClick={() => { setMenu(null); call(`/api/institution/forms/${menuForm.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'PUBLISHED' }) }); }}><ListItemIcon><RestoreIcon fontSize="small" /></ListItemIcon>Restore</MenuItem>
        ) : (
          <MenuItem onClick={() => { setMenu(null); call(`/api/institution/forms/${menuForm.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'ARCHIVED' }) }); }}><ListItemIcon><ArchiveIcon fontSize="small" /></ListItemIcon>Archive</MenuItem>
        )}
        <MenuItem
          disabled={Boolean(menuForm?.version)}
          onClick={() => { setMenu(null); setConfirmDelete(menuForm); }}
          sx={{ color: '#b91c1c' }}
        >
          <ListItemIcon><DeleteIcon fontSize="small" sx={{ color: '#b91c1c' }} /></ListItemIcon>
          {menuForm?.version ? 'Delete (published forms are archived)' : 'Delete'}
        </MenuItem>
      </Menu>

      <Dialog open={Boolean(creating)} onClose={() => (busy ? null : setCreating(null))} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>New form</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField autoFocus label="Name" required value={creating?.name || ''} onChange={(e) => setCreating((c) => ({ ...c, name: e.target.value }))} sx={focusSx} inputProps={{ maxLength: 200 }} />
            <TextField select label="Used for" value={creating?.purpose || 'STANDALONE'} onChange={(e) => setCreating((c) => ({ ...c, purpose: e.target.value }))} sx={focusSx} helperText="Where the form will be placed once it is published. You can change this later.">
              {Object.entries(PURPOSES).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
            </TextField>
            <TextField label="Description (optional)" multiline minRows={2} value={creating?.description || ''} onChange={(e) => setCreating((c) => ({ ...c, description: e.target.value }))} sx={focusSx} />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setCreating(null)} disabled={busy} sx={{ ...btn, color: '#64748b' }}>Cancel</Button>
          <Button variant="contained" onClick={create} disabled={busy || !creating?.name?.trim()} sx={{ ...btn, bgcolor: PURPLE, boxShadow: 'none', '&:hover': { bgcolor: '#7a5cb0' } }}>
            {busy ? 'Creating…' : 'Create and open builder'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(confirmDelete)} onClose={() => setConfirmDelete(null)} maxWidth="xs" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>Delete “{confirmDelete?.name}”?</DialogTitle>
        <DialogContent><Typography variant="body2">The form and its draft are removed for good. It has never been published, so no one has answered it.</Typography></DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirmDelete(null)} sx={{ ...btn, color: '#64748b' }}>Cancel</Button>
          <Button variant="contained" color="error" disabled={busy} onClick={() => { const f = confirmDelete; setConfirmDelete(null); call(`/api/institution/forms/${f.id}`, { method: 'DELETE' }); }} sx={btn}>Delete</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
