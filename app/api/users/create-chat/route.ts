import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/**
 * POST handler to create or get chat(s) with phone number(s)
 * Supports both single user and bulk user creation
 */
export async function POST(request: NextRequest) {
  try {
    // Verify user authentication
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      console.error("Authentication error: No session");
      return new NextResponse("Unauthorized", { status: 401 });
    }

    // Parse request body - support both single and bulk creation
    const body = await request.json();
    const { phoneNumber, customName, users } = body;

    // Handle bulk user creation
    if (users && Array.isArray(users)) {
      return handleBulkUserCreation(session.user.id, users);
    }

    // Handle single user creation (legacy support)
    if (!phoneNumber) {
      return new NextResponse("Missing phoneNumber parameter", { status: 400 });
    }

    return handleSingleUserCreation(session.user.id, phoneNumber, customName);
  } catch (error) {
    console.error("Error in create-chat API:", error);
    return new NextResponse(
      JSON.stringify({
        error: "Internal server error",
        message: error instanceof Error ? error.message : "Unknown error",
      }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}

/**
 * Handle single user creation
 */
async function handleSingleUserCreation(
  currentUserId: string,
  phoneNumber: string,
  customName?: string
) {
  // Clean and validate phone number - match WhatsApp format (without + prefix)
  const cleanPhoneNumber = phoneNumber
    .replace(/\s+/g, "")
    .replace(/[^\d]/g, "");

  // Validate phone number format
  const phoneRegex = /^\d{10,15}$/;
  if (!phoneRegex.test(cleanPhoneNumber)) {
    return new NextResponse(
      JSON.stringify({
        error: "Invalid phone number format",
        message: "Phone number must contain 10-15 digits (e.g., 918097296453)",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  // Check if trying to chat with own number
  const userIdWithoutPlus = currentUserId.replace(/^\\+/, "");
  if (
    cleanPhoneNumber === currentUserId ||
    cleanPhoneNumber === userIdWithoutPlus
  ) {
    return new NextResponse(
      JSON.stringify({
        error: "Cannot create chat with yourself",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  // Validate custom name length
  if (customName && customName.length > 100) {
    return new NextResponse(
      JSON.stringify({
        error: "Custom name too long",
        message: "Custom name must be 100 characters or less",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  console.log(
    `Creating/getting chat with ${cleanPhoneNumber}, custom name: "${customName}"`
  );

  // Create or get user using Prisma
  const existingUser = await prisma.user.findUnique({
    where: { id: cleanPhoneNumber },
  });

  const isNew = !existingUser;

  const userData = await prisma.user.upsert({
    where: { id: cleanPhoneNumber },
    update: {
      customName: customName || undefined,
      updatedAt: new Date(),
    },
    create: {
      id: cleanPhoneNumber,
      name: customName || cleanPhoneNumber,
      customName: customName || null,
      lastActive: new Date(),
    },
    select: {
      id: true,
      name: true,
      customName: true,
      whatsappName: true,
      lastActive: true,
    },
  });

  console.log(
    `Successfully ${isNew ? "created" : "retrieved"} user:`,
    userData
  );

  return NextResponse.json({
    success: true,
    user: {
      id: userData.id,
      name:
        userData.customName ||
        userData.whatsappName ||
        userData.name ||
        userData.id,
      custom_name: userData.customName,
      whatsapp_name: userData.whatsappName,
      last_active: userData.lastActive,
      unread_count: 0,
      last_message: "",
      last_message_time: userData.lastActive,
      last_message_type: "text",
      last_message_sender: "",
    },
    isNew,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Handle bulk user creation
 */
async function handleBulkUserCreation(
  currentUserId: string,
  users: Array<{ phoneNumber: string; customName?: string }>
) {
  if (!Array.isArray(users) || users.length === 0) {
    return new NextResponse(
      JSON.stringify({
        error: "Users array is required and must not be empty",
      }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  if (users.length > 50) {
    return new NextResponse(
      JSON.stringify({ error: "Cannot create more than 50 users at once" }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  console.log(`Bulk creating ${users.length} users`);

  const results = {
    success: [] as Array<{
      phoneNumber: string;
      customName?: string;
      user: unknown;
      isNew?: boolean;
    }>,
    failed: [] as Array<{
      phoneNumber: string;
      customName?: string;
      error: string;
    }>,
    totalRequested: users.length,
    successCount: 0,
    failedCount: 0,
  };

  const userIdWithoutPlus = currentUserId.replace(/^\+/, "");

  // Process each user
  for (const userInput of users) {
    try {
      const { phoneNumber, customName } = userInput;

      if (!phoneNumber || !phoneNumber.trim()) {
        results.failed.push({
          phoneNumber: phoneNumber || "empty",
          customName,
          error: "Phone number is required",
        });
        results.failedCount++;
        continue;
      }

      // Clean and validate phone number
      const cleanPhoneNumber = phoneNumber
        .replace(/\s+/g, "")
        .replace(/[^\d]/g, "");

      // Validate phone number format
      const phoneRegex = /^\d{10,15}$/;
      if (!phoneRegex.test(cleanPhoneNumber)) {
        results.failed.push({
          phoneNumber,
          customName,
          error: "Invalid phone number format (must be 10-15 digits)",
        });
        results.failedCount++;
        continue;
      }

      // Check if trying to chat with own number
      if (
        cleanPhoneNumber === currentUserId ||
        cleanPhoneNumber === userIdWithoutPlus
      ) {
        results.failed.push({
          phoneNumber,
          customName,
          error: "Cannot create chat with yourself",
        });
        results.failedCount++;
        continue;
      }

      // Validate custom name length
      if (customName && customName.length > 100) {
        results.failed.push({
          phoneNumber,
          customName,
          error: "Custom name too long (max 100 characters)",
        });
        results.failedCount++;
        continue;
      }

      // Create or get user using Prisma
      const existingUser = await prisma.user.findUnique({
        where: { id: cleanPhoneNumber },
      });

      const isNew = !existingUser;

      const userData = await prisma.user.upsert({
        where: { id: cleanPhoneNumber },
        update: {
          customName: customName || undefined,
          updatedAt: new Date(),
        },
        create: {
          id: cleanPhoneNumber,
          name: customName || cleanPhoneNumber,
          customName: customName || null,
          lastActive: new Date(),
        },
        select: {
          id: true,
          name: true,
          customName: true,
          whatsappName: true,
          lastActive: true,
        },
      });

      results.success.push({
        phoneNumber,
        customName,
        user: {
          id: userData.id,
          name:
            userData.customName ||
            userData.whatsappName ||
            userData.name ||
            userData.id,
          custom_name: userData.customName,
          whatsapp_name: userData.whatsappName,
          last_active: userData.lastActive,
          unread_count: 0,
          last_message: "",
          last_message_time: userData.lastActive,
          last_message_type: "text",
          last_message_sender: "",
        },
        isNew,
      });
      results.successCount++;
    } catch (error) {
      console.error("Error processing user:", error);
      results.failed.push({
        phoneNumber: userInput.phoneNumber,
        customName: userInput.customName,
        error: error instanceof Error ? error.message : "Unknown error",
      });
      results.failedCount++;
    }
  }

  console.log(
    `Bulk creation completed: ${results.successCount} success, ${results.failedCount} failed`
  );

  return NextResponse.json({
    success: true,
    results,
    timestamp: new Date().toISOString(),
  });
}

/**
 * GET handler for checking API status
 */
export async function GET() {
  return NextResponse.json({
    status: "Create Chat API",
    timestamp: new Date().toISOString(),
  });
}
