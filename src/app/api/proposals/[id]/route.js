import { NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';
import { logApiActivity, logDatabaseActivity, getRequestMetadata } from '../../../../utils/activityLogger.js';
import { requireAuth } from '../../../../lib/auth-server.js';
import { canAccessProposal, findAccessibleProposal } from '../../../../lib/proposals/visibility.js';
import { authorizeProposalDelete, authorizeProposalPatch, isGlobalAdmin, isProposalAdmin } from '../../../../lib/proposals/scope.js';
import {
    saveProposalDocument,
    proposalDocumentDisplayUrl,
    resolveProposalTenantId,
} from '../../../../lib/proposal-files.js';
import { collectBudgetDocuments, persistProposalBudgetFields, readProposalBudgetFields } from '../../../../lib/proposal-budget.js';
import { ensureProposalInReviewPipeline, isProposalInReview } from '../../../../lib/proposal-review-pipeline.js';
import { answersErrorBody, checkUploadRoute, isSubmitting, loadProposalFormConfig, prepareProposalAnswers } from '../../../../lib/proposal-questions-server.js';
import { checkProposalForms, formsErrorBody, proposalFormResponses, writeProposalForms } from '../../../../lib/forms/proposal-server.js';
import { userInstitutionId } from '../../../../lib/proposals/scope.js';
import { submissionError } from '../../../../lib/proposal-requirements.js';
import { canAccessEthicsApplication } from '../../../../lib/ethics-access.js';

const prisma = new PrismaClient();

const SUBMIT_FROM = ['DRAFT', 'REVISION_REQUESTED'];
const SUBMIT_TO = ['SUBMITTED', 'UNDER_REVIEW'];

// The proposal's copy of a linked application's status (read by older screens).
const linkedStatusLabel = (status) => {
    const s = String(status || '').toUpperCase();
    if (s === 'APPROVED') return 'Approved';
    if (s.includes('CONDITION')) return 'Conditionally approved';
    if (s === 'EXPIRED') return 'Expired';
    if (s === 'REJECTED') return 'Rejected';
    return 'Submitted';
};

/**
 * Status a PUT may set. Institution and global admins keep the previous behaviour
 * (an in-review or decided proposal is never pushed back to DRAFT). Everyone else may
 * only submit a draft or a revision; any other requested status leaves it unchanged.
 */
function nextStatusForPut(user, existing, requested) {
    if (isGlobalAdmin(user) || isProposalAdmin(user)) {
        const locked = isProposalInReview(existing.status) || ['APPROVED', 'REJECTED'].includes(existing.status);
        return locked && requested === 'DRAFT' ? existing.status : (requested || 'DRAFT');
    }
    if (SUBMIT_FROM.includes(existing.status) && SUBMIT_TO.includes(requested)) return requested;
    return existing.status;
}

export async function GET(request, { params }) {
    try {
        const { id } = await params;
        
        if (!id) {
            return NextResponse.json(
                { error: 'Proposal ID is required' },
                { status: 400 }
            );
        }

        const auth = await requireAuth(request);
        if (auth.error) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }
        if (!(await findAccessibleProposal(auth.user, id))) {
            return NextResponse.json({ error: 'Proposal not found' }, { status: 404 });
        }

        // Research-office-only form fields (#254) are shown to the office, not researchers.
        const formAudience = isGlobalAdmin(auth.user) || isProposalAdmin(auth.user) ? 'office' : 'researcher';
        const proposal = await prisma.proposal.findUnique({
            where: { id },
            include: {
                publications: {
                    include: {
                        publication: {
                            select: {
                                id: true,
                                title: true,
                                authors: true,
                                journal: true,
                                year: true
                            }
                        }
                    }
                },
                manuscripts: {
                    include: {
                        manuscript: {
                            select: {
                                id: true,
                                title: true,
                                type: true,
                                status: true
                            }
                        }
                    }
                },
                ethicsLinks: {
                    include: {
                        ethicsApplication: {
                            select: {
                                id: true,
                                title: true,
                                status: true,
                                referenceNumber: true,
                                committeeName: true,
                                approvalDate: true,
                                expiryDate: true,
                                approvalConditions: true,
                                conditionsMet: true,
                                submittedDate: true,
                                source: true,
                                documents: true,
                                researchSummary: true,
                                consentProcess: true,
                                dataSecurityMeasures: true,
                            }
                        }
                    },
                    orderBy: { linkedDate: 'desc' }
                }
            }
        });

        if (!proposal) {
            return NextResponse.json(
                { error: 'Proposal not found' },
                { status: 404 }
            );
        }

        // Combine all documents into a single array
        const allDocuments = [];
        // Upload route (#229): the proposal itself comes first.
        if (proposal.proposalDocument && typeof proposal.proposalDocument === 'object') {
            const doc = proposal.proposalDocument;
            allDocuments.push({
                ...doc,
                category: 'Proposal document',
                fileName: doc.fileName || doc.originalName,
                type: doc.mimeType || 'application/pdf',
                size: doc.size,
                url: proposalDocumentDisplayUrl(doc),
                uploadedAt: doc.uploadedAt || proposal.updatedAt,
            });
        }
        
        // Add ethics documents
        if (proposal.ethicsDocuments && Array.isArray(proposal.ethicsDocuments)) {
            proposal.ethicsDocuments.forEach(doc => {
                allDocuments.push({
                    ...doc,
                    category: 'Ethics Documents',
                    fileName: doc.fileName || doc.originalName,
                    type: doc.mimeType || 'application/pdf',
                    size: doc.size,
                    url: proposalDocumentDisplayUrl(doc),
                    uploadedAt: proposal.createdAt
                });
            });
        }
        
        // Add data management plan documents
        if (proposal.dataManagementPlan && Array.isArray(proposal.dataManagementPlan)) {
            proposal.dataManagementPlan.forEach(doc => {
                allDocuments.push({
                    ...doc,
                    category: 'Data Management Plan',
                    fileName: doc.fileName || doc.originalName,
                    type: doc.mimeType || 'application/pdf',
                    size: doc.size,
                    url: proposalDocumentDisplayUrl(doc),
                    uploadedAt: proposal.createdAt
                });
            });
        }
        
        // Add other related files
        if (proposal.otherRelatedFiles && Array.isArray(proposal.otherRelatedFiles)) {
            proposal.otherRelatedFiles.forEach(doc => {
                allDocuments.push({
                    ...doc,
                    category: 'Other Documents',
                    fileName: doc.fileName || doc.originalName,
                    type: doc.mimeType || 'application/pdf',
                    size: doc.size,
                    url: proposalDocumentDisplayUrl(doc),
                    uploadedAt: proposal.createdAt
                });
            });
        }

        const budgetFields = await readProposalBudgetFields(prisma, proposal.id);
        proposal.budgetCurrency = proposal.budgetCurrency || budgetFields.budgetCurrency;
        proposal.budgetDocuments = Array.isArray(proposal.budgetDocuments) && proposal.budgetDocuments.length
            ? proposal.budgetDocuments
            : budgetFields.budgetDocuments;

        if (proposal.budgetDocuments && Array.isArray(proposal.budgetDocuments)) {
            proposal.budgetDocuments.forEach(doc => {
                allDocuments.push({
                    ...doc,
                    category: 'Budget Documents',
                    fileName: doc.fileName || doc.originalName,
                    type: doc.mimeType || 'application/pdf',
                    size: doc.size,
                    url: proposalDocumentDisplayUrl(doc),
                    uploadedAt: proposal.createdAt
                });
            });
        }

        const linkedEthics = proposal.ethicsLinks?.[0]?.ethicsApplication || null;
        if (linkedEthics?.documents && Array.isArray(linkedEthics.documents)) {
            linkedEthics.documents.forEach((doc) => {
                const storedName = doc.fileName || doc.originalName || doc.name;
                allDocuments.push({
                    ...doc,
                    category: doc.type || 'Ethics Documents',
                    fileName: storedName,
                    type: doc.mimeType || 'application/pdf',
                    size: doc.size,
                    url: doc.url
                        || (doc.fileId ? `/api/files/${doc.fileId}` : null)
                        || (storedName ? `/api/ethics/applications/${linkedEthics.id}/file?name=${encodeURIComponent(storedName)}` : null),
                    uploadedAt: doc.uploadedAt || proposal.createdAt,
                    ethicsApplicationId: linkedEthics.id,
                });
            });
        }
        // Resolve Hospitium accounts for the PI and co-investigators by ORCID so the
        // view page can link to internal profiles (falls back to orcid.org client-side).
        const bareOrcid = (value) => {
            const match = String(value || '').match(/\d{4}-\d{4}-\d{4}-\d{3}[\dX]/i);
            return match ? match[0].toUpperCase() : null;
        };
        const coInvestigatorList = Array.isArray(proposal.coInvestigators) ? proposal.coInvestigators : [];
        const orcidsToResolve = [
            bareOrcid(proposal.principalInvestigatorOrcid),
            ...coInvestigatorList.filter((person) => !person?.userId).map((person) => bareOrcid(person?.orcidId)),
        ].filter(Boolean);
        const userIdByOrcid = new Map();
        if (orcidsToResolve.length) {
            try {
                const variants = orcidsToResolve.flatMap((orcid) => [orcid, `https://orcid.org/${orcid}`]);
                const matchedUsers = await prisma.user.findMany({
                    where: { orcidId: { in: variants } },
                    select: { id: true, orcidId: true },
                });
                matchedUsers.forEach((user) => {
                    const key = bareOrcid(user.orcidId);
                    if (key && !userIdByOrcid.has(key)) userIdByOrcid.set(key, user.id);
                });
            } catch (lookupError) {
                console.error('Failed to resolve investigator profiles:', lookupError);
            }
        }
        const principalInvestigatorUserId = userIdByOrcid.get(bareOrcid(proposal.principalInvestigatorOrcid)) || null;
        const coInvestigatorsWithProfiles = coInvestigatorList.map((person) => (
            person?.userId ? person : { ...person, userId: userIdByOrcid.get(bareOrcid(person?.orcidId)) || null }
        ));

        const transformedProposal = {
            ...proposal,
            coInvestigators: coInvestigatorsWithProfiles,
            principalInvestigatorUserId,
            startDate: proposal.startDate?.toISOString(),
            endDate: proposal.endDate?.toISOString(),
            grantStartDate: proposal.grantStartDate?.toISOString(),
            grantEndDate: proposal.grantEndDate?.toISOString(),
            approvalDate: proposal.approvalDate?.toISOString(),
            createdAt: proposal.createdAt.toISOString(),
            updatedAt: proposal.updatedAt.toISOString(),
            documents: allDocuments,
            linkedEthicsApplicationId: linkedEthics?.id || proposal.ethicsLinks?.[0]?.ethicsApplicationId || null,
            linkedEthicsDocuments: linkedEthics?.documents || [],
            // Ethics gate (#232): does this institution block approval without ethics?
            ethicsGateMode: (await loadProposalFormConfig(prisma, proposal.institutionId).catch(() => null))?.ethicsGate || 'WARN',
            // Answers to the institution's forms (#254), each with the version it was answered on
            formResponses: await proposalFormResponses(prisma, proposal.id, { audience: formAudience }).catch((err) => {
                console.error('Could not load form answers:', err);
                return [];
            }),
        };

        return NextResponse.json({
            success: true,
            proposal: transformedProposal
        });

    } catch (error) {
        console.error('Error fetching proposal:', error);
        return NextResponse.json(
            { error: 'Failed to fetch proposal' },
            { status: 500 }
        );
    } finally {
        await prisma.$disconnect();
    }
}

