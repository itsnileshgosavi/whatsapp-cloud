import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { uploadFileToS3, isWhatsAppSupportedFileType } from "@/lib/aws-s3";

export const runtime = "nodejs";

interface MediaUploadResult {
  id: string;
  url: string;
}

/**
 * Upload media to WhatsApp and get media ID using user-specific credentials
 */
async function uploadMediaToWhatsApp(
  file: File,
  accessToken: string,
  phoneNumberId: string,
  apiVersion: string
): Promise<MediaUploadResult | null> {
  try {
    if (!accessToken || !phoneNumberId) {
      console.error("WhatsApp API credentials not provided");
      return null;
    }

    console.log(
      `Uploading to WhatsApp: ${file.name} (${file.type}, ${file.size} bytes)`
    );

    const formData = new FormData();
    formData.append("file", file);
    formData.append("type", file.type);
    formData.append("messaging_product", "whatsapp");

    const uploadResponse = await fetch(
      `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/media`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body: formData,
      }
    );

    if (!uploadResponse.ok) {
      const errorText = await uploadResponse.text();
      console.error("WhatsApp media upload failed:", {
        status: uploadResponse.status,
        statusText: uploadResponse.statusText,
        error: errorText,
        fileName: file.name,
        fileType: file.type,
        fileSize: file.size,
      });
      return null;
    }

    const result = await uploadResponse.json();
    console.log("Media uploaded to WhatsApp successfully:", {
      mediaId: result.id,
      fileName: file.name,
      fileType: file.type,
    });

    return {
      id: result.id,
      url: `https://graph.facebook.com/${apiVersion}/${result.id}`,
    };
  } catch (error) {
    console.error("Error uploading media to WhatsApp:", {
      error: error instanceof Error ? error.message : "Unknown error",
      fileName: file.name,
      fileType: file.type,
      fileSize: file.size,
    });
    return null;
  }
}

/**
 * Send media message via WhatsApp using user-specific credentials
 */
async function sendMediaMessage(
  to: string,
  mediaId: string,
  mediaType: string,
  accessToken: string,
  phoneNumberId: string,
  apiVersion: string,
  caption?: string
): Promise<{ messages: { id: string }[] }> {
  try {
    const whatsappApiUrl = `https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`;

    const messageData: {
      messaging_product: string;
      to: string;
      type: string;
      image?: { id: string; caption?: string };
      video?: { id: string; caption?: string };
      audio?: { id: string };
      document?: { id: string; filename?: string };
    } = {
      messaging_product: "whatsapp",
      to: to,
      type: mediaType,
    };

    // Configure message based on media type
    switch (mediaType) {
      case "image":
        messageData.image = {
          id: mediaId,
          ...(caption && { caption }),
        };
        break;
      case "video":
        messageData.video = {
          id: mediaId,
          ...(caption && { caption }),
        };
        break;
      case "audio":
        messageData.audio = {
          id: mediaId,
        };
        break;
      case "document":
        messageData.document = {
          id: mediaId,
        };
        break;
      default:
        throw new Error(`Unsupported media type: ${mediaType}`);
    }

    const response = await fetch(whatsappApiUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(messageData),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error("WhatsApp message send failed:", errorText);
      throw new Error(`Failed to send message: ${errorText}`);
    }

    return await response.json();
  } catch (error) {
    console.error("Error sending media message:", error);
    throw error;
  }
}

/**
 * Get WhatsApp media type from file MIME type
 */
function getWhatsAppMediaType(mimeType: string): string {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType.startsWith("video/")) return "video";
  if (mimeType.startsWith("audio/")) return "audio";
  return "document";
}

