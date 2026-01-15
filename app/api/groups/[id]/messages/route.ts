import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/**
 * GET - Get all broadcast messages for a group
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

    // Verify group ownership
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

    // Get all messages sent by this user
    const messages = await prisma.message.findMany({
      where: {
        receiverId: session.user.id,
        isSentByMe: true,
      },
      orderBy: {
        timestamp: "asc",
      },
    });

    // Filter messages that belong to this broadcast group
    // Check if mediaData contains broadcast_group_id matching our groupId
    const broadcastMessages =
      messages.filter((msg) => {
        if (!msg.mediaData) return false;
        try {
          const mediaData: { broadcast_group_id?: string } =
            typeof msg.mediaData === "string"
              ? JSON.parse(msg.mediaData)
              : (msg.mediaData as { broadcast_group_id?: string });
          return mediaData?.broadcast_group_id === groupId;
        } catch {
          return false;
        }
      }) || [];

    // Group messages by their timestamp to identify unique broadcasts
    // (same broadcast sent to multiple people will have same timestamp)
    const uniqueBroadcasts = new Map();
    broadcastMessages.forEach((msg) => {
      const key = msg.timestamp.getTime(); // Use timestamp as key to group same broadcast
      if (!uniqueBroadcasts.has(key) || msg.id < uniqueBroadcasts.get(key).id) {
        // Keep the first message (or the one with smallest ID) for each timestamp
        uniqueBroadcasts.set(key, msg);
      }
    });

    // Convert map to array and format for display
    const formattedMessages = Array.from(uniqueBroadcasts.values()).map(
      (msg) => ({
        id: msg.id,
        sender_id: msg.senderId,
        receiver_id: msg.receiverId,
        content: msg.content,
        timestamp: msg.timestamp,
        is_sent_by_me: true, // All broadcast messages are sent by the user
        message_type: msg.messageType,
        media_data: msg.mediaData,
        is_read: true,
      })
    );

    return NextResponse.json({
      success: true,
      messages: formattedMessages,
      count: formattedMessages.length,
    });
  } catch (error) {
    console.error("Error in get broadcast messages API:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
