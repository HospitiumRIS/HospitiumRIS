'use client';

/**
 * Administration → Forms → a form's responses (#255): every submitted answer, with
 * filters on choice, number and date fields, search, the full response, and export to
 * CSV or Excel. The export holds exactly the rows the table shows. Fields marked
 * sensitive are left out for staff without the view_sensitive_form_data permission.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Alert, Box, Button, Chip, CircularProgress, Container, Dialog, DialogContent, DialogTitle, IconButton, InputAdornment, Menu, MenuItem,
  Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Tooltip, Typography, alpha,
} from '@mui/material';
import {
  Add as AddIcon, Close as CloseIcon, Download as DownloadIcon, DynamicForm as FormsIcon, FilterList as FilterIcon, Home as HomeIcon,
  OpenInNew as OpenIcon, Search as SearchIcon, Shield as SensitiveIcon, TableChart as ResponsesIcon,
} from '@mui/icons-material';
import PageHeader from '@/components/common/PageHeader';
import { FormResponsesList } from '@/components/Forms/ProposalForms';

const PURPLE = '#8b6cbc';
const INK = '#1e293b';
const btn = { textTransform: 'none', fontWeight: 700 };
const whiteBtn = { ...btn, bgcolor: 'white', color: PURPLE, '&:hover': { bgcolor: '#f5f5f5' } };
const cardSx = { borderRadius: 2.5, border: '1px solid', borderColor: 'divider', boxShadow: 'none' };
const SMALL = { size: 'small', sx: { '& .MuiOutlinedInput-root.Mui-focused fieldset': { borderColor: PURPLE } } };
const when = (v) => (v ? new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const RECORD = { PROPOSAL: 'Proposal', ETHICS: 'Ethics application' };
const META_FILTERS = [{ key: '$version', label: 'Form version', kind: 'version' }, { key: '$submitted', label: 'Submitted', kind: 'date' }];

/** The control for one filter. */
function FilterRow({ filter, spec, versions, onChange, onRemove }) {
  let control = null;
  if (spec.kind === 'choice' || spec.kind === 'version') {
    const options = spec.kind === 'version' ? versions.map((v) => ({ id: String(v), label: `Version ${v}` })) : spec.options;
    control = (
      <TextField {...SMALL} select label="Is any of" sx={{ ...SMALL.sx, minWidth: 260 }}
        SelectProps={{ multiple: true, renderValue: (v) => v.map((id) => options.find((o) => o.id === id)?.label || id).join(', ') }}
        value={(filter.values || []).map(String)} onChange={(e) => onChange({ ...filter, values: e.target.value })}>
        {options.map((o) => <MenuItem key={o.id} value={o.id}>{o.label}</MenuItem>)}
      </TextField>
    );
  } else {
    const type = spec.kind === 'date' ? 'date' : 'number';
    const extra = type === 'date' ? { InputLabelProps: { shrink: true } } : {};
    control = (
      <Stack direction="row" spacing={1}>
        <TextField {...SMALL} {...extra} type={type} label={type === 'date' ? 'From' : 'At least'} value={filter.min ?? ''} onChange={(e) => onChange({ ...filter, min: e.target.value })} sx={{ ...SMALL.sx, width: 160 }} />
        <TextField {...SMALL} {...extra} type={type} label={type === 'date' ? 'Until' : 'At most'} value={filter.max ?? ''} onChange={(e) => onChange({ ...filter, max: e.target.value })} sx={{ ...SMALL.sx, width: 160 }} />
      </Stack>
    );
  }
  return (
    <Stack direction="row" spacing={1.5} alignItems="center" data-filter={filter.key}>
      <Typography variant="body2" sx={{ fontWeight: 700, minWidth: 180 }}>{spec.label}</Typography>
      {control}
      <IconButton size="small" onClick={onRemove} aria-label={`Remove the ${spec.label} filter`}><CloseIcon fontSize="small" /></IconButton>
    </Stack>
  );
}

