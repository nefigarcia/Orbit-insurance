import { beforeEach, describe, expect, it, vi } from "vitest";

// Unauthorized access to staff pages/actions must redirect before touching data.
const authMock = vi.fn();
vi.mock("@/auth", () => ({ auth: () => authMock(), signOut: vi.fn(), signIn: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const staffFind = vi.fn();
const leadOps = { findUniqueOrThrow: vi.fn(), update: vi.fn() };
vi.mock("@/lib/db", () => ({
  prisma: {
    staffUser: { findUnique: (...a: unknown[]) => staffFind(...a) },
    lead: leadOps,
    campaignSpend: { create: vi.fn(), delete: vi.fn() },
    $transaction: vi.fn(),
  },
  isUniqueViolation: () => false,
}));

function isRedirectTo(err: unknown, path: string) {
  const digest = (err as { digest?: string }).digest ?? "";
  return digest.startsWith("NEXT_REDIRECT") && digest.includes(path);
}

describe("staff authorization", () => {
  beforeEach(() => {
    authMock.mockReset();
    staffFind.mockReset();
  });

  it("redirects anonymous users to sign-in", async () => {
    authMock.mockResolvedValue(null);
    const { requireStaff } = await import("@/lib/staff-auth");
    await expect(requireStaff()).rejects.toSatisfy((e) => isRedirectTo(e, "/staff/sign-in"));
  });

  it("rejects deactivated staff even with a valid session", async () => {
    authMock.mockResolvedValue({ user: { id: "s1" } });
    staffFind.mockResolvedValue({ id: "s1", name: "x", email: "x@example.com", role: "AGENT", active: false });
    const { getStaff } = await import("@/lib/staff-auth");
    expect(await getStaff()).toBeNull();
  });

  it("allows active staff", async () => {
    authMock.mockResolvedValue({ user: { id: "s1" } });
    staffFind.mockResolvedValue({ id: "s1", name: "Trent", email: "t@example.com", role: "ADMIN", active: true });
    const { requireStaff } = await import("@/lib/staff-auth");
    await expect(requireStaff()).resolves.toMatchObject({ id: "s1", role: "ADMIN" });
  });

  it("server actions refuse anonymous callers before any data access", async () => {
    authMock.mockResolvedValue(null);
    const actions = await import("@/app/dashboard/actions");
    const fd = new FormData();
    fd.set("leadId", "lead1");
    fd.set("status", "QUOTED");
    for (const action of [actions.changeStatusAction, actions.logCallAttemptAction, actions.addSpendAction, actions.revokeConsentAction]) {
      await expect(action(fd)).rejects.toSatisfy((e) => isRedirectTo(e, "/staff/sign-in"));
    }
    expect(leadOps.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(leadOps.update).not.toHaveBeenCalled();
  });
});
