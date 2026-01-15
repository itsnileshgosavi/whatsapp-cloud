import { NextResponse } from "next/server";
import { auth } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    // Check authentication
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userId = session.user.id;

    // Get conversations with unread counts and last message info
    // This replaces the Supabase user_conversations view
    const conversations = await prisma.$queryRaw`
      SELECT * FROM (
        SELECT DISTINCT
          u.id,
          COALESCE(u.custom_name, u.whatsapp_name, u.id) as display_name,
          u.custom_name,
          u.whatsapp_name,
          u.last_active,
          (
            SELECT COUNT(*)::int
            FROM messages m
            WHERE m.sender_id = u.id
              AND m.receiver_id = ${userId}
              AND m.is_read = false
          ) as unread_count,
          (
            SELECT MAX(m.timestamp)
            FROM messages m
            WHERE (m.sender_id = u.id AND m.receiver_id = ${userId})
               OR (m.sender_id = ${userId} AND m.receiver_id = u.id)
          ) as last_message_time,
          (
            SELECT m.content
            FROM messages m
            WHERE (m.sender_id = u.id AND m.receiver_id = ${userId})
               OR (m.sender_id = ${userId} AND m.receiver_id = u.id)
            ORDER BY m.timestamp DESC
            LIMIT 1
          ) as last_message,
          (
            SELECT m.message_type
            FROM messages m
            WHERE (m.sender_id = u.id AND m.receiver_id = ${userId})
               OR (m.sender_id = ${userId} AND m.receiver_id = u.id)
            ORDER BY m.timestamp DESC
            LIMIT 1
          ) as last_message_type,
          (
            SELECT m.sender_id
            FROM messages m
            WHERE (m.sender_id = u.id AND m.receiver_id = ${userId})
               OR (m.sender_id = ${userId} AND m.receiver_id = u.id)
            ORDER BY m.timestamp DESC
            LIMIT 1
          ) as last_message_sender
        FROM users u
        WHERE EXISTS (
          SELECT 1
          FROM messages m
          WHERE (m.sender_id = u.id AND m.receiver_id = ${userId})
             OR (m.sender_id = ${userId} AND m.receiver_id = u.id)
        )
      ) conversations
      ORDER BY 
        CASE WHEN unread_count > 0 THEN 0 ELSE 1 END,
        last_message_time DESC NULLS LAST
    `;

    return NextResponse.json({ conversations });
  } catch (error) {
    console.error("Error fetching conversations:", error);
    return NextResponse.json(
      { error: "Failed to fetch conversations" },
      { status: 500 }
    );
  }
}
