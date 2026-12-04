'use client';

import React from 'react';
import {
  Box, Button, FormControlLabel, FormHelperText, MenuItem, Paper, Radio, RadioGroup, Stack, TextField, Tooltip, Typography, alpha,
} from '@mui/material';
import {
  AttachFile as AttachIcon,
  Description as FileIcon,
  QuestionAnswer as QuestionsIcon,
  Visibility as PreviewIcon,
} from '@mui/icons-material';
import { answersForDisplay } from '@/lib/proposal-questions';

const PURPLE = '#8b6cbc';
const INK = '#1e293b';
const cardSx = { p: { xs: 2, md: 2.5 }, borderRadius: 2.5, border: '1px solid', borderColor: 'divider', boxShadow: 'none' };
const focusSx = { '& .MuiOutlinedInput-root.Mui-focused fieldset': { borderColor: PURPLE }, '& .MuiInputLabel-root.Mui-focused': { color: PURPLE } };
const isFile = (v) => typeof File !== 'undefined' && v instanceof File;
const fileLabel = (v) => (isFile(v) ? v.name : v?.originalName || v?.fileName || '');

/** Where an answer file can be opened. */
export const answerFileHref = (f, proposalId) => {
  if (!f) return null;
  if (f.url) return f.url;
  if (f.fileId) return `/api/files/${f.fileId}`;
  return proposalId && f.fileName ? `/api/proposals/${proposalId}/files/${encodeURIComponent(f.fileName)}` : null;
};

/**
 * The institution's own questions as form fields (#228), for the proposal form.
 * answers: { [id]: value }; a file answer is a File (not yet uploaded) or saved metadata.
 * onChange(nextAnswers). errors: { [id]: message } shown under each field.
 */
export function ProposalQuestionFields({ questions = [], answers = {}, onChange, errors = {}, institutionName = null, disabled = false }) {
  if (!questions.length) return null;
  const set = (id, value) => onChange?.({ ...answers, [id]: value });

  return (
    <Paper sx={{ ...cardSx, borderColor: alpha(PURPLE, 0.35) }}>
      <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 0.5 }}>
        <Box sx={{ width: 32, height: 32, borderRadius: 1.5, bgcolor: alpha(PURPLE, 0.1), color: PURPLE, display: 'grid', placeItems: 'center' }}><QuestionsIcon sx={{ fontSize: 18 }} /></Box>
        <Typography sx={{ fontWeight: 800, color: INK }}>Questions from {institutionName || 'your institution'}</Typography>
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
        Set by your research office. Questions marked * must be answered before you submit.
      </Typography>
      <Stack spacing={2.5}>
        {questions.map((q) => {
          const v = answers?.[q.id];
          const err = errors?.[q.id];
          const label = `${q.label}${q.required ? ' *' : ''}`;
          const common = { fullWidth: true, label, helperText: err || q.help || ' ', error: Boolean(err), disabled, sx: focusSx };
          if (q.type === 'text') return <TextField key={q.id} {...common} value={v ?? ''} onChange={(e) => set(q.id, e.target.value)} />;
          if (q.type === 'long') return <TextField key={q.id} {...common} multiline minRows={3} value={v ?? ''} onChange={(e) => set(q.id, e.target.value)} />;
          if (q.type === 'number') return <TextField key={q.id} {...common} type="number" value={v ?? ''} onChange={(e) => set(q.id, e.target.value === '' ? '' : Number(e.target.value))} sx={{ ...focusSx, maxWidth: 280 }} />;
          if (q.type === 'date') return <TextField key={q.id} {...common} type="date" InputLabelProps={{ shrink: true }} value={v ?? ''} onChange={(e) => set(q.id, e.target.value)} sx={{ ...focusSx, maxWidth: 280 }} />;
          if (q.type === 'select') {
            return (
              <TextField key={q.id} {...common} select value={q.options.includes(v) ? v : ''} onChange={(e) => set(q.id, e.target.value)}>
                {q.options.map((o) => <MenuItem key={o} value={o}>{o}</MenuItem>)}
              </TextField>
            );
          }
          if (q.type === 'yesno') {
            const value = typeof v?.value === 'boolean' ? (v.value ? 'yes' : 'no') : '';
            return (
              <Box key={q.id}>
                <Typography variant="body2" sx={{ fontWeight: 600, color: err ? 'error.main' : INK }}>{label}</Typography>
                <RadioGroup row value={value} onChange={(e) => set(q.id, { ...(v || {}), value: e.target.value === 'yes' })}>
                  <FormControlLabel value="yes" disabled={disabled} control={<Radio sx={{ '&.Mui-checked': { color: PURPLE } }} />} label="Yes" />
                  <FormControlLabel value="no" disabled={disabled} control={<Radio sx={{ '&.Mui-checked': { color: PURPLE } }} />} label="No" />
                </RadioGroup>
                {v?.value === true && q.followUp ? (
                  <TextField
                    fullWidth multiline minRows={2} disabled={disabled} sx={{ ...focusSx, mt: 1 }}
                    label={`${q.followUp.label}${q.followUp.required ? ' *' : ''}`}
                    value={v.followUp || ''}
                    onChange={(e) => set(q.id, { ...v, followUp: e.target.value })}
                  />
                ) : null}
                <FormHelperText error={Boolean(err)}>{err || q.help || ' '}</FormHelperText>
              </Box>
            );
          }
          if (q.type === 'file') {
            const name = fileLabel(v);
            return (
              <Box key={q.id}>
                <Typography variant="body2" sx={{ fontWeight: 600, color: err ? 'error.main' : INK, mb: 0.75 }}>{label}</Typography>
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                  <Button component="label" variant="outlined" disabled={disabled} startIcon={<AttachIcon />} sx={{ textTransform: 'none', fontWeight: 700, color: PURPLE, borderColor: alpha(PURPLE, 0.5), borderStyle: 'dashed' }}>
                    {name ? 'Replace file' : 'Upload file'}
                    <input hidden type="file" onChange={(e) => { const f = e.target.files?.[0]; if (f) set(q.id, f); e.target.value = ''; }} />
                  </Button>
                  {name ? (
                    <>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{name}{isFile(v) ? ' (uploads when you save)' : ''}</Typography>
                      <Button size="small" color="error" disabled={disabled} onClick={() => set(q.id, null)} sx={{ textTransform: 'none' }}>Remove</Button>
                    </>
                  ) : null}
                </Stack>
                <FormHelperText error={Boolean(err)}>{err || q.help || ' '}</FormHelperText>
              </Box>
            );
          }
          return null;
        })}
      </Stack>
    </Paper>
  );
}

