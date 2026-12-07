/**
 * Citation formatting: the original per-style functions, now backed by the style
 * registry in citationStyles.js (one implementation for the editor, the reference list,
 * the Bibliography Generator and Word imports).
 *
 * formatCitationX(citation, 'inline' | 'bibliography', number)
 */
import {
  CITATION_STYLES,
  formatInline,
  formatReference,
  sortReferences,
} from './citationStyles.js';

const make = (id) => (citation, type = 'inline', number = 1) => (
  type === 'inline' ? formatInline(citation, id, { number }).text : formatReference(citation, id)
);

export const formatCitationAPA = make('APA');
export const formatCitationMLA = make('MLA');
export const formatCitationChicago = make('Chicago');
export const formatCitationHarvard = make('Harvard');
export const formatCitationVancouver = make('Vancouver');
export const formatCitationIEEE = make('IEEE');
export const formatCitationAMA = make('AMA');

/** Any style by id. */
export const formatCitation = (citation, styleId, type = 'inline', number = 1) => make(styleId)(citation, type, number);

/** The available styles: { value, label, group }. */
export const getCitationStyles = () => CITATION_STYLES.map((s) => ({ value: s.id, label: s.label, group: s.group }));

/** A complete reference list as text, headed "References" (MLA: "Works Cited"). */
export const formatBibliography = (citations, style = 'APA') => {
  if (!citations || citations.length === 0) return '';
  const entries = sortReferences(citations, style).map((c) => formatReference(c, style));
  return `${style === 'MLA' ? 'Works Cited' : 'References'}\n\n${entries.join('\n\n')}`;
};
