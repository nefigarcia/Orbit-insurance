import { prisma } from "./db";
import { hmacHex } from "./security";

/**
 * Fixed-window rate limiter backed by MySQL so it works across serverless instances.
 * `identifier` is hashed before storage.
 */
export async function hitRateLimit(
  scope: string,
  identifier: string,
  limit: number,
  windowSeconds: number
): Promise<{ ok: boolean; remaining: number }> {
  const windowIndex = Math.floor(Date.now() / 1000 / windowSeconds);
  const key = `${scope}:${hmacHex(identifier, "rl").slice(0, 40)}:${windowIndex}`;
  const expiresAt = new Date((windowIndex + 1) * windowSeconds * 1000);
  await prisma.$executeRaw`
    INSERT INTO rate_limit_buckets (\`key\`, \`count\`, expiresAt)
    VALUES (${key}, 1, ${expiresAt})
    ON DUPLICATE KEY UPDATE \`count\` = \`count\` + 1`;
  const row = await prisma.rateLimitBucket.findUnique({ where: { key }, select: { count: true } });
  const count = row?.count ?? 1;
  return { ok: count <= limit, remaining: Math.max(0, limit - count) };
}

export async function purgeExpiredRateLimits(): Promise<number> {
  const res = await prisma.rateLimitBucket.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  return res.count;
}
