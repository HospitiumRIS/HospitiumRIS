import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/auth-server';
import { canAccessEthicsApplication, canModifyEthicsApplication } from '@/lib/ethics-access';
import {
  ethicsFileUrl,
  saveEthicsFile,
  validateEthicsCertificate,
  validateEthicsDocument,
} from '@/lib/ethics-files';
import {
  createVersion,
  decideVersion,
  ensureVersions,
  getWorkflowForApplication,
  isExternalApplication,
} from '@/lib/ethics-versions-server';
import {
  AMENDABLE_FIELDS,
  canStartChange,
  diffSnapshots,
  inForceVersion,
  isContentVersion,
  protocolSummary,
  returnedVersion,
  versionLabel,
} from '@/lib/ethics-versions';

const KINDS = ['AMENDMENT_MINOR', 'AMENDMENT_MAJOR', 'RENEWAL', 'EXTERNAL_RENEWAL', 'EXTERNAL_AMENDMENT'];
const bad = (error, status = 400) => NextResponse.json({ success: false, error }, { status });
const str = (v, max = 20000) => (v === undefined || v === null ? '' : String(v).trim().slice(0, max));
const date = (v) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Keep only fields an amendment may change, typed like the application columns. */
function cleanChanges(input = {}) {
  const out = {};
  for (const f of AMENDABLE_FIELDS) {
    if (!(f.key in input)) continue;
    const v = input[f.key];
    if (f.type === 'bool') out[f.key] = Boolean(v);
    else if (f.type === 'int') out[f.key] = v === '' || v === null || v === undefined ? null : (Number.isFinite(parseInt(v, 10)) ? parseInt(v, 10) : null);
    else out[f.key] = v === null || v === undefined ? null : String(v).slice(0, 50000);
  }
  if ('title' in out && !str(out.title)) delete out.title;
  return out;
}

async function saveFiles(app, files, { user, type, certificate = false }) {
  const docs = [];
  for (const file of files) {
    if (!file || typeof file === 'string' || !file.size) continue;
    const check = certificate ? validateEthicsCertificate(file) : validateEthicsDocument(file);
    if (!check.ok) throw Object.assign(new Error(check.error), { status: 400 });
    const { storedName, size, fileId } = await saveEthicsFile(app.id, file, { user, module: certificate ? 'ETHICS_CERTIFICATE' : 'ETHICS_DOCUMENT' });
    docs.push({
      type,
      name: file.name || 'document',
      originalName: file.name || 'document',
      fileName: storedName,
      fileId: fileId || null,
      size,
      mimeType: file.type || 'application/octet-stream',
      url: ethicsFileUrl(app.id, storedName, fileId),
      uploadedAt: new Date().toISOString(),
      ...(certificate ? { source: 'EXTERNAL_CERTIFICATE' } : {}),
    });
  }
  return docs;
}

/** GET - the protocol's versions, oldest first, with the summary and policies. */
export async function GET(request, { params }) {
  const user = await getAuthenticatedUser(request);
  if (!user) return bad('Unauthorized', 401);
  const { id } = await params;
  const app = await prisma.ethicsApplication.findUnique({ where: { id } });
  if (!app || !(await canAccessEthicsApplication(prisma, user, app))) return bad('Not found', 404);
  const workflow = await getWorkflowForApplication(prisma, app);
  const versions = await ensureVersions(prisma, app, workflow);
  return NextResponse.json({ success: true, versions, workflow, summary: protocolSummary(app, versions, { policies: workflow.policies }) });
}

/**
 * POST - start a new version of an approved protocol, or resubmit a returned one.
 * multipart/form-data: payload (JSON) + files `documents` (supporting documents) or
 * `letter` (external letter).
 *   payload.kind: AMENDMENT_MINOR | AMENDMENT_MAJOR | RENEWAL | EXTERNAL_RENEWAL | EXTERNAL_AMENDMENT
 *   payload.resubmit: true to answer a returned version (kind is then taken from it)
 *   payload.changes: { field: value } (amendments and amendment resubmissions)
 *   payload.justification: reason for the change, or response to the committee
 *   payload.progressReport: { enrolled, deviations, seriousAdverseEvents, summary } (renewals)
 *   payload.requestedValidTo: ISO date (renewals); payload.validTo, letterReference, approvedScope (letters)
 */
