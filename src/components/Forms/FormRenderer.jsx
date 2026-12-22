'use client';

/**
 * Custom forms (#252): draws a form definition as a fillable form. Used by the builder's
 * preview and "Test as researcher" mode now, and by researchers filling in published
 * forms later (#254). Answers and their checks follow src/lib/forms/answers.js.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Autocomplete, Box, Button, Checkbox, FormControlLabel, FormHelperText, IconButton, MenuItem, Paper, Radio, RadioGroup,
  Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography, alpha,
} from '@mui/material';
import { Add as AddIcon, AttachFile as FileIcon, DeleteOutline as RemoveIcon, Lock as OfficeIcon, OpenInNew as LinkIcon } from '@mui/icons-material';
import { isInput } from '@/lib/forms/definition';
import { evaluateForm } from '@/lib/forms/logic';

/** A calculated value as text: prefix, thousands separators, decimals, suffix. */
export function formatCalculated(field, value) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const c = field.config || {};
  const whole = ['table_rows', 'count_answered'].includes(c.operation);
  const d = whole ? 0 : Math.min(Math.max(c.decimals ?? 2, 0), 6);
  const n = Number(value).toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
  return [c.prefix, n, c.suffix].filter(Boolean).join(c.suffix === '%' ? '' : ' ').replace(/ %$/, '%');
}

const PURPLE = '#8b6cbc';
const INK = '#1e293b';
const focusSx = { '& .MuiOutlinedInput-root.Mui-focused fieldset': { borderColor: PURPLE }, '& .MuiInputLabel-root.Mui-focused': { color: PURPLE } };
const purpleCheck = { color: alpha(PURPLE, 0.6), '&.Mui-checked': { color: PURPLE } };

function blankRow(fields = []) {
  const row = {};
  fields.filter((f) => isInput(f.type)).forEach((f) => {
    if (f.type === 'multi_choice' || f.type === 'file') row[f.key] = [];
  });
  return row;
}