/**
 * POST handler for sending media messages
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

    // Parse form data
    const formData = await request.formData();
    const to = formData.get("to") as string;
    const files = formData.getAll("files") as File[];
    const captions = formData.getAll("captions") as string[];

    // Validate required parameters
    if (!to || files.length === 0) {
      console.error("Missing required parameters:", {
        to: !!to,
        filesCount: files.length,
      });
      return NextResponse.json(
        { error: "Missing required parameters: to, files" },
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

    // Validate file types before processing
    const unsupportedFiles = files.filter(
      (file) => !isWhatsAppSupportedFileType(file.type)
    );
    if (unsupportedFiles.length > 0) {
      console.error(
        "Unsupported file types detected:",
        unsupportedFiles.map((f) => ({ name: f.name, type: f.type }))
      );
      return new NextResponse(
        JSON.stringify({
          error: "Unsupported file types",
          message: `WhatsApp does not support the following file types: ${unsupportedFiles.map((f) => f.type).join(", ")}`,
          unsupportedFiles: unsupportedFiles.map((f) => ({
            name: f.name,
            type: f.type,
          })),
        }),
        { status: 400, headers: { "Content-Type": "application/json" } }
      );
    }

    const results = [];
    const timestamp = new Date().toISOString();

    // Process each file
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const caption = captions[i] || "";

      console.log(
        `Processing file ${i + 1}/${files.length}: ${file.name} (${file.type}, ${file.size} bytes)`
      );

      try {
        // Upload media to WhatsApp using user-specific credentials
        const mediaUpload = await uploadMediaToWhatsApp(
          file,
          accessToken,
          phoneNumberId,
          apiVersion
        );
        if (!mediaUpload) {
          throw new Error("Failed to upload media to WhatsApp");
        }

        // Determine media type
        const mediaType = getWhatsAppMediaType(file.type);

        // Send media message using user-specific credentials
        const messageResponse = await sendMediaMessage(
          to,
          mediaUpload.id,
          mediaType,
          accessToken,
          phoneNumberId,
          apiVersion,
          caption
        );
        const messageId = messageResponse.messages?.[0]?.id;

        console.log(`Media message sent successfully: ${messageId}`);

        // Upload to S3 for our records
        const mediaIdForS3 = `upload_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        const s3Url = await uploadFileToS3(file, session.user.id, mediaIdForS3);

        // Store in database
        await prisma.message.create({
          data: {
            id:
              messageId ||
              `outgoing_media_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            senderId: to, // Recipient phone number (sender in DB)
            receiverId: session.user.id, // Current authenticated user (receiver in DB)
            content:
              caption ||
              `[${mediaType.charAt(0).toUpperCase() + mediaType.slice(1)}]`,
            timestamp: new Date(timestamp),
            isSentByMe: true,
            isRead: true, // Outgoing messages are already "read" by the sender
            messageType: mediaType,
            mediaData: {
              type: mediaType,
              id: mediaIdForS3,
              mime_type: file.type,
              filename: file.name,
              caption: caption,
              media_url: s3Url,
              s3_uploaded: !!s3Url,
              upload_timestamp: timestamp,
              whatsapp_media_id: mediaUpload.id,
            },
          },
        });

        console.log("Message stored successfully in database");

        results.push({
          success: true,
          filename: file.name,
          messageId: messageId,
          mediaType: mediaType,
          s3Uploaded: !!s3Url,
        });
      } catch (error) {
        console.error(`Error processing file ${file.name}:`, error);
        results.push({
          success: false,
          filename: file.name,
          error: error instanceof Error ? error.message : "Unknown error",
        });
      }
    }

    // Note: Removed user last_active update to avoid RLS policy issues
    // The user's last_active will be updated by the webhook when they receive messages
    // or by other parts of the application where the user context is clearer

    // Return results
    const successCount = results.filter((r) => r.success).length;
    const failureCount = results.filter((r) => !r.success).length;

    return NextResponse.json({
      success: failureCount === 0,
      totalFiles: files.length,
      successCount,
      failureCount,
      results,
      timestamp,
    });
  } catch (error) {
    console.error("Error in send-media API:", error);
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
      status: "WhatsApp Send Media API",
      configured: isConfigured,
      version: apiVersion,
      timestamp: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json({
      status: "WhatsApp Send Media API",
      configured: false,
      error: "Failed to check configuration",
      timestamp: new Date().toISOString(),
    });
  }
}
