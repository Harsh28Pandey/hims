import { Request, Response, Router } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { AppointmentStatus, Prisma, Role } from '@prisma/client';
import { env } from '../../config/env';
import { prisma } from '../../lib/prisma';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, sendSuccess } from '../../lib/errors';
import { assertSameHospitalRecord, decimal } from '../../lib/tenantDb';
import { authenticate, requireRoles, requireTenant } from '../../middleware/auth';
import { recordAuditLog } from '../../lib/audit';

const router = Router();

router.use(authenticate, requireTenant);

const createDoctorSchema = z.object({
  fullName: z.string().min(2).max(120).trim(),
  email: z.string().email().trim().toLowerCase(),
  password: z.string().min(8).max(100),
  phone: z.string().max(30).trim().optional(),
  departmentId: z.string().uuid(),
  registrationNo: z.string().min(2).max(50).trim(),
  specialization: z.string().min(2).max(120).trim(),
  qualification: z.string().min(2).max(120).trim(),
  consultationFee: z.coerce.number().min(0).max(100000),
  slotDurationMin: z.coerce.number().int().min(5).max(120).default(15)
});

const updateDoctorSchema = z.object({
  departmentId: z.string().uuid().optional(),
  specialization: z.string().min(2).max(120).trim().optional(),
  qualification: z.string().min(2).max(120).trim().optional(),
  consultationFee: z.coerce.number().min(0).max(100000).optional(),
  slotDurationMin: z.coerce.number().int().min(5).max(120).optional(),
  isAvailable: z.boolean().optional()
});

const schedulesPayloadSchema = z.object({
  schedules: z
    .array(
      z.object({
        dayOfWeek: z.coerce.number().int().min(0).max(6),
        startTime: z.string().regex(/^\d{2}:\d{2}$/),
        endTime: z.string().regex(/^\d{2}:\d{2}$/),
        isActive: z.boolean().default(true)
      })
    )
    .min(1)
});

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function minutesToTime(totalMin: number): string {
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

router.get('/', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const q = String(req.query.q || '').trim();
  const departmentId = String(req.query.departmentId || '');
  const availableOnly = req.query.availableOnly === 'true';
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));

  const where: Prisma.DoctorWhereInput = {};
  if (departmentId) {
    where.departmentId = departmentId;
  }
  if (availableOnly) {
    where.isAvailable = true;
  }
  if (q) {
    where.OR = [
      { specialization: { contains: q, mode: 'insensitive' } },
      { registrationNo: { contains: q, mode: 'insensitive' } },
      { user: { fullName: { contains: q, mode: 'insensitive' } } }
    ];
  }

  const [total, doctors] = await Promise.all([
    db.doctor.count({ where }),
    db.doctor.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true, isActive: true } },
        department: { select: { id: true, name: true, code: true } },
        schedules: { orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }] }
      }
    })
  ]);

  sendSuccess(res, doctors, 200, {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit))
  });
});

router.get('/:id', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const doctor = await db.doctor.findUnique({
    where: { id: String(req.params.id) },
    include: {
      user: { select: { id: true, fullName: true, email: true, phone: true, isActive: true } },
      department: { select: { id: true, name: true, code: true } },
      schedules: { orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }] }
    }
  });
  if (!doctor) {
    throw new NotFoundError('Doctor not found');
  }
  sendSuccess(res, doctor);
});

router.post('/', requireRoles(Role.HOSPITAL_ADMIN), async (req: Request, res: Response) => {
  const input = createDoctorSchema.parse(req.body);
  const hospitalId = req.auth!.hospitalId!;

  await assertSameHospitalRecord(hospitalId, 'department', input.departmentId, 'Department');

  const existingEmail = await prisma.user.findUnique({ where: { email: input.email } });
  if (existingEmail) {
    throw new ConflictError('A user with this email already exists');
  }

  const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);

  const created = await req.tenantDb!.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        hospitalId,
        email: input.email,
        passwordHash,
        fullName: input.fullName,
        phone: input.phone || null,
        role: Role.DOCTOR
      }
    });

    const doctor = await tx.doctor.create({
      data: {
        hospitalId,
        userId: user.id,
        departmentId: input.departmentId,
        registrationNo: input.registrationNo,
        specialization: input.specialization,
        qualification: input.qualification,
        consultationFee: decimal(input.consultationFee.toFixed(2)),
        slotDurationMin: input.slotDurationMin
      },
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true } },
        department: { select: { id: true, name: true, code: true } }
      }
    });

    const defaultDays = [1, 2, 3, 4, 5, 6];
    await tx.doctorSchedule.createMany({
      data: defaultDays.map((dayOfWeek) => ({
        hospitalId,
        doctorId: doctor.id,
        dayOfWeek,
        startTime: '09:00',
        endTime: '17:00',
        isActive: true
      }))
    });

    return doctor;
  });

  await recordAuditLog({
    hospitalId,
    userId: req.auth!.userId,
    userEmail: req.auth!.email,
    role: req.auth!.role,
    action: 'DOCTOR_CREATED',
    entityType: 'Doctor',
    entityId: created.id,
    ipAddress: req.ip
  });

  sendSuccess(res, created, 201);
});

