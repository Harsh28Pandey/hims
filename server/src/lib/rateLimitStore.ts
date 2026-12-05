import type { ClientRateLimitInfo, Options, Store } from 'express-rate-limit';
import { prisma } from './prisma';

export class PostgresRateLimitStore implements Store {
  public localKeys = false;
  public prefix = 'rl:';
  private windowMs = 15 * 60 * 1000;

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  private fullKey(key: string): string {
    return `${this.prefix}${key}`;
  }

  async get(key: string): Promise<ClientRateLimitInfo | undefined> {
    const record = await prisma.rateLimitBucket.findUnique({
      where: { key: this.fullKey(key) }
    });
    if (!record || record.resetAt <= new Date()) {
      return undefined;
    }
    return {
      totalHits: record.count,
      resetTime: record.resetAt
    };
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const namespacedKey = this.fullKey(key);
    const nextResetAt = new Date(Date.now() + this.windowMs);
    const rows = await prisma.$queryRaw<{ count: number; reset_at: Date }[]>`
      INSERT INTO rate_limit_buckets (key, count, reset_at, created_at, updated_at)
      VALUES (${namespacedKey}, 1, ${nextResetAt}, NOW(), NOW())
      ON CONFLICT (key) DO UPDATE SET
        count = CASE
          WHEN rate_limit_buckets.reset_at <= NOW() THEN 1
          ELSE rate_limit_buckets.count + 1
        END,
        reset_at = CASE
          WHEN rate_limit_buckets.reset_at <= NOW() THEN ${nextResetAt}
          ELSE rate_limit_buckets.reset_at
        END,
        updated_at = NOW()
      RETURNING count, reset_at
    `;
    const row = rows[0];
    return {
      totalHits: Number(row.count),
      resetTime: new Date(row.reset_at)
    };
  }

  async decrement(key: string): Promise<void> {
    await prisma.rateLimitBucket.updateMany({
      where: { key: this.fullKey(key), count: { gt: 0 }, resetAt: { gt: new Date() } },
      data: { count: { decrement: 1 } }
    });
  }

  async resetKey(key: string): Promise<void> {
    await prisma.rateLimitBucket.deleteMany({
      where: { key: this.fullKey(key) }
    });
  }
}
