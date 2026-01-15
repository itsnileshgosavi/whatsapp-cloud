import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";

export async function POST(request: NextRequest) {
  try {
    // Check authentication
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userId = session.user.id;
    const body = await request.json();
    const { sender_id, receiver_id, content, message_type } = body;

    // Validate that the sender is the authenticated user
    if (sender_id !== userId) {
      return NextResponse.json(
        { error: "Cannot send messages as another user" },
        { status: 403 }
      );
    }

    // Generate a unique message ID
    const messageId = `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    // Store message in database
    const message = await prisma.message.create({
      data: {
        id: messageId,
        senderId: sender_id,
        receiverId: receiver_id,
        content,
        messageType: message_type || "text",
        timestamp: new Date(),
        isRead: false,
        isSentByMe: true, // Messages created through this endpoint are sent by the authenticated user
      },
    });

    return NextResponse.json({
      success: true,
      message: {
        id: message.id,
        sender_id: message.senderId,
        receiver_id: message.receiverId,
        content: message.content,
        timestamp: message.timestamp.toISOString(),
        message_type: message.messageType,
      },
    });
  } catch (error) {
    console.error("Error storing message:", error);
    return NextResponse.json(
      { error: "Failed to store message" },
      { status: 500 }
    );
  }
}
