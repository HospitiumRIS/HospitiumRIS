'use client';

/**
 * Administration → Forms → builder (#252).
 *
 * Build: a palette of field types; sections with fields you drag (or move with the
 * keyboard) within and between sections; a settings panel for the selected field.
 * Preview: the form as researchers will see it, at desktop or mobile width.
 * Test: fill it in as a researcher, with the real checks; nothing is saved.
 *
 * Field keys are made once when a field is added and never change, whatever its label.
 * The same rules (src/lib/forms/definition.js, logic.js) run here and on the server.
 * Show/hide rules and calculated fields (#253) may only use fields above them.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { DragDropContext, Draggable, Droppable } from '@hello-pangea/dnd';
import {
  Alert, Box, Button, Checkbox, Chip, CircularProgress, Container, Dialog, DialogActions, DialogContent, DialogTitle, Divider, FormControlLabel, IconButton, InputAdornment,
  MenuItem, Paper, Stack, Switch, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography, alpha,
} from '@mui/material';
import {
  Add as AddIcon,
  ArrowBack as BackIcon,
  ArrowDownward as DownIcon,
  ArrowUpward as UpIcon,
  Build as BuildIcon,
  CheckCircle as OkIcon,
  ContentCopy as CopyIcon,
  DeleteOutline as RemoveIcon,
  DesktopWindows as DesktopIcon,
  DragIndicator as DragIcon,
  DynamicForm as FormsIcon,
  ErrorOutline as ProblemIcon,
  Home as HomeIcon,
  Lock as OfficeIcon,
  Shield as SensitiveIcon,
  PhoneIphone as MobileIcon,
  PlayArrow as TestIcon,
  RestartAlt as ResetIcon,
  Save as SaveIcon,
  Visibility as PreviewIcon,
  VisibilityOff as HiddenIcon,
  Publish as PublishIcon,
  History as HistoryIcon,
  TableChart as ResponsesIcon,
} from '@mui/icons-material';
import PageHeader from '@/components/common/PageHeader';
import FormRenderer from '@/components/Forms/FormRenderer';
import { CalcEditor, RuleEditor } from '@/components/Forms/RuleEditor';
import {
  CURRENCIES, FIELD_TYPES, FILE_TYPES, MAX_FIELDS, MAX_OPTIONS, PALETTE_GROUPS, PURPOSES,
  countInputFields, isInput, newField, newKey, newSection, normalizeDefinition,
} from '@/lib/forms/definition';
import { FACTS, evaluateForm, fieldsAbove, fieldsAboveSection, formErrors, usesOf } from '@/lib/forms/logic';
import { ROUTES, diffDefinitions, normalizePlacement, placementErrors, sameDefinition } from '@/lib/forms/versions';

const DEPARTMENT_SUGGESTIONS = ['Medicine', 'Surgery', 'Pediatrics', 'Obstetrics and Gynecology', 'Public Health', 'Nursing', 'Pharmacy', 'Clinical Research'];

/** The changes publishing would make (or made), in words. */
function Changelog({ changes }) {
  if (!changes) return null;
  const rows = [
    ...changes.fields.added.map((f) => ['Added', `${f.label}${f.table ? ` (column in ${f.table})` : ''}`]),
    ...changes.fields.changed.map((f) => ['Changed', `${f.label}${f.was ? ` (was “${f.was}”)` : ''}: ${f.what.join(', ')}`]),
    ...changes.fields.removed.map((f) => ['Removed', `${f.label}${f.answered ? ' (answers already given keep it)' : ''}`]),
    ...changes.sections.added.map((x) => ['New section', x.title]),
    ...changes.sections.changed.map((x) => ['Section changed', `${x.title}: ${x.what.join(', ')}`]),
    ...changes.sections.removed.map((x) => ['Section removed', x.title]),
  ];
  if (!rows.length) return <Typography variant="body2" color="text.secondary">No changes.</Typography>;
  const color = { Added: '#166534', 'New section': '#166534', Removed: '#b91c1c', 'Section removed': '#b91c1c' };
  return (
    <Stack spacing={0.5}>
      {rows.map(([kind, text], i) => (
        <Stack key={i} direction="row" spacing={1} alignItems="baseline">
          <Typography variant="caption" sx={{ fontWeight: 800, minWidth: 104, color: color[kind] || '#92400e' }}>{kind}</Typography>
          <Typography variant="body2">{text}</Typography>
        </Stack>
      ))}
    </Stack>
  );
}

/** Where the published form appears (#254). */
/** A standalone form's own link, to share with researchers (#254). */
function FormLink({ formId, published }) {
  const [copied, setCopied] = useState(false);
  if (!formId) return null;
  if (!published) return <Typography variant="caption" color="text.secondary">Its link for researchers appears here once it is published. Researchers also find it under Projects → Forms.</Typography>;
  const url = `${typeof window !== 'undefined' ? window.location.origin : ''}/researcher/forms/${formId}`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); }
  };
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
      <Typography variant="body2" sx={{ fontWeight: 700, minWidth: 160 }}>Link for researchers</Typography>
      <TextField {...SMALL} value={url} InputProps={{ readOnly: true }} onFocus={(e) => e.target.select()} inputProps={{ 'aria-label': 'Link for researchers' }} />
      <Button size="small" variant="outlined" onClick={copy} sx={{ ...btn, flexShrink: 0, color: PURPLE, borderColor: alpha(PURPLE, 0.5) }}>{copied ? 'Copied' : 'Copy link'}</Button>
    </Stack>
  );
}

function PlacementEditor({ purpose, placement, onChange, formId = null, published = false }) {
  const p = normalizePlacement(purpose, placement);
  if (purpose === 'PROPOSAL' || purpose === 'UPLOAD') {
    const toggle = (r) => onChange({ ...p, routes: p.routes.includes(r) ? p.routes.filter((x) => x !== r) : [...p.routes, r] });
    return (
      <Stack spacing={1.25}>
        <Typography variant="body2" sx={{ fontWeight: 700 }}>Show it on proposals submitted through</Typography>
        <Stack direction="row" spacing={2}>
          {Object.entries(ROUTES).map(([r, label]) => (
            <FormControlLabel key={r} control={<Checkbox size="small" checked={p.routes.includes(r)} onChange={() => toggle(r)} sx={{ '&.Mui-checked': { color: PURPLE } }} />} label={label} />
          ))}
        </Stack>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
          <TextField
            {...SMALL}
            select
            label="Only for these funding sources (optional)"
            SelectProps={{ multiple: true, renderValue: (v) => (v.length ? v.join(', ') : 'Every funding source') }}
            value={p.fundingSources}
            onChange={(e) => onChange({ ...p, fundingSources: e.target.value })}
          >
            {FACTS.fundingSource.options.map((o) => <MenuItem key={o} value={o}><Checkbox size="small" checked={p.fundingSources.includes(o)} />{o}</MenuItem>)}
          </TextField>
          <TextField
            {...SMALL}
            label="Only for these departments (optional)"
            placeholder={`e.g. ${DEPARTMENT_SUGGESTIONS.slice(0, 2).join(', ')}`}
            value={p.departments.join(', ')}
            onChange={(e) => onChange({ ...p, departments: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })}
            helperText="Separate with commas. Leave empty for every department."
          />
        </Stack>
      </Stack>
    );
  }
  if (purpose === 'ETHICS') return <Typography variant="body2" color="text.secondary">Shown as an extra step on ethics applications once published.</Typography>;
  if (purpose === 'STANDALONE') {
    return (
      <Stack spacing={1.5}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
        <Typography variant="body2" sx={{ fontWeight: 700, minWidth: 160 }}>Open for answers</Typography>
        <TextField {...SMALL} type="date" label="From (optional)" InputLabelProps={{ shrink: true }} value={p.opensAt || ''} onChange={(e) => onChange({ ...p, opensAt: e.target.value || null })} />
        <TextField {...SMALL} type="date" label="Until (optional)" InputLabelProps={{ shrink: true }} value={p.closesAt || ''} onChange={(e) => onChange({ ...p, closesAt: e.target.value || null })} />
      </Stack>
      <FormLink formId={formId} published={published} />
      </Stack>
    );
  }
  return null;
}
import { checkAnswers, initialAnswers } from '@/lib/forms/answers';

