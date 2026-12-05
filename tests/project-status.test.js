import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PROJECT_STATUSES, checkProjectStatusChange, projectStatusOf } from '../src/lib/project-status.js';

const researcher = { id: 'r', accountType: 'RESEARCHER' };
const office = { id: 'o', accountType: 'RESEARCH_ADMIN' };
const approved = { status: 'APPROVED' };

describe('project status is separate from review status', () => {
  it('shows the review state until approved, then the project status', () => {
    assert.equal(projectStatusOf({ status: 'DRAFT' }), 'Planning');
    assert.equal(projectStatusOf({ status: 'REVISION_REQUESTED' }), 'Planning');
    assert.equal(projectStatusOf({ status: 'UNDER_REVIEW' }), 'Review');
    assert.equal(projectStatusOf({ status: 'REJECTED' }), 'Not approved');
    assert.equal(projectStatusOf({ status: 'APPROVED' }), 'Active');
    assert.equal(projectStatusOf({ status: 'APPROVED', projectStatus: 'On Hold' }), 'On Hold');
    assert.deepEqual(PROJECT_STATUSES, ['Active', 'On Hold', 'Completed']);
  });

  it('only the project team or the office, only on approved projects, only project statuses', () => {
    assert.equal(checkProjectStatusChange(researcher, approved, 'Completed', { inScope: false, involved: true }).status, 404);
    assert.equal(checkProjectStatusChange(researcher, approved, 'Completed', { inScope: true, involved: false }).status, 403);
    assert.equal(checkProjectStatusChange(researcher, { status: 'UNDER_REVIEW' }, 'Active', { inScope: true, involved: true }).status, 409);
    assert.equal(checkProjectStatusChange(researcher, { status: 'DRAFT' }, 'Active', { inScope: true, involved: true }).status, 409, 'a researcher cannot approve their own proposal');
    assert.equal(checkProjectStatusChange(researcher, approved, 'Review', { inScope: true, involved: true }).status, 400);
    assert.equal(checkProjectStatusChange(researcher, approved, 'On Hold', { inScope: true, involved: true }).ok, true);
    assert.equal(checkProjectStatusChange(office, approved, 'Completed', { inScope: true, involved: false }).ok, true);
  });

  it('the route checks the session and access, and never writes the review status', () => {
    const src = readFileSync('src/app/api/proposals/[id]/status/route.js', 'utf8');
    assert.match(src, /requireAuth\(request\)/);
    assert.match(src, /canAccessProposal\(user, proposal\)/);
    assert.match(src, /checkProjectStatusChange/);
    assert.doesNotMatch(src, /data: \{[^}]*\bstatus:/);
    assert.doesNotMatch(src, /otherRelatedFiles/);
  });
});
