'use client';

/**
 * The institution's forms on project proposals (#254): filling them in (full proposal
 * form and upload form) and reading the answers (proposal page, review). Each form is
 * answered on its own version; see src/lib/forms/proposal.js.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Chip, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography, alpha,
} from '@mui/material';
import { Description as FileIcon, DynamicForm as FormIcon, Visibility as PreviewIcon } from '@mui/icons-material';
import FormRenderer from './FormRenderer';
import { proposalFacts, readResponse } from '@/lib/forms/proposal';

const PURPLE = '#8b6cbc';
const INK = '#1e293b';
const cardSx = { p: { xs: 2, md: 2.5 }, borderRadius: 2.5, border: '1px solid', borderColor: 'divider', boxShadow: 'none' };

/** Where a saved answer file opens. */
export const formFileHref = (f, proposalId) => {
  if (!f) return null;
  if (f.fileId) return `/api/files/${f.fileId}`;
  if (proposalId && f.fileName) return `/api/proposals/${proposalId}/files/${encodeURIComponent(f.fileName)}`;
  return f.url || null;
};

/**
 * The institution's forms for one place (a proposal, an ethics application), with the
 * saved answers. url: the API that lists them.
 */
export function useInstitutionForms(url) {
  const [state, setState] = useState({ forms: [], loaded: false, error: '' });
  const load = useCallback(async () => {
    if (!url) return;
    try {
      const res = await fetch(url, { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || 'Could not load your institution\'s forms');
      setState({ forms: json.forms || [], loaded: true, error: '' });
    } catch (e) {
      setState({ forms: [], loaded: true, error: e.message });
    }
  }, [url]);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load };
}

/**
 * The forms a proposal can be asked, with their saved answers. proposalId: an existing
 * proposal (null for a new one). The page picks the ones that apply with applicableForms.
 */
export function useProposalForms(proposalId) {
  return useInstitutionForms(`/api/proposals/forms${proposalId ? `?proposalId=${encodeURIComponent(proposalId)}` : ''}`);
}

/** The forms on an ethics application (applicationId: null for a new one). */
export function useEthicsForms(applicationId) {
  return useInstitutionForms(`/api/ethics/applications/forms${applicationId ? `?applicationId=${encodeURIComponent(applicationId)}` : ''}`);
}

function FormHeader({ form, extra = null }) {
  return (
    <Stack direction="row" spacing={1.25} alignItems="flex-start" sx={{ mb: 1 }}>
      <Box sx={{ width: 32, height: 32, borderRadius: 1.5, bgcolor: alpha(PURPLE, 0.1), color: PURPLE, display: 'grid', placeItems: 'center', flexShrink: 0 }}><FormIcon sx={{ fontSize: 18 }} /></Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 800, color: INK, lineHeight: 1.3 }}>{form.name}</Typography>
        {extra}
      </Box>
    </Stack>
  );
}

/**
 * Fill in the forms. forms: the ones that apply; answers: { [formId]: answers };
 * onChange(formId, nextAnswers); errors: { [formId]: { [path]: message } }.
 */
export function ProposalFormsFields({ forms = [], answers = {}, onChange, errors = {}, facts = {}, disabled = false }) {
  if (!forms.length) return null;
  return (
    <Stack spacing={3}>
      {forms.map((form) => {
        const errs = errors?.[form.formId] || {};
        const n = Object.keys(errs).length;
        return (
          <Box key={form.formId} data-form-id={form.formId}>
            <FormHeader
              form={form}
              extra={(
                <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-line' }}>
                  {form.description ? `${form.description}\n` : ''}
                  Set by your research office. Fields marked * must be answered before you submit.
                </Typography>
              )}
            />
            {n ? <Alert severity="warning" sx={{ mb: 1.5 }}>{n === 1 ? 'One answer needs' : `${n} answers need`} attention in this form.</Alert> : null}
            <FormRenderer
              definition={form.definition}
              answers={answers?.[form.formId] ?? form.answers ?? {}}
              onChange={(next) => onChange?.(form.formId, next)}
              errors={errs}
              facts={facts}
              disabled={disabled}
            />
          </Box>
        );
      })}
    </Stack>
  );
}

