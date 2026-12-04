import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import prisma from '../src/lib/prisma.js';
import { canReadTrainingMaterial, canReadTrainingCertificate } from '../src/lib/training-access.js';

describe('canReadTrainingMaterial', () => {
  const training = { id: 't1', institutionId: 'inst-a', status: 'PUBLISHED', openToOtherInstitutions: false };

  it('allows public materials for same-tenant researchers', async () => {
    const user = { id: 'u1', accountType: 'RESEARCHER', secondaryInstitutionId: 'inst-a' };
    const material = { trainingId: 't1', accessLevel: 'PUBLIC', training };
    assert.equal(await canReadTrainingMaterial(user, material), true);
  });

  it('denies registered-only materials without registration', async () => {
    const user = { id: 'u1', accountType: 'RESEARCHER', secondaryInstitutionId: 'inst-a' };
    const material = { trainingId: 't1', accessLevel: 'REGISTERED_ONLY', training };
    // No registration on file (stubbed so the test needs no database).
    const delegate = prisma.trainingRegistration;
    const original = delegate.findUnique;
    delegate.findUnique = async () => null;
    try {
      assert.equal(await canReadTrainingMaterial(user, material), false);
    } finally {
      delegate.findUnique = original;
    }
  });
});

describe('canReadTrainingCertificate', () => {
  const training = { id: 't1', institutionId: 'inst-a', status: 'PUBLISHED', openToOtherInstitutions: false };

  it('allows certificate owner', async () => {
    const user = { id: 'u1', accountType: 'RESEARCHER', secondaryInstitutionId: 'inst-a' };
    const certificate = { userId: 'u1', training };
    assert.equal(await canReadTrainingCertificate(user, certificate), true);
  });

  it('denies other users in same tenant', async () => {
    const user = { id: 'u2', accountType: 'RESEARCHER', secondaryInstitutionId: 'inst-a' };
    const certificate = { userId: 'u1', training };
    assert.equal(await canReadTrainingCertificate(user, certificate), false);
  });
});