/** Person: ORCID search, or a name typed in. */
function PersonInput({ field, value, onChange, error, disabled, small }) {
  const [options, setOptions] = useState([]);
  const [input, setInput] = useState(value?.name || '');
  const timer = useRef(null);
  useEffect(() => {
    clearTimeout(timer.current);
    if (disabled || input.trim().length < 3 || input === value?.name) return undefined;
    timer.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/orcid/search?q=${encodeURIComponent(input.trim())}&limit=6`, { credentials: 'include' });
        const json = await res.json().catch(() => ({}));
        setOptions((json.data || []).map((r) => ({ name: r.name, orcid: r.orcidId, affiliation: r.affiliation || '' })));
      } catch { setOptions([]); }
    }, 400);
    return () => clearTimeout(timer.current);
  }, [input, disabled, value?.name]);
  return (
    <Autocomplete
      freeSolo
      disabled={disabled}
      options={options}
      filterOptions={(x) => x}
      getOptionLabel={(o) => (typeof o === 'string' ? o : o.name || '')}
      value={value?.name ? value : null}
      inputValue={input}
      onInputChange={(e, v, reason) => {
        setInput(v);
        if (reason === 'input') onChange(v ? { name: v, orcid: null } : null);
      }}
      onChange={(e, v) => onChange(v && typeof v === 'object' ? { name: v.name, orcid: v.orcid, affiliation: v.affiliation } : v ? { name: v, orcid: null } : null)}
      renderOption={(props, o) => {
        const { key, ...rest } = props;
        return (
          <li key={key} {...rest}>
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>{o.name}</Typography>
              <Typography variant="caption" color="text.secondary">{[o.orcid, o.affiliation].filter(Boolean).join(' · ')}</Typography>
            </Box>
          </li>
        );
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          size={small ? 'small' : 'medium'}
          label={small ? undefined : field.label}
          required={field.required}
          placeholder={field.placeholder || 'Search ORCID by name, or type a name'}
          error={Boolean(error)}
          helperText={error || (value?.orcid ? `ORCID ${value.orcid}` : field.help || undefined)}
          sx={focusSx}
        />
      )}
    />
  );
}

/** One field. small: inside a table row (no label above, compact). */
export function FieldInput({ field, value, onChange, error, disabled = false, small = false }) {
  const c = field.config || {};
  const common = {
    fullWidth: true,
    disabled,
    size: small ? 'small' : 'medium',
    label: small ? undefined : field.label,
    required: field.required,
    placeholder: field.placeholder || undefined,
    error: Boolean(error),
    helperText: error || (small ? undefined : field.help || undefined),
    sx: focusSx,
    inputProps: { 'aria-label': field.label },
  };
  const labelBlock = !small && (
    <Typography sx={{ fontWeight: 700, color: INK, mb: 0.5 }}>
      {field.label}{field.required ? <Box component="span" sx={{ color: '#b91c1c' }}> *</Box> : null}
    </Typography>
  );
  const helper = (error || (!small && field.help)) ? <FormHelperText error={Boolean(error)}>{error || field.help}</FormHelperText> : null;

  switch (field.type) {
    case 'calculated':
      if (small) return <Typography variant="body2" sx={{ fontWeight: 700, py: 0.75 }}>{formatCalculated(field, value)}</Typography>;
      return (
        <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: alpha(PURPLE, 0.05), border: '1px solid', borderColor: alpha(PURPLE, 0.2) }}>
          <Typography variant="caption" sx={{ color: '#64748b', fontWeight: 700 }}>{field.label} · worked out for you</Typography>
          <Typography sx={{ fontWeight: 800, fontSize: '1.15rem', color: INK }} aria-live="polite">{formatCalculated(field, value)}</Typography>
          {field.help ? <Typography variant="caption" color="text.secondary">{field.help}</Typography> : null}
        </Box>
      );
    case 'heading':
      return <Typography variant="h6" sx={{ fontWeight: 800, color: INK, mt: 1 }}>{c.text}</Typography>;
    case 'paragraph':
      return <Typography variant="body2" sx={{ color: '#475569', whiteSpace: 'pre-line' }}>{c.text}</Typography>;
    case 'link':
      return (
        <Button href={c.url} target="_blank" rel="noopener noreferrer" endIcon={<LinkIcon sx={{ fontSize: 16 }} />} sx={{ textTransform: 'none', alignSelf: 'flex-start', color: PURPLE, px: 0 }}>
          {c.text || c.url}
        </Button>
      );
    case 'short_text':
      return <TextField {...common} value={value ?? ''} onChange={(e) => onChange(e.target.value)} inputProps={{ ...common.inputProps, maxLength: c.maxLength || undefined }} />;
    case 'long_text':
    case 'rich_text':
      return <TextField {...common} multiline minRows={small ? 1 : 4} value={value ?? ''} onChange={(e) => onChange(e.target.value)} inputProps={{ ...common.inputProps, maxLength: c.maxLength || undefined }} />;
    case 'email':
      return <TextField {...common} type="email" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
    case 'phone':
      return <TextField {...common} type="tel" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
    case 'url':
      return <TextField {...common} type="url" placeholder={field.placeholder || 'https://'} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
    case 'number':
    case 'currency': {
      const unit = field.type === 'currency' ? c.currency : c.unit;
      return (
        <TextField
          {...common}
          type="number"
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
          InputProps={unit ? { [field.type === 'currency' ? 'startAdornment' : 'endAdornment']: <Typography variant="body2" color="text.secondary" sx={{ mx: 0.5 }}>{unit}</Typography> } : undefined}
          inputProps={{ ...common.inputProps, min: c.min ?? undefined, max: c.max ?? undefined, step: field.type === 'currency' ? 0.01 : 10 ** -(c.decimals || 0) }}
        />
      );
    }
    case 'date':
      return <TextField {...common} type="date" InputLabelProps={{ shrink: true }} value={value ?? ''} onChange={(e) => onChange(e.target.value)} inputProps={{ ...common.inputProps, min: c.min || undefined, max: c.max || undefined }} />;
    case 'date_range':
      return (
        <Box>
          {labelBlock}
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField size={small ? 'small' : 'medium'} disabled={disabled} type="date" label="From" InputLabelProps={{ shrink: true }} value={value?.start || ''} onChange={(e) => onChange({ ...(value || {}), start: e.target.value })} sx={focusSx} error={Boolean(error)} fullWidth />
            <TextField size={small ? 'small' : 'medium'} disabled={disabled} type="date" label="To" InputLabelProps={{ shrink: true }} value={value?.end || ''} onChange={(e) => onChange({ ...(value || {}), end: e.target.value })} sx={focusSx} error={Boolean(error)} fullWidth />
          </Stack>
          {helper}
        </Box>
      );
    case 'single_choice':
      if (c.display === 'dropdown' || small) {
        return (
          <TextField {...common} select value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
            {!field.required ? <MenuItem value=""><em>None</em></MenuItem> : null}
            {(field.options || []).map((o) => <MenuItem key={o.id} value={o.id}>{o.label}</MenuItem>)}
          </TextField>
        );
      }
      return (
        <Box>
          {labelBlock}
          <RadioGroup value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
            {(field.options || []).map((o) => <FormControlLabel key={o.id} value={o.id} disabled={disabled} control={<Radio size="small" sx={purpleCheck} />} label={o.label} />)}
          </RadioGroup>
          {helper}
        </Box>
      );
    case 'multi_choice': {
      const list = Array.isArray(value) ? value : [];
      return (
        <Box>
          {labelBlock}
          <Stack>
            {(field.options || []).map((o) => (
              <FormControlLabel
                key={o.id}
                disabled={disabled}
                control={<Checkbox size="small" sx={purpleCheck} checked={list.includes(o.id)} onChange={(e) => onChange(e.target.checked ? [...list, o.id] : list.filter((x) => x !== o.id))} />}
                label={o.label}
              />
            ))}
          </Stack>
          {helper}
        </Box>
      );
    }
    case 'yes_no':
      return (
        <Box>
          {labelBlock}
          <RadioGroup row value={value === true ? 'yes' : value === false ? 'no' : ''} onChange={(e) => onChange(e.target.value === 'yes')}>
            <FormControlLabel value="yes" disabled={disabled} control={<Radio size="small" sx={purpleCheck} />} label="Yes" />
            <FormControlLabel value="no" disabled={disabled} control={<Radio size="small" sx={purpleCheck} />} label="No" />
          </RadioGroup>
          {helper}
        </Box>
      );
    case 'declaration':
      return (
        <Box sx={{ p: 1.5, borderRadius: 2, border: '1px solid', borderColor: error ? '#fca5a5' : 'divider', bgcolor: '#fafafa' }}>
          <FormControlLabel
            disabled={disabled}
            sx={{ alignItems: 'flex-start', m: 0 }}
            control={<Checkbox size="small" sx={{ ...purpleCheck, mt: -0.5 }} checked={value === true} onChange={(e) => onChange(e.target.checked)} />}
            label={<Box><Typography variant="body2" sx={{ fontWeight: 700 }}>{field.label}{field.required ? ' *' : ''}</Typography><Typography variant="body2" color="text.secondary">{c.statement}</Typography></Box>}
          />
          {helper}
        </Box>
      );
    case 'rating': {
      const scale = c.scale || 5;
      return (
        <Box>
          {labelBlock}
          <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
            {c.lowLabel ? <Typography variant="caption" color="text.secondary">{c.lowLabel}</Typography> : null}
            {Array.from({ length: scale }, (_, i) => i + 1).map((n) => (
              <Button
                key={n}
                size="small"
                disabled={disabled}
                variant={Number(value) === n ? 'contained' : 'outlined'}
                onClick={() => onChange(n)}
                aria-pressed={Number(value) === n}
                sx={{ minWidth: 38, fontWeight: 700, ...(Number(value) === n ? { bgcolor: PURPLE, '&:hover': { bgcolor: '#7a5cb0' } } : { color: PURPLE, borderColor: alpha(PURPLE, 0.4) }) }}
              >
                {n}
              </Button>
            ))}
            {c.highLabel ? <Typography variant="caption" color="text.secondary">{c.highLabel}</Typography> : null}
          </Stack>
          {helper}
        </Box>
      );
    }
    case 'file': {
      const files = Array.isArray(value) ? value : [];
      return (
        <Box>
          {labelBlock}
          <Button component="label" variant="outlined" disabled={disabled} startIcon={<FileIcon />} sx={{ textTransform: 'none', color: PURPLE, borderColor: alpha(PURPLE, 0.4) }}>
            {files.length ? (c.multiple ? 'Add files' : 'Replace file') : c.multiple ? 'Choose files' : 'Choose a file'}
            <input
              hidden
              type="file"
              multiple={Boolean(c.multiple)}
              accept={(c.accept || []).map((x) => `.${x}`).join(',')}
              onChange={(e) => {
                const picked = [...(e.target.files || [])].map((f) => ({ name: f.name, size: f.size }));
                onChange(c.multiple ? [...files, ...picked] : picked.slice(0, 1));
                e.target.value = '';
              }}
            />
          </Button>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
            {(c.accept || []).join(', ').toUpperCase()} · up to {c.maxSizeMb} MB{c.multiple ? ' each' : ''}
          </Typography>
          {files.map((f, i) => (
            <Stack key={`${f.name}-${i}`} direction="row" alignItems="center" spacing={1}>
              <Typography variant="body2">{f.name}</Typography>
              <Typography variant="caption" color="text.secondary">{Math.ceil((f.size || 0) / 1024)} KB</Typography>
              <IconButton size="small" disabled={disabled} onClick={() => onChange(files.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`}><RemoveIcon fontSize="small" /></IconButton>
            </Stack>
          ))}
          {helper}
        </Box>
      );
    }
    case 'person':
      return <PersonInput field={field} value={value} onChange={onChange} error={error} disabled={disabled} small={small} />;
    case 'department':
      // Departments become a managed list with #163; until then, typed in
      return <TextField {...common} value={value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder={field.placeholder || 'e.g. Department of Paediatrics'} />;
    default:
      return null;
  }
}

