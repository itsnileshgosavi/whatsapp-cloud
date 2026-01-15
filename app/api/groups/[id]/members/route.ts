import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/**
 * GET - Get all members of a group
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: groupId } = await params;

    // Verify group ownership or membership
    // A member of the group should be able to see other members
    const groupMember = await prisma.groupMember.findFirst({
      where: {
        groupId: groupId,
        userId: session.user.id,
      },
    });

    if (!groupMember) {
      return NextResponse.json(
        { error: "Group not found or unauthorized" },
        { status: 404 }
      );
    }

    // Get members with details
    const members = await prisma.groupMember.findMany({
      where: {
        groupId: groupId,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            customName: true,
            whatsappName: true,
            lastActive: true,
          },
        },
      },
    });

    const formattedMembers = members.map((m) => ({
      ...m.user,
      role: m.role,
      joined_at: m.joinedAt,
      // Add compat fields if needed by frontend
      whatsapp_name: m.user.whatsappName,
      custom_name: m.user.customName,
      last_active: m.user.lastActive,
    }));

    return NextResponse.json({
      success: true,
      members: formattedMembers,
    });
  } catch (error) {
    console.error("Error in get members API:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * POST - Add members to a group
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: groupId } = await params;
    const body = await request.json();
    const { userIds } = body;

    // Validate input
    if (!userIds || !Array.isArray(userIds) || userIds.length === 0) {
      return NextResponse.json(
        { error: "User IDs array is required" },
        { status: 400 }
      );
    }

    // Verify group ownership (only admins/creators can add members)
    const group = await prisma.group.findFirst({
      where: {
        id: groupId,
        createdBy: session.user.id,
      },
    });

    if (!group) {
      return NextResponse.json(
        { error: "Group not found or unauthorized" },
        { status: 404 }
      );
    }

    // Add members (duplicates will be ignored due to skipDuplicates)
    try {
      const result = await prisma.groupMember.createMany({
        data: userIds.map((userId: string) => ({
          groupId: groupId,
          userId: userId,
          role: "member",
        })),
        skipDuplicates: true,
      });

      return NextResponse.json({
        success: true,
        message: `${result.count} member(s) added successfully`,
        added: result.count,
      });
    } catch (error) {
      console.error("Error adding members:", error);
      throw error;
    }
  } catch (error) {
    console.error("Error in add members API:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * DELETE - Remove a member from a group
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: groupId } = await params;
    const { searchParams } = new URL(request.url);
    const userId = searchParams.get("userId");

    if (!userId) {
      return NextResponse.json(
        { error: "User ID is required" },
        { status: 400 }
      );
    }

    // Verify group ownership (only admins/creators can remove members)
    const group = await prisma.group.findFirst({
      where: {
        id: groupId,
        createdBy: session.user.id,
      },
    });

    if (!group) {
      return NextResponse.json(
        { error: "Group not found or unauthorized" },
        { status: 404 }
      );
    }

    // Remove member
    await prisma.groupMember.deleteMany({
      where: {
        groupId: groupId,
        userId: userId,
      },
    });

    return NextResponse.json({
      success: true,
      message: "Member removed successfully",
    });
  } catch (error) {
    console.error("Error in remove member API:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
