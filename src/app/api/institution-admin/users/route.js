import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
  requireInstitutionAdmin,
  getOwnedInstitution,
  resolveInstitutionMemberScope,
} from '@/lib/institution-admin';
import { hashPassword, validateEmail, validatePassword } from '@/lib/auth';
import { getPasswordPolicy } from '@/lib/system-settings';
import { normalizeOrcid } from '@/lib/orcid';
import { anonymizeExpiredDeletedUsers } from '@/lib/user-lifecycle';
import { withAdminAudit } from '@/lib/ops/audit';
import {
  INSTITUTION_LISTED_ACCOUNT_TYPES,
  INSTITUTION_MANAGEABLE_ACCOUNT_TYPES,
  SINGLE_NAME_ACCOUNT_TYPES,
  accountTypeLabel,
} from '@/lib/account-types';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MANAGEABLE_ACCOUNT_TYPES = INSTITUTION_MANAGEABLE_ACCOUNT_TYPES;
const LIST_ACCOUNT_TYPES = INSTITUTION_LISTED_ACCOUNT_TYPES;

function serializeUser(user) {
  return {
    id: user.id,
    givenName: user.givenName,
    familyName: user.familyName,
    email: user.email,
    accountType: user.accountType,
    status: user.status,
    emailVerified: user.emailVerified,
    orcidId: user.orcidId || null,
    primaryInstitution: user.primaryInstitution || null,
    secondaryInstitutionId: user.secondaryInstitutionId || null,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export async function GET(request) {
  try {
    const { user, error } = await requireInstitutionAdmin();
    if (error) return error;

    const institution = await getOwnedInstitution(user);
    if (!institution) {
      return NextResponse.json({ success: false, message: 'No institution found' }, { status: 404 });
    }

    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search')?.trim() || '';
    const status = searchParams.get('status') || '';
    const includeDeleted = searchParams.get('includeDeleted') === 'true';
    const accountType = searchParams.get('accountType') || '';
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(10, parseInt(searchParams.get('limit') || '25', 10) || 25));
    const sortBy = ['createdAt', 'givenName', 'familyName', 'email'].includes(searchParams.get('sortBy'))
      ? searchParams.get('sortBy')
      : 'createdAt';
    const sortOrder = searchParams.get('sortOrder') === 'asc' ? 'asc' : 'desc';

    const { memberWhere } = await resolveInstitutionMemberScope(institution);

    // Housekeeping: anonymise this institution's deleted users past the grace period.
    // (A daily cron at /api/cron/anonymize-deleted-users also does this globally.)
    try {
      await anonymizeExpiredDeletedUsers({ where: memberWhere });
    } catch (err) {
      console.error('Anonymisation sweep failed:', err);
    }

    const where = {
      AND: [memberWhere],
    };

    if (search) {
      where.AND.push({
        OR: [
          { givenName: { contains: search, mode: 'insensitive' } },
          { familyName: { contains: search, mode: 'insensitive' } },
          { email: { contains: search, mode: 'insensitive' } },
          { orcidId: { contains: search, mode: 'insensitive' } },
        ],
      });
    }

    if (status) {
      where.AND.push({ status });
    } else if (!includeDeleted) {
      where.AND.push({ status: { not: 'DELETED' } });
    }

    if (accountType && LIST_ACCOUNT_TYPES.includes(accountType)) {
      where.AND.push({ accountType });
    }

    const [total, users, statusGroups, typeGroups] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        select: {
          id: true,
          givenName: true,
          familyName: true,
          email: true,
          accountType: true,
          status: true,
          deletedAt: true,
          anonymizedAt: true,
          emailVerified: true,
          orcidId: true,
          primaryInstitution: true,
          secondaryInstitutionId: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { [sortBy]: sortOrder },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.user.groupBy({
        by: ['status'],
        where: memberWhere,
        _count: true,
      }),
      prisma.user.groupBy({
        by: ['accountType'],
        where: { AND: [memberWhere, { status: { not: 'DELETED' } }] },
        _count: true,
      }),
    ]);

    const countOf = (row) => (typeof row._count === 'number' ? row._count : row._count?._all || 0);

    const byStatus = { active: 0, pending: 0, inactive: 0, suspended: 0, deleted: 0 };
    for (const row of statusGroups) {
      const key = String(row.status).toLowerCase();
      if (key in byStatus) byStatus[key] = countOf(row);
    }

    const byAccountType = {
      researcher: 0,
      researchAdmin: 0,
      ethicsReviewer: 0,
      ethicsChair: 0,
      institutionAdmin: 0,
    };
    const typeKeys = {
      RESEARCHER: 'researcher',
      RESEARCH_ADMIN: 'researchAdmin',
      ETHICS_REVIEWER: 'ethicsReviewer',
      ETHICS_CHAIR: 'ethicsChair',
      INSTITUTION_ADMIN: 'institutionAdmin',
    };
    for (const row of typeGroups) {
      const key = typeKeys[row.accountType];
      if (key) byAccountType[key] = countOf(row);
    }

    return NextResponse.json({
      success: true,
      users,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
      stats: {
        byStatus,
        byAccountType,
      },
    });
  } catch (err) {
    console.error('Error fetching users:', err);
    return NextResponse.json(
      { success: false, message: 'Failed to fetch users' },
      { status: 500 }
    );
  }
}

