import { Request, Response, Router } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { Gender, Prisma, Role } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { ConflictError, ForbiddenError, NotFoundError, sendSuccess } from '../../lib/errors';
import { authenticate, requireRoles, requireTenant } from '../../middleware/auth';
import { recordAuditLog } from '../../lib/audit';

const router = Router();

router.use(authenticate, requireTenant);

const CLINICAL_VIEW_ROLES: Role[] = [
  Role.HOSPITAL_ADMIN,
  Role.DOCTOR,
  Role.RECEPTIONIST,
  Role.NURSE,
  Role.LAB_TECH,
  Role.PHARMACIST,
  Role.ACCOUNTANT
];

const PATIENT_WRITE_ROLES: Role[] = [Role.HOSPITAL_ADMIN, Role.RECEPTIONIST];

const createPatientSchema = z.object({
  firstName: z.string().min(1).max(80).trim(),
  lastName: z.string().min(1).max(80).trim(),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']),
  bloodGroup: z.string().max(10).trim().optional().nullable(),
  phone: z.string().min(6).max(30).trim(),
  email: z.string().email().trim().toLowerCase().optional().or(z.literal('')),
  address: z.string().min(3).max(250).trim(),
  city: z.string().max(80).trim().optional(),
  state: z.string().max(80).trim().optional(),
  allergies: z.string().max(500).trim().optional(),
  chronicConditions: z.string().max(500).trim().optional(),
  emergencyContactName: z.string().min(2).max(120).trim(),
  emergencyContactPhone: z.string().min(6).max(30).trim(),
  emergencyContactRelation: z.string().min(2).max(60).trim(),
  portalPassword: z.string().min(8).max(100).optional()
});

const updatePatientSchema = z.object({
  firstName: z.string().min(1).max(80).trim().optional(),
  lastName: z.string().min(1).max(80).trim().optional(),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
  bloodGroup: z.string().max(10).trim().optional().nullable(),
  phone: z.string().min(6).max(30).trim().optional(),
  email: z.string().email().trim().toLowerCase().optional().nullable().or(z.literal('')),
  address: z.string().min(3).max(250).trim().optional(),
  city: z.string().max(80).trim().optional().nullable(),
  state: z.string().max(80).trim().optional().nullable(),
  allergies: z.string().max(500).trim().optional().nullable(),
  chronicConditions: z.string().max(500).trim().optional().nullable(),
  emergencyContactName: z.string().min(2).max(120).trim().optional(),
  emergencyContactPhone: z.string().min(6).max(30).trim().optional(),
  emergencyContactRelation: z.string().min(2).max(60).trim().optional(),
  isActive: z.boolean().optional()
});

router.get('/', requireRoles(...CLINICAL_VIEW_ROLES), async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const q = String(req.query.q || '').trim();
  const gender = String(req.query.gender || 'ALL');
  const status = String(req.query.status || 'ACTIVE');
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 15)));

  const where: Prisma.PatientWhereInput = {};
  if (status === 'ACTIVE') where.isActive = true;
  if (status === 'INACTIVE') where.isActive = false;
  if (gender !== 'ALL') where.gender = gender as Gender;
  if (q) {
    where.OR = [
      { uhid: { contains: q, mode: 'insensitive' } },
      { firstName: { contains: q, mode: 'insensitive' } },
      { lastName: { contains: q, mode: 'insensitive' } },
      { phone: { contains: q, mode: 'insensitive' } },
      { email: { contains: q, mode: 'insensitive' } }
    ];
  }

  const [total, patients] = await Promise.all([
    db.patient.count({ where }),
    db.patient.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          select: {
            appointments: true,
            opdVisits: true,
            admissions: true,
            invoices: true
          }
        }
      }
    })
  ]);

  sendSuccess(res, patients, 200, {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit))
  });
});

