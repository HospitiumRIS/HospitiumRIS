/**
 * Custom forms on ethics applications (#254, part 3): published forms with purpose
 * ETHICS are an extra step of every ethics application. One response per form and
 * application, tied to its version: a draft follows the live version; once submitted
 * the version is kept (also while the committee asks for revisions).
 */
import { formAnswersText } from './proposal.js';
import { checkFormAnswers, formsForSubject, readFormResponses, subjectFormFiles, writeFormAnswers } from './responses-server.js';

export const ETHICS_SUBJECT = 'ETHICS';
export const ETHICS_PURPOSES = ['ETHICS'];

/** Facts show/hide rules can use on an ethics application. */
export function ethicsFacts(app = {}) {
  return {
    fundingSource: '',
    researchArea: app?.researchType ? [String(app.researchType)] : [],
    submissionRoute: '',
    department: app?.department ? [String(app.department)] : [],
  };
}

/** Drafts follow the live versions; anything else keeps what it answered. */
export const ethicsFollowsLive = (app) => !app?.id || app.status === 'DRAFT';

/** The forms an ethics application is asked (new: application = null). */
export async function ethicsFormsFor(prisma, { institutionId, application = null }) {
  return formsForSubject(prisma, {
    institutionId,
    subjectType: ETHICS_SUBJECT,
    subjectId: application?.id || null,
    purposes: ETHICS_PURPOSES,
    follows: ethicsFollowsLive(application),
  });
}

/** Check (and plan) the answers to store; submitting checks every shown required field. */
export async function checkEthicsForms(prisma, { institutionId, application, formAnswers = null, formData = null, submitting = false }) {
  const facts = ethicsFacts(application);
  const forms = await ethicsFormsFor(prisma, { institutionId, application });
  return { ...checkFormAnswers(forms, { formAnswers, formData, facts, submitting }), facts };
}

/**
 * Store the answers. saveFile(applicationId, file, { user }) is the ethics file store
 * (saveEthicsFile); fileUrl(applicationId, storedName, fileId) its download address.
 */
export async function writeEthicsForms(prisma, plan, { application, institutionId, facts, user = null, submitting = false, saveFile, fileUrl }) {
  return writeFormAnswers(prisma, plan, {
    subjectType: ETHICS_SUBJECT,
    subjectId: application.id,
    institutionId,
    facts,
    user,
    submitting,
    removeOthers: true,
    saveFile: async (file) => {
      const stored = await saveFile(application.id, file, { user });
      return {
        fileName: stored.storedName,
        originalName: file.name,
        size: stored.size ?? file.size,
        mimeType: file.type || 'application/octet-stream',
        ...(stored.fileId ? { fileId: stored.fileId } : {}),
        url: fileUrl(application.id, stored.storedName, stored.fileId),
        uploadedAt: new Date().toISOString(),
      };
    },
  });
}

export const ethicsFormResponses = (prisma, applicationId, opts) => readFormResponses(prisma, ETHICS_SUBJECT, applicationId, opts);
export const ethicsFormFiles = (prisma, applicationId) => subjectFormFiles(prisma, ETHICS_SUBJECT, applicationId);

/** Answers as text for the ethics version comparison. */
export async function ethicsFormAnswersText(prisma, application) {
  const responses = await ethicsFormResponses(prisma, application?.id);
  return responses.length ? formAnswersText(responses, ethicsFacts(application)) : null;
}
