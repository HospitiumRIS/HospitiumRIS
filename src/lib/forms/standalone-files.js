/**
 * Files given in answers to standalone forms (#254): stored files of the
 * FORM_ATTACHMENT module, readable by the researcher who gave them and by their
 * institution (src/lib/storage/access.js), downloaded from /api/files/<id>.
 */
import { uploadServerSide } from '../storage/files-service.js';
import { resolveTenantId } from '../tenant.js';

export async function saveFormAttachment(file, { user, form }) {
  const stored = await uploadServerSide({
    user,
    module: 'FORM_ATTACHMENT',
    entityType: 'Form',
    entityId: form.formId,
    file,
    entityTenantId: resolveTenantId(user),
  });
  return {
    fileName: `form_${stored.id}`,
    originalName: file.name,
    fileId: stored.id,
    size: stored.sizeBytes ?? file.size,
    mimeType: file.type || 'application/octet-stream',
    uploadedAt: new Date().toISOString(),
  };
}
