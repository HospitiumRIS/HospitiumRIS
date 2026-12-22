import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { logApiActivity, logDatabaseActivity, getRequestMetadata } from '../../../utils/activityLogger.js';
import { getAuthenticatedUser, requireAuth } from '../../../lib/auth-server.js';
import { proposalListWhere, withVisibility } from '../../../lib/proposals/visibility.js';
import { userInstitutionId } from '../../../lib/proposals/scope.js';
import { saveProposalDocument } from '../../../lib/proposal-files.js';
import { collectBudgetDocuments, persistProposalBudgetFields } from '../../../lib/proposal-budget.js';
import { ensureProposalInReviewPipeline, isProposalInReview } from '../../../lib/proposal-review-pipeline.js';
import { summarizeReview } from '../../../lib/proposal-next-step.js';
import { ETHICS_LINK_INCLUDE, ethicsSummary } from '../../../lib/ethics-gate.js';
import { submissionError } from '../../../lib/proposal-requirements.js';
import { canAccessEthicsApplication } from '../../../lib/ethics-access.js';
import { answersErrorBody, checkUploadRoute, isSubmitting, prepareProposalAnswers } from '../../../lib/proposal-questions-server.js';
import { checkProposalForms, formsErrorBody, writeProposalForms } from '../../../lib/forms/proposal-server.js';


const CREATE_STATUSES = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW'];

export async function GET(request) {
    try {
        // Tenant isolation: every caller sees only the proposals they are allowed to.
        const currentUser = await getAuthenticatedUser(request);
        const visibilityWhere = await proposalListWhere(currentUser);
        if (!visibilityWhere) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const requestMetadata = getRequestMetadata(request, currentUser);
        await logApiActivity('GET', '/api/proposals', 200, requestMetadata);
        
        const { searchParams } = new URL(request.url);
        const search = searchParams.get('search') || '';
        const status = searchParams.get('status') || '';
        const limit = Math.min(500, Math.max(1, parseInt(searchParams.get('limit'), 10) || 50));
        const offset = Math.max(0, parseInt(searchParams.get('offset'), 10) || 0);
        // ?include=review adds a per-proposal review summary in the same query
        const includeReview = (searchParams.get('include') || '').split(',').includes('review');

        // Route filters, combined with the caller's visibility scope
        const filters = {};
        if (search) {
            filters.OR = [
                { title: { contains: search, mode: 'insensitive' } },
                { principalInvestigator: { contains: search, mode: 'insensitive' } },
                { researchAreas: { hasSome: [search] } }
            ];
        }
        if (status && status !== 'All Statuses') {
            filters.status = status;
        }
        const where = withVisibility(visibilityWhere, filters);

        const proposals = await prisma.proposal.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            take: limit,
            skip: offset,
            ...(includeReview && {
                include: {
                    reviewTracking: {
                        select: {
                            currentStageId: true,
                            currentStageOrder: true,
                            overallStatus: true,
                            startedAt: true,
                            createdAt: true,
                            pipeline: { select: { stages: { select: { id: true, name: true, order: true, daysToComplete: true }, orderBy: { order: 'asc' } } } },
                            stageProgress: {
                                select: { stageId: true, status: true, startedAt: true, createdAt: true, assignedReviewers: true, completedReviewers: true }
                            }
                        }
                    },
                    // Ethics gate (#232)
                    ethicsLinks: ETHICS_LINK_INCLUDE,
                    // What's next (#231): the latest version's decision.
                    versions: {
                        orderBy: { versionNumber: 'desc' },
                        take: 1,
                        select: { versionNumber: true, status: true, decision: true, decidedAt: true },
                    },
                }
            })
        });

        // Transform data for frontend
        const transformedProposals = proposals.map(proposal => ({
            ...proposal,
            author: proposal.principalInvestigator,
            fields: proposal.researchAreas || [],
            startDate: proposal.startDate ? proposal.startDate.toISOString().split('T')[0] : null,
            endDate: proposal.endDate ? proposal.endDate.toISOString().split('T')[0] : null,
            grantStartDate: proposal.grantStartDate ? proposal.grantStartDate.toISOString().split('T')[0] : null,
            grantEndDate: proposal.grantEndDate ? proposal.grantEndDate.toISOString().split('T')[0] : null,
            approvalDate: proposal.approvalDate ? proposal.approvalDate.toISOString().split('T')[0] : null,
            completion: proposal.status === 'DRAFT' ? 25 : proposal.status === 'UNDER_REVIEW' ? 75 : 100,
            daysOverdue: proposal.endDate && new Date() > proposal.endDate ? 
                Math.floor((new Date() - proposal.endDate) / (1000 * 60 * 60 * 24)) : 0,
            description: proposal.abstract || proposal.researchObjectives || 'No description available',
            ...(includeReview && {
                reviewTracking: undefined,
                versions: undefined,
                review: summarizeReview(proposal.reviewTracking),
                latestVersion: proposal.versions?.[0] || null,
                ethicsLinks: undefined,
                ethics: ethicsSummary(proposal),
            })
        }));

        return NextResponse.json({
            success: true,
            proposals: transformedProposals,
            total: transformedProposals.length
        });

    } catch (error) {
        console.error('Error fetching proposals:', error);
        return NextResponse.json(
            { error: 'Failed to fetch proposals' },
            { status: 500 }
        );
    }
}

