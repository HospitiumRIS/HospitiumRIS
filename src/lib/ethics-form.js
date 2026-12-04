/**
 * Pure helpers shared by the ethics application create/edit forms and their API routes.
 * No database or framework imports, so they can be unit tested with `node --test`.
 */

/**
 * Checkbox shown for applications whose vulnerable-group flag is set. The database keeps
 * only a yes/no flag, not which groups were ticked, so an edit form loaded from a "yes"
 * record ticks this box to keep the answer as "yes" until the researcher changes it.
 */
export const VULNERABLE_OTHER = 'Other (see justification)';

/** The researcher's display name from their profile, or '' when it has none. */
export function profileName(user) {
  return `${user?.givenName || ''} ${user?.familyName || ''}`.trim();
}

/**
 * The principal investigator to store for a new application: the signed-in user's own name
 * when the form says "use my profile", otherwise the name typed or picked on the form.
 */
export function resolvePrincipalInvestigator(data, user) {
  if (data?.piOption === 'useProfile') {
    return profileName(user) || user?.email || '';
  }
  return (data?.principalInvestigator || '').trim();
}

/** Whether the form's vulnerable-group checkboxes amount to "yes, vulnerable groups are involved". */
export function involvesVulnerableGroups(selected) {
  return Array.isArray(selected) && selected.length > 0 && !selected.includes('None');
}

/** Form checkboxes for a stored vulnerable-group flag (the inverse of involvesVulnerableGroups). */
export function vulnerableGroupsToForm(flag) {
  return flag ? [VULNERABLE_OTHER] : ['None'];
}
