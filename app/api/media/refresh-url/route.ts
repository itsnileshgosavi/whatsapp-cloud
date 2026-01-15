import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { generatePresignedUrl } from "@/lib/aws-s3";

export const runtime = "nodejs";

/**
 * POST handler for refreshing S3 pre-signed URLs
 * This is useful when URLs expire and need to be regenerated
 */
export async function POST(request: NextRequest) {
  try {
    const session = await getServerSession(authOptions);

    // Verify user authentication
    if (!session?.user) {
      console.error("Authentication error: No session");
      return new NextResponse("Unauthorized", { status: 401 });
    }

    // Parse request body
    const { messageId } = await request.json();

    // Validate required parameters
    if (!messageId) {
      return new NextResponse("Missing required parameter: messageId", {
        status: 400,
      });
    }

    // Get the message from database
    const message = await prisma.message.findUnique({
      where: { id: messageId },
    });

    if (!message) {
      console.error("Message not found");
      return new NextResponse("Message not found", { status: 404 });
    }

    // Check if user has access to this message
    if (
      message.senderId !== session.user.id &&
      message.receiverId !== session.user.id
    ) {
      return new NextResponse("Access denied", { status: 403 });
    }

    // Check if message has media data
    if (!message.mediaData) {
      return new NextResponse("Message has no media data", { status: 400 });
    }

    let mediaData;
    try {
      mediaData =
        typeof message.mediaData === "string"
          ? JSON.parse(message.mediaData)
          : message.mediaData;
    } catch (error) {
      console.error("Error parsing media data:", error);
      return new NextResponse("Invalid media data", { status: 400 });
    }

    // Check that media has the required identifiers
    if (!mediaData.id || !mediaData.mime_type) {
      return new NextResponse("Media data incomplete", { status: 400 });
    }

    // Determine which identifier was used as the S3 owner when the media was stored
    const ownerIdForS3 = message.isSentByMe
      ? message.receiverId
      : message.senderId;

    // Generate new pre-signed URL
    const newUrl = await generatePresignedUrl(
      ownerIdForS3,
      mediaData.id,
      mediaData.mime_type
    );

    if (!newUrl) {
      console.error("Failed to generate new pre-signed URL");
      return new NextResponse("Failed to generate media URL", { status: 500 });
    }

    // Update the media_data with new URL
    const updatedMediaData = {
      ...mediaData,
      media_url: newUrl,
      s3_uploaded: true,
      url_refreshed_at: new Date().toISOString(),
    };

    // Update the message in database
    await prisma.message.update({
      where: { id: messageId },
      data: {
        mediaData: updatedMediaData,
      },
    });

    console.log(`Successfully refreshed media URL for message: ${messageId}`);

    // Return the new URL
    return NextResponse.json({
      success: true,
      messageId: messageId,
      newUrl: newUrl,
      refreshedAt: updatedMediaData.url_refreshed_at,
    });
  } catch (error) {
    console.error("Error in refresh-url API:", error);
    return new NextResponse(
      JSON.stringify({
        error: "Internal server error",
        message: error instanceof Error ? error.message : "Unknown error",
      }),
      { status: 500 }
    );
  }
}

/**
 * GET handler for checking API status
 */
export async function GET() {
  return NextResponse.json({
    status: "Media URL Refresh API",
    timestamp: new Date().toISOString(),
  });
}
