import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { canModifyEthicsApplication } from '@/lib/ethics-access';
import { sessionUser } from '@/lib/review-access-server';
import { createVersion, ensureVersions, getWorkflowForApplication } from '@/lib/ethics-versions-server';
import { diffSnapshots, openVersion, returnedVersion, snapshotFromApplication, versionLabel } from '@/lib/ethics-versions';

/**
 * POST - Submit an ethics application for review.
 * A draft becomes v1.0; an application the committee returned is resubmitted as the
 * next minor version (v1.1, v1.2) so the version that was reviewed stays as it was.
 * Body (optional): { response } — the researcher's answer to the committee.
 */
export async function POST(request, { params }) {
  try {
    const auth = await sessionUser(request);
    if (auth.error) return auth.error;
    const { id } = await params;
    const body = await request.json().catch(() => ({}));

    const application = await prisma.ethicsApplication.findUnique({
      where: { id }
    });

    // Only the applicant submits; other people's applications are not revealed (#6).
    if (!application || !(await canModifyEthicsApplication(prisma, auth.user, application))) {
      return NextResponse.json(
        { success: false, error: 'Ethics application not found' },
        { status: 404 }
      );
    }

    if (application.status !== 'DRAFT' && application.status !== 'REVISION_REQUESTED') {
      return NextResponse.json(
        { success: false, error: 'Application can only be submitted from DRAFT or REVISION_REQUESTED status' },
        { status: 400 }
      );
    }

    const workflow = await getWorkflowForApplication(prisma, application);
    const versions = await ensureVersions(prisma, application, workflow);
    const open = openVersion(versions);
    if (open) {
      return NextResponse.json({ success: false, error: `${versionLabel(open)} is already waiting for review.` }, { status: 409 });
    }

    // Generate reference number if not exists
    let referenceNumber = application.referenceNumber;
    if (!referenceNumber) {
      const year = new Date().getFullYear();
      const count = await prisma.ethicsApplication.count({
        where: {
          submittedDate: {
            gte: new Date(`${year}-01-01`)
          }
        }
      });
      referenceNumber = `ETH-${year}-${String(count + 1).padStart(4, '0')}`;
    }

    const returned = returnedVersion(versions);
    const snapshot = snapshotFromApplication(application);
    const response = typeof body?.response === 'string' ? body.response.trim().slice(0, 10000) : '';
    const version = await createVersion(prisma, {
      app: application,
      versions,
      kind: returned ? 'REVISION' : 'INITIAL',
      snapshot,
      base: returned,
      changes: returned ? diffSnapshots(returned.snapshot || {}, snapshot) : null,
      justification: response || null,
      documents: Array.isArray(application.documents) ? application.documents : [],
      user: auth.user,
      workflow,
    });

    const updatedApplication = await prisma.ethicsApplication.update({
      where: { id },
      data: {
        status: 'SUBMITTED',
        submittedDate: new Date(),
        referenceNumber
      }
    });

    return NextResponse.json({
      success: true,
      application: updatedApplication,
      version,
      message: `Submitted as ${versionLabel(version)}`
    });
  } catch (error) {
    console.error('Error submitting ethics application:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to submit ethics application' },
      { status: 500 }
    );
  }
}
