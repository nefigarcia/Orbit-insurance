"use server";

import { AuthError } from "next-auth";
import { signIn } from "@/auth";

export async function signInAction(_prev: { error: string | null }, formData: FormData): Promise<{ error: string | null }> {
  try {
    await signIn("credentials", {
      email: String(formData.get("email") ?? ""),
      password: String(formData.get("password") ?? ""),
      redirectTo: "/dashboard",
    });
    return { error: null };
  } catch (err) {
    if (err instanceof AuthError) {
      const code = (err as AuthError & { code?: string }).code;
      return {
        error: code === "rate_limited" ? "Too many attempts. Please wait 15 minutes and try again." : "Invalid email or password.",
      };
    }
    throw err; // includes the redirect on success
  }
}
