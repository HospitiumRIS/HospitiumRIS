import test from 'node:test';
import assert from 'node:assert/strict';
import { extractAuthors, markersToText, parseAuthorLine, parseAffiliationLine, splitName, sameName } from '../src/lib/author-import.js';

test('acceptance: 5 authors, numbered affiliations, a corresponding author and 2 ORCID iDs', () => {
  const html = [
    '<p>Justinah Kavata Maluni<sup>1,2</sup>, Joy Owango<sup>1</sup>, Peter K. Otieno<sup>2,3</sup>, Grace Wanjiru, MBChB, MMed<sup>3*</sup> and Ahmed bin Salim<sup>4</sup></p>',
    '<p><sup>1</sup> Training Centre in Communication, University of Nairobi, Nairobi, Kenya</p>',
    '<p><sup>2</sup> Department of Paediatrics, Kenyatta National Hospital, Nairobi, Kenya</p>',
    '<p><sup>3</sup> KEMRI-Wellcome Trust Research Programme, Kilifi, Kenya</p>',
    '<p><sup>4</sup> School of Public Health, Makerere University, Kampala, Uganda</p>',
    '<p>*Corresponding author: Grace Wanjiru, gwanjiru@kemri-wellcome.org</p>',
    '<p>ORCID iDs: Justinah Kavata Maluni https://orcid.org/0000-0002-1825-0097; Joy Owango 0000-0001-5109-3700</p>',
    '<h1>Abstract</h1><p>Background text with Smith, Jones and Lee.</p>',
  ].join('');
  const a = extractAuthors(html);
  assert.deepEqual(a.map((x) => x.name), ['Justinah Kavata Maluni', 'Joy Owango', 'Peter K. Otieno', 'Grace Wanjiru', 'Ahmed bin Salim']);
  assert.deepEqual(a[0].affiliations, ['Training Centre in Communication, University of Nairobi, Nairobi, Kenya', 'Department of Paediatrics, Kenyatta National Hospital, Nairobi, Kenya']);
  assert.deepEqual(a[2].affiliations.length, 2);
  assert.equal(a[3].corresponding, true);
  assert.equal(a.filter((x) => x.corresponding).length, 1);
  assert.equal(a[3].email, 'gwanjiru@kemri-wellcome.org');
  assert.equal(a[0].orcid, '0000-0002-1825-0097');
  assert.equal(a[1].orcid, '0000-0001-5109-3700');
  assert.equal(a[4].family, 'bin Salim');
  assert.equal(a[4].affiliations[0], 'School of Public Health, Makerere University, Kampala, Uganda');
});

test('unicode superscripts, lettered affiliations and a single block with line breaks', () => {
  const html = '<p>Justinah Kavata Maluni¹, Joy Owango¹²<br>¹ University of Nairobi, Kenya<br>² AfricArXiv, Nairobi, Kenya</p><p>Introduction</p>';
  const a = extractAuthors(html);
  assert.deepEqual(a.map((x) => x.family), ['Maluni', 'Owango']);
  assert.deepEqual(a[1].affiliations, ['University of Nairobi, Kenya', 'AfricArXiv, Nairobi, Kenya']);

  const lettered = extractAuthors('<p>Ann Achieng<sup>a</sup>, Ben Kamau<sup>b,*</sup></p><p><sup>a</sup>Moi University, Eldoret, Kenya</p><p><sup>b</sup>Aga Khan University Hospital, Nairobi</p><p>Email: bkamau@aku.edu</p><h2>Abstract</h2>');
  assert.deepEqual(lettered[1].affiliations, ['Aga Khan University Hospital, Nairobi']);
  assert.equal(lettered[1].corresponding, true);
  assert.equal(lettered[1].email, 'bkamau@aku.edu', 'the only email goes to the corresponding author');
});

test('an ORCID iD right after a name in the author line', () => {
  const people = parseAuthorLine(markersToText('Joy Owango<sup>1</sup> (https://orcid.org/0000-0001-5109-3700), Ann Achieng<sup>2</sup>'));
  assert.equal(people[0].orcid, '0000-0001-5109-3700');
  assert.deepEqual(people[0].affiliationRefs, [1]);
  assert.equal(people[1].orcid, null);
});

