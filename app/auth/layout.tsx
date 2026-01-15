import { auth } from "@/lib/auth-utils";
import { redirect } from "next/navigation";

export default async function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();

  // If user is authenticated, redirect to protected page
  if (session) {
    redirect("/protected");
  }

  return <div className="min-h-screen bg-background">{children}</div>;
}