/** One response's answers, read-only. */
function ResponseCard({ response, fileHref, facts, audience, onPreview }) {
  const sections = readResponse(response.definition, response.answers, { facts, audience });
  const rows = sections.flatMap((s) => s.rows);
  const answered = rows.filter((r) => r.text).length;
  return (
    <Paper sx={cardSx} data-form-response={response.formId}>
      <FormHeader
        form={response}
        extra={(
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography variant="caption" color="text.secondary">{answered} of {rows.length} answered</Typography>
            <Tooltip title="Answers stay with the version of the form they were given on, even after the form changes.">
              <Chip size="small" label={`Form version ${response.version}`} sx={{ height: 20, fontSize: '0.7rem', fontWeight: 700, bgcolor: alpha(PURPLE, 0.08), color: PURPLE }} />
            </Tooltip>
          </Stack>
        )}
      />
      <Stack spacing={2} sx={{ mt: 1.5 }}>
        {sections.map((s) => (
          <Box key={s.id}>
            {sections.length > 1 ? <Typography variant="subtitle2" sx={{ fontWeight: 800, color: PURPLE, mb: 1 }}>{s.title}</Typography> : null}
            <Stack spacing={1.5}>
              {s.rows.map((r) => (
                <Box key={r.path}>
                  <Typography variant="caption" sx={{ display: 'block', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: '#64748b' }}>{r.label}</Typography>
                  {r.table ? (
                    r.table.length ? (
                      <Table size="small" sx={{ mt: 0.5, '& td, & th': { px: 1, py: 0.5, fontSize: '0.8rem' } }}>
                        <TableHead><TableRow>{r.columns.map((c) => <TableCell key={c} sx={{ fontWeight: 700 }}>{c}</TableCell>)}</TableRow></TableHead>
                        <TableBody>{r.table.map((cells, i) => <TableRow key={i}>{cells.map((c, j) => <TableCell key={j}>{c || '—'}</TableCell>)}</TableRow>)}</TableBody>
                      </Table>
                    ) : <Typography variant="body2" sx={{ color: 'text.disabled', mt: 0.25 }}>No rows</Typography>
                  ) : r.files?.length ? (
                    <Stack spacing={0.5} sx={{ mt: 0.5 }}>
                      {r.files.map((f) => {
                        const href = fileHref(f);
                        return (
                          <Stack key={f.fileName} direction="row" spacing={1} alignItems="center">
                            <FileIcon sx={{ color: PURPLE, fontSize: 18 }} />
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>{f.name}</Typography>
                            {href && onPreview ? <Tooltip title="Preview"><Button size="small" onClick={() => onPreview({ ...f, originalName: f.name, url: href })} sx={{ minWidth: 0, color: PURPLE }}><PreviewIcon fontSize="small" /></Button></Tooltip> : null}
                          </Stack>
                        );
                      })}
                    </Stack>
                  ) : (
                    <Typography variant="body2" sx={{ color: r.text ? INK : 'text.disabled', whiteSpace: 'pre-wrap', mt: 0.25 }}>{r.text || 'Not answered'}</Typography>
                  )}
                </Box>
              ))}
            </Stack>
          </Box>
        ))}
      </Stack>
    </Paper>
  );
}

/** Answered forms, read-only: responses from the API ({ formId, name, version, definition, answers }). */
export function FormResponsesList({ responses = [], facts = {}, fileHref = (f) => f?.url || null, onPreview, audience = 'office' }) {
  if (!responses.length) return null;
  return (
    <Stack spacing={2}>
      {responses.map((r) => <ResponseCard key={r.formId} response={r} fileHref={fileHref} facts={facts} audience={audience} onPreview={onPreview} />)}
    </Stack>
  );
}

/** A proposal's answers to the institution's forms (proposal.formResponses from the API). */
export function ProposalFormAnswers({ proposal, onPreview, audience = 'office' }) {
  const responses = Array.isArray(proposal?.formResponses) ? proposal.formResponses : [];
  return <FormResponsesList responses={responses} facts={proposalFacts(proposal || {})} fileHref={(f) => formFileHref(f, proposal?.id)} onPreview={onPreview} audience={audience} />;
}
