import crypto from 'crypto';
import { Request, Response, Router } from 'express';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { sendSuccess, UnauthorizedError } from '../../lib/errors';

const router = Router();

function isValidCronSecret(headerValue: string | undefined): boolean {
  if (!headerValue) return false;
  const expected = `Bearer ${env.CRON_SECRET}`;
  const a = Buffer.from(headerValue);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

router.get('/cleanup', async (req: Request, res: Response) => {
  if (!isValidCronSecret(req.headers.authorization)) {
    throw new UnauthorizedError('Invalid or missing cron authorization secret');
  }

  const now = new Date();
  const revokedCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [bucketResult, tokenResult] = await prisma.$transaction([
    prisma.rateLimitBucket.deleteMany({
      where: { resetAt: { lt: now } }
    }),
    prisma.refreshToken.deleteMany({
      where: {
        OR: [{ expiresAt: { lt: now } }, { revokedAt: { lt: revokedCutoff } }]
      }
    })
  ]);

  sendSuccess(res, {
    deletedRateLimitBuckets: bucketResult.count,
    deletedRefreshTokens: tokenResult.count,
    executedAt: now.toISOString()
  });
});

export default router;
