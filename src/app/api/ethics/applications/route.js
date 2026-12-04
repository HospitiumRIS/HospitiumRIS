import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { sessionUser } from '@/lib/review-access-server';
import { ethicsListScope } from '@/lib/review-access';
import { getInstitutionMembers } from '@/lib/proposals/visibility';
import { userInstitutionId } from '@/lib/proposals/scope';
import { getWorkflowForInstitution } from '@/lib/ethics-versions-server';
import { protocolSummary } from '@/lib/ethics-versions';
import { resolveTenantId } from '@/lib/tenant';
import { resolvePrincipalInvestigator, involvesVulnerableGroups } from '@/lib/ethics-form';

const VERSION_LIST_SELECT = {
  id: true, kind: true, status: true, versionMajor: true, versionMinor: true, renewalSeq: true,
  stages: true, currentStage: true, submittedAt: true, decidedAt: true, validTo: true, createdAt: true,
};

/**
 * GET - List ethics applications (#6). Researchers get their own; research admins get
 * their institution's (or their own with `?mine=1` / `?userId=<own id>`); global admins
 * get all. A `userId` for someone else is never honoured.
 */
export async function GET(request) {
  try {
    const auth = await sessionUser(request);
    if (auth.error) return auth.error;
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const scope = ethicsListScope(auth.user, { userId: searchParams.get('userId'), mine: searchParams.get('mine') === '1' });

    const where = {};

    if (status) {
      where.status = status;
    }

    if (scope.mode === 'own') {
      where.userId = auth.user.id;
    } else if (scope.mode === 'institution') {
      const { memberIds } = await getInstitutionMembers(userInstitutionId(auth.user));
      where.userId = { in: memberIds.length ? memberIds : ['__none__'] };
    } else if (scope.mode !== 'all') {
      return NextResponse.json({ success: true, applications: [] });
    }

    const applications = await prisma.ethicsApplication.findMany({
      where,
      include: {
        linkedProposals: {
          include: {
            proposal: {
              select: {
                id: true,
                title: true,
                status: true,
              }
            }
          }
        },
        reviews: {
          orderBy: {
            createdAt: 'desc'
          },
          take: 1
        },
        amendments: {
          orderBy: {
            amendmentNumber: 'desc'
          }
        },
        versions: { select: VERSION_LIST_SELECT, orderBy: { createdAt: 'asc' } }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });
    const { policies } = await getWorkflowForInstitution(prisma, resolveTenantId(auth.user));

    const withSource = applications.map((app) => {
      const fromDocuments = (app.documents || []).some(
        (doc) => doc?.type === 'Ethics Clearance Certificate' || doc?.source === 'EXTERNAL_CERTIFICATE'
      );
      const withSource = {
        ...app,
        source: fromDocuments ? 'EXTERNAL_CERTIFICATE' : (app.source || 'APPLICATION'),
      };
      // Version in force, open version, expiry and the researcher's next step.
      return { ...withSource, summary: protocolSummary(withSource, app.versions || [], { policies }) };
    });

    return NextResponse.json({
      success: true,
      applications: withSource
    });
  } catch (error) {
    console.error('Error fetching ethics applications:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch ethics applications' },
      { status: 500 }
    );
  }
}

// POST - Create new ethics application for the signed-in user (#6: never for a userId from the body)
export async function POST(request) {
  try {
    const auth = await sessionUser(request);
    if (auth.error) return auth.error;
    const data = await request.json().catch(() => ({}));

    // Map form data to database schema
    const application = await prisma.ethicsApplication.create({
      data: {
        userId: auth.user.id,
        title: data.title || '',
        principalInvestigator: resolvePrincipalInvestigator(data, auth.user),
        principalInvestigatorId: data.principalInvestigatorId,
        department: data.piDepartment || 'Not specified',
        researchType: data.researchType || 'Not specified',
        
        // Map comprehensive form fields to schema
        researchSummary: data.laySummary || 'Not provided',
        researchObjectives: data.researchAims || 'Not provided',
        methodology: data.researchProcedures || 'Not provided',
        studyDuration: data.studyDuration?.toString() || null,
        
        // Participant details
        participantPopulation: data.studyPopulation || 'Not specified',
        participantCount: data.sampleSize ? parseInt(data.sampleSize) : null,
        ageRange: null,
        inclusionCriteria: data.inclusionCriteria || null,
        exclusionCriteria: data.exclusionCriteria || null,
        recruitmentMethod: data.recruitmentStrategy || null,
        vulnerablePopulations: involvesVulnerableGroups(data.vulnerablePopulations),
        vulnerablePopulationDesc: data.vulnerableGroupJustification || null,
        
        // Risk assessment
        riskLevel: 'MINIMAL', // Default, can be calculated based on risks
        potentialRisks: [data.physicalRisks, data.psychologicalRisks, data.socialRisks].filter(Boolean).join('\n\n') || 'Not specified',
        riskMitigation: data.riskMitigationStrategies || 'Not specified',
        potentialBenefits: [data.directBenefits, data.indirectBenefits].filter(Boolean).join('\n\n') || 'Not specified',
        riskBenefitRatio: data.riskBenefitAnalysis || null,
        
        // Consent process
        consentProcess: data.informedConsentProcess || 'Not specified',
        consentFormAttached: data.consentForm?.length > 0 || false,
        informationSheetAttached: data.participantInfoSheet?.length > 0 || false,
        consentWaiverRequested: false,
        consentWaiverJustification: null,
        
        // Data protection
        dataCollectionMethods: data.dataCollectionMethods || 'Not specified',
        dataStorageMethods: data.dataStorageLocation || 'Not specified',
        dataSecurityMeasures: data.dataStorageSecurity || 'Not specified',
        dataRetentionPeriod: data.dataRetentionPeriod || null,
        dataAnonymization: !!data.anonymizationMethod,
        dataSharingPlans: null,
        
        // New applications always start as drafts; /submit creates v1.0 and moves them on.
        status: 'DRAFT',
        committeeName: data.committeeName,
        documents: [
          ...(data.participantInfoSheet || []).map(file => ({ ...file, type: 'Participant Information Sheet' })),
          ...(data.consentForm || []).map(file => ({ ...file, type: 'Consent Form' })),
          ...(data.researchProtocol || []).map(file => ({ ...file, type: 'Research Protocol' })),
          ...(data.recruitmentMaterials || []).map(file => ({ ...file, type: 'Recruitment Materials' })),
          ...(data.dataCollectionTools || []).map(file => ({ ...file, type: 'Data Collection Tools' })),
          ...(data.lettersOfSupport || []).map(file => ({ ...file, type: 'Letters of Support' })),
          ...(data.investigatorCVs || []).map(file => ({ ...file, type: 'Investigator CVs' })),
        ]
      }
    });

    return NextResponse.json({
      success: true,
      application
    }, { status: 201 });
  } catch (error) {
    console.error('Error creating ethics application:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to create ethics application' },
      { status: 500 }
    );
  }
}
