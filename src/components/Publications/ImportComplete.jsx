'use client';

import React from 'react';
import { Box, Button, Paper, Stack, Typography } from '@mui/material';
import {
  Check as CheckIcon,
  RemoveCircleOutline as SkippedIcon,
  ErrorOutline as FailedIcon,
} from '@mui/icons-material';
import { issueText, shortTitle, summaryHeadline, summaryLine } from '../../lib/import-summary';

const PURPLE = '#8b6cbc';
const INK = '#1e293b';
const card = { borderRadius: 3, border: '1px solid #e2e8f0', boxShadow: 'none', bgcolor: 'white' };
const btn = { height: 46, px: 2.5, borderRadius: 2.5, textTransform: 'none', fontWeight: 700, fontSize: '0.95rem' };
const row = { display: 'flex', gap: 1.5, alignItems: 'flex-start', py: 1.75, '&:not(:last-of-type)': { borderBottom: '1px solid #f1f5f9' } };

/**
 * Completion screen after a publication import (#225): what was added, what was skipped
 * because it is already in the library, what could not be added, and two ways on:
 * Import more (back to the sources) or Go to my library.
 */
export default function ImportComplete({ summary, onImportMore, onGoToLibrary }) {
  const added = summary?.added || [];
  const skipped = summary?.skipped || [];
  const failed = summary?.failed || [];
  const nothingAdded = added.length === 0;

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 880, mx: 'auto' }}>
      <Paper sx={{ ...card, p: { xs: 2.5, sm: 3.5 } }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2.5} alignItems={{ md: 'center' }}>
          <Box
            sx={{
              flex: 'none', width: 60, height: 60, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
              bgcolor: nothingAdded ? '#f1f5f9' : '#d1fae5', color: nothingAdded ? '#475569' : '#047857',
            }}
          >
            {nothingAdded ? <SkippedIcon sx={{ fontSize: 30 }} /> : <CheckIcon sx={{ fontSize: 30 }} />}
          </Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography component="h2" sx={{ fontSize: { xs: '1.3rem', sm: '1.5rem' }, fontWeight: 800, color: INK, lineHeight: 1.25 }}>
              {summaryHeadline(summary)}
            </Typography>
            <Typography variant="body2" sx={{ color: '#64748b', mt: 0.5 }}>
              {[summaryLine(summary), summary?.source ? `from ${summary.source}` : null].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
          <Stack direction="row" spacing={1.25} sx={{ flex: 'none' }}>
            <Button variant="outlined" onClick={onImportMore} sx={{ ...btn, color: PURPLE, borderColor: PURPLE, borderWidth: 1.5, '&:hover': { borderWidth: 1.5, borderColor: '#6d4fa3', bgcolor: '#faf7fd' } }}>
              Import more
            </Button>
            <Button variant="contained" disableElevation onClick={onGoToLibrary} sx={{ ...btn, bgcolor: PURPLE, '&:hover': { bgcolor: '#7a5cad' } }}>
              Go to my library
            </Button>
          </Stack>
        </Stack>
      </Paper>

      {added.length || skipped.length || failed.length ? (
        <Paper sx={{ ...card, px: { xs: 2, sm: 2.5 }, py: 0.5 }}>
          {added.map((a, i) => (
            <Box key={a.id || `a-${i}`} sx={row}>
              <CheckIcon sx={{ color: '#047857', fontSize: 20, mt: 0.25, flex: 'none' }} />
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontWeight: 600, fontSize: '0.92rem', color: INK, lineHeight: 1.4 }}>{a.title}</Typography>
                {a.meta ? <Typography sx={{ fontSize: '0.8rem', color: '#64748b', mt: 0.25 }}>{a.meta}</Typography> : null}
                {a.issues?.length ? <Typography sx={{ fontSize: '0.8rem', color: '#92400e', mt: 0.25 }}>{issueText(a.issues)}</Typography> : null}
              </Box>
            </Box>
          ))}
          {skipped.map((s, i) => (
            <Box key={`s-${i}`} sx={row}>
              <SkippedIcon sx={{ color: '#64748b', fontSize: 20, mt: 0.1, flex: 'none' }} />
              <Typography sx={{ fontSize: '0.88rem', color: '#64748b' }}>
                Skipped: “{shortTitle(s.title)}” is already in your library.
              </Typography>
            </Box>
          ))}
          {failed.map((f, i) => (
            <Box key={`f-${i}`} sx={row}>
              <FailedIcon sx={{ color: '#b91c1c', fontSize: 20, mt: 0.1, flex: 'none' }} />
              <Typography sx={{ fontSize: '0.88rem', color: '#991b1b' }}>
                Not added: “{shortTitle(f.title)}”{f.reason ? `. ${f.reason}.` : '.'}
              </Typography>
            </Box>
          ))}
        </Paper>
      ) : null}
    </Stack>
  );
}
