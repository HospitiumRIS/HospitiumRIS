/**
 * What PATCH /api/manuscripts/[id] may change (#275).
 *
 * Only these fields, checked and cleaned; anything else (createdBy, importSource,
 * publishedPublicationId, wordCount, lastUpdatedBy, createdAt…) is refused rather than
 * written. The workflow stage has its own audited route.
 */
import { CITATION_STYLES } from '../utils/citationStyles.js';

const MAX = {
  title: 500,
  type: 100,
  field: 200,
  description: 20000,
  keyword: 100,
  keywords: 30,
  content: 10 * 1024 * 1024,
};

export const EDITABLE_FIELDS = ['title', 'type', 'field', 'description', 'keywords', 'content', 'citationStyle'];

const text = (v) => (v === null || v === undefined ? null : String(v).trim());

/**
 * @param body the parsed request body
 * @returns {{ data: object } | { error: string }}
 */
export function sanitizeManuscriptUpdate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Send the fields to update as a JSON object.' };
  if ('status' in body) return { error: 'Use POST /api/manuscripts/[manuscriptId]/status to change the workflow stage' };

  const refused = Object.keys(body).filter((k) => !EDITABLE_FIELDS.includes(k));
  if (refused.length) return { error: `These fields cannot be changed here: ${refused.join(', ')}` };

  const data = {};
  if ('title' in body) {
    const title = text(body.title);
    if (!title) return { error: 'The title cannot be empty.' };
    if (title.length > MAX.title) return { error: `The title is longer than ${MAX.title} characters.` };
    data.title = title;
  }
  if ('type' in body) {
    const type = text(body.type);
    if (!type) return { error: 'The manuscript type cannot be empty.' };
    if (type.length > MAX.type) return { error: 'The manuscript type is too long.' };
    data.type = type;
  }
  if ('field' in body) {
    const field = text(body.field);
    if (field && field.length > MAX.field) return { error: 'The research field is too long.' };
    data.field = field || null;
  }
  if ('description' in body) {
    const description = text(body.description);
    if (description && description.length > MAX.description) return { error: 'The description is too long.' };
    data.description = description || null;
  }
  if ('keywords' in body) {
    const list = Array.isArray(body.keywords) ? body.keywords : [];
    const keywords = [...new Set(list.map((k) => text(k)).filter(Boolean))];
    if (keywords.length > MAX.keywords) return { error: `Use at most ${MAX.keywords} keywords.` };
    if (keywords.some((k) => k.length > MAX.keyword)) return { error: 'A keyword is too long.' };
    data.keywords = keywords;
  }
  if ('content' in body) {
    if (typeof body.content !== 'string') return { error: 'The content must be text.' };
    if (body.content.length > MAX.content) return { error: 'The manuscript is too large to save.' };
    data.content = body.content;
  }
  if ('citationStyle' in body) {
    if (!CITATION_STYLES.some((style) => style.id === body.citationStyle)) return { error: 'Unknown citation style' };
    data.citationStyle = body.citationStyle;
  }
  if (!Object.keys(data).length) return { error: 'Nothing to update.' };
  return { data };
}

/** Words in HTML content. */
export function countWords(html = '') {
  const plain = String(html).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  return plain ? plain.split(' ').length : 0;
}