export async function PUT(request, { params }) {
    // Declared outside try so the error handler below can reference it
    let id;
    const requestMetadata = getRequestMetadata(request);
    
    try {
        ({ id } = await params);
        await logApiActivity('PUT', `/api/proposals/${id}`, 200, requestMetadata);
        
        
        if (!id) {
            return NextResponse.json(
                { error: 'Proposal ID is required' },
                { status: 400 }
            );
        }

        // Check if proposal exists
        const existingProposal = await prisma.proposal.findUnique({
            where: { id }
        });

        if (!existingProposal) {
            return NextResponse.json(
                { error: 'Proposal not found' },
                { status: 404 }
            );
        }

        const auth = await requireAuth(request);
        if (auth.error) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }
        if (!(await canAccessProposal(auth.user, existingProposal))) {
            return NextResponse.json({ error: 'Not found' }, { status: 404 });
        }

        const formData = await request.formData();
        const proposalDataString = formData.get('proposalData');
        
        if (!proposalDataString) {
            return NextResponse.json(
                { error: 'Proposal data is required' },
                { status: 400 }
            );
        }

        const proposalData = JSON.parse(proposalDataString);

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

        const entityTenantId = await resolveProposalTenantId(existingProposal);

        // Institution questions (#228): check before saving anything, then save the answers.
        const nextStatus = nextStatusForPut(auth.user, existingProposal, proposalData.status);
        const answerArgs = {
            proposal: existingProposal,
            institutionId: existingProposal.institutionId || userInstitutionId(auth.user),
            status: nextStatus,
            body: proposalData,
            formData,
        };
        // Institution forms (#254): checked first (this also carries #228 questions over).
        const formsCheck = await checkProposalForms(prisma, {
            proposal: existingProposal, institutionId: answerArgs.institutionId, submitting: isSubmitting(nextStatus),
            body: proposalData, formData, userId: auth.user.id,
        });
        if (formsCheck.errors) {
            return NextResponse.json(formsErrorBody(formsCheck.errors), { status: 400 });
        }
        const precheck = await prepareProposalAnswers(prisma, answerArgs);
        if (precheck.errors) {
            return NextResponse.json(answersErrorBody(precheck.errors), { status: 400 });
        }
        const upload = await checkUploadRoute(prisma, { ...answerArgs, proposal: existingProposal });
        if (upload.error) {
            return NextResponse.json({ success: false, error: upload.error }, { status: 400 });
        }

        // Linked ethics application (#257): it must be one this user may see, and the
        // proposal's ethics fields are taken from it, not from what the browser sent.
        const linkRequested = Object.prototype.hasOwnProperty.call(proposalData, 'linkedEthicsApplicationId');
        const linkId = proposalData.linkedEthicsApplicationId || null;
        let linkedApp = null;
        if (linkId) {
            linkedApp = await prisma.ethicsApplication.findUnique({
                where: { id: linkId },
                select: { id: true, userId: true, status: true, referenceNumber: true, committeeName: true, approvalDate: true },
            });
            if (!linkedApp || !(await canAccessEthicsApplication(prisma, auth.user, linkedApp))) {
                return NextResponse.json({ success: false, error: 'That ethics application cannot be linked to this proposal.' }, { status: 400 });
            }
        }

        // Required fields (#246): a full-form proposal is complete before it goes to review.
        // Checked before any file is stored, so a refused submit leaves nothing behind.
        if (SUBMIT_TO.includes(nextStatus) && (proposalData.submissionRoute || existingProposal.submissionRoute) !== 'UPLOAD') {
            const incoming = Object.fromEntries(Object.entries(proposalData).filter(([, v]) => v !== undefined));
            const incomplete = submissionError({ ...existingProposal, ...incoming });
            if (incomplete) {
                return NextResponse.json({ success: false, ...incomplete }, { status: 400 });
            }
        }

        // Revision versions (#239): optional notes on the requested changes (#264).
        const revisionResponses = proposalData.revisionResponses && typeof proposalData.revisionResponses === 'object'
            ? proposalData.revisionResponses
            : undefined;

        for (const { key, formField, prefix } of fileGroups) {
            for (const file of formData.getAll(formField)) {
                if (!file || !file.size) continue;
                try {
                    uploadedFiles[key].push(await saveProposalDocument(prefix, file, {
                        user: auth.user,
                        proposalId: id,
                        entityTenantId,
                    }));
                } catch (err) {
                    return NextResponse.json({ error: err.message || 'Invalid file' }, { status: 400 });
                }
            }
        }

        // Prepare update data with proper validation
        const updateData = {
            title: proposalData.title,
            principalInvestigator: proposalData.principalInvestigator,
            principalInvestigatorOrcid: proposalData.principalInvestigatorOrcid,
            coInvestigators: proposalData.coInvestigators || [],
            departments: proposalData.departments || [],
            startDate: proposalData.startDate ? new Date(proposalData.startDate) : null,
            endDate: proposalData.endDate ? new Date(proposalData.endDate) : null,
            researchAreas: proposalData.researchAreas || [],
            researchObjectives: proposalData.researchObjectives,
            methodology: proposalData.methodology,
            abstract: proposalData.abstract,
            milestones: proposalData.milestones || [],
            deliverables: proposalData.deliverables || [],
            fundingSource: proposalData.fundingSource,
            grantNumber: proposalData.grantNumber,
            fundingInstitution: proposalData.fundingInstitution,
            grantStartDate: proposalData.grantStartDate ? new Date(proposalData.grantStartDate) : null,
            grantEndDate: proposalData.grantEndDate ? new Date(proposalData.grantEndDate) : null,
            totalBudgetAmount: proposalData.totalBudgetAmount ? parseFloat(proposalData.totalBudgetAmount) : null,
            ethicalConsiderationsOverview: proposalData.ethicalConsiderationsOverview,
            consentProcedures: proposalData.consentProcedures,
            dataSecurityMeasures: proposalData.dataSecurityMeasures,
            ethicsApprovalStatus: linkedApp ? linkedStatusLabel(linkedApp.status) : proposalData.ethicsApprovalStatus,
            ethicsApprovalReference: linkedApp ? linkedApp.referenceNumber : proposalData.ethicsApprovalReference,
            ethicsCommittee: linkedApp ? linkedApp.committeeName : proposalData.ethicsCommittee,
            approvalDate: linkedApp ? linkedApp.approvalDate : (proposalData.approvalDate ? new Date(proposalData.approvalDate) : null),
            // Ethics not required (#247): the researcher's reason, shown to the office.
            ...(Object.prototype.hasOwnProperty.call(proposalData, 'ethicsExemptionReason') && {
                ethicsExemptionReason: String(proposalData.ethicsApprovalStatus || '') === 'Not Required'
                    ? String(proposalData.ethicsExemptionReason || '').trim() || null
                    : null,
            }),
            publicationRelevance: proposalData.publicationRelevance,
            status: nextStatus,
            updatedAt: new Date()
        };

        let formResponses = [];
        try {
            const answers = await prepareProposalAnswers(prisma, { ...answerArgs, user: auth.user, proposalId: id, entityTenantId });
            Object.assign(updateData, answers.data);
            if (upload.file) {
                updateData.proposalDocument = await saveProposalDocument('other', upload.file, { user: auth.user, proposalId: id, entityTenantId });
            }
            formResponses = await writeProposalForms(prisma, formsCheck.plan, {
                proposalId: id, institutionId: answerArgs.institutionId, facts: formsCheck.facts, user: auth.user, entityTenantId,
                submitting: isSubmitting(nextStatus), saveFile: saveProposalDocument,
            });
        } catch (err) {
            return NextResponse.json({ error: err.message || 'Invalid file' }, { status: 400 });
        }

        // Add file data only if there are files to add
        if (uploadedFiles.ethicsDocuments.length > 0) {
            updateData.ethicsDocuments = uploadedFiles.ethicsDocuments;
        }
        if (uploadedFiles.dataManagementPlan.length > 0) {
            updateData.dataManagementPlan = uploadedFiles.dataManagementPlan;
        }
        if (uploadedFiles.otherRelatedFiles.length > 0) {
            updateData.otherRelatedFiles = uploadedFiles.otherRelatedFiles;
        }

        if (revisionResponses !== undefined) updateData.revisionResponses = revisionResponses;

        // Add summary fields
        updateData.impactStatement = proposalData.impactStatement;
        updateData.disseminationPlan = proposalData.disseminationPlan;

        // Update the proposal
        const updatedProposal = await prisma.proposal.update({
            where: { id },
            data: updateData
        });

        try {
            await persistProposalBudgetFields(prisma, id, {
                budgetCurrency: proposalData.budgetCurrency || null,
                budgetDocuments: collectBudgetDocuments(
                    proposalData,
                    uploadedFiles.budgetDocuments,
                    existingProposal.budgetDocuments || []
                ),
            });
        } catch (err) {
            console.error('Failed to persist proposal budget fields:', err);
        }

        if (isProposalInReview(updateData.status)) {
            try {
                await ensureProposalInReviewPipeline(prisma, id, {
                    status: updateData.status,
                    previousStatus: existingProposal.status,
                    userId: auth.user.id,
                });
            } catch (err) {
                console.error('Failed to assign review pipeline:', err);
            }
        }

        // One linked application at a time; unlinking in the form removes the link (#257).
        if (linkRequested) {
            try {
                await prisma.proposalEthicsLink.deleteMany({
                    where: { proposalId: id, ...(linkId ? { ethicsApplicationId: { not: linkId } } : {}) },
                });
            } catch (err) {
                console.error('Failed to remove old ethics links:', err);
            }
        }
        if (linkId) {
            try {
                await prisma.proposalEthicsLink.upsert({
                    where: {
                        proposalId_ethicsApplicationId: {
                            proposalId: id,
                            ethicsApplicationId: proposalData.linkedEthicsApplicationId,
                        },
                    },
                    create: {
                        proposalId: id,
                        ethicsApplicationId: proposalData.linkedEthicsApplicationId,
                        linkedBy: auth.user.id,
                    },
                    update: {},
                });
            } catch (err) {
                console.error('Failed to link ethics application to proposal:', err);
            }
        }

        await logDatabaseActivity('UPDATE', 'Proposal', { success: true, count: 1 }, {
            ...requestMetadata,
            operation: 'Update proposal',
            proposalId: id
        });

        return NextResponse.json({
            success: true,
            proposal: {
                id: updatedProposal.id,
                title: updatedProposal.title,
                status: updatedProposal.status,
                updatedAt: updatedProposal.updatedAt,
                customAnswers: updatedProposal.customAnswers || null,
                formAnswers: Object.fromEntries(formResponses.map((r) => [r.formId, r.answers])),
            },
            message: 'Proposal updated successfully'
        });

    } catch (error) {
        console.error('Error updating proposal:', error);
        
        await logApiActivity('PUT', `/api/proposals/${id}`, 500, {
            ...requestMetadata,
            error: error.message
        });
        
        return NextResponse.json(
            { error: 'Failed to update proposal. Please try again.' },
            { status: 500 }
        );
    } finally {
        await prisma.$disconnect();
    }
}