/** A repeating table: one row per entry, a column per sub-field. */
function TableInput({ field, rows, onChange, errors, path, disabled }) {
  const c = field.config || {};
  const cols = (field.fields || []).filter((f) => isInput(f.type));
  const list = Array.isArray(rows) ? rows : [];
  const canAdd = !disabled && (c.maxRows == null || list.length < c.maxRows);
  return (
    <Box>
      <Typography sx={{ fontWeight: 700, color: INK, mb: 0.5 }}>{field.label}{field.required ? <Box component="span" sx={{ color: '#b91c1c' }}> *</Box> : null}</Typography>
      {field.help ? <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{field.help}</Typography> : null}
      <Box sx={{ overflowX: 'auto', border: '1px solid', borderColor: errors[path] ? '#fca5a5' : 'divider', borderRadius: 2 }}>
        <Table size="small">
          <TableHead>
            <TableRow sx={{ bgcolor: '#f8fafc' }}>
              <TableCell sx={{ width: 36, fontWeight: 700 }}>#</TableCell>
              {cols.map((col) => <TableCell key={col.key} sx={{ fontWeight: 700, minWidth: 160 }}>{col.label}{col.required ? ' *' : ''}</TableCell>)}
              <TableCell sx={{ width: 44 }} />
            </TableRow>
          </TableHead>
          <TableBody>
            {list.map((row, i) => (
              <TableRow key={i}>
                <TableCell sx={{ color: '#64748b' }}>{i + 1}</TableCell>
                {cols.map((col) => (
                  <TableCell key={col.key} sx={{ verticalAlign: 'top' }}>
                    <FieldInput
                      small
                      field={col}
                      disabled={disabled}
                      value={row?.[col.key]}
                      error={errors[`${path}.${i}.${col.key}`]}
                      onChange={(v) => onChange(list.map((r, j) => (j === i ? { ...r, [col.key]: v } : r)))}
                    />
                  </TableCell>
                ))}
                <TableCell>
                  <Tooltip title="Remove row">
                    <span><IconButton size="small" disabled={disabled || list.length <= (c.minRows || 0)} onClick={() => onChange(list.filter((_, j) => j !== i))} aria-label={`Remove row ${i + 1}`}><RemoveIcon fontSize="small" /></IconButton></span>
                  </Tooltip>
                </TableCell>
              </TableRow>
            ))}
            {!list.length ? (
              <TableRow><TableCell colSpan={cols.length + 2}><Typography variant="body2" color="text.secondary">No rows yet.</Typography></TableCell></TableRow>
            ) : null}
          </TableBody>
        </Table>
      </Box>
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mt: 1 }}>
        <Button size="small" startIcon={<AddIcon />} disabled={!canAdd} onClick={() => onChange([...list, blankRow(field.fields)])} sx={{ textTransform: 'none', color: PURPLE, fontWeight: 700 }}>
          {c.addLabel || 'Add row'}
        </Button>
        {c.maxRows != null ? <Typography variant="caption" color="text.secondary">{list.length} of up to {c.maxRows}</Typography> : null}
      </Stack>
      {errors[path] ? <FormHelperText error>{errors[path]}</FormHelperText> : null}
    </Box>
  );
}

