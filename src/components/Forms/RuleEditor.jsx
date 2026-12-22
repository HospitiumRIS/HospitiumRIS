'use client';

/**
 * Custom forms (#253): editors for show/hide rules and calculations. Dropdowns only:
 * a rule picks a field above (or a proposal fact), an operator that suits it and a
 * value; a calculation picks an operation and its fields.
 */
import React from 'react';
import {
  Box, Button, Checkbox, IconButton, ListItemText, ListSubheader, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography, alpha,
} from '@mui/material';
import { Add as AddIcon, Close as RemoveIcon, Visibility as RuleIcon } from '@mui/icons-material';
import { FIELD_TYPES } from '@/lib/forms/definition';
import { CALC_OPERATIONS, FACTS, OPERATORS, canBeCalcInput, canBeRuleSource, operatorsFor } from '@/lib/forms/logic';

const PURPLE = '#8b6cbc';
const focusSx = { '& .MuiOutlinedInput-root.Mui-focused fieldset': { borderColor: PURPLE }, '& .MuiInputLabel-root.Mui-focused': { color: PURPLE } };
const btn = { textTransform: 'none', fontWeight: 700 };

/** What a condition can look at: fields above (that rules can read) and proposal facts. */
function sourceInfo(cond, fields) {
  if (cond.source === 'fact') {
    const f = FACTS[cond.key];
    return f ? { type: f.list ? 'fact:list' : 'fact', options: (f.options || []).map((o) => ({ id: o, label: f.optionLabels?.[o] || o })), label: f.label } : null;
  }
  const f = fields.find((x) => x.key === cond.key);
  return f ? { type: f.type, options: f.options || [], label: f.label } : null;
}

function ValueInput({ cond, info, onChange }) {
  const op = OPERATORS[cond.op];
  if (!op?.needsValue || !info) return null;
  const common = { size: 'small', sx: { ...focusSx, minWidth: 160, flex: 1 }, inputProps: { 'aria-label': 'Value' } };
  if (info.type === 'yes_no') {
    return (
      <TextField {...common} select value={cond.value === true || cond.value === 'true' ? 'true' : cond.value === false || cond.value === 'false' ? 'false' : ''} onChange={(e) => onChange(e.target.value === 'true')}>
        <MenuItem value="true">Yes</MenuItem>
        <MenuItem value="false">No</MenuItem>
      </TextField>
    );
  }
  if (info.options?.length) {
    if (op.multiple) {
      const list = Array.isArray(cond.value) ? cond.value : cond.value ? [cond.value] : [];
      return (
        <TextField {...common} select SelectProps={{ multiple: true, renderValue: (v) => v.map((x) => info.options.find((o) => o.id === x)?.label || x).join(', ') }} value={list} onChange={(e) => onChange(e.target.value)}>
          {info.options.map((o) => <MenuItem key={o.id} value={o.id}><Checkbox size="small" checked={list.includes(o.id)} /><ListItemText primary={o.label} /></MenuItem>)}
        </TextField>
      );
    }
    return (
      <TextField {...common} select value={Array.isArray(cond.value) ? cond.value[0] || '' : cond.value ?? ''} onChange={(e) => onChange(e.target.value)}>
        {info.options.map((o) => <MenuItem key={o.id} value={o.id}>{o.label}</MenuItem>)}
      </TextField>
    );
  }
  if (['number', 'currency', 'rating', 'calculated'].includes(info.type)) return <TextField {...common} type="number" value={cond.value ?? ''} onChange={(e) => onChange(e.target.value)} />;
  if (info.type === 'date') return <TextField {...common} type="date" InputLabelProps={{ shrink: true }} value={cond.value ?? ''} onChange={(e) => onChange(e.target.value)} />;
  if (op.multiple) {
    return <TextField {...common} placeholder="Values, separated by commas" value={Array.isArray(cond.value) ? cond.value.join(', ') : cond.value ?? ''} onChange={(e) => onChange(e.target.value.split(',').map((x) => x.trim()).filter(Boolean))} />;
  }
  return <TextField {...common} value={cond.value ?? ''} onChange={(e) => onChange(e.target.value)} placeholder="Value" />;
}

/**
 * @param rule     { match, conditions } or null
 * @param fields   fields above (field objects) the rule may use
 * @param subject  'field' | 'section' (for the wording)
 */
