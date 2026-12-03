import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { hitRateLimit } from "@/lib/rate-limit";
import { clientIp } from "@/lib/security";
import { log } from "@/lib/log";

class RateLimitedSignin extends CredentialsSignin {
  code = "rate_limited";
}

let dummy: Promise<string> | null = null;
function dummyHash(): Promise<string> {
  dummy ??= bcrypt.hash("timing-equalizer", 12);
  return dummy;
}

const credentialsSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
});

// Agency-controlled access: staff accounts are created with `npm run staff:create`.
// There is no public registration route.
export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt", maxAge: 12 * 60 * 60 },
  pages: { signIn: "/staff/sign-in", error: "/staff/sign-in" },
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(raw, request) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;
        const email = parsed.data.email.toLowerCase();
        const ip = request?.headers ? clientIp(new Headers(request.headers)) : "unknown";
        const [byIp, byEmail] = await Promise.all([
          hitRateLimit("signin-ip", ip, 20, 15 * 60),
          hitRateLimit("signin-email", email, 8, 15 * 60),
        ]);
        if (!byIp.ok || !byEmail.ok) {
          log.warn("auth.rate_limited");
          throw new RateLimitedSignin();
        }
        const staff = await prisma.staffUser.findUnique({ where: { email } });
        // Compare against a dummy hash when the user doesn't exist to keep timing uniform.
        const hash = staff?.passwordHash ?? (await dummyHash());
        const valid = await bcrypt.compare(parsed.data.password, hash);
        if (!staff || !staff.active || !valid) {
          log.info("auth.signin_failed");
          return null;
        }
        await prisma.staffUser.update({ where: { id: staff.id }, data: { lastSignInAt: new Date() } });
        log.info("auth.signin", { staffId: staff.id });
        return { id: staff.id, name: staff.name, email: staff.email, role: staff.role };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.staffId = user.id;
        token.role = (user as { role?: string }).role;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user && typeof token.staffId === "string") session.user.id = token.staffId;
      return session;
    },
  },
});