test('sentences and affiliation lines are not taken for author lines', () => {
  assert.deepEqual(parseAuthorLine('Neonatal mortality remains high in county hospitals.'), []);
  assert.deepEqual(parseAuthorLine('Department of Paediatrics, University of Nairobi'), []);
  assert.deepEqual(extractAuthors('<h1>Introduction</h1><p>Joy Owango, Ann Achieng</p>'), [], 'nothing before the first heading');
  assert.equal(parseAffiliationLine('1. Department of Paediatrics, University of Nairobi, Kenya.').ref, 1);
  assert.equal(parseAffiliationLine('Some sentence about nothing in particular'), null);
});

test('the document Author property is only a fallback', () => {
  const a = extractAuthors('<p>Some opening sentence that is not a list of names at all.</p><h1>Introduction</h1>', { documentAuthor: 'Joy Owango' });
  assert.equal(a.length, 1);
  assert.equal(a[0].fromProperties, true);
});

test('names: splitting and matching to users', () => {
  assert.deepEqual(splitName('Maluni JK'), { given: 'JK', family: 'Maluni' });
  assert.deepEqual(splitName('Owango, Joy'), { given: 'Joy', family: 'Owango' });
  assert.deepEqual(splitName('Johan van der Merwe'), { given: 'Johan', family: 'van der Merwe' });
  assert.ok(sameName({ given: 'Justinah Kavata', family: 'Maluni' }, { givenName: 'Justinah', familyName: 'Maluni' }));
  assert.ok(sameName({ given: 'JK', family: 'Maluni' }, { givenName: 'Justinah', familyName: 'Maluni' }));
  assert.ok(!sameName({ given: 'Joy', family: 'Maluni' }, { givenName: 'Justinah', familyName: 'Maluni' }));
  assert.ok(!sameName({ given: 'Joy', family: 'Owango' }, { givenName: 'Joy', familyName: 'Owino' }));
});

test('the references folder is shared with co-authors, not with its owner', async () => {
  const { shareReferenceFolder } = await import('../src/lib/manuscript-reference-folder.js');
  const upserts = [];
  const db = {
    manuscript: { findUnique: async () => ({ importSource: { referencesImport: { folderId: 'f1' } } }) },
    libraryFolder: { findUnique: async () => ({ id: 'f1', userId: 'owner' }) },
    libraryFolderShare: { upsert: async (args) => { upserts.push(args.create); } },
  };
  assert.equal(await shareReferenceFolder(db, 'm1', ['u2', 'owner', 'u2', null]), 1);
  assert.deepEqual(upserts, [{ folderId: 'f1', userId: 'u2', sharedById: 'owner', permission: 'CONTRIBUTOR' }]);
  const noFolder = { ...db, manuscript: { findUnique: async () => ({ importSource: {} }) } };
  assert.equal(await shareReferenceFolder(noFolder, 'm1', ['u2']), 0);
});

test('authors route and invitations are wired: creator only, users invited by account, folder shared on accept', async () => {
  const { readFileSync } = await import('node:fs');
  const route = readFileSync('src/app/api/manuscripts/[manuscriptId]/import/authors/route.js', 'utf8');
  assert.match(route, /manuscript\.createdBy !== auth\.user\.id/);
  assert.match(route, /workflowMeta: \{ \.\.\.\(manuscript\.workflowMeta \|\| \{\}\), authors: list \}/);
  assert.ok(!/email: u\.email/.test(route), 'matched users\' emails are not sent to the browser');
  const invitations = readFileSync('src/app/api/manuscripts/invitations/route.js', 'utf8');
  assert.match(invitations, /inviteeUserId \? null : getInstitutionalEmailError\(email\)/);
  assert.match(invitations, /if \(orcidId && !invitedUserId\)/);
  const respond = readFileSync('src/app/api/manuscripts/invitations/[invitationId]/respond/route.js', 'utf8');
  assert.match(respond, /shareReferenceFolder\(prisma, invitation\.manuscriptId, \[userId\]\)/);
});
