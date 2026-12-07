import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getUserId } from '../../../../lib/auth-server.js';
import { sendCollaborationInviteEmail } from '../../../../lib/email.js';
import { getInstitutionalEmailError, normalizeEmail } from '../../../../lib/institutional-email.js';


/**
 * Send manuscript collaboration invitation
 * POST /api/manuscripts/invitations
 */
export async function POST(request) {
  try {
    const userId = await getUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 }
      );
    }

    const {
      manuscriptId,
      orcidId,
      email: requestedEmail,
      givenName,
      familyName,
      affiliation,
      role = 'CONTRIBUTOR',
      message,
      // A Hospitium user picked by account (#272): their email is used without being shown
      inviteeUserId
    } = await request.json();

    let email = requestedEmail;
    let invitee = null;
    if (inviteeUserId) {
      invitee = await prisma.user.findUnique({ where: { id: String(inviteeUserId) }, select: { email: true, givenName: true, familyName: true, orcidGivenNames: true, orcidFamilyName: true, primaryInstitution: true } });
      if (!invitee) {
        return NextResponse.json({ error: 'That researcher was not found' }, { status: 404 });
      }
      email = invitee.email;
    }

    // Validate required fields
    if (!manuscriptId) {
      return NextResponse.json(
        { error: 'Manuscript ID is required' },
        { status: 400 }
      );
    }

    const emailError = inviteeUserId ? null : getInstitutionalEmailError(email);
    if (emailError) {
      return NextResponse.json(
        { error: emailError },
        { status: 400 }
      );
    }

    // Verify user has permission to invite to this manuscript
    const manuscript = await prisma.manuscript.findFirst({
      where: {
        id: manuscriptId,
        OR: [
          { createdBy: userId },
          {
            collaborators: {
              some: {
                userId: userId,
                canInvite: true
              }
            }
          }
        ]
      },
      include: {
        creator: true,
        collaborators: {
          include: {
            user: true
          }
        }
      }
    });

    if (!manuscript) {
      return NextResponse.json(
        { error: 'Manuscript not found or insufficient permissions' },
        { status: 404 }
      );
    }

    let invitedUserId = inviteeUserId ? String(inviteeUserId) : null;
    const inviteeEmail = normalizeEmail(email);
    let inviteeGivenName = givenName;
    let inviteeFamilyName = familyName;
    let inviteeAffiliation = affiliation;
    let isExistingUser = false;
    if (invitee) {
      inviteeGivenName = invitee.givenName || invitee.orcidGivenNames || givenName;
      inviteeFamilyName = invitee.familyName || invitee.orcidFamilyName || familyName;
      inviteeAffiliation = invitee.primaryInstitution || affiliation;
      isExistingUser = true;
    }

    // Check if user exists by ORCID ID
    if (orcidId && !invitedUserId) {
      const existingUser = await prisma.user.findFirst({
        where: { orcidId: orcidId }
      });

      if (existingUser) {
        invitedUserId = existingUser.id;
        inviteeGivenName = existingUser.givenName || existingUser.orcidGivenNames || givenName;
        inviteeFamilyName = existingUser.familyName || existingUser.orcidFamilyName || familyName;
        inviteeAffiliation = existingUser.primaryInstitution || affiliation;
        isExistingUser = true;
        console.log(`✅ Found existing user by ORCID: ${existingUser.id} (${existingUser.email})`);
      }
    }

    // If not found by ORCID, check by the institution email the invite will be sent to
    if (!invitedUserId && inviteeEmail) {
      const existingUser = await prisma.user.findFirst({
        where: { email: { equals: inviteeEmail, mode: 'insensitive' } }
      });

      if (existingUser) {
        invitedUserId = existingUser.id;
        inviteeGivenName = existingUser.givenName || existingUser.orcidGivenNames || givenName;
        inviteeFamilyName = existingUser.familyName || existingUser.orcidFamilyName || familyName;
        inviteeAffiliation = existingUser.primaryInstitution || affiliation;
        isExistingUser = true;
        console.log(`✅ Found existing user by email: ${existingUser.id} (${existingUser.email})`);
      }
    }

    // Check if invitation already exists
    const existingInvitation = await prisma.manuscriptInvitation.findFirst({
      where: {
        manuscriptId,
        OR: [
          orcidId ? { orcidId: orcidId } : null,
          inviteeEmail ? { email: inviteeEmail } : null,
          invitedUserId ? { invitedUserId: invitedUserId } : null
        ].filter(Boolean),
        status: 'PENDING'
      }
    });

    if (existingInvitation) {
      return NextResponse.json(
        { error: 'Invitation already sent to this researcher' },
        { status: 409 }
      );
    }

    // Check if researcher is already a collaborator
    if (invitedUserId) {
      const existingCollaborator = await prisma.manuscriptCollaborator.findFirst({
        where: {
          manuscriptId,
          userId: invitedUserId
        }
      });

      if (existingCollaborator) {
        return NextResponse.json(
          { error: 'This researcher is already a collaborator on this manuscript' },
          { status: 409 }
        );
      }
    }

    // Create invitation
    const invitation = await prisma.manuscriptInvitation.create({
      data: {
        manuscriptId,
        invitedBy: userId,
        invitedUserId,
        orcidId,
        email: inviteeEmail,
        givenName: inviteeGivenName,
        familyName: inviteeFamilyName,
        affiliation: inviteeAffiliation,
        role,
        message,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30 days
      }
    });

    // Get inviter details
    const inviter = await prisma.user.findUnique({
      where: { id: userId }
    });
    const inviterName = `${inviter.givenName} ${inviter.familyName}`;
    const inviteeName = `${inviteeGivenName} ${inviteeFamilyName}`;

    // Create notification for the invitee if they exist in the system
    if (invitedUserId) {
      // Determine if this is a proposal or manuscript based on type
      const isProposal = manuscript.type?.toLowerCase().includes('proposal');
      const documentType = isProposal ? 'research proposal' : 'manuscript';
      
      await prisma.notification.create({
        data: {
          userId: invitedUserId,
          manuscriptId,
          type: 'COLLABORATION_INVITATION',
          title: isProposal ? 'Research Proposal Invitation' : 'Manuscript Collaboration Invitation',
          message: `${inviterName} has invited you to collaborate on the ${documentType} "${manuscript.title}" as ${role}`,
          data: {
            invitationId: invitation.id,
            inviterName: inviterName,
            manuscriptTitle: manuscript.title,
            role: role,
            action: 'pending', // Can be used to show accept/decline buttons
            documentType: documentType
          }
        }
      });
      console.log(`🔔 Created notification for existing user ${invitedUserId}`);
    }

    const isProposal = manuscript.type?.toLowerCase().includes('proposal');
    const emailResult = await sendCollaborationInviteEmail({
      inviteeEmail,
      inviteeName,
      inviterName,
      manuscriptTitle: manuscript.title,
      role,
      message,
      invitationToken: invitation.token,
      type: isProposal ? 'proposal' : 'manuscript',
      isExistingUser
    });

    if (!emailResult.success) {
      console.error(`📧 Failed to send invitation email to ${inviteeEmail}:`, emailResult.error);
    }

    console.log(`✅ INVITATION CREATED SUCCESSFULLY:`, {
      invitationId: invitation.id,
      manuscriptId: manuscriptId,
      inviterUserId: userId,
      inviteeDetails: {
        orcidId: orcidId,
        email: inviteeEmail,
        name: inviteeName,
        isExistingUser
      },
      notificationCreated: !!invitedUserId,
      emailSent: emailResult.success
    });

    return NextResponse.json({
      success: true,
      data: {
        invitation: {
          id: invitation.id,
          orcidId: invitation.orcidId,
          email: invitation.email,
          givenName: invitation.givenName,
          familyName: invitation.familyName,
          affiliation: invitation.affiliation,
          role: invitation.role,
          status: invitation.status,
          expiresAt: invitation.expiresAt,
          isExistingUser,
          emailSent: emailResult.success
        }
      },
      message: isExistingUser
        ? `Invitation sent to ${inviteeEmail}. ${inviteeName} will also see it in their account notifications.`
        : `Invitation sent to ${inviteeEmail}. They will receive a link to create an account if they do not have one yet.`
    });

  } catch (error) {
    console.error('Error creating manuscript invitation:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

/**
 * Get manuscript invitations
 * GET /api/manuscripts/invitations?manuscriptId=xxx
 */
export async function GET(request) {
  try {
    const userId = await getUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const manuscriptId = searchParams.get('manuscriptId');

    if (!manuscriptId) {
      return NextResponse.json(
        { error: 'Manuscript ID is required' },
        { status: 400 }
      );
    }

    // Verify user has permission to view invitations
    const manuscript = await prisma.manuscript.findFirst({
      where: {
        id: manuscriptId,
        OR: [
          { createdBy: userId },
          {
            collaborators: {
              some: {
                userId: userId
              }
            }
          }
        ]
      }
    });

    if (!manuscript) {
      return NextResponse.json(
        { error: 'Manuscript not found or insufficient permissions' },
        { status: 404 }
      );
    }

    // Get invitations
    const invitations = await prisma.manuscriptInvitation.findMany({
      where: {
        manuscriptId
      },
      include: {
        inviter: {
          select: {
            id: true,
            givenName: true,
            familyName: true,
            email: true
          }
        },
        invitedUser: {
          select: {
            id: true,
            givenName: true,
            familyName: true,
            email: true,
            orcidId: true
          }
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });

    return NextResponse.json({
      success: true,
      data: invitations
    });

  } catch (error) {
    console.error('Error fetching manuscript invitations:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
