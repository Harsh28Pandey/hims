import crypto from 'crypto';
import { Request, Response, Router } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { HospitalStatus, Role } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { PostgresRateLimitStore } from '../../lib/rateLimitStore';
import { ForbiddenError, sendSuccess, UnauthorizedError } from '../../lib/errors';
import { authenticate, signAccessToken, verifyCsrf } from '../../middleware/auth';
import { recordAuditLog } from '../../lib/audit';

const router = Router();

const REFRESH_COOKIE_NAME = 'hims_refresh';
const CSRF_COOKIE_NAME = 'hims_csrf';
const SESSION_HINT_COOKIE = 'hims_session';

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function setAuthCookies(res: Response, refreshToken: string, csrfToken: string): void {
  const maxAgeMs = env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000;
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    path: '/api/v1/auth',
    maxAge: maxAgeMs
  });
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    path: '/',
    maxAge: maxAgeMs
  });
  res.cookie(SESSION_HINT_COOKIE, '1', {
    httpOnly: false,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    path: '/',
    maxAge: maxAgeMs
  });
}

function clearAuthCookies(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
  res.clearCookie(CSRF_COOKIE_NAME, { path: '/' });
  res.clearCookie(SESSION_HINT_COOKIE, { path: '/' });
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  store: new PostgresRateLimitStore(),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip || '')}:${String(req.body?.email || '').toLowerCase()}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many login attempts. Please wait 15 minutes before trying again.'
      }
    });
  }
});

const loginSchema = z.object({
  email: z.string().email().trim().toLowerCase(),
  password: z.string().min(1)
});

const demoLoginSchema = z.object({
  email: z.string().email().trim().toLowerCase()
});

async function issueSession(
  req: Request,
  res: Response,
  user: {
    id: string;
    email: string;
    fullName: string;
    role: Role;
    hospitalId: string | null;
    isActive: boolean;
    hospital: { id: string; name: string; code: string; status: HospitalStatus } | null;
    doctorProfile: { id: string } | null;
    patientProfile: { id: string; uhid: string } | null;
  }
) {
  if (!user.isActive) {
    throw new ForbiddenError('User account is deactivated');
  }

  if (user.role !== Role.SUPER_ADMIN) {
    if (!user.hospital || user.hospital.status === HospitalStatus.SUSPENDED) {
      throw new ForbiddenError('Hospital account is suspended. Please contact platform administrator.');
    }
  }

  const rawRefresh = crypto.randomBytes(48).toString('hex');
  const csrfToken = crypto.randomBytes(24).toString('hex');
  const familyId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    await tx.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(rawRefresh),
        familyId,
        expiresAt
      }
    });
    await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() }
    });
  });

  const accessToken = signAccessToken({
    sub: user.id,
    role: user.role,
    hospitalId: user.hospitalId
  });

  setAuthCookies(res, rawRefresh, csrfToken);

  await recordAuditLog({
    hospitalId: user.hospitalId,
    userId: user.id,
    userEmail: user.email,
    role: user.role,
    action: 'LOGIN_SUCCESS',
    entityType: 'User',
    entityId: user.id,
    ipAddress: req.ip
  });

  sendSuccess(res, {
    accessToken,
    csrfToken,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      hospitalId: user.hospitalId,
      doctorId: user.doctorProfile?.id ?? null,
      patientId: user.patientProfile?.id ?? null,
      patientUhid: user.patientProfile?.uhid ?? null
    },
    hospital: user.hospital
      ? {
          id: user.hospital.id,
          name: user.hospital.name,
          code: user.hospital.code,
          status: user.hospital.status
        }
      : null
  });
}

router.get('/csrf', (_req: Request, res: Response) => {
  const csrfToken = crypto.randomBytes(24).toString('hex');
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    path: '/'
  });
  sendSuccess(res, { csrfToken });
});

router.post('/login', loginLimiter, async (req: Request, res: Response) => {
  const { email, password } = loginSchema.parse(req.body);

  const user = await prisma.user.findUnique({
    where: { email },
    include: {
      hospital: { select: { id: true, name: true, code: true, status: true } },
      doctorProfile: { select: { id: true } },
      patientProfile: { select: { id: true, uhid: true } }
    }
  });

  if (!user) {
    throw new UnauthorizedError('Invalid email or password');
  }

  const passwordValid = await bcrypt.compare(password, user.passwordHash);
  if (!passwordValid) {
    await recordAuditLog({
      hospitalId: user.hospitalId,
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      action: 'LOGIN_FAILED',
      entityType: 'User',
      entityId: user.id,
      ipAddress: req.ip
    });
    throw new UnauthorizedError('Invalid email or password');
  }

  await issueSession(req, res, user);
});