export async function PATCH(request, { params }) {
    const requestMetadata = getRequestMetadata(request);

    try {
        const { id } = await params;

        if (!id) {
            return NextResponse.json({ error: 'Proposal ID is required' }, { status: 400 });
        }

        const auth = await requireAuth(request);
        if (auth.error) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const body = await request.json();
        const { status, awardedAmount, notes } = body;

        const existing = await prisma.proposal.findUnique({ where: { id } });
        if (!existing) {
            return NextResponse.json({ error: 'Proposal not found' }, { status: 404 });
        }

        const decision = authorizeProposalPatch(auth.user, existing, { status, awardedAmount }, {
            hasAccess: await canAccessProposal(auth.user, existing),
        });
        if (!decision.ok) {
            return NextResponse.json({ error: decision.error }, { status: decision.status });
        }

        const updateData = { updatedAt: new Date() };
        if (status) updateData.status = status;
        if (awardedAmount !== undefined && awardedAmount !== null) {
            updateData.totalBudgetAmount = parseFloat(awardedAmount);
        }

        const updated = await prisma.proposal.update({ where: { id }, data: updateData });

        if (status === 'APPROVED') {
            await prisma.proposalReview.create({
                data: {
                    proposalId: id,
                    reviewerId: requestMetadata.userId || 'system',
                    reviewerName: 'Research Administrator',
                    decision: 'APPROVED',
                    overallComments: notes || 'Proposal approved and grant awarded.',
                    sectionReviews: {},
                    complianceScore: { total: 0, compliant: 0, nonCompliant: 0 },
                    reviewDate: new Date(),
                    status: 'COMPLETED'
                }
            });
        }

        await logApiActivity('PATCH', `/api/proposals/${id}`, 200, {
            ...requestMetadata,
            action: 'PROPOSAL_STATUS_UPDATED',
            proposalId: id,
            newStatus: status,
            awardedAmount
        });

        return NextResponse.json({
            success: true,
            proposal: { id: updated.id, status: updated.status, totalBudgetAmount: updated.totalBudgetAmount },
            message: 'Proposal updated successfully'
        });

    } catch (error) {
        console.error('Error patching proposal:', error);
        await logApiActivity('PATCH', `/api/proposals/${(await params)?.id}`, 500, {
            ...requestMetadata,
            error: error.message
        });
        return NextResponse.json({ error: 'Failed to update proposal' }, { status: 500 });
    } finally {
        await prisma.$disconnect();
    }
}

