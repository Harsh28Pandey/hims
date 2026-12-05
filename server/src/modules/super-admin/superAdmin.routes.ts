import { Request, Response, Router } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { HospitalStatus, Prisma, Role } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { BadRequestError, ConflictError, NotFoundError, sendSuccess } from '../../lib/errors';
import { authenticate, requireRoles } from '../../middleware/auth';
import { recordAuditLog } from '../../lib/audit';

const router = Router();

router.use(authenticate, requireRoles(Role.SUPER_ADMIN));

const listQuerySchema = z.object({
  q: z.string().optional(),
  status: z.enum(['ALL', 'ACTIVE', 'SUSPENDED']).optional().default('ALL'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10)
});

const createHospitalSchema = z.object({
  name: z.string().min(2).max(150).trim(),
  code: z.string().min(2).max(20).trim().toUpperCase(),
  address: z.string().min(3).max(250).trim(),
  city: z.string().min(2).max(80).trim(),
  state: z.string().min(2).max(80).trim(),
  phone: z.string().min(6).max(30).trim(),
  email: z.string().email().trim().toLowerCase(),
  gstin: z.string().max(30).trim().optional().or(z.literal('')),
  uhidPrefix: z.string().min(2).max(10).trim().toUpperCase().optional(),
  adminFullName: z.string().min(2).max(120).trim(),
  adminEmail: z.string().email().trim().toLowerCase(),
  adminPassword: z.string().min(8).max(100),
  adminPhone: z.string().max(30).trim().optional()
});

const updateHospitalSchema = z.object({
  name: z.string().min(2).max(150).trim().optional(),
  address: z.string().min(3).max(250).trim().optional(),
  city: z.string().min(2).max(80).trim().optional(),
  state: z.string().min(2).max(80).trim().optional(),
  phone: z.string().min(6).max(30).trim().optional(),
  email: z.string().email().trim().toLowerCase().optional(),
  gstin: z.string().max(30).trim().optional().nullable()
});

const statusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED'])
});

const createAdminSchema = z.object({
  fullName: z.string().min(2).max(120).trim(),
  email: z.string().email().trim().toLowerCase(),
  password: z.string().min(8).max(100),
  phone: z.string().max(30).trim().optional()
});

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

router.get('/stats', async (_req: Request, res: Response) => {
  const [totalHospitals, activeHospitals, suspendedHospitals, totalStaffUsers, totalDoctors, totalAppointments, revenueSum, hospitalSummaries] =
    await Promise.all([
      prisma.hospital.count(),
      prisma.hospital.count({ where: { status: HospitalStatus.ACTIVE } }),
      prisma.hospital.count({ where: { status: HospitalStatus.SUSPENDED } }),
      prisma.user.count({ where: { role: { notIn: [Role.SUPER_ADMIN, Role.PATIENT] } } }),
      prisma.doctor.count(),
      prisma.appointment.count(),
      prisma.payment.aggregate({ _sum: { amount: true } }),
      prisma.hospital.findMany({
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          city: true,
          status: true,
          _count: {
            select: {
              users: true,
              departments: true,
              doctors: true,
              appointments: true,
              beds: true
            }
          }
        }
      })
    ]);

  const paymentByHospital = await prisma.payment.groupBy({
    by: ['hospitalId'],
    _sum: { amount: true }
  });

  const revenueMap = new Map(paymentByHospital.map((row) => [row.hospitalId, Number(row._sum.amount || 0)]));

  sendSuccess(res, {
    totalHospitals,
    activeHospitals,
    suspendedHospitals,
    totalStaffUsers,
    totalDoctors,
    totalAppointments,
    totalPlatformRevenue: Number(revenueSum._sum.amount || 0),
    hospitalsOverview: hospitalSummaries.map((h) => ({
      id: h.id,
      code: h.code,
      name: h.name,
      city: h.city,
      status: h.status,
      usersCount: h._count.users,
      departmentsCount: h._count.departments,
      doctorsCount: h._count.doctors,
      appointmentsCount: h._count.appointments,
      bedsCount: h._count.beds,
      revenue: revenueMap.get(h.id) ?? 0
    }))
  });
});

