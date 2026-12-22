/**
 * Custom forms (#255): loading a form's submitted responses for the research office.
 * Rules (columns, filters, export) live in responses.js.
 */
import { normalizeDefinition } from './definition.js';
import { filterRows, maySeeSensitive, responseColumns } from './responses.js';

/** The permissions of a user's account type (stored as a JSON string or array). */
export async function accountPermissions(prisma, user) {
  if (!user?.accountType || !prisma?.accountType) return [];
  const type = await prisma.accountType.findUnique({ where: { name: user.accountType }, select: { permissions: true } }).catch(() => null);
  let p = type?.permissions;
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch { p = []; } }
  return Array.isArray(p) ? p.map(String) : [];
}

/** May this user see answers to fields marked sensitive? */
export async function canSeeSensitive(prisma, user) {
  return maySeeSensitive(user, await accountPermissions(prisma, user));
}

const fullName = (u) => [u?.givenName, u?.familyName].filter(Boolean).join(' ').trim() || u?.email || '';

/**
 * Every submitted response to a form, newest first, with who gave it and the record it
 * belongs to. Also every version's definition (newest first) for the columns.
 * @returns { rows, definitions }
 */
export async function formResponseRows(prisma, formId) {
  const [responses, versions] = await Promise.all([
    prisma.formResponse.findMany({ where: { formId, submittedAt: { not: null } }, include: { formVersion: true }, orderBy: { submittedAt: 'desc' } }),
    prisma.formVersion.findMany({ where: { formId }, orderBy: { version: 'desc' }, select: { version: true, definition: true } }),
  ]);
  const whoId = (r) => (r.subjectType === 'STANDALONE' ? r.subjectId : r.updatedById || r.createdById);
  const ids = (type) => [...new Set(responses.filter((r) => r.subjectType === type).map((r) => r.subjectId))];
  const [users, proposals, ethics] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: [...new Set(responses.map(whoId).filter(Boolean))] } }, select: { id: true, givenName: true, familyName: true, email: true } }),
    ids('PROPOSAL').length ? prisma.proposal.findMany({ where: { id: { in: ids('PROPOSAL') } }, select: { id: true, title: true } }) : [],
    ids('ETHICS').length ? prisma.ethicsApplication.findMany({ where: { id: { in: ids('ETHICS') } }, select: { id: true, title: true } }) : [],
  ]);
  const userBy = new Map(users.map((u) => [u.id, u]));
  const records = new Map([...proposals.map((p) => [`PROPOSAL:${p.id}`, p]), ...ethics.map((e) => [`ETHICS:${e.id}`, e])]);
  const rows = responses.map((r) => {
    const u = userBy.get(whoId(r));
    const rec = records.get(`${r.subjectType}:${r.subjectId}`);
    return {
      id: r.id,
      subjectType: r.subjectType,
      subjectId: r.subjectId,
      submittedAt: r.submittedAt,
      version: r.version,
      who: { name: fullName(u), email: u?.email || '' },
      record: r.subjectType === 'STANDALONE' ? null : { type: r.subjectType, id: r.subjectId, title: rec?.title || '(deleted)' },
      definition: normalizeDefinition(r.formVersion.definition),
      answers: r.answers || {},
    };
  });
  return { rows, definitions: versions.map((v) => v.definition) };
}

/** Where the research office opens a response's record. */
export function recordHref(row) {
  if (row.subjectType === 'PROPOSAL') return `/institution/proposals/review/${row.subjectId}`;
  if (row.subjectType === 'ETHICS') return `/institution/ethics/review/${row.subjectId}`;
  return null;
}

/** Filters and search from a request's query (?filters=<json>&search=). */
export function readQuery(searchParams) {
  let filters = [];
  try { filters = JSON.parse(searchParams.get('filters') || '[]'); } catch { filters = []; }
  return { filters: Array.isArray(filters) ? filters.slice(0, 30) : [], search: String(searchParams.get('search') || '').slice(0, 200) };
}

/**
 * A form's responses as the user may see them, filtered: what the table and the
 * export both start from.
 */
export async function responseTable(prisma, { form, user, query }) {
  const includeSensitive = await canSeeSensitive(prisma, user);
  const { rows, definitions } = await formResponseRows(prisma, form.id);
  const columns = responseColumns(definitions, { includeSensitive });
  return { columns, includeSensitive, total: rows.length, rows: filterRows(rows, columns, query) };
}
