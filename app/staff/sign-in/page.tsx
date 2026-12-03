import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getStaff } from "@/lib/staff-auth";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Staff sign-in", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function SignInPage() {
  if (await getStaff().catch(() => null)) redirect("/dashboard");
  return (
    <main id="main" className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-lg ring-1 ring-slate-200">
        <h1 className="text-xl font-bold text-brand-dark">Staff sign-in</h1>
        <p className="mt-1 text-sm text-slate-600">For agency staff only. Accounts are issued by the agency.</p>
        <SignInForm />
      </div>
    </main>
  );
}