router.get('/me/portal', requireRoles(Role.PATIENT), async (req: Request, res: Response) => {
  if (!req.auth!.patientId) {
    throw new ForbiddenError('Patient profile is not linked to this account');
  }
  const db = req.tenantDb!;
  const patient = await db.patient.findUnique({
    where: { id: req.auth!.patientId },
    include: {
      appointments: {
        orderBy: { slotStartAt: 'desc' },
        include: {
          doctor: { include: { user: { select: { fullName: true } } } },
          department: { select: { name: true } }
        }
      },
      opdVisits: {
        orderBy: { visitDate: 'desc' },
        include: {
          doctor: { include: { user: { select: { fullName: true } } } },
          prescriptions: { include: { items: true } }
        }
      },
      prescriptions: {
        orderBy: { createdAt: 'desc' },
        include: {
          doctor: { include: { user: { select: { fullName: true } } } },
          items: true
        }
      },
      admissions: {
        orderBy: { admittedAt: 'desc' },
        include: {
          doctor: { include: { user: { select: { fullName: true } } } },
          bed: { include: { room: { include: { ward: true } } } }
        }
      },
      labOrders: {
        orderBy: { orderedAt: 'desc' },
        include: { items: true, doctor: { include: { user: { select: { fullName: true } } } } }
      },
      invoices: {
        orderBy: { createdAt: 'desc' },
        include: { items: true, payments: true }
      }
    }
  });
  if (!patient) throw new NotFoundError('Patient record not found');
  sendSuccess(res, patient);
});

router.get('/:id', requireRoles(...CLINICAL_VIEW_ROLES, Role.PATIENT), async (req: Request, res: Response) => {
  const id = String(req.params.id);
  if (req.auth!.role === Role.PATIENT && req.auth!.patientId !== id) {
    throw new ForbiddenError('Patients can only access their own record');
  }

  const db = req.tenantDb!;
  const patient = await db.patient.findUnique({
    where: { id },
    include: {
      appointments: {
        orderBy: { slotStartAt: 'desc' },
        take: 25,
        include: {
          doctor: { include: { user: { select: { fullName: true } } } },
          department: { select: { name: true } }
        }
      },
      opdVisits: {
        orderBy: { visitDate: 'desc' },
        take: 25,
        include: {
          doctor: { include: { user: { select: { fullName: true } } } },
          prescriptions: { include: { items: true } }
        }
      },
      admissions: {
        orderBy: { admittedAt: 'desc' },
        take: 15,
        include: {
          doctor: { include: { user: { select: { fullName: true } } } },
          bed: { include: { room: { include: { ward: true } } } },
          notes: { orderBy: { recordedAt: 'desc' }, include: { author: { select: { fullName: true, role: true } } } }
        }
      },
      labOrders: {
        orderBy: { orderedAt: 'desc' },
        take: 25,
        include: { items: true }
      },
      invoices: {
        orderBy: { createdAt: 'desc' },
        take: 25,
        include: { payments: true, items: true }
      }
    }
  });

  if (!patient) {
    throw new NotFoundError('Patient not found');
  }

  sendSuccess(res, patient);
});

