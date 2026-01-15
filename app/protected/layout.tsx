import { auth } from "@/lib/auth-utils";
import { redirect } from "next/navigation";

export default async function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Check authentication before rendering the layout
  const session = await auth();

  if (!session?.user) {
    redirect("/auth/login");
  }

  return <div className="h-screen bg-background">{children}</div>;
}