/** The answers on a proposal's page, for the researcher, research office and reviewers. */
export function ProposalAnswers({ proposal, onPreview }) {
  const questions = Array.isArray(proposal?.customQuestions) ? proposal.customQuestions : [];
  if (!questions.length) return null;
  const rows = answersForDisplay(questions, proposal.customAnswers || {});
  return (
    <Paper sx={cardSx}>
      <Stack direction="row" spacing={1.25} alignItems="center" sx={{ mb: 2 }}>
        <Box sx={{ width: 32, height: 32, borderRadius: 1.5, bgcolor: alpha(PURPLE, 0.1), color: PURPLE, display: 'grid', placeItems: 'center' }}><QuestionsIcon sx={{ fontSize: 18 }} /></Box>
        <Box>
          <Typography sx={{ fontWeight: 800, color: INK, lineHeight: 1.2 }}>Institution questions</Typography>
          <Typography variant="caption" color="text.secondary">{rows.filter((r) => r.answered).length} of {rows.length} answered</Typography>
        </Box>
      </Stack>
      <Stack spacing={1.75}>
        {rows.map((r) => {
          const href = r.file ? answerFileHref(r.file, proposal.id) : null;
          return (
            <Box key={r.id}>
              <Typography variant="caption" sx={{ display: 'block', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: '#64748b' }}>{r.label}</Typography>
              {r.file ? (
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 0.5 }}>
                  <FileIcon sx={{ color: PURPLE, fontSize: 18 }} />
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{r.text}</Typography>
                  {href ? <Tooltip title="Preview"><Button size="small" onClick={() => onPreview?.({ ...r.file, url: href })} sx={{ minWidth: 0, color: PURPLE }}><PreviewIcon fontSize="small" /></Button></Tooltip> : null}
                </Stack>
              ) : (
                <Typography variant="body2" sx={{ color: r.answered ? INK : 'text.disabled', whiteSpace: 'pre-wrap', mt: 0.25 }}>{r.answered ? r.text : 'Not answered'}</Typography>
              )}
              {r.detail ? <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap', mt: 0.5 }}><strong>{r.detailLabel}:</strong> {r.detail}</Typography> : null}
            </Box>
          );
        })}
      </Stack>
    </Paper>
  );
}
