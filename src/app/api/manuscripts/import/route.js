import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/auth-server';
import { uploadServerSide } from '@/lib/storage/files-service';
import { resolveTenantId } from '@/lib/tenant';
import { convertDocx, docxUploadError } from '@/lib/manuscript-import';

export const runtime = 'nodejs';
export const maxDuration = 60;

const IMAGE_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const CONVERT_TIMEOUT_MS = 45000;

const withTimeout = (promise, ms) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error('CONVERT_TIMEOUT')), ms)),
]);

/**
 * POST (multipart, field "file"): start a manuscript from a Word document (#270).
 * Creates a draft manuscript owned by the caller with the converted content, the title
 * picked up from the document and a guessed type; stores the original .docx and the
 * figures. Answers { manuscript: { id, title, type }, report }. The researcher checks
 * the details next (PATCH /api/manuscripts/[id]).
 */
export async function POST(request) {
  const auth = await requireAuth(request);
  if (auth.error) return auth.error;
  const user = auth.user;

  let form;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Upload a Word document (.docx).' }, { status: 400 });
  }
  const file = form.get('file');
  if (!file || typeof file === 'string') {
    return NextResponse.json({ error: 'Upload a Word document (.docx).' }, { status: 400 });
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  const problem = docxUploadError({ name: file.name, size: buffer.length, type: file.type, head: buffer.subarray(0, 2) });
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  const tenantId = resolveTenantId(user);
  const manuscript = await prisma.manuscript.create({
    data: { title: 'Importing document…', type: 'Article', status: 'DRAFT', createdBy: user.id, content: '', wordCount: 0 },
  });

  let skippedImages = 0;
  const saveImage = async (data, contentType, index) => {
    const ext = IMAGE_EXT[String(contentType || '').toLowerCase()];
    if (!ext) { skippedImages += 1; return ''; } // EMF/WMF and other formats browsers cannot show
    try {
      const stored = await uploadServerSide({
        user,
        module: 'MANUSCRIPT_IMAGE',
        entityType: 'Manuscript',
        entityId: manuscript.id,
        file: new File([data], `figure-${index}.${ext}`, { type: contentType }),
        entityTenantId: tenantId,
      });
      return `/api/files/${stored.id}`;
    } catch (error) {
      console.error('manuscript import: image upload failed', error);
      skippedImages += 1;
      return '';
    }
  };

  let converted;
  try {
    converted = await withTimeout(convertDocx(buffer, { saveImage, fileName: file.name }), CONVERT_TIMEOUT_MS);
  } catch (error) {
    await prisma.manuscript.delete({ where: { id: manuscript.id } }).catch(() => {});
    const message = error?.message === 'CONVERT_TIMEOUT'
      ? 'The document took too long to read. Try a smaller file, or compress its pictures in Word.'
      : 'This file could not be read as a Word document. It may be damaged or password-protected; open it in Word, save it again as .docx, and retry.';
    console.error('manuscript import failed', error);
    return NextResponse.json({ error: message }, { status: 422 });
  }

  // The original file, kept for download ("Imported from Word").
  let original = null;
  try {
    original = await uploadServerSide({
      user,
      module: 'MANUSCRIPT_DOCUMENT',
      entityType: 'Manuscript',
      entityId: manuscript.id,
      file: new File([buffer], file.name, { type: file.type || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
      entityTenantId: tenantId,
    });
  } catch (error) {
    console.error('manuscript import: original file not stored', error);
  }

  const report = {
    ...converted.report,
    skippedImages,
    warnings: [
      ...converted.report.warnings,
      ...(skippedImages ? [`${skippedImages} picture${skippedImages === 1 ? ' was' : 's were'} in a format that cannot be shown here (e.g. EMF); add ${skippedImages === 1 ? 'it' : 'them'} again as PNG or JPG.`] : []),
      ...(original ? [] : ['The original Word file could not be kept.']),
    ],
  };

  const updated = await prisma.manuscript.update({
    where: { id: manuscript.id },
    data: {
      title: converted.title,
      type: converted.type,
      // Prefilled from the document; the researcher checks them next
      description: converted.details?.description || null,
      keywords: converted.details?.keywords || [],
      field: converted.details?.field || null,
      content: converted.html,
      wordCount: report.words,
      lastSaved: new Date(),
      importSource: {
        fileId: original?.id || null,
        fileName: file.name,
        sizeBytes: buffer.length,
        importedAt: new Date().toISOString(),
        report,
        // Found references, imported in the next step (#271)
        references: converted.references?.references?.length ? converted.references : null,
        // Authors from the title page, invited in the last step (#272)
        authors: converted.authors?.length ? converted.authors : null,
      },
    },
    select: { id: true, title: true, type: true, description: true, keywords: true, field: true },
  });

  return NextResponse.json({ success: true, manuscript: updated, report, titleFromDocument: report.titleFromDocument });
}