router.patch('/:id', requireRoles(Role.HOSPITAL_ADMIN), async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const input = updateDoctorSchema.parse(req.body);
  const hospitalId = req.auth!.hospitalId!;

  if (input.departmentId) {
    await assertSameHospitalRecord(hospitalId, 'department', input.departmentId, 'Department');
  }

  const updated = await req.tenantDb!.doctor.update({
    where: { id },
    data: {
      ...(input.departmentId ? { departmentId: input.departmentId } : {}),
      ...(input.specialization ? { specialization: input.specialization } : {}),
      ...(input.qualification ? { qualification: input.qualification } : {}),
      ...(input.consultationFee !== undefined
        ? { consultationFee: decimal(input.consultationFee.toFixed(2)) }
        : {}),
      ...(input.slotDurationMin !== undefined ? { slotDurationMin: input.slotDurationMin } : {}),
      ...(input.isAvailable !== undefined ? { isAvailable: input.isAvailable } : {})
    },
    include: {
      user: { select: { id: true, fullName: true, email: true, phone: true } },
      department: { select: { id: true, name: true, code: true } }
    }
  });

  sendSuccess(res, updated);
});

router.put('/:id/schedules', requireRoles(Role.HOSPITAL_ADMIN, Role.DOCTOR), async (req: Request, res: Response) => {
  const doctorId = String(req.params.id);
  const hospitalId = req.auth!.hospitalId!;
  const db = req.tenantDb!;

  if (req.auth!.role === Role.DOCTOR && req.auth!.doctorId !== doctorId) {
    throw new ForbiddenError('Doctors can only update their own schedule');
  }

  const doctor = await db.doctor.findUnique({ where: { id: doctorId } });
  if (!doctor) {
    throw new NotFoundError('Doctor not found');
  }

  const { schedules } = schedulesPayloadSchema.parse(req.body);
  for (const s of schedules) {
    if (timeToMinutes(s.endTime) <= timeToMinutes(s.startTime)) {
      throw new BadRequestError(`End time must be after start time for day ${s.dayOfWeek}`);
    }
  }

  const saved = await db.$transaction(async (tx) => {
    await tx.doctorSchedule.deleteMany({ where: { doctorId } });
    await tx.doctorSchedule.createMany({
      data: schedules.map((s) => ({
        hospitalId,
        doctorId,
        dayOfWeek: s.dayOfWeek,
        startTime: s.startTime,
        endTime: s.endTime,
        isActive: s.isActive
      }))
    });
    return tx.doctorSchedule.findMany({
      where: { doctorId },
      orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }]
    });
  });

  sendSuccess(res, saved);
});

router.get('/:id/available-slots', async (req: Request, res: Response) => {
  const doctorId = String(req.params.id);
  const dateStr = String(req.query.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new BadRequestError('Query param date (YYYY-MM-DD) is required');
  }

  const db = req.tenantDb!;
  const doctor = await db.doctor.findUnique({
    where: { id: doctorId },
    include: { schedules: { where: { isActive: true } } }
  });
  if (!doctor) {
    throw new NotFoundError('Doctor not found');
  }

  const targetDate = new Date(`${dateStr}T00:00:00.000Z`);
  const dayOfWeek = targetDate.getUTCDay();

  const matchingSchedules = doctor.schedules.filter((s) => s.dayOfWeek === dayOfWeek);
  const existingAppointments = await db.appointment.findMany({
    where: {
      doctorId,
      appointmentDate: targetDate,
      status: { not: AppointmentStatus.CANCELLED }
    },
    select: { slotTime: true }
  });

  const bookedTimes = new Set(existingAppointments.map((a) => a.slotTime));
  const duration = doctor.slotDurationMin || 15;
  const slots: { slotTime: string; slotStartAt: string; slotEndAt: string; available: boolean }[] = [];

  for (const sched of matchingSchedules) {
    const startMin = timeToMinutes(sched.startTime);
    const endMin = timeToMinutes(sched.endTime);

    for (let t = startMin; t + duration <= endMin; t += duration) {
      const slotTime = minutesToTime(t);
      const slotStartAt = new Date(targetDate.getTime() + t * 60 * 1000);
      const slotEndAt = new Date(slotStartAt.getTime() + duration * 60 * 1000);
      slots.push({
        slotTime,
        slotStartAt: slotStartAt.toISOString(),
        slotEndAt: slotEndAt.toISOString(),
        available: doctor.isAvailable && !bookedTimes.has(slotTime)
      });
    }
  }

  sendSuccess(res, {
    doctorId,
    date: dateStr,
    slotDurationMin: duration,
    slots
  });
});

export default router;
