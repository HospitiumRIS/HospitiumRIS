'use client';

import { FormResponsesList } from '@/components/Forms/ProposalForms';
import React, { useMemo, useState } from 'react';
import { Box, Button, Chip, Paper, Stack, Tab, Tabs, Tooltip, Typography } from '@mui/material';
import { Description as FileIcon, Visibility as PreviewIcon } from '@mui/icons-material';
import { INK, PURPLE, cardSx, fmtDate } from '@/components/Ethics/EthicsVersionParts';
import { EXTERNAL_FIELDS, PROTOCOL_FIELDS, isExternalKind, plainValue, versionLabel } from '@/lib/ethics-versions';

const docName = (d, i = 0) => d?.originalName || d?.name || d?.fileName || `Document ${i + 1}`;
export const ethicsDocUrl = (d, appId) => {
  if (d?.url) return d.url;
  if (d?.fileId) return `/api/files/${d.fileId}`;
  const stored = d?.fileName || d?.originalName || d?.name;
  return stored ? `/api/ethics/applications/${appId}/file?name=${encodeURIComponent(stored)}` : null;
};

function show(field, value) {
  if (value === null || value === undefined || value === '') return null;
  if (field.type === 'bool') return value ? 'Yes' : 'No';
  if (field.type === 'date') return fmtDate(value);
  return plainValue(value);
}

/**
 * The protocol as submitted in one version (#219): every field of its snapshot, by
 * section, with fields that changed in this version marked, and the version's documents.
 */
export default function EthicsProtocolSnapshot({ app, version, onPreview }) {
  const external = isExternalKind(version?.kind);
  const fields = external ? EXTERNAL_FIELDS.map((f) => ({ ...f, group: 'Clearance' })) : PROTOCOL_FIELDS;
  const groups = useMemo(() => [...new Set(fields.map((f) => f.group))], [fields]);
  const [tab, setTab] = useState(groups[0]);
  const changed = new Set((Array.isArray(version?.changes) ? version.changes : []).map((c) => c.field));
  const snapshot = version?.snapshot || {};
  const docs = (Array.isArray(version?.documents) && version.documents.length ? version.documents : app?.documents || [])
    .map((d, i) => ({ ...d, displayName: docName(d, i), href: ethicsDocUrl(d, app?.id) }));
  const current = groups.includes(tab) ? tab : groups[0];

  return (
    <Stack spacing={3}>
      <Paper sx={cardSx}>
        <Stack direction="row" justifyContent="space-between" alignItems="baseline" sx={{ mb: 1 }}>
          <Typography sx={{ fontWeight: 800, color: INK }}>Protocol as submitted · {versionLabel(version)}</Typography>
          {changed.size ? <Typography variant="caption" color="text.secondary">Changed in this version: highlighted</Typography> : null}
        </Stack>
        {groups.length > 1 ? (
          <Tabs value={current} onChange={(_, v) => setTab(v)} variant="scrollable" sx={{ mb: 2, '& .Mui-selected': { color: `${PURPLE} !important` }, '& .MuiTabs-indicator': { bgcolor: PURPLE } }}>
            {groups.map((g) => {
              const n = fields.filter((f) => f.group === g && changed.has(f.key)).length;
              return <Tab key={g} value={g} label={n ? `${g} (${n} changed)` : g} sx={{ textTransform: 'none', fontWeight: 700 }} />;
            })}
          </Tabs>
        ) : null}
        <Stack spacing={1.5}>
          {fields.filter((f) => f.group === current).map((f) => {
            const value = show(f, snapshot[f.key]);
            const isChanged = changed.has(f.key);
            return (
              <Box key={f.key} sx={{ p: isChanged ? 1.25 : 0, borderRadius: 1.5, bgcolor: isChanged ? '#fffbeb' : 'transparent', border: isChanged ? '1px solid #fde68a' : 'none' }}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Typography variant="caption" sx={{ fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{f.label}</Typography>
                  {isChanged ? <Chip size="small" label="Changed" sx={{ height: 18, fontSize: '0.65rem', bgcolor: '#fde68a', color: '#92400e', fontWeight: 700 }} /> : null}
                </Stack>
                <Typography variant="body2" sx={{ color: value ? INK : 'text.disabled', whiteSpace: 'pre-wrap', mt: 0.25 }}>{value || 'Not provided'}</Typography>
              </Box>
            );
          })}
        </Stack>
      </Paper>

      <Paper sx={cardSx}>
        <Typography sx={{ fontWeight: 800, color: INK, mb: 1.5 }}>Documents ({docs.length})</Typography>
        {docs.length ? (
          <Stack spacing={0.75}>
            {docs.map((d, i) => (
              <Stack key={`${d.displayName}-${i}`} direction="row" spacing={1} alignItems="center" sx={{ p: 1, borderRadius: 1.5, border: '1px solid', borderColor: 'divider' }}>
                <FileIcon sx={{ color: PURPLE, fontSize: 20 }} />
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap title={d.displayName}>{d.displayName}</Typography>
                  <Typography variant="caption" color="text.secondary" noWrap component="div">{[d.type, d.uploadedAt ? fmtDate(d.uploadedAt) : null].filter(Boolean).join(' · ')}</Typography>
                </Box>
                <Tooltip title="Preview"><span><Button size="small" disabled={!d.href} onClick={() => onPreview?.({ ...d, url: d.href, name: d.displayName })} sx={{ minWidth: 0, color: PURPLE }}><PreviewIcon fontSize="small" /></Button></span></Tooltip>
              </Stack>
            ))}
          </Stack>
        ) : <Typography variant="body2" color="text.secondary">No documents attached to this version.</Typography>}
      </Paper>
      {/* The institution's own forms (#254), at the version they were answered on */}
      {(app?.formResponses || []).length ? (
        <FormResponsesList
          responses={app.formResponses}
          facts={{ department: app.department ? [app.department] : [], researchArea: app.researchType ? [app.researchType] : [] }}
          fileHref={(f) => (f?.fileId ? `/api/files/${f.fileId}` : f?.url || null)}
          onPreview={onPreview ? (f) => onPreview({ ...f, name: f.name }) : undefined}
        />
      ) : null}
    </Stack>
  );
}
