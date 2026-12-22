'use client';

/**
 * Researcher → Forms (#254): the standalone forms the research office has published
 * (surveys, registrations, requests), with whether each is open and where the
 * researcher's answers stand.
 */
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Alert, Box, Button, Chip, CircularProgress, Container, Paper, Stack, Typography, alpha } from '@mui/material';
import { DynamicForm as FormIcon, Home as HomeIcon } from '@mui/icons-material';
import PageHeader from '@/components/common/PageHeader';
import { formStatus } from '@/lib/forms/standalone';

const PURPLE = '#8b6cbc';
const INK = '#1e293b';
const cardSx = { p: { xs: 2, md: 2.5 }, borderRadius: 2.5, border: '1px solid', borderColor: 'divider', boxShadow: 'none' };
const TONES = {
  success: { bgcolor: '#dcfce7', color: '#166534' },
  warning: { bgcolor: '#fef3c7', color: '#92400e' },
  info: { bgcolor: alpha(PURPLE, 0.12), color: PURPLE },
  default: { bgcolor: '#f1f5f9', color: '#475569' },
};

export default function ResearcherFormsPage() {
  const [state, setState] = useState({ forms: null, error: '' });
  useEffect(() => {
    fetch('/api/forms', { credentials: 'include' })
      .then((r) => r.json())
      .then((json) => setState(json?.success ? { forms: json.forms || [], error: '' } : { forms: [], error: json?.error || 'Could not load the forms' }))
      .catch(() => setState({ forms: [], error: 'Could not load the forms' }));
  }, []);
  const forms = state.forms;
  return (
    <Box sx={{ bgcolor: '#f8fafc', minHeight: '100vh' }}>
      <PageHeader
        title="Forms"
        description="Surveys, registrations and requests from your research office."
        icon={<FormIcon sx={{ fontSize: 32 }} />}
        breadcrumbs={[{ label: 'Home', icon: <HomeIcon sx={{ fontSize: 16 }} />, path: '/researcher' }, { label: 'Forms' }]}
      />
      <Container maxWidth="md" sx={{ py: 4 }}>
        {state.error ? <Alert severity="error" sx={{ mb: 2 }}>{state.error}</Alert> : null}
        {!forms ? <Box sx={{ py: 8, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box> : null}
        {forms && !forms.length && !state.error ? (
          <Paper sx={{ ...cardSx, textAlign: 'center', py: 6 }}>
            <FormIcon sx={{ fontSize: 40, color: alpha(PURPLE, 0.5) }} />
            <Typography sx={{ fontWeight: 800, color: INK, mt: 1 }}>No forms right now</Typography>
            <Typography variant="body2" color="text.secondary">When your research office sends a survey or a request, it appears here.</Typography>
          </Paper>
        ) : null}
        <Stack spacing={1.5}>
          {(forms || []).map((f) => {
            const s = formStatus(f);
            return (
              <Paper key={f.formId} sx={cardSx} data-form={f.formId}>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }}>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                      <Typography sx={{ fontWeight: 800, color: INK }}>{f.name}</Typography>
                      <Chip size="small" label={s.label} sx={{ height: 22, fontWeight: 700, fontSize: '0.72rem', ...TONES[s.tone] }} />
                    </Stack>
                    {f.description ? <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{f.description}</Typography> : null}
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>{s.text}</Typography>
                  </Box>
                  {s.action ? (
                    <Button component={Link} href={`/researcher/forms/${f.formId}`} variant={s.action === 'View' ? 'outlined' : 'contained'} disableElevation
                      sx={{ textTransform: 'none', fontWeight: 700, flexShrink: 0, ...(s.action === 'View' ? { color: PURPLE, borderColor: alpha(PURPLE, 0.5) } : { bgcolor: PURPLE, '&:hover': { bgcolor: '#7a5aad' } }) }}>
                      {s.action}
                    </Button>
                  ) : null}
                </Stack>
              </Paper>
            );
          })}
        </Stack>
      </Container>
    </Box>
  );
}
