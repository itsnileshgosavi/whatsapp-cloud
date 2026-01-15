import { auth } from "@/lib/auth-utils";
import { redirect } from "next/navigation";

export default async function UpdatePasswordLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Check if user is authenticated using NextAuth
  const session = await auth();

  // For update-password, user should be authenticated
  // If not authenticated, redirect to login
  if (!session?.user) {
    redirect("/auth/login");
  }

  return <div className="min-h-screen bg-background">{children}</div>;
}