function FieldsBlock({ fields, values, shown, onChange, errors, prefix, audience, disabled, isHidden }) {
  return (
    <Stack spacing={2.25}>
      {fields.map((f) => {
        if (audience === 'researcher' && f.visibility === 'office') return null;
        const path = `${prefix}${f.key}`;
        if (isHidden(path)) return null;
        const office = f.visibility === 'office' ? (
          <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mb: 0.5 }}>
            <OfficeIcon sx={{ fontSize: 14, color: '#92400e' }} />
            <Typography variant="caption" sx={{ color: '#92400e', fontWeight: 700 }}>Research office only</Typography>
          </Stack>
        ) : null;
        if (f.type === 'group') {
          return (
            <Box key={f.key}>
              {office}
              <TableInput field={f} rows={shown?.[f.key] ?? values?.[f.key]} onChange={(rows) => onChange({ ...values, [f.key]: rows })} errors={errors} path={path} disabled={disabled} />
            </Box>
          );
        }
        return (
          <Box key={f.key}>
            {office}
            <FieldInput field={f} value={f.type === 'calculated' ? shown?.[f.key] : values?.[f.key]} error={errors[path]} disabled={disabled} onChange={(v) => onChange({ ...values, [f.key]: v })} />
          </Box>
        );
      })}
    </Stack>
  );
}