router.get('/hospitals', async (req: Request, res: Response) => {
  const { q, status, page, limit } = listQuerySchema.parse(req.query);

  const where: Prisma.HospitalWhereInput = {};
  if (status !== 'ALL') {
    where.status = status as HospitalStatus;
  }
  if (q && q.trim()) {
    const term = q.trim();
    where.OR = [
      { name: { contains: term, mode: 'insensitive' } },
      { code: { contains: term, mode: 'insensitive' } },
      { city: { contains: term, mode: 'insensitive' } },
      { email: { contains: term, mode: 'insensitive' } }
    ];
  }

  const [total, items] = await Promise.all([
    prisma.hospital.count({ where }),
    prisma.hospital.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        code: true,
        slug: true,
        address: true,
        city: true,
        state: true,
        phone: true,
        email: true,
        gstin: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: {
            users: true,
            departments: true,
            doctors: true,
            beds: true
          }
        }
      }
    })
  ]);

  sendSuccess(res, items, 200, {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit))
  });
});

router.post('/hospitals', async (req: Request, res: Response) => {
  const input = createHospitalSchema.parse(req.body);
  const slug = `${slugify(input.name)}-${input.code.toLowerCase()}`;

  const [existingCode, existingAdmin] = await Promise.all([
    prisma.hospital.findUnique({ where: { code: input.code } }),
    prisma.user.findUnique({ where: { email: input.adminEmail } })
  ]);

  if (existingCode) {
    throw new ConflictError(`Hospital code ${input.code} already exists`);
  }
  if (existingAdmin) {
    throw new ConflictError(`User email ${input.adminEmail} is already registered`);
  }

  const passwordHash = await bcrypt.hash(input.adminPassword, env.BCRYPT_ROUNDS);

  const created = await prisma.$transaction(async (tx) => {
    const hospital = await tx.hospital.create({
      data: {
        name: input.name,
        code: input.code,
        slug,
        address: input.address,
        city: input.city,
        state: input.state,
        phone: input.phone,
        email: input.email,
        gstin: input.gstin || null,
        status: HospitalStatus.ACTIVE,
        settings: {
          uhidPrefix: input.uhidPrefix || input.code.replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'HP',
          currency: 'INR',
          defaultTaxPercent: 5,
          defaultConsultationFee: 700
        }
      }
    });

    const adminUser = await tx.user.create({
      data: {
        hospitalId: hospital.id,
        email: input.adminEmail,
        passwordHash,
        fullName: input.adminFullName,
        phone: input.adminPhone || input.phone,
        role: Role.HOSPITAL_ADMIN
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        isActive: true
      }
    });

    return { hospital, adminUser };
  });

  await recordAuditLog({
    hospitalId: created.hospital.id,
    userId: req.auth?.userId,
    userEmail: req.auth?.email,
    role: req.auth?.role,
    action: 'HOSPITAL_CREATED',
    entityType: 'Hospital',
    entityId: created.hospital.id,
    details: { code: created.hospital.code, adminEmail: created.adminUser.email },
    ipAddress: req.ip
  });

  sendSuccess(res, created, 201);
});

router.patch('/hospitals/:id', async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const input = updateHospitalSchema.parse(req.body);

  const existing = await prisma.hospital.findUnique({ where: { id } });
  if (!existing) {
    throw new NotFoundError('Hospital not found');
  }

  const updated = await prisma.hospital.update({
    where: { id },
    data: input
  });

  await recordAuditLog({
    hospitalId: id,
    userId: req.auth?.userId,
    userEmail: req.auth?.email,
    role: req.auth?.role,
    action: 'HOSPITAL_UPDATED',
    entityType: 'Hospital',
    entityId: id,
    details: input,
    ipAddress: req.ip
  });

  sendSuccess(res, updated);
});