const PURPLE = '#8b6cbc';
const INK = '#1e293b';
const btn = { textTransform: 'none', fontWeight: 700 };
const whiteBtn = { ...btn, bgcolor: 'white', color: PURPLE, '&:hover': { bgcolor: '#f5f5f5' }, '&.Mui-disabled': { bgcolor: alpha('#fff', 0.6) } };
const cardSx = { p: 2, borderRadius: 2.5, border: '1px solid', borderColor: 'divider', boxShadow: 'none' };
const focusSx = { '& .MuiOutlinedInput-root.Mui-focused fieldset': { borderColor: PURPLE }, '& .MuiInputLabel-root.Mui-focused': { color: PURPLE } };
const switchSx = { '& .Mui-checked': { color: `${PURPLE} !important` }, '& .Mui-checked + .MuiSwitch-track': { bgcolor: `${PURPLE} !important` } };
const SMALL = { size: 'small', fullWidth: true, sx: focusSx };

const clone = (x) => JSON.parse(JSON.stringify(x));
// Palette items in the order they are drawn (the drag library needs that order)
const PALETTE_ORDER = PALETTE_GROUPS.flatMap((g) => Object.keys(FIELD_TYPES).filter((t) => FIELD_TYPES[t].group === g));
const numOrNull = (v) => (v === '' || v === null || v === undefined ? null : Number(v));

// ---------------------------------------------------------------------------
// Pure edits on the definition (by field key: keys are unique)

function mapField(def, key, fn) {
  return {
    ...def,
    sections: def.sections.map((s) => ({
      ...s,
      fields: s.fields.map((f) => {
        if (f.key === key) return fn(f);
        if (f.fields) return { ...f, fields: f.fields.map((sub) => (sub.key === key ? fn(sub) : sub)) };
        return f;
      }),
    })),
  };
}

function findField(def, key) {
  for (const s of def.sections) {
    for (const f of s.fields) {
      if (f.key === key) return { field: f, section: s, parent: null };
      for (const sub of f.fields || []) if (sub.key === key) return { field: sub, section: s, parent: f };
    }
  }
  return null;
}

function removeField(def, key) {
  return {
    ...def,
    sections: def.sections.map((s) => ({
      ...s,
      fields: s.fields.filter((f) => f.key !== key).map((f) => (f.fields ? { ...f, fields: f.fields.filter((sub) => sub.key !== key) } : f)),
    })),
  };
}

/** A copy of a field with fresh keys (a duplicate is a new field). */
function copyField(f) {
  const c = clone(f);
  c.key = newKey();
  c.label = c.label ? `${c.label} (copy)` : c.label;
  (c.fields || []).forEach((sub) => { sub.key = newKey(); });
  (c.options || []).forEach((o) => { o.id = newKey('o'); });
  return c;
}

/** Change a field's type, keeping its key, label, help and required setting. */
function changeType(f, type) {
  const fresh = newField(type);
  return { ...fresh, key: f.key, label: f.label || fresh.label, help: f.help, required: isInput(type) ? f.required : false, visibility: f.visibility, options: fresh.options && f.options?.length ? f.options : fresh.options };
}

// ---------------------------------------------------------------------------
// Settings panel for one field

