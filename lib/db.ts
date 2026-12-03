import { PrismaClient } from "@prisma/client";
import { resolveDatabaseUrl } from "./database-url.mjs";

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient | undefined };

function createClient(): PrismaClient {
  // Normalizes credentials (e.g. an unencoded "@" in the password) without logging the URL.
  return new PrismaClient({
    datasourceUrl: resolveDatabaseUrl(process.env),
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

// Lazily constructed so public pages and builds never require database configuration.
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop, receiver) {
    if (!globalForPrisma.prisma) globalForPrisma.prisma = createClient();
    const value = Reflect.get(globalForPrisma.prisma, prop, receiver);
    return typeof value === "function" ? value.bind(globalForPrisma.prisma) : value;
  },
});

export function isUniqueViolation(err: unknown, field?: string): boolean {
  if (typeof err !== "object" || err === null) return false;
  const e = err as { code?: string; meta?: { target?: unknown } };
  if (e.code !== "P2002") return false;
  if (!field) return true;
  const target = e.meta?.target;
  if (Array.isArray(target)) return target.some((t) => String(t).includes(field));
  return typeof target === "string" ? target.includes(field) : true;
}
