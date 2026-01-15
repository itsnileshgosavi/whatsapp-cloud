import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/**
 * POST handler for sending WhatsApp messages
 * Accepts message data and sends it via WhatsApp Cloud API
 * Now uses user-specific access tokens and phone number IDs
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
    const { to, message } = await request.json();

    // Validate required parameters
    if (!to || !message) {
      console.error("Missing required parameters:", {
        to: !!to,
        message: !!message,
      });
      return NextResponse.json(
        { error: "Missing required parameters: to, message" },
        { status: 400 }
      );
    }

    // Clean and validate phone number format for WhatsApp API
    // WhatsApp expects phone numbers without + prefix, with country code
    const cleanPhoneNumber = to.replace(/\s+/g, "").replace(/[^\d]/g, ""); // Remove all non-digits including +

    // Validate phone number format (10-15 digits without + prefix)
    const phoneRegex = /^\d{10,15}$/;
    if (!phoneRegex.test(cleanPhoneNumber)) {
      return NextResponse.json(
        {
          error: "Invalid phone number format",
          message:
            "Phone number must contain 10-15 digits (e.g., 918097296453)",
        },
        { status: 400 }
      );
    }

    // Get user's WhatsApp API credentials
    const settings = await prisma.userSettings.findUnique({
      where: { id: session.user.id },
      select: {
        accessToken: true,
        phoneNumberId: true,
        apiVersion: true,
        accessTokenAdded: true,
        phoneNumber: true,
      },
    });

    if (!settings) {
      console.error("User settings not found");
      return NextResponse.json(
        {
          error: "WhatsApp credentials not configured. Please complete setup.",
        },
        { status: 400 }
      );
    }

    if (
      !settings.accessTokenAdded ||
      !settings.accessToken ||
      !settings.phoneNumberId
    ) {
      console.error(
        "WhatsApp API credentials not configured for user:",
        session.user.id
      );
      return NextResponse.json(
        {
          error: "WhatsApp Access Token not configured. Please complete setup.",
        },
        { status: 400 }
      );
    }

    const accessToken = settings.accessToken;
    const phoneNumberId = settings.phoneNumberId;
    const apiVersion = settings.apiVersion || "v23.0";

    // Prepare WhatsApp API request
    const whatsappApiUrl = `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`;

    const messageData = {
      messaging_product: "whatsapp",
      to: cleanPhoneNumber, // Use cleaned phone number
      type: "text",
      text: {
        body: message,
      },
    };

    console.log("Sending message to WhatsApp API:", {
      to: cleanPhoneNumber,
      originalTo: to,
      message: message.substring(0, 50) + (message.length > 50 ? "..." : ""),
      userId: session.user.id,
    });

    // Send message via WhatsApp Cloud API using user-specific access token
    const whatsappResponse = await fetch(whatsappApiUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(messageData),
    });

    const responseData = await whatsappResponse.json();

    console.log("WhatsApp response:", responseData);

    if (!whatsappResponse.ok) {
      console.error("WhatsApp API error:", responseData);
      return NextResponse.json(
        {
          error: "Failed to send message via WhatsApp API",
          details: responseData,
        },
        { status: whatsappResponse.status }
      );
    }

    // Get the message ID from WhatsApp response
    const messageId = responseData.messages?.[0]?.id;
    const timestamp = new Date().toISOString();

    console.log("Message sent successfully via WhatsApp API:", messageId);

    // Store the sent message in our database
    const msgId =
      messageId ||
      `outgoing_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    console.log("Storing message in database:", {
      id: msgId,
      sender_id: cleanPhoneNumber,
      receiver_id: session.user.id,
      content: message.substring(0, 50) + (message.length > 50 ? "..." : ""),
      timestamp: timestamp,
      message_type: "text",
    });

    try {
      await prisma.message.create({
        data: {
          id: msgId,
          senderId: cleanPhoneNumber, // Recipient phone number (sender in DB)
          receiverId: session.user.id, // Current authenticated user (receiver in DB)
          content: message,
          timestamp: new Date(timestamp),
          isSentByMe: true,
          isRead: true, // Outgoing messages are already "read" by the sender
          messageType: "text", // For now, we only send text messages
        },
      });
      console.log("Message stored successfully in database:", msgId);
    } catch (dbError) {
      console.error("Error storing sent message in database:", dbError);
      // Don't fail the request if database storage fails, message was already sent
    }

    // Update last_active for the sender (current user)
    try {
      await prisma.user.upsert({
        where: { id: session.user.id },
        update: {
          lastActive: new Date(timestamp),
        },
        create: {
          id: session.user.id,
          name: session.user.name || session.user.email || "Unknown User",
          lastActive: new Date(timestamp),
        },
      });
    } catch (userUpdateError) {
      console.error("Error updating user last_active:", userUpdateError);
    }

    // Return success response
    return NextResponse.json({
      success: true,
      messageId: msgId,
      timestamp: timestamp,
      whatsappResponse: responseData,
      storedInDb: true,
    });
  } catch (error) {
    console.error("Error in send-message API:", error);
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
 * GET handler for checking API status (now user-specific)
 */
export async function GET() {
  try {
    const session = await getServerSession(authOptions);

    // Verify user authentication
    if (!session?.user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Get user's WhatsApp API credentials
    const settings = await prisma.userSettings.findUnique({
      where: { id: session.user.id },
      select: {
        accessTokenAdded: true,
        apiVersion: true,
      },
    });

    const isConfigured = settings?.accessTokenAdded || false;
    const apiVersion = settings?.apiVersion || "v23.0";

    return NextResponse.json({
      status: "WhatsApp Send Message API",
      configured: isConfigured,
      version: apiVersion,
      timestamp: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json({
      status: "WhatsApp Send Message API",
      configured: false,
      error: "Failed to check configuration",
      timestamp: new Date().toISOString(),
    });
  }
}
