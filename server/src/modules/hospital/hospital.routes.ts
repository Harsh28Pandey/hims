import { Request, Response, Router } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { Prisma, Role } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { BadRequestError, ConflictError, NotFoundError, sendSuccess } from '../../lib/errors';
import { authenticate, requireRoles, requireTenant } from '../../middleware/auth';
import { recordAuditLog } from '../../lib/audit';

const router = Router();

router.use(authenticate, requireTenant);

const updateSettingsSchema = z.object({
  name: z.string().min(2).max(150).trim().optional(),
  address: z.string().min(3).max(250).trim().optional(),
  city: z.string().min(2).max(80).trim().optional(),
  state: z.string().min(2).max(80).trim().optional(),
  phone: z.string().min(6).max(30).trim().optional(),
  email: z.string().email().trim().toLowerCase().optional(),
  gstin: z.string().max(30).trim().optional().nullable(),
  uhidPrefix: z.string().min(2).max(10).trim().toUpperCase().optional(),
  defaultTaxPercent: z.coerce.number().min(0).max(50).optional(),
  defaultConsultationFee: z.coerce.number().min(0).max(100000).optional()
});

const departmentSchema = z.object({
  code: z.string().min(2).max(20).trim().toUpperCase(),
  name: z.string().min(2).max(100).trim(),
  description: z.string().max(300).trim().optional()
});

const updateDepartmentSchema = z.object({
  name: z.string().min(2).max(100).trim().optional(),
  description: z.string().max(300).trim().optional().nullable(),
  isActive: z.boolean().optional()
});

const STAFF_ROLES: Role[] = [
  Role.HOSPITAL_ADMIN,
  Role.RECEPTIONIST,
  Role.NURSE,
  Role.LAB_TECH,
  Role.PHARMACIST,
  Role.ACCOUNTANT,
  Role.INVENTORY_MANAGER
];

const createStaffSchema = z.object({
  fullName: z.string().min(2).max(120).trim(),
  email: z.string().email().trim().toLowerCase(),
  password: z.string().min(8).max(100),
  phone: z.string().max(30).trim().optional(),
  role: z.enum([
    'HOSPITAL_ADMIN',
    'RECEPTIONIST',
    'NURSE',
    'LAB_TECH',
    'PHARMACIST',
    'ACCOUNTANT',
    'INVENTORY_MANAGER'
  ])
});

const updateStaffSchema = z.object({
  fullName: z.string().min(2).max(120).trim().optional(),
  phone: z.string().max(30).trim().optional().nullable(),
  role: z
    .enum([
      'HOSPITAL_ADMIN',
      'RECEPTIONIST',
      'NURSE',
      'LAB_TECH',
      'PHARMACIST',
      'ACCOUNTANT',
      'INVENTORY_MANAGER'
    ])
    .optional(),
  isActive: z.boolean().optional()
});

router.get('/profile', async (req: Request, res: Response) => {
  const hospital = await prisma.hospital.findUnique({
    where: { id: req.auth!.hospitalId! },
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
      settings: true,
      createdAt: true
    }
  });
  sendSuccess(res, hospital);
});

router.patch('/settings', requireRoles(Role.HOSPITAL_ADMIN), async (req: Request, res: Response) => {
  const input = updateSettingsSchema.parse(req.body);
  const hospitalId = req.auth!.hospitalId!;

  const existing = await prisma.hospital.findUniqueOrThrow({ where: { id: hospitalId } });
  const prevSettings = (existing.settings as Record<string, unknown>) || {};
  const nextSettings = {
    ...prevSettings,
    ...(input.uhidPrefix !== undefined ? { uhidPrefix: input.uhidPrefix } : {}),
    ...(input.defaultTaxPercent !== undefined ? { defaultTaxPercent: input.defaultTaxPercent } : {}),
    ...(input.defaultConsultationFee !== undefined
      ? { defaultConsultationFee: input.defaultConsultationFee }
      : {})
  };

  const updated = await prisma.hospital.update({
    where: { id: hospitalId },
    data: {
      name: input.name,
      address: input.address,
      city: input.city,
      state: input.state,
      phone: input.phone,
      email: input.email,
      gstin: input.gstin,
      settings: nextSettings as Prisma.InputJsonValue
    }
  });

  await recordAuditLog({
    hospitalId,
    userId: req.auth!.userId,
    userEmail: req.auth!.email,
    role: req.auth!.role,
    action: 'HOSPITAL_SETTINGS_UPDATED',
    entityType: 'Hospital',
    entityId: hospitalId,
    ipAddress: req.ip
  });

  sendSuccess(res, updated);
});

