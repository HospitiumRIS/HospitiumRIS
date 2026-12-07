import { NextResponse } from 'next/server';
import { CITATION_STYLES } from '@/utils/citationStyles';
import prisma from '@/lib/prisma';
import { getUserId } from '../../../../lib/auth-server.js';


/**
 * Get a specific manuscript by ID
 * GET /api/manuscripts/[manuscriptId]
 */
export async function GET(request, { params }) {
  try {
    const userId = await getUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 }
      );
    }

    // In Next.js 15+, params is a Promise
    const resolvedParams = await params;
    const { manuscriptId } = resolvedParams;

    if (!manuscriptId) {
      return NextResponse.json(
        { error: 'Manuscript ID is required' },
        { status: 400 }
      );
    }

    // Get manuscript with permission check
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
      },
      include: {
        creator: {
          select: {
            id: true,
            givenName: true,
            familyName: true,
            email: true,
            orcidId: true
          }
        },
        collaborators: {
          include: {
            user: {
              select: {
                id: true,
                givenName: true,
                familyName: true,
                email: true,
                orcidId: true
              }
            }
          }
        },
        _count: {
          select: {
            citations: true,
            collaborators: true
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

    // Determine current user's permissions
    const isCreator = manuscript.createdBy === userId;
    const currentUserCollaborator = manuscript.collaborators.find(c => c.userId === userId);
    
    // Creator has all permissions, collaborators have their specific permissions
    const userPermissions = {
      canEdit: isCreator || currentUserCollaborator?.canEdit || false,
      canInvite: isCreator || currentUserCollaborator?.canInvite || false,
      canDelete: isCreator || currentUserCollaborator?.canDelete || false,
      isCreator: isCreator,
      role: isCreator ? 'OWNER' : (currentUserCollaborator?.role || 'VIEWER')
    };

    return NextResponse.json({
      success: true,
      data: {
        id: manuscript.id,
        title: manuscript.title,
        type: manuscript.type,
        field: manuscript.field,
        description: manuscript.description,
        keywords: manuscript.keywords || [],
        status: manuscript.status,
        content: manuscript.content || '',
        wordCount: manuscript.wordCount || 0,
        createdAt: manuscript.createdAt,
        updatedAt: manuscript.updatedAt,
        lastSaved: manuscript.lastSaved,
        creator: manuscript.creator,
        createdBy: manuscript.createdBy,
        collaborators: manuscript.collaborators,
        citationCount: manuscript._count.citations,
        collaboratorCount: manuscript._count.collaborators,
        userPermissions: userPermissions
      }
    });

  } catch (error) {
    console.error('Error fetching manuscript:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}


/**
 * Update a specific manuscript
 * PATCH /api/manuscripts/[manuscriptId]
 */
export async function PATCH(request, { params }) {
  try {
    const userId = await getUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 }
      );
    }

    // In Next.js 15+, params is a Promise
    const resolvedParams = await params;
    const { manuscriptId } = resolvedParams;

    if (!manuscriptId) {
      return NextResponse.json(
        { error: 'Manuscript ID is required' },
        { status: 400 }
      );
    }

    const updateData = await request.json();

    if (updateData.keywords !== undefined) {
      updateData.keywords = Array.isArray(updateData.keywords)
        ? updateData.keywords.map((keyword) => String(keyword).trim()).filter(Boolean)
        : [];
    }

    if (updateData.description !== undefined) {
      updateData.description = updateData.description?.trim() || null;
    }

    // Only the styles the editor knows
    if (updateData.citationStyle !== undefined) {
      const known = CITATION_STYLES.some((style) => style.id === updateData.citationStyle);
      if (!known) {
        return NextResponse.json({ error: 'Unknown citation style' }, { status: 400 });
      }
    }

    // Lifecycle transitions are validated and audited by the status route
    if ('status' in updateData) {
      return NextResponse.json(
        { error: 'Use POST /api/manuscripts/[manuscriptId]/status to change the workflow stage' },
        { status: 400 }
      );
    }

    // Verify user has permission to update
    const manuscript = await prisma.manuscript.findFirst({
      where: {
        id: manuscriptId,
        OR: [
          { createdBy: userId },
          {
            collaborators: {
              some: {
                userId: userId,
                canEdit: true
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

    // Calculate word count if content is being updated
    let wordCount = manuscript.wordCount;
    if (updateData.content !== undefined) {
      // Simple word count calculation (remove HTML tags and count words)
      const textContent = updateData.content
        .replace(/<[^>]*>/g, '') // Remove HTML tags
        .replace(/\s+/g, ' ') // Normalize whitespace
        .trim();
      wordCount = textContent ? textContent.split(' ').length : 0;
    }

    // Prepare update data
    const baseUpdateData = {
      ...updateData,
      wordCount: wordCount,
      lastSaved: new Date(),
      updatedAt: new Date()
    };

    // Try to update with lastUpdatedBy, fall back without it if field doesn't exist
    let updatedManuscript;
    try {
      updatedManuscript = await prisma.manuscript.update({
        where: {
          id: manuscriptId
        },
        data: {
          ...baseUpdateData,
          lastUpdatedBy: userId // Track who made this update
        },
        include: {
          creator: {
            select: {
              id: true,
              givenName: true,
              familyName: true,
              email: true
            }
          }
        }
      });
    } catch (updateError) {
      // If lastUpdatedBy field doesn't exist (Prisma not regenerated), try without it
      console.warn('Failed to update with lastUpdatedBy, trying without:', updateError.message);
      updatedManuscript = await prisma.manuscript.update({
        where: {
          id: manuscriptId
        },
        data: baseUpdateData,
        include: {
          creator: {
            select: {
              id: true,
              givenName: true,
              familyName: true,
              email: true
            }
          }
        }
      });
    }

    return NextResponse.json({
      success: true,
      data: {
        id: updatedManuscript.id,
        title: updatedManuscript.title,
        type: updatedManuscript.type,
        field: updatedManuscript.field,
        description: updatedManuscript.description,
        keywords: updatedManuscript.keywords || [],
        status: updatedManuscript.status,
        content: updatedManuscript.content,
        wordCount: updatedManuscript.wordCount,
        createdAt: updatedManuscript.createdAt,
        updatedAt: updatedManuscript.updatedAt,
        lastSaved: updatedManuscript.lastSaved,
        creator: updatedManuscript.creator
      },
      message: 'Manuscript saved successfully'
    });

  } catch (error) {
    console.error('Error updating manuscript:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

/**
 * Delete a specific manuscript
 * DELETE /api/manuscripts/[manuscriptId]
 */
export async function DELETE(request, { params }) {
  try {
    const userId = await getUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'Authentication required' },
        { status: 401 }
      );
    }

    // In Next.js 15+, params is a Promise
    const resolvedParams = await params;
    const { manuscriptId } = resolvedParams;

    if (!manuscriptId) {
      return NextResponse.json(
        { error: 'Manuscript ID is required' },
        { status: 400 }
      );
    }

    // Verify user has permission to delete (only creator or collaborators with delete permission)
    const manuscript = await prisma.manuscript.findFirst({
      where: {
        id: manuscriptId,
        OR: [
          { createdBy: userId },
          {
            collaborators: {
              some: {
                userId: userId,
                canDelete: true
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

    // Delete the manuscript (cascading deletes will handle related records)
    await prisma.manuscript.delete({
      where: {
        id: manuscriptId
      }
    });

    return NextResponse.json({
      success: true,
      message: 'Manuscript deleted successfully'
    });

  } catch (error) {
    console.error('Error deleting manuscript:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
