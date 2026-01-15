import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth-utils";
import prisma from "@/lib/prisma";

/**
 * GET - Fetch all groups for the authenticated user
 */
export async function GET() {
  try {
    const session = await auth();

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Get groups where user is a member with member counts
    const groups = await prisma.group.findMany({
      where: {
        members: {
          some: {
            userId: session.user.id,
          },
        },
      },
      include: {
        _count: {
          select: {
            members: true,
          },
        },
      },
    });

    // Transform to match expected format
    const formattedGroups = groups.map((group) => ({
      id: group.id,
      name: group.name,
      description: group.description,
      created_by: group.createdBy,
      created_at: group.createdAt,
      updated_at: group.updatedAt,
      member_count: group._count.members,
    }));

    return NextResponse.json({
      success: true,
      groups: formattedGroups,
    });
  } catch (error) {
    console.error("Error in groups API:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * POST - Create a new group
 */
export async function POST(request: NextRequest) {
  try {
    const session = await auth();

    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { name, description, memberIds } = body;

    // Validate input
    if (!name || !name.trim()) {
      return NextResponse.json(
        { error: "Group name is required" },
        { status: 400 }
      );
    }

    // Create the group with Prisma
    const group = await prisma.group.create({
      data: {
        id: `group_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        name: name.trim(),
        description: description?.trim() || null,
        createdBy: session.user.id,
        members: {
          create: [
            {
              userId: session.user.id,
              role: "admin",
            },
          ],
        },
      },
      include: {
        members: true,
      },
    });

    // Add additional members if provided
    if (memberIds && Array.isArray(memberIds) && memberIds.length > 0) {
      try {
        await prisma.groupMember.createMany({
          data: memberIds.map((userId) => ({
            groupId: group.id,
            userId: userId,
            role: "member",
          })),
          skipDuplicates: true,
        });
      } catch (membersError) {
        console.error("Error adding members:", membersError);
        // Don't fail the entire request, just log the error
      }
    }

    return NextResponse.json({
      success: true,
      message: "Group created successfully",
      group: {
        id: group.id,
        name: group.name,
        description: group.description,
        created_by: group.createdBy,
        created_at: group.createdAt,
        updated_at: group.updatedAt,
      },
    });
  } catch (error) {
    console.error("Error in create group API:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