router.post('/demo-login', async (req: Request, res: Response) => {
  if (!env.DEMO_MODE) {
    throw new ForbiddenError('Demo login is disabled');
  }
  const { email } = demoLoginSchema.parse(req.body);
  const user = await prisma.user.findUnique({
    where: { email },
    include: {
      hospital: { select: { id: true, name: true, code: true, status: true } },
      doctorProfile: { select: { id: true } },
      patientProfile: { select: { id: true, uhid: true } }
    }
  });
  if (!user) {
    throw new UnauthorizedError('Demo account not found');
  }
  await issueSession(req, res, user);
});

router.post('/refresh', verifyCsrf, async (req: Request, res: Response) => {
  const rawRefresh = req.cookies?.[REFRESH_COOKIE_NAME];
  if (!rawRefresh || typeof rawRefresh !== 'string') {
    throw new UnauthorizedError('Refresh token missing');
  }

  const tokenRecord = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashToken(rawRefresh) },
    include: {
      user: {
        include: {
          hospital: { select: { id: true, name: true, code: true, status: true } },
          doctorProfile: { select: { id: true } },
          patientProfile: { select: { id: true, uhid: true } }
        }
      }
    }
  });

  if (!tokenRecord) {
    clearAuthCookies(res);
    throw new UnauthorizedError('Invalid refresh token');
  }

  if (tokenRecord.revokedAt) {
    await prisma.refreshToken.updateMany({
      where: { familyId: tokenRecord.familyId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    clearAuthCookies(res);
    throw new UnauthorizedError('Refresh token reuse detected. Session revoked.');
  }

  if (tokenRecord.expiresAt < new Date()) {
    clearAuthCookies(res);
    throw new UnauthorizedError('Refresh token expired');
  }

  const { user } = tokenRecord;
  if (!user.isActive) {
    await prisma.refreshToken.updateMany({
      where: { familyId: tokenRecord.familyId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    clearAuthCookies(res);
    throw new ForbiddenError('User account is deactivated');
  }

  if (user.role !== Role.SUPER_ADMIN && (!user.hospital || user.hospital.status === HospitalStatus.SUSPENDED)) {
    await prisma.refreshToken.updateMany({
      where: { familyId: tokenRecord.familyId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    clearAuthCookies(res);
    throw new ForbiddenError('Hospital account is suspended. Session terminated.');
  }

  const nextRawRefresh = crypto.randomBytes(48).toString('hex');
  const nextCsrf = crypto.randomBytes(24).toString('hex');
  const nextExpiresAt = new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    const created = await tx.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(nextRawRefresh),
        familyId: tokenRecord.familyId,
        expiresAt: nextExpiresAt
      }
    });
    await tx.refreshToken.update({
      where: { id: tokenRecord.id },
      data: { revokedAt: new Date(), replacedById: created.id }
    });
  });

  const accessToken = signAccessToken({
    sub: user.id,
    role: user.role,
    hospitalId: user.hospitalId
  });

  setAuthCookies(res, nextRawRefresh, nextCsrf);

  sendSuccess(res, {
    accessToken,
    csrfToken: nextCsrf,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      hospitalId: user.hospitalId,
      doctorId: user.doctorProfile?.id ?? null,
      patientId: user.patientProfile?.id ?? null,
      patientUhid: user.patientProfile?.uhid ?? null
    },
    hospital: user.hospital
      ? {
          id: user.hospital.id,
          name: user.hospital.name,
          code: user.hospital.code,
          status: user.hospital.status
        }
      : null
  });
});

router.post('/logout', verifyCsrf, async (req: Request, res: Response) => {
  const rawRefresh = req.cookies?.[REFRESH_COOKIE_NAME];
  if (rawRefresh && typeof rawRefresh === 'string') {
    const tokenRecord = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(rawRefresh) },
      include: { user: { select: { id: true, email: true, role: true, hospitalId: true } } }
    });
    if (tokenRecord) {
      await prisma.refreshToken.updateMany({
        where: { familyId: tokenRecord.familyId, revokedAt: null },
        data: { revokedAt: new Date() }
      });
      await recordAuditLog({
        hospitalId: tokenRecord.user.hospitalId,
        userId: tokenRecord.user.id,
        userEmail: tokenRecord.user.email,
        role: tokenRecord.user.role,
        action: 'LOGOUT',
        entityType: 'User',
        entityId: tokenRecord.user.id,
        ipAddress: req.ip
      });
    }
  }
  clearAuthCookies(res);
  sendSuccess(res, { loggedOut: true });
});

router.get('/me', authenticate, async (req: Request, res: Response) => {
  sendSuccess(res, {
    user: req.auth,
    hospital: req.auth?.hospitalId
      ? {
          id: req.auth.hospitalId,
          name: req.auth.hospitalName,
          code: req.auth.hospitalCode
        }
      : null
  });
});

export default router;
