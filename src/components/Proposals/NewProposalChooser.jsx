'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Box, ButtonBase, CircularProgress, Dialog, DialogContent, IconButton, Stack, Typography, alpha } from '@mui/material';
import { Close as CloseIcon, CloudUpload as UploadIcon, EditNote as FormIcon } from '@mui/icons-material';

const PURPLE = '#8b6cbc';
const INK = '#1e293b';
export const FORM_HREF = '/researcher/projects/proposals/create';
export const UPLOAD_HREF = '/researcher/projects/proposals/upload';

const OPTIONS = [
  {
    key: 'form', href: FORM_HREF, icon: <FormIcon />, title: 'Fill in the form',
    text: 'Write the proposal in Hospitium, step by step: research, milestones, budget, ethics and files.',
    meta: '7 steps · save as you go',
  },
  {
    key: 'upload', href: UPLOAD_HREF, icon: <UploadIcon />, title: 'Upload a proposal file',
    text: 'Already written it in Word or as a PDF? Upload it and answer a short form with the details the institution needs.',
    meta: '1 page · PDF or Word',
  },
];

/**
 * "New Proposal" (#229): choose between the 7-step form and uploading a proposal file.
 * Only the ways the institution accepts are offered; with one, it opens that one.
 */
export default function NewProposalChooser({ open, onClose }) {
  const router = useRouter();
  const [routes, setRoutes] = useState(null);

  useEffect(() => {
    if (!open || routes) return;
    fetch('/api/proposals/questions', { credentials: 'include' })
      .then((r) => r.json())
      .then((json) => setRoutes(json?.routes || { form: true, upload: true }))
      .catch(() => setRoutes({ form: true, upload: true }));
  }, [open, routes]);

  const options = OPTIONS.filter((o) => !routes || routes[o.key] !== false);
  useEffect(() => {
    if (open && routes && options.length === 1) {
      onClose?.();
      router.push(options[0].href);
    }
  }, [open, routes, options, onClose, router]);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
      <DialogContent sx={{ p: { xs: 2.5, md: 3.5 } }}>
        <Stack direction="row" justifyContent="space-between" alignItems="flex-start" sx={{ mb: 2.5 }}>
          <Box>
            <Typography sx={{ fontWeight: 800, fontSize: '1.35rem', color: INK }}>Start a project proposal</Typography>
            <Typography variant="body2" color="text.secondary">Both go to the same review. Pick whichever suits the proposal you have.</Typography>
          </Box>
          <IconButton aria-label="Close" onClick={onClose}><CloseIcon /></IconButton>
        </Stack>
        {!routes ? (
          <Box sx={{ py: 6, textAlign: 'center' }}><CircularProgress sx={{ color: PURPLE }} /></Box>
        ) : (
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: `repeat(${options.length}, minmax(0, 1fr))` } }}>
            {options.map((o) => (
              <ButtonBase
                key={o.key}
                onClick={() => { onClose?.(); router.push(o.href); }}
                sx={{
                  textAlign: 'left', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1, p: 2.5, borderRadius: 2.5,
                  border: '1.5px solid', borderColor: 'divider', '&:hover, &:focus-visible': { borderColor: PURPLE, bgcolor: alpha(PURPLE, 0.04) },
                }}
              >
                <Box sx={{ width: 44, height: 44, borderRadius: 2, bgcolor: alpha(PURPLE, 0.12), color: PURPLE, display: 'grid', placeItems: 'center' }}>{o.icon}</Box>
                <Typography sx={{ fontWeight: 800, color: INK, fontSize: '1.05rem' }}>{o.title}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.5 }}>{o.text}</Typography>
                <Typography variant="caption" sx={{ color: PURPLE, fontWeight: 700 }}>{o.meta}</Typography>
              </ButtonBase>
            ))}
          </Box>
        )}
      </DialogContent>
    </Dialog>
  );
}
