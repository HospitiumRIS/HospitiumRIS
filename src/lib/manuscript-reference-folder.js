/**
 * The library folder that a Word import put its references in (#271) is shared with
 * the manuscript's co-authors (#272): when they accept an invitation, and with anyone
 * already on the manuscript when the references are imported.
 *
 * db is the Prisma client (passed in so this can be tested).
 */
export async function shareReferenceFolder(db, manuscriptId, userIds = []) {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!manuscriptId || !ids.length) return 0;
  const manuscript = await db.manuscript.findUnique({ where: { id: manuscriptId }, select: { importSource: true } });
  const folderId = manuscript?.importSource?.referencesImport?.folderId;
  if (!folderId) return 0;
  const folder = await db.libraryFolder.findUnique({ where: { id: folderId }, select: { id: true, userId: true } });
  if (!folder) return 0;
  let shared = 0;
  for (const userId of ids) {
    if (userId === folder.userId) continue;
    await db.libraryFolderShare.upsert({
      where: { folderId_userId: { folderId: folder.id, userId } },
      create: { folderId: folder.id, userId, sharedById: folder.userId, permission: 'CONTRIBUTOR' },
      update: {},
    });
    shared += 1;
  }
  return shared;
}