function OptionsEditor({ field, onChange }) {
  const opts = field.options || [];
  const set = (next) => onChange({ ...field, options: next });
  return (
    <Box>
      <Typography variant="caption" sx={{ fontWeight: 800, color: '#475569' }}>OPTIONS ({opts.length}/{MAX_OPTIONS})</Typography>
      <Stack spacing={1} sx={{ mt: 0.75 }}>
        {opts.map((o, i) => (
          <Stack key={o.id} direction="row" spacing={0.5} alignItems="center">
            <TextField {...SMALL} value={o.label} placeholder={`Option ${i + 1}`} onChange={(e) => set(opts.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} inputProps={{ maxLength: 200, 'aria-label': `Option ${i + 1}` }} />
            <IconButton size="small" disabled={i === 0} onClick={() => { const a = [...opts]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; set(a); }} aria-label="Move option up"><UpIcon sx={{ fontSize: 16 }} /></IconButton>
            <IconButton size="small" disabled={i === opts.length - 1} onClick={() => { const a = [...opts]; [a[i + 1], a[i]] = [a[i], a[i + 1]]; set(a); }} aria-label="Move option down"><DownIcon sx={{ fontSize: 16 }} /></IconButton>
            <IconButton size="small" onClick={() => set(opts.filter((_, j) => j !== i))} aria-label="Remove option"><RemoveIcon sx={{ fontSize: 16 }} /></IconButton>
          </Stack>
        ))}
      </Stack>
      <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
        <Button size="small" startIcon={<AddIcon />} disabled={opts.length >= MAX_OPTIONS} onClick={() => set([...opts, { id: newKey('o'), label: '' }])} sx={{ ...btn, color: PURPLE }}>Add option</Button>
        <Button
          size="small"
          onClick={() => {
            // eslint-disable-next-line no-alert
            const text = window.prompt('Paste options, one per line:');
            if (!text) return;
            const added = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((label) => ({ id: newKey('o'), label }));
            set([...opts, ...added].slice(0, MAX_OPTIONS));
          }}
          sx={{ ...btn, color: '#64748b' }}
        >
          Paste a list
        </Button>
      </Stack>
    </Box>
  );
}

function ConfigFields({ field, onChange }) {
  const c = field.config || {};
  const setC = (patch) => onChange({ ...field, config: { ...c, ...patch } });
  const numInput = (label, k, extra = {}) => (
    <TextField {...SMALL} type="number" label={label} value={c[k] ?? ''} onChange={(e) => setC({ [k]: numOrNull(e.target.value) })} {...extra} />
  );
  switch (field.type) {
    case 'short_text':
      return (
        <Stack spacing={1.25}>
          <Stack direction="row" spacing={1}>{numInput('Min length', 'minLength')}{numInput('Max length', 'maxLength')}</Stack>
          <TextField {...SMALL} label="Pattern (regular expression, optional)" value={c.pattern || ''} onChange={(e) => setC({ pattern: e.target.value })} helperText="e.g. [A-Z]{3}-\d{4} for a code like KNH-2026" />
        </Stack>
      );
    case 'long_text':
      return <Stack direction="row" spacing={1}>{numInput('Min length', 'minLength')}{numInput('Max length', 'maxLength')}</Stack>;
    case 'rich_text':
      return numInput('Max length (characters)', 'maxLength');
    case 'number':
      return (
        <Stack spacing={1.25}>
          <Stack direction="row" spacing={1}>{numInput('Minimum', 'min')}{numInput('Maximum', 'max')}</Stack>
          <Stack direction="row" spacing={1}>
            {numInput('Decimal places', 'decimals', { inputProps: { min: 0, max: 6 } })}
            <TextField {...SMALL} label="Unit (optional)" value={c.unit || ''} onChange={(e) => setC({ unit: e.target.value })} placeholder="e.g. kg, participants" />
          </Stack>
        </Stack>
      );
    case 'currency':
      return (
        <Stack spacing={1.25}>
          <TextField {...SMALL} select label="Currency" value={c.currency || 'KES'} onChange={(e) => setC({ currency: e.target.value })}>
            {CURRENCIES.map((x) => <MenuItem key={x} value={x}>{x}</MenuItem>)}
          </TextField>
          <Stack direction="row" spacing={1}>{numInput('Minimum', 'min')}{numInput('Maximum', 'max')}</Stack>
        </Stack>
      );
    case 'date':
      return (
        <Stack direction="row" spacing={1}>
          <TextField {...SMALL} type="date" label="Earliest" InputLabelProps={{ shrink: true }} value={c.min || ''} onChange={(e) => setC({ min: e.target.value })} />
          <TextField {...SMALL} type="date" label="Latest" InputLabelProps={{ shrink: true }} value={c.max || ''} onChange={(e) => setC({ max: e.target.value })} />
        </Stack>
      );
    case 'single_choice':
      return (
        <Stack spacing={1.5}>
          <TextField {...SMALL} select label="Show as" value={c.display || 'radio'} onChange={(e) => setC({ display: e.target.value })}>
            <MenuItem value="radio">Buttons (best for a few options)</MenuItem>
            <MenuItem value="dropdown">Dropdown (best for many)</MenuItem>
          </TextField>
          <OptionsEditor field={field} onChange={onChange} />
        </Stack>
      );
    case 'multi_choice':
      return (
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={1}>{numInput('Choose at least', 'minSelected')}{numInput('Choose at most', 'maxSelected')}</Stack>
          <OptionsEditor field={field} onChange={onChange} />
        </Stack>
      );
    case 'rating':
      return (
        <Stack spacing={1.25}>
          <TextField {...SMALL} select label="Scale" value={c.scale || 5} onChange={(e) => setC({ scale: Number(e.target.value) })}>
            {[3, 4, 5, 7, 10].map((n) => <MenuItem key={n} value={n}>1 to {n}</MenuItem>)}
          </TextField>
          <Stack direction="row" spacing={1}>
            <TextField {...SMALL} label="Low end label" value={c.lowLabel || ''} onChange={(e) => setC({ lowLabel: e.target.value })} placeholder="e.g. Poor" />
            <TextField {...SMALL} label="High end label" value={c.highLabel || ''} onChange={(e) => setC({ highLabel: e.target.value })} placeholder="e.g. Excellent" />
          </Stack>
        </Stack>
      );
    case 'declaration':
      return <TextField {...SMALL} multiline minRows={3} label="Statement to confirm" value={c.statement || ''} onChange={(e) => setC({ statement: e.target.value })} />;
    case 'file':
      return (
        <Stack spacing={1.25}>
          <TextField
            {...SMALL}
            select
            label="Allowed file types"
            SelectProps={{ multiple: true, renderValue: (v) => v.join(', ').toUpperCase() }}
            value={c.accept || []}
            onChange={(e) => setC({ accept: e.target.value })}
          >
            {FILE_TYPES.map((x) => <MenuItem key={x} value={x}><Checkbox size="small" checked={(c.accept || []).includes(x)} />{x.toUpperCase()}</MenuItem>)}
          </TextField>
          {numInput('Max size per file (MB)', 'maxSizeMb', { inputProps: { min: 1, max: 50 } })}
          <FormControlLabel control={<Switch size="small" checked={Boolean(c.multiple)} onChange={(e) => setC({ multiple: e.target.checked })} sx={switchSx} />} label="Allow several files" />
        </Stack>
      );
    case 'group':
      return (
        <Stack spacing={1.25}>
          <Stack direction="row" spacing={1}>{numInput('Min rows', 'minRows')}{numInput('Max rows', 'maxRows')}</Stack>
          <TextField {...SMALL} label="Add-row button text" value={c.addLabel || ''} onChange={(e) => setC({ addLabel: e.target.value })} />
        </Stack>
      );
    case 'heading':
      return <TextField {...SMALL} label="Heading text" value={c.text || ''} onChange={(e) => setC({ text: e.target.value })} />;
    case 'paragraph':
      return <TextField {...SMALL} multiline minRows={4} label="Text" value={c.text || ''} onChange={(e) => setC({ text: e.target.value })} />;
    case 'link':
      return (
        <Stack spacing={1.25}>
          <TextField {...SMALL} label="Link text" value={c.text || ''} onChange={(e) => setC({ text: e.target.value })} />
          <TextField {...SMALL} label="Web address" value={c.url || ''} onChange={(e) => setC({ url: e.target.value })} placeholder="https://" />
        </Stack>
      );
    default:
      return null;
  }
}

/** Columns of a repeating table. */
function TableColumns({ field, onChange, onSelect }) {
  const cols = field.fields || [];
  const set = (next) => onChange({ ...field, fields: next });
  const allowed = Object.keys(FIELD_TYPES).filter((t) => isInput(t) && t !== 'group' && t !== 'rich_text');
  // e.g. a "Line total" column: quantity × unit cost (#253)
  return (
    <Box>
      <Typography variant="caption" sx={{ fontWeight: 800, color: '#475569' }}>COLUMNS</Typography>
      <Stack spacing={1} sx={{ mt: 0.75 }}>
        {cols.map((col, i) => (
          <Stack key={col.key} direction="row" spacing={0.5} alignItems="center">
            <TextField {...SMALL} value={col.label} placeholder={`Column ${i + 1}`} onChange={(e) => set(cols.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} inputProps={{ 'aria-label': `Column ${i + 1}` }} />
            <TextField size="small" select value={col.type} onChange={(e) => set(cols.map((x, j) => (j === i ? changeType(x, e.target.value) : x)))} sx={{ ...focusSx, minWidth: 130 }} inputProps={{ 'aria-label': 'Column type' }}>
              {allowed.map((t) => <MenuItem key={t} value={t}>{FIELD_TYPES[t].label}</MenuItem>)}
            </TextField>
            <Tooltip title="More settings"><IconButton size="small" onClick={() => onSelect(col.key)} aria-label="Column settings"><BuildIcon sx={{ fontSize: 16 }} /></IconButton></Tooltip>
            <IconButton size="small" onClick={() => set(cols.filter((_, j) => j !== i))} aria-label="Remove column"><RemoveIcon sx={{ fontSize: 16 }} /></IconButton>
          </Stack>
        ))}
      </Stack>
      <Button size="small" startIcon={<AddIcon />} disabled={cols.length >= 12} onClick={() => set([...cols, { ...newField('short_text'), label: '' }])} sx={{ ...btn, color: PURPLE, mt: 1 }}>Add column</Button>
    </Box>
  );
}

function FieldSettings({ found, onChange, onSelect, errors, def }) {
  if (!found) {
    return (
      <Paper sx={cardSx}>
        <Typography sx={{ fontWeight: 800, color: INK }}>Field settings</Typography>
        <Typography variant="body2" color="text.secondary">Select a field to change its label, help text, checks and who fills it in.</Typography>
      </Paper>
    );
  }
  const { field, parent } = found;
  const t = FIELD_TYPES[field.type];
  const set = (patch) => onChange({ ...field, ...patch });
  const typeChoices = Object.keys(FIELD_TYPES).filter((x) => !parent || (isInput(x) && x !== 'group' && x !== 'rich_text'));
  return (
    <Paper sx={cardSx}>
      <Stack direction="row" alignItems="center" sx={{ mb: 1.5 }}>
        <Box sx={{ flex: 1 }}>
          <Typography sx={{ fontWeight: 800, color: INK }}>{parent ? `Column of “${parent.label || 'table'}”` : 'Field settings'}</Typography>
          <Typography variant="caption" color="text.secondary">Key <code>{field.key}</code> · stays the same if you rename the field</Typography>
        </Box>
        {parent ? <Button size="small" onClick={() => onSelect(parent.key)} sx={{ ...btn, color: PURPLE }}>Back to table</Button> : null}
      </Stack>
      {errors.length ? (
        <Alert severity="warning" sx={{ mb: 1.5, py: 0 }}>{errors.map((e) => e.message.split(': ').slice(1).join(': ') || e.message).join(' ')}</Alert>
      ) : null}
      <Stack spacing={1.5}>
        <TextField {...SMALL} select label="Type" value={field.type} onChange={(e) => onChange(changeType(field, e.target.value))}>
          {typeChoices.map((x) => <MenuItem key={x} value={x}>{FIELD_TYPES[x].label}</MenuItem>)}
        </TextField>
        {isInput(field.type) ? (
          <>
            <TextField {...SMALL} label="Label" value={field.label} onChange={(e) => set({ label: e.target.value })} inputProps={{ maxLength: 300 }} />
            <TextField {...SMALL} multiline minRows={2} label="Help text (optional)" value={field.help} onChange={(e) => set({ help: e.target.value })} />
            {['short_text', 'long_text', 'email', 'phone', 'url', 'number', 'currency', 'person', 'department'].includes(field.type) ? (
              <TextField {...SMALL} label="Placeholder (optional)" value={field.placeholder} onChange={(e) => set({ placeholder: e.target.value })} />
            ) : null}
            {['short_text', 'long_text', 'number', 'currency', 'email', 'url', 'department'].includes(field.type) ? (
              <TextField {...SMALL} label="Default answer (optional)" value={field.defaultValue ?? ''} onChange={(e) => set({ defaultValue: e.target.value === '' ? null : e.target.value })} />
            ) : null}
            <FormControlLabel control={<Switch size="small" checked={field.required} onChange={(e) => set({ required: e.target.checked })} sx={switchSx} />} label={field.type === 'group' ? 'At least one row required' : 'Required'} />
            {!parent ? (
              <TextField {...SMALL} select label="Who fills it in" value={field.visibility} onChange={(e) => set({ visibility: e.target.value })} helperText={field.visibility === 'office' ? 'Hidden from researchers; the research office completes it.' : undefined}>
                <MenuItem value="researcher">The researcher</MenuItem>
                <MenuItem value="office">Research office only</MenuItem>
              </TextField>
            ) : null}
            {!parent && field.type !== 'calculated' ? (
              <FormControlLabel
                control={<Switch size="small" checked={Boolean(field.sensitive)} onChange={(e) => set({ sensitive: e.target.checked })} sx={switchSx} />}
                label={(
                  <Box>
                    <Typography variant="body2">Sensitive</Typography>
                    <Typography variant="caption" color="text.secondary">Left out of response tables and exports for staff without the &ldquo;view_sensitive_form_data&rdquo; permission.</Typography>
                  </Box>
                )}
                sx={{ alignItems: 'flex-start', '& .MuiSwitch-root': { mt: -0.5 } }}
              />
            ) : null}
          </>
        ) : null}
        {Object.keys(t.config || {}).length || t.choices ? <Divider /> : null}
        {field.type === 'calculated' ? (() => {
          // A calculation may use fields above it; a column also the columns to its left
          const owner = parent || field;
          const above = fieldsAbove(def, owner.key).map((x) => x.field);
          const left = parent ? (parent.fields || []).slice(0, (parent.fields || []).findIndex((x) => x.key === field.key)) : [];
          return <CalcEditor field={field} onChange={onChange} fields={[...above, ...left]} tables={parent ? [] : above.filter((x) => x.type === 'group')} />;
        })() : <ConfigFields field={field} onChange={onChange} />}
        {!parent ? (
          <>
            <Divider />
            <RuleEditor rule={field.showIf} onChange={(showIf) => set({ showIf })} fields={fieldsAbove(def, field.key).map((x) => x.field)} subject="field" />
          </>
        ) : null}
        {field.type === 'group' ? <TableColumns field={field} onChange={onChange} onSelect={onSelect} /> : null}
      </Stack>
    </Paper>
  );
}

// ---------------------------------------------------------------------------
// Field card in a section

function FieldCard({ field, selected, problem, onSelect, onDuplicate, onRemove, onMove, first, last, dragHandleProps }) {
  const t = FIELD_TYPES[field.type];
  const title = isInput(field.type) ? field.label || <em style={{ color: '#94a3b8' }}>No label</em> : field.config?.text || field.config?.url || t.label;
  return (
    <Box
      onClick={onSelect}
      onKeyDown={(e) => { if (e.key === 'Enter') onSelect(); }}
      tabIndex={0}
      role="button"
      aria-pressed={selected}
      sx={{
        display: 'flex', alignItems: 'center', gap: 1, p: 1.25, pr: 0.5, borderRadius: 2, bgcolor: 'white', cursor: 'pointer',
        border: '1px solid', borderColor: selected ? PURPLE : problem ? '#f59e0b' : 'divider',
        boxShadow: selected ? `0 0 0 3px ${alpha(PURPLE, 0.15)}` : 'none',
        '&:focus-visible': { outline: `2px solid ${PURPLE}` },
      }}
    >
      <Box {...dragHandleProps} sx={{ display: 'flex', color: '#94a3b8', cursor: 'grab' }} aria-label="Drag to move"><DragIcon fontSize="small" /></Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 700, color: INK }} noWrap>{title}{field.required ? <Box component="span" sx={{ color: '#b91c1c' }}> *</Box> : null}</Typography>
        <Stack direction="row" spacing={0.75} alignItems="center">
          <Typography variant="caption" color="text.secondary">{t.label}{field.type === 'group' ? ` · ${(field.fields || []).length} columns` : ''}{t.choices ? ` · ${(field.options || []).length} options` : ''}</Typography>
          {field.visibility === 'office' ? <Chip size="small" icon={<OfficeIcon sx={{ fontSize: '12px !important' }} />} label="Office only" sx={{ height: 18, fontSize: '0.65rem', bgcolor: '#fef3c7', color: '#92400e' }} /> : null}
          {field.sensitive ? <Chip size="small" icon={<SensitiveIcon sx={{ fontSize: '12px !important' }} />} label="Sensitive" sx={{ height: 18, fontSize: '0.65rem', bgcolor: '#fee2e2', color: '#991b1b' }} /> : null}
          {field.showIf ? <Chip size="small" icon={<HiddenIcon sx={{ fontSize: '12px !important' }} />} label="Shown by a rule" sx={{ height: 18, fontSize: '0.65rem', bgcolor: alpha(PURPLE, 0.12), color: '#5b3f8f' }} /> : null}
          {problem ? <ProblemIcon sx={{ fontSize: 14, color: '#f59e0b' }} /> : null}
        </Stack>
      </Box>
      <Tooltip title="Move up"><span><IconButton size="small" disabled={first} onClick={(e) => { e.stopPropagation(); onMove(-1); }} aria-label="Move up"><UpIcon sx={{ fontSize: 16 }} /></IconButton></span></Tooltip>
      <Tooltip title="Move down"><span><IconButton size="small" disabled={last} onClick={(e) => { e.stopPropagation(); onMove(1); }} aria-label="Move down"><DownIcon sx={{ fontSize: 16 }} /></IconButton></span></Tooltip>
      <Tooltip title="Duplicate"><IconButton size="small" onClick={(e) => { e.stopPropagation(); onDuplicate(); }} aria-label="Duplicate field"><CopyIcon sx={{ fontSize: 16 }} /></IconButton></Tooltip>
      <Tooltip title="Remove"><IconButton size="small" onClick={(e) => { e.stopPropagation(); onRemove(); }} aria-label="Remove field" sx={{ color: '#b91c1c' }}><RemoveIcon sx={{ fontSize: 16 }} /></IconButton></Tooltip>
    </Box>
  );
}

