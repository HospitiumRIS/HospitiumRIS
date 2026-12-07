'use client';

/**
 * Session ended while a page was open (#245). Watches the app's own API calls: when one
 * answers 401 and /api/auth/me confirms the session is gone, it asks the user to sign
 * in again in a new tab instead of navigating away, so whatever they typed on this
 * page (a proposal, an ethics form) is kept. When they come back it checks again and
 * closes; they then retry the save.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { LockClock as ExpiredIcon } from '@mui/icons-material';
import { isSessionExpiryResponse } from '@/lib/session-expiry';

const PURPLE = '#8b6cbc';

export default function SessionExpiredDialog({ active, onRestored, onSignOut }) {
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [stillOut, setStillOut] = useState(false);
  const confirming = useRef(false);
  const openRef = useRef(false);
  openRef.current = open;

  const sessionIsValid = useCallback(async (nativeFetch) => {
    try {
      const res = await nativeFetch('/api/auth/me', { credentials: 'include', cache: 'no-store' });
      return res.ok;
    } catch {
      return true; // offline or server error: not a session problem
    }
  }, []);

  // Watch fetch while signed in.
  useEffect(() => {
    if (!active || typeof window === 'undefined') return undefined;
    const nativeFetch = window.fetch;
    const watched = async (input, init) => {
      const res = await nativeFetch(input, init);
      try {
        const url = typeof input === 'string' ? input : input?.url || '';
        if (!openRef.current && !confirming.current && isSessionExpiryResponse(url, res.status, window.location.origin)) {
          confirming.current = true;
          const valid = await sessionIsValid(nativeFetch);
          confirming.current = false;
          if (!valid) setOpen(true);
        }
      } catch {
        confirming.current = false;
      }
      return res;
    };
    window.fetch = watched;
    return () => {
      if (window.fetch === watched) window.fetch = nativeFetch;
    };
  }, [active, sessionIsValid]);

  const recheck = useCallback(async () => {
    setChecking(true);
    const ok = await sessionIsValid(window.fetch);
    setChecking(false);
    if (ok) {
      setOpen(false);
      setStillOut(false);
      onRestored?.();
    } else {
      setStillOut(true);
    }
    return ok;
  }, [onRestored, sessionIsValid]);

  // Coming back to this tab after signing in elsewhere closes the dialog by itself.
  useEffect(() => {
    if (!open) return undefined;
    const onFocus = () => { recheck(); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [open, recheck]);

  const here = typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/';
  const signInUrl = `/login?redirect=${encodeURIComponent(here)}`;

  return (
    <Dialog open={open} maxWidth="xs" fullWidth aria-labelledby="session-expired-title">
      <DialogTitle id="session-expired-title" sx={{ display: 'flex', alignItems: 'center', gap: 1, fontWeight: 800 }}>
        <ExpiredIcon sx={{ color: PURPLE }} /> Your session has ended
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ color: '#334155' }}>
          You were signed out, so the last change was not saved. Sign in again in a new tab, then come back here.
          What you typed on this page is still here; save again once you are back.
        </Typography>
        {stillOut ? <Alert severity="warning" sx={{ mt: 1.5 }}>Still signed out. Finish signing in in the other tab, then check again.</Alert> : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
        <Button onClick={() => { setOpen(false); onSignOut?.(signInUrl); }} sx={{ textTransform: 'none', color: '#64748b' }}>
          Leave this page
        </Button>
        <Button variant="outlined" onClick={recheck} disabled={checking} sx={{ textTransform: 'none', fontWeight: 700, borderColor: PURPLE, color: PURPLE }}>
          {checking ? 'Checking…' : "I've signed in"}
        </Button>
        <Button
          variant="contained"
          onClick={() => window.open(signInUrl, '_blank', 'noopener')}
          sx={{ textTransform: 'none', fontWeight: 700, bgcolor: PURPLE, boxShadow: 'none', '&:hover': { bgcolor: '#7a5cb0', boxShadow: 'none' } }}
        >
          Sign in in a new tab
        </Button>
      </DialogActions>
    </Dialog>
  );
}
