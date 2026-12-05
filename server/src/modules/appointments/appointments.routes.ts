import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { AppointmentStatus, OpdStatus, Prisma, Role } from '@prisma/client';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, sendSuccess } from '../../lib/errors';
import { assertSameHospitalRelations } from '../../lib/tenantDb';
import { authenticate, requireRoles, requireTenant } from '../../middleware/auth';
import { emitHospitalEvent } from '../../lib/realtime';
import { recordAuditLog } from '../../lib/audit';

const router = Router();

router.use(authenticate, requireTenant);

const bookAppointmentSchema = z.object({
  patientId: z.string().uuid().optional(),
  doctorId: z.string().uuid(),
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  slotTime: z.string().regex(/^\d{2}:\d{2}$/),
  reason: z.string().max(300).trim().optional(),
  notes: z.string().max(500).trim().optional()
});

const rescheduleSchema = z.object({
  appointmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  slotTime: z.string().regex(/^\d{2}:\d{2}$/)
});

function buildSlotBounds(dateStr: string, slotTime: string, durationMin: number) {
  const dateObj = new Date(`${dateStr}T00:00:00.000Z`);
  const [hh, mm] = slotTime.split(':').map(Number);
  const slotStartAt = new Date(
    Date.UTC(dateObj.getUTCFullYear(), dateObj.getUTCMonth(), dateObj.getUTCDate(), hh, mm)
  );
  const slotEndAt = new Date(slotStartAt.getTime() + durationMin * 60 * 1000);
  return { dateObj, slotStartAt, slotEndAt };
}

router.get('/', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || 'ALL');
  const doctorId = String(req.query.doctorId || '');
  const dateFrom = String(req.query.dateFrom || '');
  const dateTo = String(req.query.dateTo || '');
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));

  const where: Prisma.AppointmentWhereInput = {};
  if (req.auth!.role === Role.PATIENT) {
    if (!req.auth!.patientId) {
      throw new ForbiddenError('Patient profile not linked');
    }
    where.patientId = req.auth!.patientId;
  } else if (req.auth!.role === Role.DOCTOR && req.query.mine === 'true' && req.auth!.doctorId) {
    where.doctorId = req.auth!.doctorId;
  } else if (doctorId) {
    where.doctorId = doctorId;
  }

  if (status !== 'ALL') {
    where.status = status as AppointmentStatus;
  }
  if (dateFrom || dateTo) {
    where.appointmentDate = {
      ...(dateFrom ? { gte: new Date(`${dateFrom}T00:00:00.000Z`) } : {}),
      ...(dateTo ? { lte: new Date(`${dateTo}T00:00:00.000Z`) } : {})
    };
  }
  if (q) {
    where.OR = [
      { patient: { uhid: { contains: q, mode: 'insensitive' } } },
      { patient: { firstName: { contains: q, mode: 'insensitive' } } },
      { patient: { lastName: { contains: q, mode: 'insensitive' } } },
      { doctor: { user: { fullName: { contains: q, mode: 'insensitive' } } } },
      { reason: { contains: q, mode: 'insensitive' } }
    ];
  }

  const [total, items] = await Promise.all([
    db.appointment.count({ where }),
    db.appointment.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ slotStartAt: 'desc' }],
      include: {
        patient: { select: { id: true, uhid: true, firstName: true, lastName: true, phone: true } },
        doctor: {
          select: {
            id: true,
            specialization: true,
            consultationFee: true,
            user: { select: { fullName: true } }
          }
        },
        department: { select: { id: true, name: true } },
        opdVisit: { select: { id: true, tokenNumber: true, status: true } }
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

router.post(
  '/',
  requireRoles(Role.HOSPITAL_ADMIN, Role.RECEPTIONIST, Role.DOCTOR, Role.PATIENT),
  async (req: Request, res: Response) => {
    const input = bookAppointmentSchema.parse(req.body);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    const resolvedPatientId =
      req.auth!.role === Role.PATIENT ? req.auth!.patientId : input.patientId;

    if (!resolvedPatientId) {
      throw new BadRequestError('patientId is required');
    }

    await assertSameHospitalRelations(hospitalId, [
      { model: 'patient', id: resolvedPatientId, label: 'Patient' },
      { model: 'doctor', id: input.doctorId, label: 'Doctor' }
    ]);

    const doctor = await db.doctor.findUnique({ where: { id: input.doctorId } });
    if (!doctor || !doctor.isAvailable) {
      throw new BadRequestError('Selected doctor is not available for booking');
    }

    const { dateObj, slotStartAt, slotEndAt } = buildSlotBounds(
      input.appointmentDate,
      input.slotTime,
      doctor.slotDurationMin
    );
    const activeSlotKey = `${doctor.id}:${slotStartAt.toISOString()}`;

    try {
      const created = await db.appointment.create({
        data: {
          hospitalId,
          patientId: resolvedPatientId,
          doctorId: doctor.id,
          departmentId: doctor.departmentId,
          appointmentDate: dateObj,
          slotTime: input.slotTime,
          slotStartAt,
          slotEndAt,
          activeSlotKey,
          status: AppointmentStatus.SCHEDULED,
          reason: input.reason || null,
          notes: input.notes || null,
          createdById: req.auth!.userId
        },
        include: {
          patient: { select: { id: true, uhid: true, firstName: true, lastName: true } },
          doctor: { select: { id: true, user: { select: { fullName: true } } } },
          department: { select: { id: true, name: true } }
        }
      });

      emitHospitalEvent(hospitalId, 'appointment:updated', { appointmentId: created.id });
      sendSuccess(res, created, 201);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictError('This time slot is already booked for the selected doctor');
      }
      throw err;
    }
  }
);

