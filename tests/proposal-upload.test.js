import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import {
  checkProposalDocument,
  isUploadProposal,
  routeAllowed,
  submissionRouteOf,
  validateUploadSubmission,
} from '../src/lib/proposal-upload.js';
import { normalizeFormConfig, normalizeRoutes } from '../src/lib/proposal-questions.js';
import { cleanTitle, docxParagraphs, extractDocumentTitle, titleFromDocxParts, titleFromPdfText } from '../src/lib/proposal-document-title.js';

const para = (text, style) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const docXml = (...ps) => `<?xml version="1.0"?><w:document><w:body>${ps.join('')}</w:body></w:document>`;
const coreXml = (title) => `<cp:coreProperties><dc:title>${title}</dc:title></cp:coreProperties>`;

describe('upload route: which ways an institution accepts (#229)', () => {
  it('both are on unless switched off, and one always stays on', () => {
    assert.deepEqual(normalizeRoutes(undefined), { form: true, upload: true });
    assert.deepEqual(normalizeRoutes({ upload: false }), { form: true, upload: false });
    assert.deepEqual(normalizeRoutes({ form: false }), { form: false, upload: true });
    assert.deepEqual(normalizeRoutes({ form: false, upload: false }), { form: true, upload: false });
    assert.deepEqual(normalizeFormConfig({}).routes, { form: true, upload: true });
  });
  it('a proposal is FORM unless it asks for UPLOAD', () => {
    assert.equal(submissionRouteOf('UPLOAD'), 'UPLOAD');
    assert.equal(submissionRouteOf('upload'), 'FORM');
    assert.equal(submissionRouteOf(undefined), 'FORM');
    assert.equal(isUploadProposal({ submissionRoute: 'UPLOAD' }), true);
    assert.equal(routeAllowed({ form: true, upload: false }, 'UPLOAD'), false);
    assert.equal(routeAllowed({ form: true, upload: false }, 'FORM'), true);
  });
});

describe('upload route: the document and the short form (#229)', () => {
  it('accepts PDF and Word up to 25 MB', () => {
    assert.equal(checkProposalDocument('proposal.pdf', 1000).ok, true);
    assert.equal(checkProposalDocument('Proposal.DOCX', 1000).ok, true);
    assert.equal(checkProposalDocument('budget.xlsx', 1000).ok, false);
    assert.equal(checkProposalDocument('proposal.pdf', 0).ok, false);
    assert.equal(checkProposalDocument('proposal.pdf', 26 * 1024 * 1024).ok, false);
  });
  it('needs the document, title, department and dates to submit', () => {
    const none = validateUploadSubmission({});
    assert.deepEqual(none.errors.map((e) => e.field), ['document', 'title', 'departments', 'startDate', 'endDate']);
    const ok = validateUploadSubmission({ hasDocument: true, title: 'T', departments: ['Public Health'], startDate: '2027-01-01', endDate: '2027-12-31' });
    assert.equal(ok.ok, true);
    assert.equal(validateUploadSubmission({ proposalDocument: { fileName: 'x.pdf' }, title: 'T', departments: ['A'], startDate: '2027-02-01', endDate: '2027-01-01' }).errors[0].field, 'endDate');
  });
});

describe('upload route: title from the document (#229)', () => {
  it('ignores generic, file-name and over-long titles', () => {
    assert.equal(cleanTitle('Microsoft Word'), '');
    assert.equal(cleanTitle('Research Proposal'), '');
    assert.equal(cleanTitle('CHW_proposal_v3.docx'), '');
    assert.equal(cleanTitle('x'.repeat(300)), '');
    assert.equal(cleanTitle('Title: Malaria follow-up in western Kenya'), 'Malaria follow-up in western Kenya');
  });
  it('DOCX: Title property, then Title or Heading 1 style, then the first title-like paragraph', () => {
    assert.equal(titleFromDocxParts({ coreXml: coreXml('Malaria follow-up &amp; adherence'), documentXml: docXml(para('Other')) }), 'Malaria follow-up & adherence');
    assert.equal(titleFromDocxParts({ coreXml: coreXml(''), documentXml: docXml(para('Research Proposal'), para('Antimicrobial resistance in neonatal sepsis', 'Title')) }), 'Antimicrobial resistance in neonatal sepsis');
    assert.equal(titleFromDocxParts({ documentXml: docXml(para('Draft'), para('Task-shifting for HIV viral load monitoring in Kenya')) }), 'Task-shifting for HIV viral load monitoring in Kenya');
    assert.equal(titleFromDocxParts({ documentXml: docXml(para('This sentence is a body paragraph that ends.')) }), '');
    assert.deepEqual(docxParagraphs(docXml(para('A b', 'Heading1'))), [{ style: 'Heading1', text: 'A b' }]);
  });
  it('PDF: Info Title (plain, escaped or UTF-16) or XMP', () => {
    assert.equal(titleFromPdfText('<< /Title (Cost of hypertension care \\(a study\\)) /Author (X) >>'), 'Cost of hypertension care (a study)');
    assert.equal(titleFromPdfText('<< /Title <FEFF004D0061006C0061007200690061002000730074007500640079> >>'), 'Malaria study');
    assert.equal(titleFromPdfText('<dc:title><rdf:Alt><rdf:li xml:lang="x-default">Digital referral pathway study</rdf:li></rdf:Alt></dc:title>'), 'Digital referral pathway study');
    assert.equal(titleFromPdfText('<< /Title (Microsoft Word - proposal.docx) >>'), '');
  });
  it('reads a real DOCX and fails safely on anything else', async () => {
    const zip = new JSZip();
    zip.file('docProps/core.xml', coreXml(''));
    zip.file('word/document.xml', docXml(para('Community health worker follow-up and malaria adherence', 'Title')));
    const buf = await zip.generateAsync({ type: 'arraybuffer' });
    assert.equal(await extractDocumentTitle(buf, 'p.docx'), 'Community health worker follow-up and malaria adherence');
    assert.equal(await extractDocumentTitle(new ArrayBuffer(10), 'broken.docx'), '');
    assert.equal(await extractDocumentTitle(new TextEncoder().encode('%PDF-1.7 << /Title (Neonatal sepsis audit) >>').buffer, 'a.pdf'), 'Neonatal sepsis audit');
    assert.equal(await extractDocumentTitle(new ArrayBuffer(10), 'a.txt'), '');
  });
});

describe('upload route: wiring (#229)', () => {
  it('create and save check the route and document; submit checks the short form', () => {
    assert.match(readFileSync('src/app/api/proposals/route.js', 'utf8'), /checkUploadRoute/);
    assert.match(readFileSync('src/app/api/proposals/[id]/route.js', 'utf8'), /checkUploadRoute/);
    assert.match(readFileSync('src/app/api/proposals/[id]/submit/route.js', 'utf8'), /validateUploadSubmission/);
    assert.match(readFileSync('src/app/api/proposals/[id]/files/[fileName]/route.js', 'utf8'), /proposal\.proposalDocument/);
  });
  it('an existing proposal keeps its route', () => {
    const src = readFileSync('src/lib/proposal-questions-server.js', 'utf8');
    assert.match(src, /const route = proposal \? submissionRouteOf\(proposal\.submissionRoute\)/);
  });
  it('the list offers both ways and reopens uploaded proposals on the upload page', () => {
    const list = readFileSync('src/app/researcher/projects/proposals/list/page.js', 'utf8');
    assert.match(list, /<NewProposalChooser /);
    assert.match(list, /submissionRoute === 'UPLOAD'/);
    assert.doesNotMatch(list, /router\.push\('\/researcher\/projects\/proposals\/create'\)/);
  });
});