export async function POST(request, { params }) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return bad('Unauthorized', 401);
    const { id } = await params;
    const app = await prisma.ethicsApplication.findUnique({ where: { id } });
    if (!app || !(await canModifyEthicsApplication(prisma, user, app))) return bad('Ethics application not found', 404);

    const form = await request.formData();
    let payload;
    try {
      payload = JSON.parse(String(form.get('payload') || '{}'));
    } catch {
      return bad('Invalid request');
    }

    const external = isExternalApplication(app);
    const workflow = await getWorkflowForApplication(prisma, app);
    const versions = await ensureVersions(prisma, app, workflow);
    const force = inForceVersion(versions);
    const returned = returnedVersion(versions);
    const justification = str(payload.justification);

    let kind = payload.kind;
    let base = force;
    let numberKind = null;

    if (payload.resubmit) {
      if (!returned) return bad('No version of this protocol is waiting for your revisions.', 409);
      if (!external && !force) return bad('Edit the application and submit it again to respond to the committee.', 409);
      base = returned;
      if (external) {
        kind = returned.kind;
        if (returned.kind === 'EXTERNAL') numberKind = 'REVISION';
      } else {
        kind = isContentVersion(returned) ? 'REVISION' : 'RENEWAL';
      }
      if (!justification) return bad('Write a short response to the committee.');
    } else {
      if (!KINDS.includes(kind)) return bad('Choose what kind of change this is.');
      const allowed = canStartChange({ external, versions, policies: workflow.policies, kind });
      if (!allowed.ok) return bad(allowed.reason, 409);
    }

    const baseSnapshot = { ...(base?.snapshot || {}) };
    let snapshot = baseSnapshot;
    let changes = null;
    let progressReport = null;
    let requestedValidTo = null;
    let validTo = null;
    let documents = [];

    if (kind === 'AMENDMENT_MINOR' || kind === 'AMENDMENT_MAJOR' || kind === 'REVISION') {
      snapshot = { ...baseSnapshot, ...cleanChanges(payload.changes || {}) };
      changes = diffSnapshots(force && kind !== 'REVISION' ? force.snapshot || {} : baseSnapshot, snapshot);
      if (kind !== 'REVISION') {
        if (!changes.length) return bad('Change at least one field. To extend validity without changes, renew the clearance instead.');
        if (!justification) return bad('Explain why the change is needed.');
      }
      documents = [...(base?.documents || []), ...(await saveFiles(app, form.getAll('documents'), { user, type: 'Amendment document' }))];
    } else if (kind === 'RENEWAL') {
      const r = payload.progressReport || {};
      progressReport = {
        enrolled: str(r.enrolled, 200),
        deviations: str(r.deviations, 2000),
        seriousAdverseEvents: str(r.seriousAdverseEvents, 2000),
        summary: str(r.summary, 20000),
      };
      if (!progressReport.enrolled || !progressReport.summary) return bad('Give the number enrolled so far and a short progress summary.');
      requestedValidTo = date(payload.requestedValidTo);
      if (!requestedValidTo || requestedValidTo <= new Date()) return bad('Choose a new expiry date in the future.');
      if (app.expiryDate && requestedValidTo <= new Date(app.expiryDate)) return bad('The new expiry date must be after the current one.');
      snapshot = { ...(force?.snapshot || baseSnapshot) };
      documents = await saveFiles(app, form.getAll('documents'), { user, type: 'Progress report' });
    } else {
      // External letters (renewal, amendment approval, or a corrected certificate).
      const letters = await saveFiles(app, form.getAll('letter'), { user, type: kind === 'EXTERNAL' ? 'Ethics Clearance Certificate' : kind === 'EXTERNAL_RENEWAL' ? 'Renewal letter' : 'Amendment approval letter', certificate: true });
      if (!letters.length) return bad('Attach the letter from the issuing committee (PDF or image).');
      validTo = date(payload.validTo);
      if (kind === 'EXTERNAL_RENEWAL' && !validTo) return bad('Enter the new expiry date from the letter.');
      if (kind === 'EXTERNAL_RENEWAL' && app.expiryDate && validTo <= new Date(app.expiryDate)) return bad('The renewal letter should extend the current expiry date.');
      const letterReference = str(payload.letterReference, 200);
      const approvedScope = str(payload.approvedScope, 500);
      if (kind === 'EXTERNAL_AMENDMENT' && !approvedScope) return bad('Describe what the amendment approved.');
      snapshot = {
        ...baseSnapshot,
        ...(letterReference ? { letterReference } : {}),
        ...(approvedScope ? { approvedScope } : {}),
        ...(validTo ? { expiryDate: validTo.toISOString() } : {}),
      };
      changes = diffSnapshots(baseSnapshot, snapshot);
      requestedValidTo = validTo;
      if (!validTo && force?.validTo) validTo = force.validTo;
      documents = kind === 'EXTERNAL' ? letters : [...letters];
    }

    let version = await createVersion(prisma, {
      app,
      versions,
      kind,
      numberKind,
      snapshot,
      base,
      changes,
      justification: justification || null,
      progressReport,
      documents,
      requestedValidTo,
      validTo: kind === 'RENEWAL' ? null : validTo,
      user,
      workflow,
    });

    let application = app;
    if (external && !workflow.policies.verifyExternal) {
      let all = [...versions, version];
      for (let i = 0; i < 10 && version.status === 'AWAITING_VERIFICATION'; i += 1) {
        const result = await decideVersion(prisma, { app: application, version, versions: all, action: 'APPROVE', user, comment: 'Recorded without verification (institution setting)', workflow });
        version = result.version;
        application = result.application;
        all = all.map((v) => (v.id === version.id ? version : v));
      }
    } else if (!force && external) {
      application = await prisma.ethicsApplication.update({ where: { id: app.id }, data: { status: 'SUBMITTED' } });
    }

    const all = await ensureVersions(prisma, application, workflow);
    return NextResponse.json({
      success: true,
      version,
      versions: all,
      summary: protocolSummary(application, all, { policies: workflow.policies }),
      message: `Submitted ${versionLabel(version)}${force && workflow.policies.keepInForce ? `. ${versionLabel(force)} stays in force until it is decided.` : '.'}`,
    }, { status: 201 });
  } catch (error) {
    if (error?.status === 400) return bad(error.message);
    console.error('Error creating ethics protocol version:', error);
    return bad('Failed to submit this version', 500);
  }
}