// ---------------------------------------------------------------------------

export default function FormBuilderPage() {
  const { formId } = useParams();
  const router = useRouter();
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(null); // { name, description, purpose, draft } as last saved
  const [details, setDetails] = useState({ name: '', description: '', purpose: 'STANDALONE', placement: {} });
  const [publishing, setPublishing] = useState(null); // { note } while the dialog is open
  const [versions, setVersions] = useState(null); // the versions dialog's list
  const [draft, setDraft] = useState(null);
  const [selected, setSelected] = useState(null);
  const [activeSection, setActiveSection] = useState(null);
  const [mode, setMode] = useState('build');
  const [width, setWidth] = useState('desktop');
  const [answers, setAnswers] = useState({});
  const [testErrors, setTestErrors] = useState(null);
  const [error, setError] = useState('');
  const [serverErrors, setServerErrors] = useState([]);
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [facts, setFacts] = useState({ fundingSource: '', researchArea: [], submissionRoute: 'FORM', department: [] });
  const [pendingRemove, setPendingRemove] = useState(null); // { key, label, uses }

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await fetch(`/api/institution/forms/${formId}`, { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'The form could not be loaded.');
      const f = json.form;
      setForm(f);
      const d = { name: f.name, description: f.description || '', purpose: f.purpose, placement: f.placement || {} };
      setDetails(d);
      setDraft(f.draft);
      setSaved({ ...d, draft: f.draft });
      setActiveSection(f.draft.sections[0]?.id || null);
    } catch (e) {
      setError(e.message);
    }
  }, [formId]);
  useEffect(() => { load(); }, [load]);

  const problems = useMemo(() => (draft ? formErrors(normalizeDefinition(draft)) : []), [draft]);
  const problemKeys = useMemo(() => new Set(problems.map((p) => p.key).filter(Boolean)), [problems]);
  const dirty = Boolean(saved && draft) && (JSON.stringify(saved.draft) !== JSON.stringify(draft) || saved.name !== details.name || saved.description !== details.description || saved.purpose !== details.purpose || JSON.stringify(normalizePlacement(saved.purpose, saved.placement)) !== JSON.stringify(normalizePlacement(details.purpose, details.placement)));
  const placementProblems = placementErrors(details.purpose, normalizePlacement(details.purpose, details.placement));
  // Publishing (#254): the saved draft against the live version
  const liveDef = form?.live?.definition || null;
  const publishable = Boolean(saved) && !dirty && !problems.length && !placementProblems.length && form?.status !== 'ARCHIVED' && (!liveDef || !sameDefinition(saved.draft, liveDef));
  const pendingChanges = saved ? diffDefinitions(liveDef, saved.draft) : null;
  const found = selected && draft ? findField(draft, selected) : null;
  const fieldCount = draft ? countInputFields(draft) : 0;

  // Leaving with unsaved changes asks first
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const save = async () => {
    setSaving(true);
    setError('');
    setServerErrors([]);
    try {
      const res = await fetch(`/api/institution/forms/${formId}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...details, draft }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setServerErrors(json.errors || []);
        throw new Error(json.error || 'The form could not be saved.');
      }
      const f = json.form;
      setForm(f);
      setDraft(f.draft);
      setSaved({ name: f.name, description: f.description || '', purpose: f.purpose, placement: f.placement || {}, draft: f.draft });
      setDetails((x) => ({ ...x, placement: f.placement || {} }));
      setNotice(f.live ? 'Draft saved. Publish it to make the changes live.' : 'Draft saved.');
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const publish = async () => {
    setSaving(true);
    setError('');
    setServerErrors([]);
    try {
      const res = await fetch(`/api/institution/forms/${formId}/publish`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: publishing?.note || '' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setServerErrors(json.errors || []); throw new Error(json.error || 'The form could not be published.'); }
      setForm(json.form);
      setPublishing(null);
      setVersions(null);
      setNotice(`${json.message} It is now the live version; answers already given keep the version they were given on.`);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };
  const openVersions = async () => {
    setVersions({ loading: true, list: [] });
    try {
      const res = await fetch(`/api/institution/forms/${formId}/versions`, { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'The versions could not be loaded.');
      setVersions({ loading: false, list: json.versions });
    } catch (e) {
      setVersions(null);
      setError(e.message);
    }
  };

  // --- edits
  const updateSection = (id, patch) => setDraft((d) => ({ ...d, sections: d.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  const addField = (type, sectionId = activeSection || draft.sections[0]?.id) => {
    if (!sectionId) return;
    const f = newField(type);
    setDraft((d) => ({ ...d, sections: d.sections.map((s) => (s.id === sectionId ? { ...s, fields: [...s.fields, f] } : s)) }));
    setSelected(f.key);
    setActiveSection(sectionId);
  };
  const moveField = (sectionId, index, dir) => setDraft((d) => {
    const sections = clone(d.sections);
    const si = sections.findIndex((s) => s.id === sectionId);
    const fields = sections[si].fields;
    const j = index + dir;
    if (j >= 0 && j < fields.length) { [fields[index], fields[j]] = [fields[j], fields[index]]; return { ...d, sections }; }
    // Past the end of a section: into the next or previous one
    const ti = si + dir;
    if (ti < 0 || ti >= sections.length) return d;
    const [f] = fields.splice(index, 1);
    if (dir > 0) sections[ti].fields.unshift(f); else sections[ti].fields.push(f);
    return { ...d, sections };
  });
  const moveSection = (i, dir) => setDraft((d) => { const s = [...d.sections]; const j = i + dir; if (j < 0 || j >= s.length) return d; [s[i], s[j]] = [s[j], s[i]]; return { ...d, sections: s }; });

  const onDragEnd = ({ source, destination, draggableId }) => {
    if (!destination) return;
    if (source.droppableId === 'palette') {
      const type = draggableId.replace(/^palette-/, '');
      const f = newField(type);
      setDraft((d) => ({ ...d, sections: d.sections.map((s) => (s.id === destination.droppableId ? { ...s, fields: [...s.fields.slice(0, destination.index), f, ...s.fields.slice(destination.index)] } : s)) }));
      setSelected(f.key);
      setActiveSection(destination.droppableId);
      return;
    }
    setDraft((d) => {
      const sections = clone(d.sections);
      const from = sections.find((s) => s.id === source.droppableId);
      const to = sections.find((s) => s.id === destination.droppableId);
      const [f] = from.fields.splice(source.index, 1);
      to.fields.splice(destination.index, 0, f);
      return { ...d, sections };
    });
  };

  const startTest = () => {
    setAnswers(initialAnswers(normalizeDefinition(draft)));
    setTestErrors(null);
    setMode('test');
  };

  if (error && !form) {
    return (
      <Container sx={{ py: 6 }}>
        <Alert severity="error" action={<Button size="small" onClick={() => router.push('/institution/administration/forms')}>Back to forms</Button>}>{error}</Alert>
      </Container>
    );
  }
  if (!form || !draft) return <Box sx={{ py: 12, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box>;

  const preview = normalizeDefinition(draft);

  return (
    <Box sx={{ bgcolor: '#f8fafc', minHeight: '100vh' }}>
      <PageHeader
        title={details.name || 'Untitled form'}
        description={`${PURPOSES[details.purpose]} · ${form.status === 'ARCHIVED' ? 'Archived' : form.version ? `Live: version ${form.version}${form.unpublishedChanges || (liveDef && !sameDefinition(draft, liveDef)) ? ' · draft has unpublished changes' : ''}` : 'Draft, never published'} · ${fieldCount}/${MAX_FIELDS} fields`}
        icon={<FormsIcon sx={{ fontSize: 32 }} />}
        breadcrumbs={[
          { label: 'Home', icon: <HomeIcon sx={{ fontSize: 16 }} />, path: '/institution' },
          { label: 'Forms', path: '/institution/administration/forms' },
        ]}
        actionButton={(
          <Stack direction="row" spacing={1}>
            <Button variant="contained" startIcon={<ResetIcon />} disabled={!dirty || saving} onClick={() => { setDraft(saved.draft); setDetails({ name: saved.name, description: saved.description, purpose: saved.purpose }); setSelected(null); }} sx={whiteBtn}>Discard changes</Button>
            <Tooltip title={problems.length ? 'Fix the problems listed first' : placementProblems.length ? placementProblems[0] : ''}>
              <span>
                <Button variant="contained" startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <SaveIcon />} disabled={!dirty || saving || problems.length > 0 || placementProblems.length > 0 || !details.name.trim()} onClick={save} sx={whiteBtn}>Save draft</Button>
              </span>
            </Tooltip>
            {form.version ? <Button variant="contained" startIcon={<HistoryIcon />} onClick={openVersions} sx={whiteBtn}>Versions ({form.version})</Button> : null}
            {form.version ? <Button variant="contained" startIcon={<ResponsesIcon />} onClick={() => router.push(`/institution/administration/forms/${form.id}/responses`)} sx={whiteBtn}>Responses</Button> : null}
            <Tooltip title={dirty ? 'Save the draft first' : problems.length ? 'Fix the problems listed first' : liveDef && sameDefinition(saved.draft, liveDef) ? `Nothing has changed since version ${form.version}` : ''}>
              <span>
                <Button variant="contained" startIcon={<PublishIcon />} disabled={!publishable || saving} onClick={() => setPublishing({ note: '' })} sx={{ ...whiteBtn, bgcolor: '#fef3c7', '&:hover': { bgcolor: '#fde68a' } }}>
                  {form.version ? `Publish version ${form.version + 1}` : 'Publish'}
                </Button>
              </span>
            </Tooltip>
          </Stack>
        )}
      />

      <Container maxWidth={false} sx={{ py: 3, maxWidth: '1500px', mx: 'auto' }}>
        {error ? <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}{serverErrors.length ? <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{serverErrors.map((e, i) => <li key={i}>{e.message}</li>)}</ul> : null}</Alert> : null}
        {notice ? <Alert severity="success" sx={{ mb: 2 }} onClose={() => setNotice('')}>{notice}</Alert> : null}

        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} alignItems={{ md: 'center' }} sx={{ mb: 2 }}>
          <Button startIcon={<BackIcon />} onClick={() => router.push('/institution/administration/forms')} sx={{ ...btn, color: '#475569', alignSelf: 'flex-start' }}>All forms</Button>
          <Box sx={{ flex: 1 }} />
          <ToggleButtonGroup exclusive size="small" value={mode} onChange={(e, v) => { if (v === 'test') startTest(); else if (v) setMode(v); }} sx={{ bgcolor: 'white', '& .Mui-selected': { bgcolor: `${alpha(PURPLE, 0.12)} !important`, color: `${PURPLE} !important` } }}>
            <ToggleButton value="build" sx={btn}><BuildIcon sx={{ fontSize: 18, mr: 0.75 }} />Build</ToggleButton>
            <ToggleButton value="preview" sx={btn}><PreviewIcon sx={{ fontSize: 18, mr: 0.75 }} />Preview</ToggleButton>
            <ToggleButton value="test" sx={btn}><TestIcon sx={{ fontSize: 18, mr: 0.75 }} />Test as researcher</ToggleButton>
          </ToggleButtonGroup>
          {mode !== 'build' ? (
            <ToggleButtonGroup exclusive size="small" value={width} onChange={(e, v) => v && setWidth(v)} sx={{ bgcolor: 'white' }}>
              <ToggleButton value="desktop" aria-label="Desktop width"><DesktopIcon fontSize="small" /></ToggleButton>
              <ToggleButton value="mobile" aria-label="Mobile width"><MobileIcon fontSize="small" /></ToggleButton>
            </ToggleButtonGroup>
          ) : null}
        </Stack>

        {mode === 'build' ? (
          <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: '1fr', lg: '220px minmax(0, 1fr) 360px' }, alignItems: 'start' }}>
            <DragDropContext onDragEnd={onDragEnd}>
              {/* Palette */}
              <Paper sx={{ ...cardSx, position: { lg: 'sticky' }, top: { lg: 16 } }}>
                <Typography sx={{ fontWeight: 800, color: INK }}>Add a field</Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>Click to add to the selected section, or drag into place.</Typography>
                <Droppable droppableId="palette" isDropDisabled>
                  {(p) => (
                    <Box ref={p.innerRef} {...p.droppableProps}>
                      {PALETTE_GROUPS.map((g) => (
                        <Box key={g} sx={{ mb: 1.25 }}>
                          <Typography variant="caption" sx={{ fontWeight: 800, color: PURPLE, letterSpacing: '0.05em' }}>{g.toUpperCase()}</Typography>
                          {Object.entries(FIELD_TYPES).filter(([, t]) => t.group === g).map(([type, t]) => {
                            const index = PALETTE_ORDER.indexOf(type);
                            return (
                              <Draggable key={type} draggableId={`palette-${type}`} index={index} isDragDisabled={fieldCount >= MAX_FIELDS}>
                                {(dp, snap) => (
                                  <>
                                    <Box
                                      ref={dp.innerRef}
                                      {...dp.draggableProps}
                                      {...dp.dragHandleProps}
                                      onClick={() => fieldCount < MAX_FIELDS && addField(type)}
                                      sx={{ px: 1, py: 0.6, borderRadius: 1.5, fontSize: '0.85rem', color: INK, cursor: 'pointer', bgcolor: snap.isDragging ? 'white' : 'transparent', border: snap.isDragging ? `1px solid ${PURPLE}` : '1px solid transparent', '&:hover': { bgcolor: alpha(PURPLE, 0.06) } }}
                                    >
                                      {t.label}
                                    </Box>
                                    {snap.isDragging ? <Box sx={{ px: 1, py: 0.6, fontSize: '0.85rem', color: '#94a3b8' }}>{t.label}</Box> : null}
                                  </>
                                )}
                              </Draggable>
                            );
                          })}
                        </Box>
                      ))}
                      <Box sx={{ display: 'none' }}>{p.placeholder}</Box>
                    </Box>
                  )}
                </Droppable>
              </Paper>

              {/* Details and sections */}
              <Stack spacing={2}>
                <Paper sx={cardSx}>
                  <Stack spacing={1.5}>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                      <TextField {...SMALL} label="Form name" required value={details.name} onChange={(e) => setDetails((x) => ({ ...x, name: e.target.value }))} inputProps={{ maxLength: 200 }} />
                      <TextField {...SMALL} select label="Used for" value={details.purpose} onChange={(e) => setDetails((x) => ({ ...x, purpose: e.target.value, placement: normalizePlacement(e.target.value, {}) }))} sx={{ ...focusSx, minWidth: 220 }}>
                        {Object.entries(PURPOSES).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
                      </TextField>
                    </Stack>
                    <TextField {...SMALL} label="Description (optional, for the research office)" value={details.description} onChange={(e) => setDetails((x) => ({ ...x, description: e.target.value }))} />
                    <Divider />
                    <Typography variant="caption" sx={{ fontWeight: 800, color: PURPLE, letterSpacing: '0.05em' }}>WHERE IT IS USED ONCE PUBLISHED</Typography>
                    <PlacementEditor purpose={details.purpose} placement={details.placement} onChange={(placement) => setDetails((x) => ({ ...x, placement }))} formId={form?.id} published={form?.status === 'PUBLISHED'} />
                    {placementProblems.length ? <Alert severity="warning" sx={{ py: 0 }}>{placementProblems.join(' ')}</Alert> : null}
                  </Stack>
                </Paper>

                {draft.sections.map((s, si) => (
                  <Paper
                    key={s.id}
                    onClick={() => setActiveSection(s.id)}
                    sx={{ ...cardSx, borderColor: activeSection === s.id ? alpha(PURPLE, 0.5) : 'divider', borderLeft: `4px solid ${activeSection === s.id ? PURPLE : '#e2e8f0'}` }}
                  >
                    <Stack direction="row" spacing={1} alignItems="flex-start" sx={{ mb: 1.5 }}>
                      <Box sx={{ flex: 1 }}>
                        <TextField
                          variant="standard"
                          fullWidth
                          placeholder={`Section ${si + 1} title`}
                          value={s.title}
                          onChange={(e) => updateSection(s.id, { title: e.target.value })}
                          InputProps={{ sx: { fontWeight: 800, fontSize: '1.1rem' }, startAdornment: <InputAdornment position="start"><Typography variant="caption" sx={{ color: PURPLE, fontWeight: 800 }}>{si + 1}.</Typography></InputAdornment> }}
                          inputProps={{ 'aria-label': `Section ${si + 1} title` }}
                        />
                        <TextField variant="standard" fullWidth multiline placeholder="Section description (optional)" value={s.description} onChange={(e) => updateSection(s.id, { description: e.target.value })} sx={{ mt: 0.5 }} InputProps={{ sx: { fontSize: '0.85rem' } }} />
                      </Box>
                      <Tooltip title="Move section up"><span><IconButton size="small" disabled={si === 0} onClick={(e) => { e.stopPropagation(); moveSection(si, -1); }} aria-label="Move section up"><UpIcon fontSize="small" /></IconButton></span></Tooltip>
                      <Tooltip title="Move section down"><span><IconButton size="small" disabled={si === draft.sections.length - 1} onClick={(e) => { e.stopPropagation(); moveSection(si, 1); }} aria-label="Move section down"><DownIcon fontSize="small" /></IconButton></span></Tooltip>
                      <Tooltip title={s.fields.length ? 'Remove the fields first' : 'Remove section'}>
                        <span><IconButton size="small" disabled={draft.sections.length === 1 || s.fields.length > 0} onClick={(e) => { e.stopPropagation(); setDraft((d) => ({ ...d, sections: d.sections.filter((x) => x.id !== s.id) })); }} aria-label="Remove section" sx={{ color: '#b91c1c' }}><RemoveIcon fontSize="small" /></IconButton></span>
                      </Tooltip>
                    </Stack>

                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }} sx={{ mb: 1.5 }}>
                      <FormControlLabel control={<Switch size="small" checked={s.repeat.enabled} onChange={(e) => updateSection(s.id, { repeat: { ...s.repeat, enabled: e.target.checked } })} sx={switchSx} />} label={<Typography variant="body2">Researchers can add this section more than once</Typography>} />
                      {s.repeat.enabled ? (
                        <Stack direction="row" spacing={1}>
                          <TextField size="small" label="Each one is a…" placeholder="site" value={s.repeat.itemLabel} onChange={(e) => updateSection(s.id, { repeat: { ...s.repeat, itemLabel: e.target.value } })} sx={{ ...focusSx, width: 130 }} />
                          <TextField size="small" type="number" label="Min" value={s.repeat.min} onChange={(e) => updateSection(s.id, { repeat: { ...s.repeat, min: Number(e.target.value) || 0 } })} sx={{ ...focusSx, width: 80 }} />
                          <TextField size="small" type="number" label="Max" value={s.repeat.max} onChange={(e) => updateSection(s.id, { repeat: { ...s.repeat, max: Number(e.target.value) || 1 } })} sx={{ ...focusSx, width: 80 }} />
                        </Stack>
                      ) : null}
                    </Stack>

                    <Box sx={{ mb: 1.5 }} onClick={(e) => e.stopPropagation()}>
                      <RuleEditor rule={s.showIf} onChange={(showIf) => updateSection(s.id, { showIf })} fields={fieldsAboveSection(draft, s.id).map((x) => x.field)} subject="section" />
                    </Box>

                    <Droppable droppableId={s.id}>
                      {(p, snap) => (
                        <Stack
                          ref={p.innerRef}
                          {...p.droppableProps}
                          spacing={1}
                          sx={{ minHeight: 56, p: 1, borderRadius: 2, bgcolor: snap.isDraggingOver ? alpha(PURPLE, 0.06) : '#f8fafc', border: '1px dashed', borderColor: snap.isDraggingOver ? PURPLE : '#e2e8f0' }}
                        >
                          {s.fields.map((f, fi) => (
                            <Draggable key={f.key} draggableId={f.key} index={fi}>
                              {(dp) => (
                                <Box ref={dp.innerRef} {...dp.draggableProps}>
                                  <FieldCard
                                    field={f}
                                    selected={selected === f.key || (found?.parent?.key === f.key)}
                                    problem={problemKeys.has(f.key) || (f.fields || []).some((sub) => problemKeys.has(sub.key))}
                                    dragHandleProps={dp.dragHandleProps}
                                    first={si === 0 && fi === 0}
                                    last={si === draft.sections.length - 1 && fi === s.fields.length - 1}
                                    onSelect={() => { setSelected(f.key); setActiveSection(s.id); }}
                                    onMove={(dir) => moveField(s.id, fi, dir)}
                                    onDuplicate={() => {
                                      const c = copyField(f);
                                      setDraft((d) => ({ ...d, sections: d.sections.map((x) => (x.id === s.id ? { ...x, fields: [...x.fields.slice(0, fi + 1), c, ...x.fields.slice(fi + 1)] } : x)) }));
                                      setSelected(c.key);
                                    }}
                                    onRemove={() => {
                                      // Something uses this field (a rule or a calculation): ask first
                                      const uses = [f, ...(f.fields || [])].flatMap((x) => usesOf(draft, x.key)).filter((u) => u.id !== f.key);
                                      if (uses.length) { setPendingRemove({ key: f.key, label: f.label || FIELD_TYPES[f.type].label, uses }); return; }
                                      setDraft((d) => removeField(d, f.key));
                                      if (selected === f.key) setSelected(null);
                                    }}
                                  />
                                </Box>
                              )}
                            </Draggable>
                          ))}
                          {p.placeholder}
                          {!s.fields.length ? <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', py: 1 }}>Drag a field here, or click one in the list on the left.</Typography> : null}
                        </Stack>
                      )}
                    </Droppable>
                  </Paper>
                ))}

                <Button
                  variant="outlined"
                  startIcon={<AddIcon />}
                  onClick={() => { const s = newSection(`Section ${draft.sections.length + 1}`); setDraft((d) => ({ ...d, sections: [...d.sections, s] })); setActiveSection(s.id); }}
                  sx={{ ...btn, alignSelf: 'flex-start', color: PURPLE, borderColor: alpha(PURPLE, 0.5), borderStyle: 'dashed' }}
                >
                  Add section
                </Button>
              </Stack>
            </DragDropContext>

            {/* Settings and problems */}
            <Stack spacing={2} sx={{ position: { lg: 'sticky' }, top: { lg: 16 } }}>
              <FieldSettings
                def={draft}
                found={found}
                onSelect={setSelected}
                errors={found ? problems.filter((p) => p.key === found.field.key) : []}
                onChange={(next) => setDraft((d) => mapField(d, found.field.key, () => next))}
              />
              <Paper sx={cardSx}>
                {problems.length ? (
                  <>
                    <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                      <ProblemIcon sx={{ color: '#f59e0b' }} />
                      <Typography sx={{ fontWeight: 800, color: INK }}>{problems.length} to fix before saving</Typography>
                    </Stack>
                    <Stack spacing={0.5}>
                      {problems.slice(0, 12).map((p, i) => (
                        <Typography
                          key={i}
                          variant="body2"
                          onClick={() => p.key && setSelected(p.key)}
                          sx={{ color: '#92400e', cursor: p.key ? 'pointer' : 'default', '&:hover': p.key ? { textDecoration: 'underline' } : {} }}
                        >
                          {p.message}
                        </Typography>
                      ))}
                      {problems.length > 12 ? <Typography variant="caption" color="text.secondary">…and {problems.length - 12} more</Typography> : null}
                    </Stack>
                  </>
                ) : (
                  <Stack direction="row" spacing={1} alignItems="center">
                    <OkIcon sx={{ color: '#16a34a' }} />
                    <Typography variant="body2" sx={{ color: INK }}>No problems. {dirty ? 'Save the draft to keep your changes.' : 'All changes saved.'}</Typography>
                  </Stack>
                )}
              </Paper>
            </Stack>
          </Box>
        ) : (
          <Box sx={{ mx: 'auto', width: '100%', maxWidth: width === 'mobile' ? 390 : 860, transition: 'max-width 0.2s' }}>
            {mode === 'test' ? (
              <Alert severity="info" sx={{ mb: 2 }}>
                Test mode: fill it in as a researcher would. The checks are the real ones; nothing is saved. Research-office-only fields are hidden.
              </Alert>
            ) : (
              <Alert severity="info" icon={<PreviewIcon />} sx={{ mb: 2 }}>Preview of the draft as researchers will see it. Research-office-only fields are hidden.</Alert>
            )}
            <RulesTester def={preview} answers={mode === 'test' ? answers : initialAnswers(preview)} facts={facts} setFacts={setFacts} />
            <FormRenderer
              definition={preview}
              answers={mode === 'test' ? answers : initialAnswers(preview)}
              onChange={mode === 'test' ? setAnswers : () => {}}
              errors={mode === 'test' && testErrors ? testErrors : {}}
              audience="researcher"
              disabled={mode === 'preview'}
              facts={factsFor(facts)}
            />
            {mode === 'test' ? (
              <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mt: 2.5 }}>
                <Button
                  variant="contained"
                  onClick={() => setTestErrors(checkAnswers(preview, answers, { audience: 'researcher', facts: factsFor(facts) }).errors)}
                  sx={{ ...btn, bgcolor: PURPLE, boxShadow: 'none', '&:hover': { bgcolor: '#7a5cb0' } }}
                >
                  Check answers
                </Button>
                <Button onClick={startTest} sx={{ ...btn, color: '#64748b' }}>Start again</Button>
                {testErrors ? (
                  Object.keys(testErrors).length
                    ? <Typography variant="body2" sx={{ color: '#b91c1c', fontWeight: 700 }}>{Object.keys(testErrors).length} answer{Object.keys(testErrors).length === 1 ? '' : 's'} to fix</Typography>
                    : <Typography variant="body2" sx={{ color: '#166534', fontWeight: 700 }}>All answers pass. (Nothing was saved.)</Typography>
                ) : null}
              </Stack>
            ) : null}
          </Box>
        )}
      </Container>

      <Dialog open={Boolean(publishing)} onClose={() => (saving ? null : setPublishing(null))} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>{form.version ? `Publish version ${form.version + 1}?` : 'Publish this form?'}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 1.5 }}>
            {form.version
              ? `It replaces version ${form.version} wherever the form is used. Answers already given keep the version they were given on.`
              : 'It becomes the live version wherever the form is used.'}
          </Typography>
          <Typography variant="caption" sx={{ fontWeight: 800, color: '#475569' }}>{form.version ? `CHANGES SINCE VERSION ${form.version}` : 'WHAT IT CONTAINS'}: {pendingChanges?.summary}</Typography>
          <Box sx={{ mt: 1, mb: 2, maxHeight: 260, overflowY: 'auto' }}><Changelog changes={pendingChanges} /></Box>
          <TextField {...SMALL} multiline minRows={2} label="Note for the version history (optional)" value={publishing?.note || ''} onChange={(e) => setPublishing((x) => ({ ...x, note: e.target.value }))} />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setPublishing(null)} disabled={saving} sx={{ ...btn, color: '#64748b' }}>Cancel</Button>
          <Button variant="contained" onClick={publish} disabled={saving} startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <PublishIcon />} sx={{ ...btn, bgcolor: PURPLE, boxShadow: 'none', '&:hover': { bgcolor: '#7a5cb0' } }}>Publish</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(versions)} onClose={() => setVersions(null)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>Versions of “{details.name}”</DialogTitle>
        <DialogContent dividers>
          {versions?.loading ? <Box sx={{ py: 4, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box> : null}
          <Stack spacing={2.5}>
            {(versions?.list || []).map((v, i) => (
              <Box key={v.id}>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
                  <Typography sx={{ fontWeight: 800, color: INK }}>Version {v.version}</Typography>
                  {i === 0 ? <Chip size="small" label="Live" sx={{ fontWeight: 700, bgcolor: '#dcfce7', color: '#166534' }} /> : null}
                  <Typography variant="caption" color="text.secondary">
                    {new Date(v.publishedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}{v.publishedBy ? ` · ${v.publishedBy}` : ''}
                  </Typography>
                </Stack>
                {v.note ? <Typography variant="body2" sx={{ fontStyle: 'italic', mb: 0.75 }}>“{v.note}”</Typography> : null}
                <Typography variant="caption" sx={{ fontWeight: 700, color: '#475569' }}>{v.changes?.summary}</Typography>
                <Box sx={{ mt: 0.5 }}><Changelog changes={v.changes} /></Box>
                {i < (versions?.list || []).length - 1 ? <Divider sx={{ mt: 2 }} /> : null}
              </Box>
            ))}
          </Stack>
        </DialogContent>
        <DialogActions><Button onClick={() => setVersions(null)} sx={{ ...btn, color: PURPLE }}>Close</Button></DialogActions>
      </Dialog>

      <Dialog open={Boolean(pendingRemove)} onClose={() => setPendingRemove(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>Remove “{pendingRemove?.label}”?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 1 }}>Other parts of the form use this field:</Typography>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {(pendingRemove?.uses || []).map((u, i) => <li key={i}><Typography variant="body2"><strong>{u.label}</strong>: its {u.what}</Typography></li>)}
          </ul>
          <Typography variant="body2" sx={{ mt: 1.5 }}>If you remove it, change those first: the form cannot be saved while a rule or calculation points at a missing field.</Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setPendingRemove(null)} sx={{ ...btn, color: '#64748b' }}>Keep the field</Button>
          <Button
            color="error"
            variant="contained"
            onClick={() => { const k = pendingRemove.key; setPendingRemove(null); setDraft((d) => removeField(d, k)); if (selected === k) setSelected(null); }}
            sx={btn}
          >
            Remove anyway
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

/** Proposal facts in the tester: lists for research area and department. */
function factsFor(f) {
  return { ...f, researchArea: f.researchArea || [], department: f.department || [] };
}

/**
 * "Test this rule": proposal details to try the rules with, and every rule with whether
 * it holds right now for the answers in the form below (#253).
 */
function RulesTester({ def, answers, facts, setFacts }) {
  const rules = [];
  (def.sections || []).forEach((s) => {
    if (s.showIf) rules.push({ id: s.id, label: `Section: ${s.title}` });
    (s.fields || []).forEach((f) => { if (f.showIf) rules.push({ id: f.key, label: f.label || FIELD_TYPES[f.type].label, section: s }); });
  });
  const usesFacts = JSON.stringify(def).includes('"source":"fact"');
  if (!rules.length) return null;
  const state = evaluateForm(def, answers, { facts: factsFor(facts) });
  const shown = (r) => (r.section ? !state.isHidden(r.section.id) && !state.isHidden(r.id) && !(r.section.repeat?.enabled) : !state.isHidden(r.id));
  return (
    <Paper sx={{ ...cardSx, mb: 2 }}>
      <Typography sx={{ fontWeight: 800, color: INK }}>Test the rules</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>Answer the form below{usesFacts ? ' and set the proposal details here' : ''}; each rule shows whether it is met now.</Typography>
      {usesFacts ? (
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} sx={{ mb: 1.5 }}>
          <TextField {...SMALL} select label="Funding source" value={facts.fundingSource} onChange={(e) => setFacts((f) => ({ ...f, fundingSource: e.target.value }))}>
            <MenuItem value=""><em>Not set</em></MenuItem>
            {FACTS.fundingSource.options.map((o) => <MenuItem key={o} value={o}>{o}</MenuItem>)}
          </TextField>
          <TextField {...SMALL} label="Research areas (commas)" value={(facts.researchArea || []).join(', ')} onChange={(e) => setFacts((f) => ({ ...f, researchArea: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) }))} />
          <TextField {...SMALL} select label="Submission route" value={facts.submissionRoute} onChange={(e) => setFacts((f) => ({ ...f, submissionRoute: e.target.value }))}>
            {FACTS.submissionRoute.options.map((o) => <MenuItem key={o} value={o}>{FACTS.submissionRoute.optionLabels[o]}</MenuItem>)}
          </TextField>
          <TextField {...SMALL} label="Departments (commas)" value={(facts.department || []).join(', ')} onChange={(e) => setFacts((f) => ({ ...f, department: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) }))} />
        </Stack>
      ) : null}
      <Stack spacing={0.5}>
        {rules.map((r) => {
          const on = shown(r);
          return (
            <Stack key={r.id} direction="row" spacing={1} alignItems="center">
              {on ? <PreviewIcon sx={{ fontSize: 16, color: '#16a34a' }} /> : <HiddenIcon sx={{ fontSize: 16, color: '#94a3b8' }} />}
              <Typography variant="body2" sx={{ flex: 1 }}>{r.label}</Typography>
              <Typography variant="caption" sx={{ fontWeight: 800, color: on ? '#166534' : '#64748b' }}>
                {r.section?.repeat?.enabled ? 'per entry' : on ? 'shown' : 'hidden'}
              </Typography>
            </Stack>
          );
        })}
      </Stack>
    </Paper>
  );
}