async function handlePOST(request) {
  try {
    const { user, error } = await requireInstitutionAdmin();
    if (error) return error;

    const institution = await getOwnedInstitution(user);
    if (!institution) {
      return NextResponse.json({ success: false, message: 'No institution found' }, { status: 404 });
    }

    const body = await request.json();
    const accountType = body.accountType || 'RESEARCHER';
    const givenName = body.givenName?.trim();
    const familyName = body.familyName?.trim() || '';
    const email = body.email?.trim()?.toLowerCase();
    const password = body.password;

    if (!givenName || !email || !password) {
      return NextResponse.json(
        { success: false, message: 'Name, email, and password are required' },
        { status: 400 }
      );
    }

    if (!SINGLE_NAME_ACCOUNT_TYPES.includes(accountType) && !familyName) {
      return NextResponse.json(
        { success: false, message: 'First name, last name, email, and password are required' },
        { status: 400 }
      );
    }

    if (!EMAIL_REGEX.test(email) || !validateEmail(email)) {
      return NextResponse.json({ success: false, message: 'Invalid email format' }, { status: 400 });
    }

    const policyCheck = validatePassword(password, await getPasswordPolicy());
    if (!policyCheck.isValid) {
      return NextResponse.json(
        { success: false, message: policyCheck.message },
        { status: 400 }
      );
    }

    if (!MANAGEABLE_ACCOUNT_TYPES.includes(accountType)) {
      return NextResponse.json(
        {
          success: false,
          message: `Account type must be one of: ${MANAGEABLE_ACCOUNT_TYPES.map(accountTypeLabel).join(', ')}`,
        },
        { status: 400 }
      );
    }

    const orcid = normalizeOrcid(body.orcidId);
    if (orcid && orcid.error) {
      return NextResponse.json({ success: false, message: orcid.error }, { status: 400 });
    }
    if (accountType !== 'RESEARCHER' && orcid) {
      return NextResponse.json(
        { success: false, message: 'ORCID iD can only be set on researcher accounts' },
        { status: 400 }
      );
    }

    const existingEmail = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existingEmail) {
      return NextResponse.json({ success: false, message: 'Email already exists' }, { status: 400 });
    }

    if (orcid) {
      const existingOrcid = await prisma.user.findFirst({ where: { orcidId: orcid }, select: { id: true } });
      if (existingOrcid) {
        return NextResponse.json({ success: false, message: 'That ORCID iD is already in use' }, { status: 400 });
      }
    }

    const created = await prisma.user.create({
      data: {
        givenName,
        familyName,
        email,
        passwordHash: await hashPassword(password),
        accountType,
        status: 'ACTIVE',
        emailVerified: true,
        primaryInstitution: institution.name,
        secondaryInstitutionId: institution.id,
        institutionVerifiedAt: new Date(),
        institutionVerificationMethod: 'MANUAL',
        orcidId: accountType === 'RESEARCHER' ? orcid || null : null,
      },
    });

    return NextResponse.json({
      success: true,
      message: 'User created',
      user: serializeUser(created),
    }, { status: 201 });
  } catch (err) {
    console.error('Error creating user:', err);
    return NextResponse.json(
      { success: false, message: 'Failed to create user' },
      { status: 500 }
    );
  }
}

export const POST = withAdminAudit(handlePOST, { action: 'USER_CREATED', summary: ({ values }) => `Created a user account${values.accountType ? ` (${values.accountType})` : ''}`, targetType: 'User', captureValues: ['accountType'] });
