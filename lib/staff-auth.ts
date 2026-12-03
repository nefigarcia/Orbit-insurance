import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "./db";

export interface StaffSession {
  id: string;
  name: string;
  email: string;
  role: "ADMIN" | "AGENT";
}

/**
 * Server-side authorization for every staff page, server action, and API route.
 * Re-reads the staff record so a deactivated account loses access immediately.
 */
export async function getStaff(): Promise<StaffSession | null> {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return null;
  const staff = await prisma.staffUser.findUnique({
    where: { id },
    select: { id: true, name: true, email: true, role: true, active: true },
  });
  if (!staff || !staff.active) return null;
  return { id: staff.id, name: staff.name, email: staff.email, role: staff.role };
}

/** For pages and server actions: redirects to sign-in when unauthorized. */
export async function requireStaff(): Promise<StaffSession> {
  const staff = await getStaff();
  if (!staff) redirect("/staff/sign-in");
  return staff;
}

export async function requireAdmin(): Promise<StaffSession> {
  const staff = await requireStaff();
  if (staff.role !== "ADMIN") redirect("/dashboard?error=forbidden");
  return staff;
}