export function RuleEditor({ rule, onChange, fields = [], subject = 'field', status = null }) {
  const usable = fields.filter((f) => canBeRuleSource(f.type));
  const first = usable[0] ? { source: 'field', key: usable[0].key } : { source: 'fact', key: 'fundingSource' };
  const blank = () => {
    const info = sourceInfo(first, usable);
    return { ...first, op: operatorsFor(info?.type || 'fact')[0], value: info?.type === 'yes_no' ? true : '' };
  };

  if (!rule) {
    return (
      <Button size="small" startIcon={<RuleIcon />} onClick={() => onChange({ match: 'all', conditions: [blank()] })} sx={{ ...btn, color: PURPLE, alignSelf: 'flex-start' }}>
        Show this {subject} only when…
      </Button>
    );
  }
  const conds = rule.conditions || [];
  const setCond = (i, patch) => onChange({ ...rule, conditions: conds.map((c, j) => (j === i ? { ...c, ...patch } : c)) });

  return (
    <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: alpha(PURPLE, 0.04), border: '1px solid', borderColor: alpha(PURPLE, 0.25) }}>
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 1 }} flexWrap="wrap" useFlexGap>
        <RuleIcon sx={{ fontSize: 18, color: PURPLE }} />
        <Typography variant="body2" sx={{ fontWeight: 700 }}>Show this {subject} only when</Typography>
        <ToggleButtonGroup size="small" exclusive value={rule.match} onChange={(e, v) => v && onChange({ ...rule, match: v })} sx={{ '& .Mui-selected': { bgcolor: `${alpha(PURPLE, 0.15)} !important`, color: `${PURPLE} !important` } }}>
          <ToggleButton value="all" sx={{ ...btn, py: 0.25 }}>all</ToggleButton>
          <ToggleButton value="any" sx={{ ...btn, py: 0.25 }}>any</ToggleButton>
        </ToggleButtonGroup>
        <Typography variant="body2" sx={{ fontWeight: 700 }}>of these are true:</Typography>
        <Box sx={{ flex: 1 }} />
        {status !== null ? (
          <Typography variant="caption" sx={{ fontWeight: 800, color: status ? '#166534' : '#92400e' }}>{status ? 'Now: shown' : 'Now: hidden'}</Typography>
        ) : null}
      </Stack>
      <Stack spacing={1}>
        {conds.map((c, i) => {
          const info = sourceInfo(c, usable);
          const ops = operatorsFor(info?.type || (c.source === 'fact' ? 'fact' : ''));
          return (
            <Stack key={i} direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
              <TextField
                size="small"
                select
                value={`${c.source}:${c.key}`}
                onChange={(e) => {
                  const [source, ...rest] = e.target.value.split(':');
                  const next = { source, key: rest.join(':') };
                  const ni = sourceInfo(next, usable);
                  setCond(i, { ...next, op: operatorsFor(ni?.type || 'fact')[0], value: ni?.type === 'yes_no' ? true : '' });
                }}
                sx={{ ...focusSx, minWidth: 200, flex: 1.3 }}
                inputProps={{ 'aria-label': 'Field' }}
                error={!info}
                helperText={!info ? 'This field no longer exists' : undefined}
              >
                {usable.length ? <ListSubheader>Fields above</ListSubheader> : null}
                {usable.map((f) => <MenuItem key={f.key} value={`field:${f.key}`}>{f.label || FIELD_TYPES[f.type].label}</MenuItem>)}
                <ListSubheader>Proposal</ListSubheader>
                {Object.entries(FACTS).map(([k, f]) => <MenuItem key={k} value={`fact:${k}`}>{f.label.replace('Proposal: ', '')}</MenuItem>)}
                {!info ? <MenuItem value={`${c.source}:${c.key}`} disabled>Missing field</MenuItem> : null}
              </TextField>
              <TextField size="small" select value={ops.includes(c.op) ? c.op : ''} onChange={(e) => setCond(i, { op: e.target.value, value: OPERATORS[e.target.value].multiple ? [] : c.value })} sx={{ ...focusSx, minWidth: 140 }} inputProps={{ 'aria-label': 'Condition' }}>
                {ops.map((o) => <MenuItem key={o} value={o}>{OPERATORS[o].label}</MenuItem>)}
              </TextField>
              <ValueInput cond={c} info={info} onChange={(value) => setCond(i, { value })} />
              <IconButton size="small" onClick={() => (conds.length === 1 ? onChange(null) : onChange({ ...rule, conditions: conds.filter((_, j) => j !== i) }))} aria-label="Remove condition"><RemoveIcon fontSize="small" /></IconButton>
            </Stack>
          );
        })}
      </Stack>
      <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
        <Button size="small" startIcon={<AddIcon />} disabled={conds.length >= 10} onClick={() => onChange({ ...rule, conditions: [...conds, blank()] })} sx={{ ...btn, color: PURPLE }}>Add condition</Button>
        <Button size="small" onClick={() => onChange(null)} sx={{ ...btn, color: '#64748b' }}>Always show</Button>
      </Stack>
      {!usable.length ? <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>Rules can use fields placed above this {subject}, and the proposal&apos;s details.</Typography> : null}
    </Box>
  );
}