/**
 * @param definition  normalized definition
 * @param answers     answers object (see src/lib/forms/answers.js)
 * @param onChange    (answers) => void
 * @param errors      { [path]: message }
 * @param audience    'researcher' hides research-office-only fields; 'office' shows all
 */
export default function FormRenderer({ definition, answers = {}, onChange, errors = {}, audience = 'researcher', disabled = false, facts = {} }) {
  const sections = definition?.sections || [];
  // Show/hide rules and calculated values (#253), worked out on every change
  const state = useMemo(() => evaluateForm(definition, answers, { facts }), [definition, answers, facts]);
  const shownAnswers = state.answers;
  return (
    <Stack spacing={2.5}>
      {sections.map((s, si) => {
        const visible = (s.fields || []).some((f) => audience !== 'researcher' || f.visibility !== 'office');
        if (!visible || state.isHidden(s.id)) return null;
        const head = (
          <Box sx={{ mb: 2 }}>
            <Typography variant="overline" sx={{ color: PURPLE, fontWeight: 800, letterSpacing: '0.08em' }}>Section {si + 1}</Typography>
            <Typography variant="h6" sx={{ fontWeight: 800, color: INK, lineHeight: 1.3 }}>{s.title}</Typography>
            {s.description ? <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, whiteSpace: 'pre-line' }}>{s.description}</Typography> : null}
          </Box>
        );
        if (s.repeat?.enabled) {
          const entries = Array.isArray(answers?.[s.id]) ? answers[s.id] : [];
          const label = s.repeat.itemLabel || 'entry';
          const setEntries = (next) => onChange({ ...answers, [s.id]: next });
          return (
            <Paper key={s.id} sx={{ p: { xs: 2, md: 3 }, borderRadius: 3, border: '1px solid', borderColor: errors[s.id] ? '#fca5a5' : 'divider', boxShadow: 'none' }}>
              {head}
              <Stack spacing={2}>
                {entries.map((entry, i) => (
                  <Box key={i} sx={{ p: 2, borderRadius: 2, bgcolor: alpha(PURPLE, 0.03), border: '1px solid', borderColor: alpha(PURPLE, 0.15) }}>
                    <Stack direction="row" alignItems="center" sx={{ mb: 1.5 }}>
                      <Typography sx={{ fontWeight: 800, color: INK, flex: 1, textTransform: 'capitalize' }}>{label} {i + 1}</Typography>
                      <Button size="small" disabled={disabled || entries.length <= (s.repeat.min || 0)} onClick={() => setEntries(entries.filter((_, j) => j !== i))} sx={{ textTransform: 'none', color: '#b91c1c' }}>Remove</Button>
                    </Stack>
                    <FieldsBlock fields={s.fields || []} values={entry} shown={shownAnswers?.[s.id]?.[i]} onChange={(v) => setEntries(entries.map((e, j) => (j === i ? v : e)))} errors={errors} prefix={`${s.id}.${i}.`} audience={audience} disabled={disabled} isHidden={state.isHidden} />
                  </Box>
                ))}
                <Button
                  startIcon={<AddIcon />}
                  disabled={disabled || (s.repeat.max && entries.length >= s.repeat.max)}
                  onClick={() => setEntries([...entries, blankRow(s.fields)])}
                  sx={{ textTransform: 'none', fontWeight: 700, color: PURPLE, alignSelf: 'flex-start' }}
                >
                  Add {label}
                </Button>
                {errors[s.id] ? <FormHelperText error>{errors[s.id]}</FormHelperText> : null}
              </Stack>
            </Paper>
          );
        }
        return (
          <Paper key={s.id} sx={{ p: { xs: 2, md: 3 }, borderRadius: 3, border: '1px solid', borderColor: 'divider', boxShadow: 'none' }}>
            {head}
            {(s.fields || []).length ? (
              <FieldsBlock fields={s.fields} values={answers} shown={shownAnswers} onChange={onChange} errors={errors} prefix="" audience={audience} disabled={disabled} isHidden={state.isHidden} />
            ) : (
              <Typography variant="body2" color="text.secondary">No fields in this section yet.</Typography>
            )}
          </Paper>
        );
      })}
    </Stack>
  );
}
