import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { forbidden, proposalReviewContext } from '@/lib/review-access-server';
import { ensureProposalInReviewPipeline } from '../../../../../lib/proposal-review-pipeline.js';
import { loadProposalFormConfig } from '../../../../../lib/proposal-questions-server.js';
import { questionsForProposal, validateAnswers } from '../../../../../lib/proposal-questions.js';
import { userInstitutionId } from '../../../../../lib/proposals/scope.js';
import { isUploadProposal, validateUploadSubmission } from '../../../../../lib/proposal-upload.js';
import { checkResubmission } from '../../../../../lib/proposal-versions-server.js';
import { submissionError } from '../../../../../lib/proposal-requirements.js';

/** POST: submit a proposal for review. Only the people on the proposal (#6). */
export async function POST(request, { params }) {
  try {
    const { id } = await params;
    const ctx = await proposalReviewContext(request, id);
    if (ctx.error) return ctx.error;
    if (!ctx.perms.submit) return forbidden('Only the people on this proposal can submit it');

    const proposal = await prisma.proposal.findUnique({
      where: { id },
    });

    if (!proposal) {
      return NextResponse.json(
        { error: 'Proposal not found' },
        { status: 404 }
      );
    }

    const existingTracking = await prisma.proposalReviewTracking.findUnique({
      where: { proposalId: id },
    });

    if (!['DRAFT', 'REVISION_REQUESTED', 'SUBMITTED', 'UNDER_REVIEW'].includes(proposal.status) && existingTracking) {
      return NextResponse.json(
        { error: 'This proposal cannot be submitted for review' },
        { status: 400 }
      );
    }

    // Upload route (#229): the document and the short form must be complete.
    if (isUploadProposal(proposal)) {
      const v = validateUploadSubmission(proposal);
      if (!v.ok) return NextResponse.json({ error: v.errors.map((e) => e.message).join(' ') }, { status: 400 });
    }

    // Required fields (#246), for full-form proposals.
    if (!isUploadProposal(proposal)) {
      const incomplete = submissionError(proposal);
      if (incomplete) return NextResponse.json(incomplete, { status: 400 });
    }

    // Revision versions (#239): a resubmission answers each change the office asked for.
    if (proposal.status === 'REVISION_REQUESTED') {
      const pending = await checkResubmission(prisma, id, proposal.revisionResponses);
      if (pending) return NextResponse.json({ error: pending.error, missingResponses: pending.missing }, { status: 400 });
    }

    // Institution questions (#228): required answers must be in before review starts.
    const config = await loadProposalFormConfig(prisma, proposal.institutionId || userInstitutionId(ctx.user));
    const questions = questionsForProposal(proposal, config.questions);
    if (questions.length) {
      const check = validateAnswers(questions, proposal.customAnswers || {});
      if (!check.ok) {
        return NextResponse.json({
          error: `Answer the institution's questions before submitting: ${check.errors.map((e) => e.message.replace(/^(Answer|Upload): /, '')).join('; ')}.`,
          questionErrors: check.errors,
        }, { status: 400 });
      }
      if (!Array.isArray(proposal.customQuestions) || proposal.status === 'DRAFT') {
        await prisma.proposal.update({ where: { id }, data: { customQuestions: questions } });
      }
    }

    await ensureProposalInReviewPipeline(prisma, id, { status: 'UNDER_REVIEW', userId: ctx.user?.id || null });

    const updatedProposal = await prisma.proposal.findUnique({
      where: { id },
    });

    return NextResponse.json({
      proposal: updatedProposal,
      message: 'Proposal submitted successfully and entered review pipeline',
    });
  } catch (error) {
    console.error('Error submitting proposal:', error);
    return NextResponse.json(
      { error: 'Failed to submit proposal' },
      { status: 500 }
    );
  }
}