/**
 * Calculation settings for a calculated field.
 * @param fields    fields above it it may use
 * @param tables    repeating tables above it (for table totals); none inside a table
 */
export function CalcEditor({ field, onChange, fields = [], tables = [] }) {
  const c = field.config || {};
  const set = (patch) => onChange({ ...field, config: { ...c, ...patch } });
  const op = CALC_OPERATIONS[c.operation] || CALC_OPERATIONS.sum;
  const inputChoices = fields.filter((f) => (op.anyType ? FIELD_TYPES[f.type] && !FIELD_TYPES[f.type].display && f.type !== 'group' : canBeCalcInput(f.type)) && f.key !== field.key);
  const table = tables.find((t) => t.key === c.table);
  const columns = (table?.fields || []).filter((col) => canBeCalcInput(col.type));
  const ops = Object.entries(CALC_OPERATIONS).filter(([, o]) => !o.table || tables.length);
  return (
    <Stack spacing={1.25}>
      <TextField size="small" fullWidth select label="Calculation" value={c.operation || 'sum'} onChange={(e) => set({ operation: e.target.value, inputs: [], table: '', column: '' })} sx={focusSx}>
        {ops.map(([k, o]) => <MenuItem key={k} value={k}>{o.label}</MenuItem>)}
      </TextField>
      {op.table ? (
        <>
          <TextField size="small" fullWidth select label="Table" value={c.table || ''} onChange={(e) => set({ table: e.target.value, column: '' })} sx={focusSx}>
            {tables.map((t) => <MenuItem key={t.key} value={t.key}>{t.label || 'Table'}</MenuItem>)}
          </TextField>
          {!op.noColumn ? (
            <TextField size="small" fullWidth select label="Column to total" value={c.column || ''} onChange={(e) => set({ column: e.target.value })} sx={focusSx} helperText={table && !columns.length ? 'This table has no number columns.' : undefined}>
              {columns.map((col) => <MenuItem key={col.key} value={col.key}>{col.label || 'Column'}</MenuItem>)}
            </TextField>
          ) : null}
        </>
      ) : (
        <TextField
          size="small"
          fullWidth
          select
          label={op.inputs === 2 ? 'The two fields (in order)' : 'Fields'}
          SelectProps={{ multiple: true, renderValue: (v) => v.map((k) => inputChoices.find((f) => f.key === k)?.label || '(missing)').join(op.inputs === 2 ? ' ÷ ' : ', ') }}
          value={c.inputs || []}
          onChange={(e) => set({ inputs: op.inputs === 2 ? e.target.value.slice(-2) : e.target.value })}
          sx={focusSx}
          helperText={!inputChoices.length ? `Add ${op.anyType ? 'fields' : 'number or money fields'} above this one first.` : 'Only fields above this one can be used.'}
        >
          {inputChoices.map((f) => <MenuItem key={f.key} value={f.key}><Checkbox size="small" checked={(c.inputs || []).includes(f.key)} /><ListItemText primary={f.label || FIELD_TYPES[f.type].label} secondary={FIELD_TYPES[f.type].label} /></MenuItem>)}
        </TextField>
      )}
      {c.operation !== 'table_rows' && c.operation !== 'count_answered' ? (
        <Stack direction="row" spacing={1}>
          <TextField size="small" type="number" label="Decimals" value={c.decimals ?? 2} onChange={(e) => set({ decimals: Number(e.target.value) })} inputProps={{ min: 0, max: 6 }} sx={{ ...focusSx, width: 100 }} />
          <TextField size="small" label="Before (e.g. KES)" value={c.prefix || ''} onChange={(e) => set({ prefix: e.target.value })} sx={focusSx} />
          <TextField size="small" label="After (e.g. %)" value={c.suffix || ''} onChange={(e) => set({ suffix: e.target.value })} sx={focusSx} />
        </Stack>
      ) : null}
    </Stack>
  );
}