router.post('/', requireRoles(...PATIENT_WRITE_ROLES), async (req: Request, res: Response) => {
  const input = createPatientSchema.parse(req.body);
  const hospitalId = req.auth!.hospitalId!;
  const db = req.tenantDb!;

  if (input.email && input.portalPassword) {
    const existingEmail = await prisma.user.findUnique({ where: { email: input.email } });
    if (existingEmail) {
      throw new ConflictError('A user with this email already exists');
    }
  }

  const hospital = await prisma.hospital.findUniqueOrThrow({ where: { id: hospitalId } });
  const settings = (hospital.settings as Record<string, unknown>) || {};
  const prefix = String(settings.uhidPrefix || hospital.code.replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'HP');
  const year = new Date().getUTCFullYear();
  const uhidStart = `${prefix}-${year}-`;

  const created = await db.$transaction(async (tx) => {
    const latest = await tx.patient.findFirst({
      where: { uhid: { startsWith: uhidStart } },
      orderBy: { uhid: 'desc' },
      select: { uhid: true }
    });

    const lastSeq = latest ? Number(latest.uhid.split('-').pop() || '0') : 0;
    const nextUhid = `${uhidStart}${String(lastSeq + 1).padStart(4, '0')}`;

    let userId: string | null = null;
    if (input.email && input.portalPassword) {
      const passwordHash = await bcrypt.hash(input.portalPassword, env.BCRYPT_ROUNDS);
      const portalUser = await tx.user.create({
        data: {
          hospitalId,
          email: input.email,
          passwordHash,
          fullName: `${input.firstName} ${input.lastName}`,
          phone: input.phone,
          role: Role.PATIENT
        }
      });
      userId = portalUser.id;
    }

    return tx.patient.create({
      data: {
        hospitalId,
        userId,
        uhid: nextUhid,
        firstName: input.firstName,
        lastName: input.lastName,
        dateOfBirth: new Date(`${input.dateOfBirth}T00:00:00.000Z`),
        gender: input.gender as Gender,
        bloodGroup: input.bloodGroup || null,
        phone: input.phone,
        email: input.email || null,
        address: input.address,
        city: input.city || null,
        state: input.state || null,
        allergies: input.allergies || null,
        chronicConditions: input.chronicConditions || null,
        emergencyContactName: input.emergencyContactName,
        emergencyContactPhone: input.emergencyContactPhone,
        emergencyContactRelation: input.emergencyContactRelation
      }
    });
  });

  await recordAuditLog({
    hospitalId,
    userId: req.auth!.userId,
    userEmail: req.auth!.email,
    role: req.auth!.role,
    action: 'PATIENT_REGISTERED',
    entityType: 'Patient',
    entityId: created.id,
    details: { uhid: created.uhid },
    ipAddress: req.ip
  });

  sendSuccess(res, created, 201);
});

router.patch('/:id', requireRoles(...PATIENT_WRITE_ROLES, Role.DOCTOR), async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const input = updatePatientSchema.parse(req.body);
  const db = req.tenantDb!;

  const data: Prisma.PatientUpdateInput = {
    ...(input.firstName !== undefined ? { firstName: input.firstName } : {}),
    ...(input.lastName !== undefined ? { lastName: input.lastName } : {}),
    ...(input.dateOfBirth !== undefined
      ? { dateOfBirth: new Date(`${input.dateOfBirth}T00:00:00.000Z`) }
      : {}),
    ...(input.gender !== undefined ? { gender: input.gender as Gender } : {}),
    ...(input.bloodGroup !== undefined ? { bloodGroup: input.bloodGroup } : {}),
    ...(input.phone !== undefined ? { phone: input.phone } : {}),
    ...(input.email !== undefined ? { email: input.email || null } : {}),
    ...(input.address !== undefined ? { address: input.address } : {}),
    ...(input.city !== undefined ? { city: input.city } : {}),
    ...(input.state !== undefined ? { state: input.state } : {}),
    ...(input.allergies !== undefined ? { allergies: input.allergies } : {}),
    ...(input.chronicConditions !== undefined ? { chronicConditions: input.chronicConditions } : {}),
    ...(input.emergencyContactName !== undefined ? { emergencyContactName: input.emergencyContactName } : {}),
    ...(input.emergencyContactPhone !== undefined ? { emergencyContactPhone: input.emergencyContactPhone } : {}),
    ...(input.emergencyContactRelation !== undefined
      ? { emergencyContactRelation: input.emergencyContactRelation }
      : {}),
    ...(input.isActive !== undefined ? { isActive: input.isActive } : {})
  };

  const updated = await db.patient.update({
    where: { id },
    data
  });

  sendSuccess(res, updated);
});

router.delete('/:id', requireRoles(Role.HOSPITAL_ADMIN, Role.RECEPTIONIST), async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const db = req.tenantDb!;

  const updated = await db.patient.update({
    where: { id },
    data: { isActive: false }
  });

  await recordAuditLog({
    hospitalId: req.auth!.hospitalId,
    userId: req.auth!.userId,
    userEmail: req.auth!.email,
    role: req.auth!.role,
    action: 'PATIENT_DEACTIVATED',
    entityType: 'Patient',
    entityId: id,
    ipAddress: req.ip
  });

  sendSuccess(res, updated);
});

export default router;
