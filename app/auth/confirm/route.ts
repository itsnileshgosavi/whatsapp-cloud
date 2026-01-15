import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { type NextRequest } from "next/server";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get("token") || searchParams.get("token_hash");
  const type = searchParams.get("type");
  const next = searchParams.get("next") ?? "/";

  if (token && type) {
    // Handle password recovery
    if (type === "recovery") {
      try {
        const dbToken = await prisma.passwordResetToken.findUnique({
          where: { token },
        });

        if (dbToken && !dbToken.used && dbToken.expiresAt > new Date()) {
          // Token is valid
          // Redirect to the reset password page (or next URL) with the token
          // We don't mark it as used here; the password reset action will do that
          const nextUrl = new URL(next, request.url);
          nextUrl.searchParams.set("token", token);
          redirect(nextUrl.toString());
        } else {
          redirect(`/auth/error?error=Invalid or expired recovery token`);
        }
      } catch (error) {
        console.error("Error verifying recovery token:", error);
        redirect(`/auth/error?error=Internal server error`);
      }
    }

    // Note: Other types like 'signup' or 'invite' would need their own
    // verification logic and database models if migrating from Supabase
  }

  // If we get here, something was missing or invalid type
  redirect(`/auth/error?error=Invalid token or type`);
}
