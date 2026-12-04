import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  VULNERABLE_OTHER,
  involvesVulnerableGroups,
  resolvePrincipalInvestigator,
  vulnerableGroupsToForm,
} from '../src/lib/ethics-form.js';

const user = { givenName: 'Justinah', familyName: 'Maluni', email: 'pi@example.org' };

describe('resolvePrincipalInvestigator', () => {
  it('uses the signed-in user\'s name for "use my profile"', () => {
    assert.equal(resolvePrincipalInvestigator({ piOption: 'useProfile', principalInvestigator: '' }, user), 'Justinah Maluni');
  });

  it('keeps the name entered for another PI', () => {
    assert.equal(resolvePrincipalInvestigator({ piOption: 'searchOther', principalInvestigator: 'Dr A. Other' }, user), 'Dr A. Other');
  });

  it('never stores the "Current User" placeholder', () => {
    for (const data of [
      { piOption: 'useProfile', principalInvestigator: '' },
      { piOption: 'searchOther', principalInvestigator: 'Dr A. Other' },
      { piOption: 'searchOther', principalInvestigator: '' },
    ]) {
      assert.notEqual(resolvePrincipalInvestigator(data, user), 'Current User');
    }
  });

  it('falls back to the email when the profile has no name', () => {
    assert.equal(resolvePrincipalInvestigator({ piOption: 'useProfile' }, { email: 'pi@example.org' }), 'pi@example.org');
  });
});

describe('vulnerable groups', () => {
  it('reads checkbox selections as yes/no', () => {
    assert.equal(involvesVulnerableGroups(['Children (under 18)']), true);
    assert.equal(involvesVulnerableGroups(['None']), false);
    assert.equal(involvesVulnerableGroups([]), false);
    assert.equal(involvesVulnerableGroups(undefined), false);
  });

  it('round-trips a stored flag through the edit form unchanged', () => {
    for (const flag of [true, false]) {
      assert.equal(involvesVulnerableGroups(vulnerableGroupsToForm(flag)), flag);
    }
    assert.deepEqual(vulnerableGroupsToForm(true), [VULNERABLE_OTHER]);
  });
});
