import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { forbidden, proposalReviewContext } from '@/lib/review-access-server';
import { ensureProposalInReviewPipeline } from '../../../../../lib/proposal-review-pipeline.js';
import { loadProposalFormConfig } from '../../../../../lib/proposal-questions-server.js';
import { questionsForProposal, validateAnswers } from '../../../../../lib/proposal-questions.js';
import { userInstitutionId } from '../../../../../lib/proposals/scope.js';
import { isUploadProposal, validateUploadSubmission } from '../../../../../lib/proposal-upload.js';
import { submissionError } from '../../../../../lib/proposal-requirements.js';
import { checkProposalForms, formsErrorBody, writeProposalForms } from '../../../../../lib/forms/proposal-server.js';
import { saveProposalDocument } from '../../../../../lib/proposal-files.js';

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


    // Institution forms (#254): the stored answers must be complete; from now on each
    // response keeps the version it was answered on.
    const institutionId = proposal.institutionId || userInstitutionId(ctx.user);
    const formsCheck = await checkProposalForms(prisma, { proposal, institutionId, submitting: true, userId: ctx.user?.id || null });
    if (formsCheck.errors) return NextResponse.json(formsErrorBody(formsCheck.errors), { status: 400 });
    await writeProposalForms(prisma, formsCheck.plan, {
      proposalId: id, institutionId, facts: formsCheck.facts, user: ctx.user || null, submitting: true, saveFile: saveProposalDocument,
    });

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