router.patch(
  '/:id/reschedule',
  requireRoles(Role.HOSPITAL_ADMIN, Role.RECEPTIONIST, Role.DOCTOR, Role.PATIENT),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const input = rescheduleSchema.parse(req.body);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    const existing = await db.appointment.findUnique({
      where: { id },
      include: { doctor: true }
    });
    if (!existing) {
      throw new NotFoundError('Appointment not found');
    }
    if (req.auth!.role === Role.PATIENT && existing.patientId !== req.auth!.patientId) {
      throw new ForbiddenError('Cannot reschedule another patient appointment');
    }
    if (existing.status !== AppointmentStatus.SCHEDULED) {
      throw new BadRequestError('Only scheduled appointments can be rescheduled');
    }

    const { dateObj, slotStartAt, slotEndAt } = buildSlotBounds(
      input.appointmentDate,
      input.slotTime,
      existing.doctor.slotDurationMin
    );
    const activeSlotKey = `${existing.doctorId}:${slotStartAt.toISOString()}`;

    try {
      const updated = await db.appointment.update({
        where: { id },
        data: {
          appointmentDate: dateObj,
          slotTime: input.slotTime,
          slotStartAt,
          slotEndAt,
          activeSlotKey
        }
      });
      emitHospitalEvent(hospitalId, 'appointment:updated', { appointmentId: updated.id });
      sendSuccess(res, updated);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictError('New slot is already booked for this doctor');
      }
      throw err;
    }
  }
);

router.post(
  '/:id/check-in',
  requireRoles(Role.HOSPITAL_ADMIN, Role.RECEPTIONIST, Role.NURSE),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    const appointment = await db.appointment.findUnique({
      where: { id },
      include: { doctor: true, opdVisit: true }
    });
    if (!appointment) {
      throw new NotFoundError('Appointment not found');
    }
    if (appointment.status !== AppointmentStatus.SCHEDULED) {
      throw new BadRequestError(`Cannot check in appointment in status ${appointment.status}`);
    }
    if (appointment.opdVisit) {
      throw new ConflictError('Patient is already checked in for this appointment');
    }

    const result = await db.$transaction(async (tx) => {
      const visitDate = appointment.appointmentDate;
      const maxVisit = await tx.opdVisit.findFirst({
        where: { visitDate },
        orderBy: { tokenNumber: 'desc' },
        select: { tokenNumber: true }
      });
      const tokenNumber = (maxVisit?.tokenNumber ?? 0) + 1;

      const updatedAppt = await tx.appointment.update({
        where: { id },
        data: { status: AppointmentStatus.CHECKED_IN }
      });

      const opdVisit = await tx.opdVisit.create({
        data: {
          hospitalId,
          patientId: appointment.patientId,
          doctorId: appointment.doctorId,
          appointmentId: appointment.id,
          tokenNumber,
          visitDate,
          status: OpdStatus.WAITING,
          chiefComplaint: appointment.reason,
          consultationFee: appointment.doctor.consultationFee
        },
        include: {
          patient: { select: { id: true, uhid: true, firstName: true, lastName: true } },
          doctor: { include: { user: { select: { fullName: true } } } }
        }
      });

      return { appointment: updatedAppt, opdVisit };
    });

    emitHospitalEvent(hospitalId, 'opd:updated', { visitId: result.opdVisit.id });
    emitHospitalEvent(hospitalId, 'appointment:updated', { appointmentId: id });
    sendSuccess(res, result);
  }
);

router.patch(
  '/:id/cancel',
  requireRoles(Role.HOSPITAL_ADMIN, Role.RECEPTIONIST, Role.DOCTOR, Role.PATIENT),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    const existing = await db.appointment.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError('Appointment not found');
    }
    if (req.auth!.role === Role.PATIENT && existing.patientId !== req.auth!.patientId) {
      throw new ForbiddenError('Cannot cancel another patient appointment');
    }
    if (existing.status === AppointmentStatus.COMPLETED || existing.status === AppointmentStatus.CANCELLED) {
      throw new BadRequestError(`Cannot cancel appointment in status ${existing.status}`);
    }

    const updated = await db.appointment.update({
      where: { id },
      data: {
        status: AppointmentStatus.CANCELLED,
        activeSlotKey: null
      }
    });

    await recordAuditLog({
      hospitalId,
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      role: req.auth!.role,
      action: 'APPOINTMENT_CANCELLED',
      entityType: 'Appointment',
      entityId: id,
      ipAddress: req.ip
    });

    emitHospitalEvent(hospitalId, 'appointment:updated', { appointmentId: id });
    sendSuccess(res, updated);
  }
);

export default router;