export async function POST(request) {
    const requestMetadata = getRequestMetadata(request);
    
    try {
        await logApiActivity('POST', '/api/proposals', 200, requestMetadata);

        const auth = await requireAuth(request);
        if (auth.error) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }
        const user = auth.user;

        const formData = await request.formData();
        const proposalDataString = formData.get('proposalData');
        
        if (!proposalDataString) {
            return NextResponse.json(
                { error: 'Proposal data is required' },
                { status: 400 }
            );
        }

        const proposalData = JSON.parse(proposalDataString);

        if (user.accountType === 'RESEARCHER') {
            if (user.orcidId && proposalData.principalInvestigatorOrcid && proposalData.principalInvestigatorOrcid !== user.orcidId) {
                return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
            }
            if (!proposalData.principalInvestigatorOrcid && user.orcidId) {
                proposalData.principalInvestigatorOrcid = user.orcidId;
            }
        }

        const createStatus = CREATE_STATUSES.includes(proposalData.status) ? proposalData.status : 'DRAFT';
        // Institution forms (#254): checked before anything is saved (this also carries
        // #228 questions over to a form, so the check below finds none left to ask).
        const formsCheck = await checkProposalForms(prisma, {
            institutionId: userInstitutionId(user), submitting: isSubmitting(createStatus), body: proposalData, formData, userId: user.id,
        });
        if (formsCheck.errors) {
            return NextResponse.json(formsErrorBody(formsCheck.errors), { status: 400 });
        }
        // Institution questions (#228): a proposal sent straight for review must answer the required ones.
        const precheck = await prepareProposalAnswers(prisma, {
            institutionId: userInstitutionId(user), status: createStatus, body: proposalData, formData,
        });
        if (precheck.errors) {
            return NextResponse.json(answersErrorBody(precheck.errors), { status: 400 });
        }
        // Upload route (#229): allowed at the institution, a PDF or Word document, the short form filled.
        const upload = await checkUploadRoute(prisma, {
            institutionId: userInstitutionId(user), body: proposalData, formData, status: createStatus,
        });
        if (upload.error) {
            return NextResponse.json({ success: false, error: upload.error }, { status: 400 });
        }

        // Required fields (#246): a new full-form proposal sent straight for review.
        if (createStatus !== 'DRAFT' && proposalData.submissionRoute !== 'UPLOAD') {
            const incomplete = submissionError(proposalData);
            if (incomplete) return NextResponse.json({ success: false, ...incomplete }, { status: 400 });
        }
        // Linked ethics application (#257): one this user may see.
        if (proposalData.linkedEthicsApplicationId) {
            const app = await prisma.ethicsApplication.findUnique({
                where: { id: proposalData.linkedEthicsApplicationId },
                select: { id: true, userId: true },
            });
            if (!app || !(await canAccessEthicsApplication(prisma, user, app))) {
                return NextResponse.json({ success: false, error: 'That ethics application cannot be linked to this proposal.' }, { status: 400 });
            }
        }

        let proposal = await prisma.proposal.create({
            data: {
                // Core Information
                title: proposalData.title,
                principalInvestigator: proposalData.principalInvestigator,
                principalInvestigatorOrcid: proposalData.principalInvestigatorOrcid,
                coInvestigators: proposalData.coInvestigators || [],
                departments: proposalData.departments || [],
                startDate: proposalData.startDate ? new Date(proposalData.startDate) : null,
                endDate: proposalData.endDate ? new Date(proposalData.endDate) : null,

                // Research Details
                researchAreas: proposalData.researchAreas || [],
                researchObjectives: proposalData.researchObjectives,
                methodology: proposalData.methodology,
                abstract: proposalData.abstract,

                // Project Management
                milestones: proposalData.milestones || [],
                deliverables: proposalData.deliverables || [],

                // Funding and Grants
                fundingSource: proposalData.fundingSource,
                grantNumber: proposalData.grantNumber,
                fundingInstitution: proposalData.fundingInstitution,
                grantStartDate: proposalData.grantStartDate ? new Date(proposalData.grantStartDate) : null,
                grantEndDate: proposalData.grantEndDate ? new Date(proposalData.grantEndDate) : null,
                totalBudgetAmount: proposalData.totalBudgetAmount ? parseFloat(proposalData.totalBudgetAmount) : null,

                // Ethical Considerations
                ethicalConsiderationsOverview: proposalData.ethicalConsiderationsOverview,
                consentProcedures: proposalData.consentProcedures,
                dataSecurityMeasures: proposalData.dataSecurityMeasures,
                ethicsApprovalStatus: proposalData.ethicsApprovalStatus,
                ethicsExemptionReason: proposalData.ethicsApprovalStatus === 'Not Required' ? String(proposalData.ethicsExemptionReason || '').trim() || null : null,
                ethicsApprovalReference: proposalData.ethicsApprovalReference,
                ethicsCommittee: proposalData.ethicsCommittee,
                approvalDate: proposalData.approvalDate ? new Date(proposalData.approvalDate) : null,

                // Related Publications & Files
                publicationRelevance: proposalData.publicationRelevance,

                ethicsDocuments: [],
                dataManagementPlan: [],
                otherRelatedFiles: [],

                // Researchers can only save a draft or submit; decisions belong to the review process
                status: createStatus,
                submissionRoute: upload.route,

                // Owner and tenant, fixed at creation (tenant isolation)
                createdById: user.id,
                institutionId: userInstitutionId(user),
            }
        });

        const entityTenantId = user.secondaryInstitutionId || null;
        const uploadedFiles = {
            ethicsDocuments: [],
            dataManagementPlan: [],
            otherRelatedFiles: [],
            budgetDocuments: []
        };

        const fileGroups = [
            { key: 'ethicsDocuments', formField: 'ethicsDocuments', prefix: 'ethics' },
            { key: 'dataManagementPlan', formField: 'dataManagementPlan', prefix: 'dmp' },
            { key: 'otherRelatedFiles', formField: 'otherRelatedFiles', prefix: 'other' },
            { key: 'budgetDocuments', formField: 'budgetDocuments', prefix: 'budget' },
        ];

        let formResponses = [];
        try {
            for (const { key, formField, prefix } of fileGroups) {
                for (const file of formData.getAll(formField)) {
                    if (!file || !file.size) continue;
                    uploadedFiles[key].push(await saveProposalDocument(prefix, file, {
                        user,
                        proposalId: proposal.id,
                        entityTenantId,
                    }));
                }
            }

            const answers = await prepareProposalAnswers(prisma, {
                institutionId: userInstitutionId(user), status: createStatus, body: proposalData, formData,
                user, proposalId: proposal.id, entityTenantId,
            });
            const proposalDocument = upload.file
                ? await saveProposalDocument('other', upload.file, { user, proposalId: proposal.id, entityTenantId })
                : null;
            formResponses = await writeProposalForms(prisma, formsCheck.plan, {
                proposalId: proposal.id, institutionId: userInstitutionId(user), facts: formsCheck.facts, user, entityTenantId,
                submitting: isSubmitting(createStatus), saveFile: saveProposalDocument,
            });
            const prismaFileData = {
                ...answers.data,
                ...(proposalDocument ? { proposalDocument } : {}),
                ...(uploadedFiles.ethicsDocuments.length ? { ethicsDocuments: uploadedFiles.ethicsDocuments } : {}),
                ...(uploadedFiles.dataManagementPlan.length ? { dataManagementPlan: uploadedFiles.dataManagementPlan } : {}),
                ...(uploadedFiles.otherRelatedFiles.length ? { otherRelatedFiles: uploadedFiles.otherRelatedFiles } : {}),
            };
            if (Object.keys(prismaFileData).length) {
                proposal = await prisma.proposal.update({
                    where: { id: proposal.id },
                    data: prismaFileData,
                });
            }
        } catch (err) {
            await prisma.formResponse.deleteMany({ where: { subjectType: 'PROPOSAL', subjectId: proposal.id } }).catch(() => {});
            await prisma.proposal.delete({ where: { id: proposal.id } }).catch(() => {});
            return NextResponse.json({ error: err.message || 'Invalid file' }, { status: 400 });
        }

        try {
            await persistProposalBudgetFields(prisma, proposal.id, {
                budgetCurrency: proposalData.budgetCurrency || null,
                budgetDocuments: collectBudgetDocuments(proposalData, uploadedFiles.budgetDocuments),
            });
        } catch (err) {
            console.error('Failed to persist proposal budget fields:', err);
        }

        if (proposalData.linkedEthicsApplicationId) {
            try {
                await prisma.proposalEthicsLink.upsert({
                    where: {
                        proposalId_ethicsApplicationId: {
                            proposalId: proposal.id,
                            ethicsApplicationId: proposalData.linkedEthicsApplicationId,
                        },
                    },
                    create: {
                        proposalId: proposal.id,
                        ethicsApplicationId: proposalData.linkedEthicsApplicationId,
                        linkedBy: user.id,
                    },
                    update: {},
                });
            } catch (err) {
                console.error('Failed to link ethics application to proposal:', err);
            }
        }

        if (isProposalInReview(proposal.status)) {
            try {
                await ensureProposalInReviewPipeline(prisma, proposal.id, { status: proposal.status });
            } catch (err) {
                console.error('Failed to assign review pipeline:', err);
            }
        }

        // Create relations to publications
        if (proposalData.selectedPublications && proposalData.selectedPublications.length > 0) {
            await prisma.proposalPublication.createMany({
                data: proposalData.selectedPublications.map(pubId => ({
                    proposalId: proposal.id,
                    publicationId: pubId
                }))
            });
        }

        // Create relations to collaborative proposals (manuscripts)
        if (proposalData.linkedCollaborativeProposals && proposalData.linkedCollaborativeProposals.length > 0) {
            await prisma.proposalManuscript.createMany({
                data: proposalData.linkedCollaborativeProposals.map(manuscriptId => ({
                    proposalId: proposal.id,
                    manuscriptId: manuscriptId
                }))
            });
        }

        return NextResponse.json({
            success: true,
            proposal: {
                id: proposal.id,
                title: proposal.title,
                status: proposal.status,
                createdAt: proposal.createdAt,
                customAnswers: proposal.customAnswers || null,
                // Saved form answers (#254): files chosen in the browser now have their stored names
                formAnswers: Object.fromEntries(formResponses.map((r) => [r.formId, r.answers])),
            },
            message: 'Proposal submitted successfully'
        });

    } catch (error) {
        console.error('Error creating proposal:', error);
        
        return NextResponse.json(
            { error: 'Failed to create proposal. Please try again.' },
            { status: 500 }
        );
    }
}

