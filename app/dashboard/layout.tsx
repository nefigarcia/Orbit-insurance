import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "@/lib/staff-auth";
import { signOutAction } from "./actions";

export const metadata: Metadata = { title: "Lead dashboard", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  // Layout check is for UX only; each page and action authorizes independently.
  const staff = await requireStaff();
  return (
    <div className="min-h-screen">
      <header className="bg-brand-dark text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <nav aria-label="Dashboard" className="flex items-center gap-1 text-sm font-semibold">
            <Link href="/dashboard" className="rounded px-3 py-2 hover:bg-white/10">Leads</Link>
            <Link href="/dashboard/reports" className="rounded px-3 py-2 hover:bg-white/10">Reports</Link>
          </nav>
          <div className="flex items-center gap-3 text-sm">
            <span className="hidden sm:inline">{staff.name}</span>
            <form action={signOutAction}>
              <button className="rounded px-3 py-2 hover:bg-white/10">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