export async function DELETE(request, { params }) {
    try {
        const { id } = await params;
        
        if (!id) {
            return NextResponse.json(
                { error: 'Proposal ID is required' },
                { status: 400 }
            );
        }

        const auth = await requireAuth(request);
        if (auth.error) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        // Check if proposal exists
        const existingProposal = await prisma.proposal.findUnique({
            where: { id }
        });

        if (!existingProposal) {
            return NextResponse.json(
                { error: 'Proposal not found' },
                { status: 404 }
            );
        }

        const decision = authorizeProposalDelete(auth.user, existingProposal, {
            hasAccess: await canAccessProposal(auth.user, existingProposal),
        });
        if (!decision.ok) {
            return NextResponse.json({ error: decision.error }, { status: decision.status });
        }

        // Delete related records first (due to foreign key constraints)
        await prisma.proposalPublication.deleteMany({
            where: { proposalId: id }
        });

        await prisma.proposalManuscript.deleteMany({
            where: { proposalId: id }
        });

        // Answers to the institution's forms (#254)
        await prisma.formResponse.deleteMany({ where: { subjectType: 'PROPOSAL', subjectId: id } });

        // Delete the proposal
        await prisma.proposal.delete({
            where: { id }
        });

        return NextResponse.json({
            success: true,
            message: 'Proposal deleted successfully'
        });

    } catch (error) {
        console.error('Error deleting proposal:', error);
        
        return NextResponse.json(
            { error: 'Failed to delete proposal. Please try again.' },
            { status: 500 }
        );
    } finally {
        await prisma.$disconnect();
    }
}