export default function FormResponsesPage() {
  const { formId } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState([]);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState({ filters: [], search: '' });
  const [addAnchor, setAddAnchor] = useState(null);
  const [exportAnchor, setExportAnchor] = useState(null);
  const [open, setOpen] = useState(null);

  // Filters and search apply a moment after the last change.
  useEffect(() => {
    const t = setTimeout(() => setQuery({ filters, search }), 300);
    return () => clearTimeout(t);
  }, [filters, search]);

  const qs = useMemo(() => {
    const p = new URLSearchParams();
    if (query.filters.length) p.set('filters', JSON.stringify(query.filters));
    if (query.search.trim()) p.set('search', query.search.trim());
    return p.toString();
  }, [query]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/institution/forms/${encodeURIComponent(formId)}/responses${qs ? `?${qs}` : ''}`, { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Could not load the responses');
      setData(json);
      setError('');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [formId, qs]);
  useEffect(() => { load(); }, [load]);

  const openResponse = async (id) => {
    setOpen({ loading: true });
    try {
      const res = await fetch(`/api/institution/forms/${encodeURIComponent(formId)}/responses/${encodeURIComponent(id)}`, { credentials: 'include' });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Could not open the response');
      setOpen({ response: json.response });
    } catch (e) {
      setOpen({ error: e.message });
    }
  };

  const specs = useMemo(() => [...(data?.filterable || []), ...META_FILTERS], [data]);
  const specOf = (key) => specs.find((s) => s.key === key);
  const unused = specs.filter((s) => !filters.some((f) => f.key === s.key));
  const exportHref = (format, groups) => {
    const p = new URLSearchParams(qs);
    p.set('format', format);
    if (groups) p.set('groups', groups);
    return `/api/institution/forms/${encodeURIComponent(formId)}/responses/export?${p.toString()}`;
  };
  const fields = data?.columns?.fields || [];
  const filtered = query.filters.length > 0 || query.search.trim().length > 0;

  return (
    <Box sx={{ bgcolor: '#f8fafc', minHeight: '100vh' }}>
      <PageHeader
        title={data?.form?.name ? `${data.form.name}: responses` : 'Responses'}
        description="Every submitted answer to this form. Filter, open a response, or export what you see."
        icon={<ResponsesIcon sx={{ fontSize: 32 }} />}
        breadcrumbs={[
          { label: 'Administration', icon: <HomeIcon sx={{ fontSize: 16 }} />, path: '/institution' },
          { label: 'Forms', path: '/institution/administration/forms' },
          { label: data?.form?.name || 'Form', path: `/institution/administration/forms/${formId}` },
          { label: 'Responses' },
        ]}
        actionButton={(
          <Stack direction="row" spacing={1}>
            <Button variant="contained" startIcon={<FormsIcon />} component={Link} href={`/institution/administration/forms/${formId}`} sx={whiteBtn}>Open in builder</Button>
            <Button variant="contained" startIcon={<DownloadIcon />} disabled={!data?.rows?.length} onClick={(e) => setExportAnchor(e.currentTarget)} sx={whiteBtn}>Export</Button>
          </Stack>
        )}
      />
      <Menu anchorEl={exportAnchor} open={Boolean(exportAnchor)} onClose={() => setExportAnchor(null)}>
        <Typography variant="caption" color="text.secondary" sx={{ px: 2, py: 0.5, display: 'block' }}>
          {filtered ? `The ${data?.rows?.length || 0} responses shown` : 'All responses'}, one row each
        </Typography>
        <MenuItem component="a" href={exportHref('xlsx', 'sheets')} onClick={() => setExportAnchor(null)}>Excel: tables on their own sheets</MenuItem>
        <MenuItem component="a" href={exportHref('xlsx', 'flatten')} onClick={() => setExportAnchor(null)}>Excel: tables in one cell</MenuItem>
        <MenuItem component="a" href={exportHref('csv')} onClick={() => setExportAnchor(null)}>CSV</MenuItem>
      </Menu>

      <Container maxWidth="xl" sx={{ py: 3 }}>
        {error ? <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert> : null}
        {data?.hiddenSensitive ? (
          <Alert severity="info" icon={<SensitiveIcon />} sx={{ mb: 2 }}>
            {data.hiddenSensitive === 1 ? 'One field is' : `${data.hiddenSensitive} fields are`} marked sensitive and left out of this table and its exports.
            Seeing them needs the &ldquo;view_sensitive_form_data&rdquo; permission on your account type.
          </Alert>
        ) : null}

        <Paper sx={{ ...cardSx, p: 2, mb: 2 }}>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} alignItems={{ md: 'center' }}>
            <TextField {...SMALL} placeholder="Search names, emails, records and answers" value={search} onChange={(e) => setSearch(e.target.value)}
              InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }} sx={{ ...SMALL.sx, flex: 1, maxWidth: 480 }} />
            <Button startIcon={<AddIcon />} disabled={!unused.length} onClick={(e) => setAddAnchor(e.currentTarget)} sx={{ ...btn, color: PURPLE }}>Add a filter</Button>
            <Box sx={{ flex: 1 }} />
            <Typography variant="body2" color="text.secondary" data-count>
              {loading ? <CircularProgress size={14} sx={{ color: PURPLE, mr: 1, verticalAlign: 'middle' }} /> : null}
              {data ? (filtered ? `${data.rows.length} of ${data.total} responses` : `${data.total} response${data.total === 1 ? '' : 's'}`) : ''}
            </Typography>
          </Stack>
          <Menu anchorEl={addAnchor} open={Boolean(addAnchor)} onClose={() => setAddAnchor(null)}>
            {unused.map((s) => (
              <MenuItem key={s.key} onClick={() => { setFilters((f) => [...f, { key: s.key }]); setAddAnchor(null); }}>
                <FilterIcon fontSize="small" sx={{ mr: 1, color: '#94a3b8' }} />{s.label}
              </MenuItem>
            ))}
          </Menu>
          {filters.length ? (
            <Stack spacing={1.25} sx={{ mt: 2 }}>
              {filters.map((f, i) => {
                const spec = specOf(f.key);
                if (!spec) return null;
                return (
                  <FilterRow key={f.key} filter={f} spec={spec} versions={data?.versions || []}
                    onChange={(next) => setFilters((all) => all.map((x, j) => (j === i ? next : x)))}
                    onRemove={() => setFilters((all) => all.filter((_, j) => j !== i))} />
                );
              })}
              <Box><Button size="small" onClick={() => setFilters([])} sx={{ ...btn, color: '#64748b' }}>Clear filters</Button></Box>
            </Stack>
          ) : null}
        </Paper>

        {!data && !error ? <Box sx={{ py: 8, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box> : null}
        {data && !data.total ? (
          <Paper sx={{ ...cardSx, py: 6, textAlign: 'center' }}>
            <ResponsesIcon sx={{ fontSize: 40, color: alpha(PURPLE, 0.5) }} />
            <Typography sx={{ fontWeight: 800, color: INK, mt: 1 }}>No responses yet</Typography>
            <Typography variant="body2" color="text.secondary">Answers appear here once researchers submit them.</Typography>
          </Paper>
        ) : null}
        {data?.total ? (
          <TableContainer component={Paper} sx={{ ...cardSx, maxHeight: '70vh' }}>
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  {['Submitted', 'Researcher', 'Linked record', 'Version', ...fields.map((f) => f.label)].map((h) => (
                    <TableCell key={h} sx={{ fontWeight: 800, color: '#475569', whiteSpace: 'nowrap', bgcolor: '#f8fafc' }}>{h}</TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {data.rows.map((r) => (
                  <TableRow key={r.id} hover sx={{ cursor: 'pointer' }} onClick={() => openResponse(r.id)} data-response={r.id}>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{when(r.submittedAt)}</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      <Typography variant="body2" sx={{ fontWeight: 700 }}>{r.who?.name || '—'}</Typography>
                      <Typography variant="caption" color="text.secondary">{r.who?.email}</Typography>
                    </TableCell>
                    <TableCell sx={{ maxWidth: 240 }} onClick={(e) => e.stopPropagation()}>
                      {r.record ? (
                        <Button component={Link} href={r.record.href} size="small" endIcon={<OpenIcon sx={{ fontSize: '14px !important' }} />} sx={{ ...btn, color: PURPLE, px: 0, minWidth: 0, justifyContent: 'flex-start', textAlign: 'left' }}>
                          <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 200, display: 'inline-block' }}>{RECORD[r.record.type]}: {r.record.title}</Box>
                        </Button>
                      ) : <Typography variant="caption" color="text.secondary">Standalone</Typography>}
                    </TableCell>
                    <TableCell><Chip size="small" label={`v${r.version}`} sx={{ height: 20, fontWeight: 700, bgcolor: alpha(PURPLE, 0.08), color: PURPLE }} /></TableCell>
                    {fields.map((f) => (
                      <TableCell key={f.key} sx={{ maxWidth: 240 }}>
                        <Tooltip title={r.cells[f.key] && r.cells[f.key].length > 40 ? r.cells[f.key] : ''}>
                          <Typography variant="body2" noWrap sx={{ color: r.cells[f.key] ? INK : '#cbd5e1' }}>{r.cells[f.key] || '—'}</Typography>
                        </Tooltip>
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
                {!data.rows.length ? (
                  <TableRow><TableCell colSpan={4 + fields.length} sx={{ py: 4, textAlign: 'center', color: '#64748b' }}>No responses match these filters.</TableCell></TableRow>
                ) : null}
              </TableBody>
            </Table>
          </TableContainer>
        ) : null}
      </Container>

      <Dialog open={Boolean(open)} onClose={() => setOpen(null)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ fontWeight: 800, pr: 6 }}>
          {open?.response ? `${open.response.who?.name || 'Response'} · ${when(open.response.submittedAt)}` : 'Response'}
          <IconButton onClick={() => setOpen(null)} sx={{ position: 'absolute', right: 12, top: 12 }} aria-label="Close"><CloseIcon /></IconButton>
        </DialogTitle>
        <DialogContent dividers sx={{ bgcolor: '#f8fafc' }}>
          {open?.loading ? <Box sx={{ py: 6, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box> : null}
          {open?.error ? <Alert severity="error">{open.error}</Alert> : null}
          {open?.response ? (
            <Stack spacing={2}>
              {open.response.record ? (
                <Box>
                  <Button component={Link} href={open.response.record.href} endIcon={<OpenIcon />} sx={{ ...btn, color: PURPLE, px: 0 }}>
                    Open the {RECORD[open.response.record.type]?.toLowerCase()}: {open.response.record.title}
                  </Button>
                </Box>
              ) : null}
              {open.response.hiddenSensitive ? <Alert severity="info" icon={<SensitiveIcon />}>Sensitive fields are left out.</Alert> : null}
              <FormResponsesList
                responses={[open.response]}
                fileHref={(f) => (f?.fileId ? `/api/files/${f.fileId}` : f?.url || null)}
              />
            </Stack>
          ) : null}
        </DialogContent>
      </Dialog>
    </Box>
  );
}