router.get('/overview', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const [patientsCount, doctorsCount, appointmentsCount, activeAdmissions, pendingLabs] = await Promise.all([
    db.patient.count(),
    db.doctor.count(),
    db.appointment.count(),
    db.admission.count({ where: { status: 'ADMITTED' } }),
    db.labOrder.count({ where: { status: { in: ['ORDERED', 'SAMPLE_COLLECTED', 'PROCESSING'] } } })
  ]);

  sendSuccess(res, {
    patientsCount,
    doctorsCount,
    appointmentsCount,
    activeAdmissions,
    pendingLabs
  });
});

router.get('/departments', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const q = String(req.query.q || '').trim();
  const activeOnly = req.query.activeOnly === 'true';

  const where: Prisma.DepartmentWhereInput = {};
  if (activeOnly) {
    where.isActive = true;
  }
  if (q) {
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { code: { contains: q, mode: 'insensitive' } }
    ];
  }

  const departments = await db.department.findMany({
    where,
    orderBy: { name: 'asc' },
    include: { _count: { select: { doctors: true } } }
  });
  sendSuccess(res, departments);
});

router.post('/departments', requireRoles(Role.HOSPITAL_ADMIN), async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const input = departmentSchema.parse(req.body);
  const created = await db.department.create({
    data: {
      hospitalId: req.auth!.hospitalId!,
      code: input.code,
      name: input.name,
      description: input.description || null
    }
  });
  sendSuccess(res, created, 201);
});

router.patch('/departments/:id', requireRoles(Role.HOSPITAL_ADMIN), async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const id = String(req.params.id);
  const input = updateDepartmentSchema.parse(req.body);
  const updated = await db.department.update({
    where: { id },
    data: input
  });
  sendSuccess(res, updated);
});

router.get('/staff', requireRoles(Role.HOSPITAL_ADMIN), async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const q = String(req.query.q || '').trim();
  const roleFilter = String(req.query.role || 'ALL');
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));

  const where: Prisma.UserWhereInput = {
    role: { notIn: [Role.SUPER_ADMIN, Role.PATIENT] }
  };
  if (roleFilter !== 'ALL') {
    where.role = roleFilter as Role;
  }
  if (q) {
    where.OR = [
      { fullName: { contains: q, mode: 'insensitive' } },
      { email: { contains: q, mode: 'insensitive' } }
    ];
  }

  const [total, items] = await Promise.all([
    db.user.count({ where }),
    db.user.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        isActive: true,
        lastLoginAt: true,
        createdAt: true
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

router.post('/staff', requireRoles(Role.HOSPITAL_ADMIN), async (req: Request, res: Response) => {
  const input = createStaffSchema.parse(req.body);
  const hospitalId = req.auth!.hospitalId!;

  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) {
    throw new ConflictError('A user with this email already exists');
  }

  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);
  const created = await req.tenantDb!.user.create({
    data: {
      hospitalId,
      email: input.email,
      passwordHash,
      fullName: input.fullName,
      phone: input.phone || null,
      role: input.role as Role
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
    userId: req.auth!.userId,
    userEmail: req.auth!.email,
    role: req.auth!.role,
    action: 'STAFF_CREATED',
    entityType: 'User',
    entityId: created.id,
    details: { role: created.role, email: created.email },
    ipAddress: req.ip
  });

  sendSuccess(res, created, 201);
});

router.patch('/staff/:id', requireRoles(Role.HOSPITAL_ADMIN), async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const input = updateStaffSchema.parse(req.body);
  const db = req.tenantDb!;

  const existing = await db.user.findUnique({ where: { id } });
  if (!existing || existing.role === Role.PATIENT || existing.role === Role.SUPER_ADMIN) {
    throw new NotFoundError('Staff member not found');
  }
  if (existing.id === req.auth!.userId && input.isActive === false) {
    throw new BadRequestError('You cannot deactivate your own admin account');
  }
  if (input.role && !STAFF_ROLES.includes(input.role as Role)) {
    throw new BadRequestError('Invalid staff role');
  }

  const updated = await db.user.update({
    where: { id },
    data: input,
    select: {
      id: true,
      email: true,
      fullName: true,
      phone: true,
      role: true,
      isActive: true
    }
  });

  if (input.isActive === false) {
    await prisma.refreshToken.updateMany({
      where: { userId: id, revokedAt: null },
      data: { revokedAt: new Date() }
    });
  }

  sendSuccess(res, updated);
});

router.get('/audit-logs', requireRoles(Role.HOSPITAL_ADMIN), async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
  const [total, items] = await Promise.all([
    db.auditLog.count(),
    db.auditLog.findMany({
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' }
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
