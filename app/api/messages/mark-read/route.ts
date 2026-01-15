import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/**
 * POST handler to mark messages as read
 */
export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);

    // Verify user authentication
    if (!session?.user) {
      console.error("Authentication error: No session");
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Parse request body
    const { otherUserId } = await request.json();

    if (!otherUserId) {
      return NextResponse.json(
        { error: "Missing otherUserId parameter" },
        { status: 400 }
      );
    }

    console.log(
      `Marking messages as read for conversation with ${otherUserId}`
    );

    // Mark messages as read using Prisma
    // Update messages where:
    // - sender is the other user
    // - receiver is the current user
    // - is_read is false
    const result = await prisma.message.updateMany({
      where: {
        senderId: otherUserId,
        receiverId: session.user.id,
        isRead: false,
      },
      data: {
        isRead: true,
      },
    });

    const markedCount = result.count;
    console.log(`Marked ${markedCount} messages as read`);

    return NextResponse.json({
      success: true,
      markedCount: markedCount,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Error in mark-read API:", error);
    return NextResponse.json(
      {
        error: "Internal server error",
        message: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 }
    );
  }
}

/**
 * GET handler for checking API status
 */
export async function GET() {
  return NextResponse.json({
    status: "Mark Messages as Read API",
    timestamp: new Date().toISOString(),
  });
}
