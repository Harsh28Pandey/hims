import crypto from 'crypto';
import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { HospitalStatus, Role } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { ForbiddenError, UnauthorizedError } from '../lib/errors';
import { getTenantDb, TenantDbClient } from '../lib/tenantDb';

export interface AuthContext {
  userId: string;
  email: string;
  fullName: string;
  role: Role;
  hospitalId: string | null;
  hospitalName: string | null;
  hospitalCode: string | null;
  doctorId: string | null;
  patientId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
      tenantDb?: TenantDbClient;
    }
  }
}

export interface AccessTokenPayload {
  sub: string;
  role: Role;
  hospitalId: string | null;
}

export function signAccessToken(payload: AccessTokenPayload): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn']
  });
}

export async function authenticate(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    throw new UnauthorizedError('Missing or invalid authorization token');
  }

  const token = header.slice(7).trim();
  let decoded: AccessTokenPayload;
  try {
    decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
  } catch {
    throw new UnauthorizedError('Invalid or expired access token');
  }

  const user = await prisma.user.findUnique({
    where: { id: decoded.sub },
    include: {
      hospital: { select: { id: true, name: true, code: true, status: true } },
      doctorProfile: { select: { id: true } },
      patientProfile: { select: { id: true } }
    }
  });

  if (!user || !user.isActive) {
    throw new UnauthorizedError('Account is inactive or no longer exists');
  }

  if (user.role !== Role.SUPER_ADMIN) {
    if (!user.hospitalId || !user.hospital) {
      throw new ForbiddenError('Hospital assignment is missing');
    }
    if (user.hospital.status === HospitalStatus.SUSPENDED) {
      throw new ForbiddenError('Hospital account is suspended. Access revoked.');
    }
  }

  req.auth = {
    userId: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    hospitalId: user.hospitalId,
    hospitalName: user.hospital?.name ?? null,
    hospitalCode: user.hospital?.code ?? null,
    doctorId: user.doctorProfile?.id ?? null,
    patientId: user.patientProfile?.id ?? null
  };

  if (user.hospitalId) {
    req.tenantDb = getTenantDb(user.hospitalId);
  }

  next();
}

export function requireRoles(...allowedRoles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      throw new UnauthorizedError('Authentication required');
    }
    if (!allowedRoles.includes(req.auth.role)) {
      throw new ForbiddenError('You do not have permission to perform this action');
    }
    next();
  };
}

export function requireTenant(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }
  if (req.auth.role === Role.SUPER_ADMIN || !req.auth.hospitalId || !req.tenantDb) {
    throw new ForbiddenError('Super Admin cannot access hospital clinical or operational records');
  }
  next();
}

export function verifyCsrf(req: Request, _res: Response, next: NextFunction): void {
  const cookieToken = req.cookies?.hims_csrf;
  const headerToken = req.header('x-csrf-token');

  if (!cookieToken || !headerToken || typeof cookieToken !== 'string') {
    throw new ForbiddenError('Invalid or missing CSRF token');
  }

  const a = Buffer.from(cookieToken);
  const b = Buffer.from(headerToken);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new ForbiddenError('CSRF token mismatch');
  }

  next();
}