router.patch('/hospitals/:id/status', async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const { status } = statusSchema.parse(req.body);

  const existing = await prisma.hospital.findUnique({ where: { id } });
  if (!existing) {
    throw new NotFoundError('Hospital not found');
  }

  const updated = await prisma.$transaction(async (tx) => {
    const h = await tx.hospital.update({
      where: { id },
      data: { status: status as HospitalStatus }
    });

    if (status === 'SUSPENDED') {
      await tx.refreshToken.updateMany({
        where: { user: { hospitalId: id }, revokedAt: null },
        data: { revokedAt: new Date() }
      });
    }
    return h;
  });

  await recordAuditLog({
    hospitalId: id,
    userId: req.auth?.userId,
    userEmail: req.auth?.email,
    role: req.auth?.role,
    action: status === 'SUSPENDED' ? 'HOSPITAL_SUSPENDED' : 'HOSPITAL_ACTIVATED',
    entityType: 'Hospital',
    entityId: id,
    details: { previousStatus: existing.status, newStatus: status },
    ipAddress: req.ip
  });

  sendSuccess(res, updated);
});

router.get('/hospitals/:id/admins', async (req: Request, res: Response) => {
  const hospitalId = String(req.params.id);
  const hospital = await prisma.hospital.findUnique({ where: { id: hospitalId }, select: { id: true, name: true } });
  if (!hospital) {
    throw new NotFoundError('Hospital not found');
  }

  const admins = await prisma.user.findMany({
    where: { hospitalId, role: Role.HOSPITAL_ADMIN },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      email: true,
      fullName: true,
      phone: true,
      isActive: true,
      lastLoginAt: true,
      createdAt: true
    }
  });

  sendSuccess(res, { hospital, admins });
});

router.post('/hospitals/:id/admins', async (req: Request, res: Response) => {
  const hospitalId = String(req.params.id);
  const input = createAdminSchema.parse(req.body);

  const hospital = await prisma.hospital.findUnique({ where: { id: hospitalId } });
  if (!hospital) {
    throw new NotFoundError('Hospital not found');
  }

  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) {
    throw new ConflictError('A user with this email already exists');
  }

  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);
  const admin = await prisma.user.create({
    data: {
      hospitalId,
      email: input.email,
      passwordHash,
      fullName: input.fullName,
      phone: input.phone || null,
      role: Role.HOSPITAL_ADMIN
    },
    select: {
      id: true,
      email: true,
      fullName: true,
      phone: true,
      role: true,
      isActive: true,
      createdAt: true
    }
  });

  await recordAuditLog({
    hospitalId,
    userId: req.auth?.userId,
    userEmail: req.auth?.email,
    role: req.auth?.role,
    action: 'HOSPITAL_ADMIN_CREATED',
    entityType: 'User',
    entityId: admin.id,
    details: { email: admin.email },
    ipAddress: req.ip
  });

  sendSuccess(res, admin, 201);
});

router.patch('/admins/:userId/status', async (req: Request, res: Response) => {
  const userId = String(req.params.userId);
  const body = z.object({ isActive: z.boolean() }).parse(req.body);

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || user.role !== Role.HOSPITAL_ADMIN) {
    throw new BadRequestError('Hospital admin user not found');
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: { isActive: body.isActive },
    select: { id: true, email: true, fullName: true, isActive: true }
  });

  if (!body.isActive) {
    await prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
  }

  sendSuccess(res, updated);
});

router.get('/audit-logs', async (req: Request, res: Response) => {
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));

  const [total, items] = await Promise.all([
    prisma.auditLog.count(),
    prisma.auditLog.findMany({
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        hospital: { select: { code: true, name: true } }
      }
    })
  ]);

  sendSuccess(res, items, 200, {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit))
  });
});

export default router;
