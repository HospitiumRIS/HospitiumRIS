import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  INSTITUTION_LISTED_ACCOUNT_TYPES,
  INSTITUTION_MANAGEABLE_ACCOUNT_TYPES,
  SINGLE_NAME_ACCOUNT_TYPES,
  accountTypeLabel,
  dashboardRouteFor,
  isEthicsAccountType,
} from '../src/lib/account-types.js';
import { canAccessEthicsApplication, canModifyEthicsApplication } from '../src/lib/ethics-access.js';

describe('ethics account types', () => {
  it('both ethics accounts sign in to /reviewer', () => {
    assert.equal(dashboardRouteFor('ETHICS_REVIEWER'), '/reviewer');
    assert.equal(dashboardRouteFor('ETHICS_CHAIR'), '/reviewer');
  });

  it('other accounts keep their dashboards', () => {
    assert.equal(dashboardRouteFor('RESEARCHER'), '/researcher');
    assert.equal(dashboardRouteFor('RESEARCH_ADMIN'), '/institution');
    assert.equal(dashboardRouteFor('INSTITUTION_ADMIN'), '/institution-admin');
    assert.equal(dashboardRouteFor('FOUNDATION_ADMIN'), '/foundation');
    assert.equal(dashboardRouteFor('GLOBAL_ADMIN'), '/global-admin');
    assert.equal(dashboardRouteFor('OPERATIONS'), '/dashboard');
    assert.equal(dashboardRouteFor(undefined), '/dashboard');
  });

  it('labels', () => {
    assert.equal(accountTypeLabel('ETHICS_REVIEWER'), 'Ethics Reviewer');
    assert.equal(accountTypeLabel('ETHICS_CHAIR'), 'Head of Ethics');
    assert.equal(accountTypeLabel('SOMETHING_NEW'), 'SOMETHING NEW');
  });

  it('institution admins manage both ethics accounts but not other admins', () => {
    assert.ok(INSTITUTION_MANAGEABLE_ACCOUNT_TYPES.includes('ETHICS_REVIEWER'));
    assert.ok(INSTITUTION_MANAGEABLE_ACCOUNT_TYPES.includes('ETHICS_CHAIR'));
    assert.ok(!INSTITUTION_MANAGEABLE_ACCOUNT_TYPES.includes('INSTITUTION_ADMIN'));
    assert.ok(!INSTITUTION_MANAGEABLE_ACCOUNT_TYPES.includes('GLOBAL_ADMIN'));
    assert.ok(INSTITUTION_LISTED_ACCOUNT_TYPES.includes('INSTITUTION_ADMIN'));
  });

  it('ethics accounts are people: they need a first and last name', () => {
    assert.ok(!SINGLE_NAME_ACCOUNT_TYPES.includes('ETHICS_REVIEWER'));
    assert.ok(!SINGLE_NAME_ACCOUNT_TYPES.includes('ETHICS_CHAIR'));
    assert.ok(isEthicsAccountType('ETHICS_CHAIR'));
    assert.ok(!isEthicsAccountType('RESEARCH_ADMIN'));
  });
});

// Applicants and their institutions: u-a1 belongs to inst-A, u-b1 to inst-B.
const owners = {
  'u-a1': { secondaryInstitutionId: 'inst-A', institution: null },
  'u-b1': { secondaryInstitutionId: 'inst-B', institution: null },
};
const prisma = {
  user: { findUnique: async ({ where }) => owners[where.id] || null },
};
const protocolA = { id: 'eth-A', userId: 'u-a1' };
const protocolB = { id: 'eth-B', userId: 'u-b1' };

const account = (accountType, institutionId = 'inst-A', id = `x-${accountType}`) => ({
  id,
  accountType,
  secondaryInstitutionId: institutionId,
});

describe('ethics protocol access for ethics accounts', () => {
  it('Head of Ethics sees protocols in their own institution only', async () => {
    const chair = account('ETHICS_CHAIR');
    assert.equal(await canAccessEthicsApplication(prisma, chair, protocolA), true);
    assert.equal(await canAccessEthicsApplication(prisma, chair, protocolB), false);
  });

  it('Head of Ethics with no institution sees nothing', async () => {
    const chair = account('ETHICS_CHAIR', null);
    assert.equal(await canAccessEthicsApplication(prisma, chair, protocolA), false);
  });

  it('Ethics Reviewers see no protocol they are not assigned to', async () => {
    const reviewer = account('ETHICS_REVIEWER');
    assert.equal(await canAccessEthicsApplication(prisma, reviewer, protocolA), false);
    assert.equal(await canAccessEthicsApplication(prisma, reviewer, protocolB), false);
  });

  it('neither ethics account can edit a protocol', async () => {
    assert.equal(await canModifyEthicsApplication(prisma, account('ETHICS_CHAIR'), protocolA), false);
    assert.equal(await canModifyEthicsApplication(prisma, account('ETHICS_REVIEWER'), protocolA), false);
  });

  it('existing access is unchanged', async () => {
    assert.equal(await canAccessEthicsApplication(prisma, account('RESEARCH_ADMIN'), protocolA), true);
    assert.equal(await canAccessEthicsApplication(prisma, account('RESEARCH_ADMIN'), protocolB), false);
    assert.equal(await canAccessEthicsApplication(prisma, account('RESEARCHER'), protocolA), false);
    assert.equal(await canAccessEthicsApplication(prisma, account('GLOBAL_ADMIN', null), protocolB), true);
    assert.equal(await canAccessEthicsApplication(prisma, { id: 'u-a1', accountType: 'RESEARCHER' }, protocolA), true);
  });
});
