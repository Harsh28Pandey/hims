import { Request, Response, Router } from 'express';
import { z } from 'zod';
import {
  AdmissionStatus,
  BedStatus,
  ChargeCategory,
  InvoiceStatus,
  NoteType,
  Prisma,
  Role,
  WardType
} from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, sendSuccess } from '../../lib/errors';
import { assertSameHospitalRecord, assertSameHospitalRelations, decimal } from '../../lib/tenantDb';
import { authenticate, requireRoles, requireTenant } from '../../middleware/auth';
import { emitHospitalEvent } from '../../lib/realtime';
import { createPdfResponse, drawHospitalHeader } from '../../lib/pdf';
import { recordAuditLog } from '../../lib/audit';

const router = Router();

router.use(authenticate, requireTenant);

const createWardSchema = z.object({
  code: z.string().min(2).max(20).trim().toUpperCase(),
  name: z.string().min(2).max(100).trim(),
  type: z.enum(['GENERAL', 'SEMI_PRIVATE', 'PRIVATE', 'ICU', 'NICU', 'EMERGENCY']),
  floor: z.string().min(1).max(40).trim(),
  dailyRate: z.coerce.number().min(0)
});

const createRoomSchema = z.object({
  wardId: z.string().uuid(),
  roomNumber: z.string().min(1).max(30).trim(),
  floor: z.string().min(1).max(40).trim()
});

const createBedSchema = z.object({
  roomId: z.string().uuid(),
  bedNumber: z.string().min(1).max(30).trim(),
  dailyRateOverride: z.coerce.number().min(0).optional().nullable()
});

const admitSchema = z.object({
  patientId: z.string().uuid(),
  doctorId: z.string().uuid(),
  bedId: z.string().uuid(),
  admissionReason: z.string().min(2).max(500).trim(),
  initialDiagnosis: z.string().max(500).trim().optional()
});

const transferSchema = z.object({
  toBedId: z.string().uuid(),
  reason: z.string().max(400).trim().optional()
});

const noteSchema = z.object({
  noteType: z.enum(['DOCTOR_ROUND', 'NURSING', 'PROCEDURE', 'PROGRESS']),
  note: z.string().min(2).max(2000).trim()
});

const vitalsSchema = z.object({
  bpSystolic: z.coerce.number().int().min(40).max(300).optional(),
  bpDiastolic: z.coerce.number().int().min(20).max(200).optional(),
  pulse: z.coerce.number().int().min(20).max(260).optional(),
  temperature: z.coerce.number().min(85).max(115).optional(),
  spo2: z.coerce.number().int().min(30).max(100).optional(),
  respiratoryRate: z.coerce.number().int().min(5).max(80).optional(),
  weight: z.coerce.number().min(0.5).max(400).optional(),
  notes: z.string().max(300).optional()
});

const addChargeSchema = z.object({
  category: z.enum(['BED', 'PROCEDURE', 'CONSULTATION', 'OTHER']).default('PROCEDURE'),
  description: z.string().min(2).max(250).trim(),
  quantity: z.coerce.number().int().min(1).max(100).default(1),
  unitPrice: z.coerce.number().min(0)
});

const dischargeSchema = z.object({
  dischargeSummary: z.string().min(3).max(4000).trim(),
  dischargeInstructions: z.string().max(2000).trim().optional(),
  followUpDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal(''))
});

router.get('/bed-map', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const wards = await db.ward.findMany({
    where: { isActive: true },
    orderBy: { code: 'asc' },
    include: {
      rooms: {
        where: { isActive: true },
        orderBy: { roomNumber: 'asc' },
        include: {
          beds: {
            where: { isActive: true },
            orderBy: { bedNumber: 'asc' },
            include: {
              activeAdmission: {
                select: {
                  id: true,
                  admissionNumber: true,
                  admittedAt: true,
                  admissionReason: true,
                  patient: { select: { id: true, uhid: true, firstName: true, lastName: true } },
                  doctor: { select: { id: true, user: { select: { fullName: true } } } }
                }
              }
            }
          }
        }
      }
    }
  });
  sendSuccess(res, wards);
});

router.post('/wards', requireRoles(Role.HOSPITAL_ADMIN), async (req: Request, res: Response) => {
  const input = createWardSchema.parse(req.body);
  const created = await req.tenantDb!.ward.create({
    data: {
      hospitalId: req.auth!.hospitalId!,
      code: input.code,
      name: input.name,
      type: input.type as WardType,
      floor: input.floor,
      dailyRate: decimal(input.dailyRate.toFixed(2))
    }
  });
  sendSuccess(res, created, 201);
});

router.post('/rooms', requireRoles(Role.HOSPITAL_ADMIN), async (req: Request, res: Response) => {
  const input = createRoomSchema.parse(req.body);
  await assertSameHospitalRecord(req.auth!.hospitalId!, 'ward', input.wardId, 'Ward');
  const created = await req.tenantDb!.room.create({
    data: {
      hospitalId: req.auth!.hospitalId!,
      wardId: input.wardId,
      roomNumber: input.roomNumber,
      floor: input.floor
    }
  });
  sendSuccess(res, created, 201);
});

router.post('/beds', requireRoles(Role.HOSPITAL_ADMIN), async (req: Request, res: Response) => {
  const input = createBedSchema.parse(req.body);
  await assertSameHospitalRecord(req.auth!.hospitalId!, 'room', input.roomId, 'Room');
  const created = await req.tenantDb!.bed.create({
    data: {
      hospitalId: req.auth!.hospitalId!,
      roomId: input.roomId,
      bedNumber: input.bedNumber,
      dailyRateOverride:
        input.dailyRateOverride != null ? decimal(input.dailyRateOverride.toFixed(2)) : null
    }
  });
  emitHospitalEvent(req.auth!.hospitalId!, 'bed:updated', { bedId: created.id });
  sendSuccess(res, created, 201);
});

router.patch(
  '/beds/:id',
  requireRoles(Role.HOSPITAL_ADMIN, Role.NURSE, Role.RECEPTIONIST),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const { status } = z.object({ status: z.enum(['AVAILABLE', 'MAINTENANCE', 'RESERVED']) }).parse(req.body);
    const db = req.tenantDb!;

    const bed = await db.bed.findUnique({ where: { id } });
    if (!bed) throw new NotFoundError('Bed not found');
    if (bed.status === BedStatus.OCCUPIED) {
      throw new ConflictError('Cannot change status of an occupied bed');
    }

    const updated = await db.bed.update({
      where: { id },
      data: { status: status as BedStatus }
    });
    emitHospitalEvent(req.auth!.hospitalId!, 'bed:updated', { bedId: id });
    sendSuccess(res, updated);
  }
);

router.get('/admissions', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || 'ALL');
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));

  const where: Prisma.AdmissionWhereInput = {};
  if (req.auth!.role === Role.PATIENT) {
    if (!req.auth!.patientId) throw new ForbiddenError('Patient profile missing');
    where.patientId = req.auth!.patientId;
  }
  if (status !== 'ALL') {
    where.status = status as AdmissionStatus;
  }
  if (q) {
    where.OR = [
      { admissionNumber: { contains: q, mode: 'insensitive' } },
      { patient: { uhid: { contains: q, mode: 'insensitive' } } },
      { patient: { firstName: { contains: q, mode: 'insensitive' } } },
      { patient: { lastName: { contains: q, mode: 'insensitive' } } },
      { doctor: { user: { fullName: { contains: q, mode: 'insensitive' } } } }
    ];
  }

  const [total, items] = await Promise.all([
    db.admission.count({ where }),
    db.admission.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { admittedAt: 'desc' },
      include: {
        patient: { select: { id: true, uhid: true, firstName: true, lastName: true, phone: true } },
        doctor: { select: { id: true, user: { select: { fullName: true } }, department: { select: { name: true } } } },
        bed: { include: { room: { include: { ward: true } } } },
        invoices: { select: { id: true, invoiceNumber: true, totalAmount: true, balanceAmount: true, status: true } }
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

router.get('/admissions/:id', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const admission = await db.admission.findUnique({
    where: { id: String(req.params.id) },
    include: {
      patient: true,
      doctor: { include: { user: true, department: true } },
      bed: { include: { room: { include: { ward: true } } } },
      notes: { orderBy: { recordedAt: 'desc' }, include: { author: { select: { fullName: true, role: true } } } },
      vitals: { orderBy: { recordedAt: 'desc' }, include: { recordedBy: { select: { fullName: true, role: true } } } },
      transfers: {
        orderBy: { transferredAt: 'desc' },
        include: {
          fromBed: { select: { bedNumber: true } },
          toBed: { select: { bedNumber: true } }
        }
      },
      invoices: { include: { items: true, payments: true } },
      labOrders: { include: { items: true } },
      prescriptions: { include: { items: true } }
    }
  });
  if (!admission) throw new NotFoundError('Admission not found');
  if (req.auth!.role === Role.PATIENT && admission.patientId !== req.auth!.patientId) {
    throw new ForbiddenError('Access denied');
  }
  sendSuccess(res, admission);
});

router.post(
  '/admissions',
  requireRoles(Role.HOSPITAL_ADMIN, Role.RECEPTIONIST, Role.DOCTOR),
  async (req: Request, res: Response) => {
    const input = admitSchema.parse(req.body);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    await assertSameHospitalRelations(hospitalId, [
      { model: 'patient', id: input.patientId, label: 'Patient' },
      { model: 'doctor', id: input.doctorId, label: 'Doctor' },
      { model: 'bed', id: input.bedId, label: 'Bed' }
    ]);

    const hospital = await prisma.hospital.findUniqueOrThrow({ where: { id: hospitalId } });
    const settings = (hospital.settings as Record<string, unknown>) || {};
    const prefix = String(settings.uhidPrefix || 'HP');

    try {
      const admission = await db.$transaction(async (tx) => {
        const bed = await tx.bed.findUnique({ where: { id: input.bedId } });
        if (!bed || !bed.isActive) {
          throw new NotFoundError('Bed not found');
        }
        if (bed.status !== BedStatus.AVAILABLE) {
          throw new ConflictError(`Bed ${bed.bedNumber} is currently ${bed.status}`);
        }

        const existingActive = await tx.admission.findFirst({
          where: { patientId: input.patientId, status: AdmissionStatus.ADMITTED }
        });
        if (existingActive) {
          throw new ConflictError(`Patient is already admitted (${existingActive.admissionNumber})`);
        }

        const count = await tx.admission.count();
        const admissionNumber = `IPD-${prefix}-${String(count + 1).padStart(4, '0')}`;

        const created = await tx.admission.create({
          data: {
            hospitalId,
            admissionNumber,
            patientId: input.patientId,
            doctorId: input.doctorId,
            bedId: input.bedId,
            activeBedId: input.bedId,
            status: AdmissionStatus.ADMITTED,
            admissionReason: input.admissionReason,
            initialDiagnosis: input.initialDiagnosis || null,
            createdById: req.auth!.userId
          },
          include: {
            patient: { select: { id: true, uhid: true, firstName: true, lastName: true } },
            bed: { include: { room: { include: { ward: true } } } }
          }
        });

        await tx.bed.update({
          where: { id: input.bedId },
          data: { status: BedStatus.OCCUPIED }
        });

        return created;
      });

      await recordAuditLog({
        hospitalId,
        userId: req.auth!.userId,
        userEmail: req.auth!.email,
        role: req.auth!.role,
        action: 'PATIENT_ADMITTED',
        entityType: 'Admission',
        entityId: admission.id,
        details: { admissionNumber: admission.admissionNumber, bedId: input.bedId },
        ipAddress: req.ip
      });

      emitHospitalEvent(hospitalId, 'bed:updated', { bedId: input.bedId, admissionId: admission.id });
      emitHospitalEvent(hospitalId, 'dashboard:updated', { source: 'ipd' });
      sendSuccess(res, admission, 201);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictError('Bed is already assigned to another admitted patient');
      }
      throw err;
    }
  }
);

router.post(
  '/admissions/:id/transfer',
  requireRoles(Role.HOSPITAL_ADMIN, Role.RECEPTIONIST, Role.NURSE, Role.DOCTOR),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const input = transferSchema.parse(req.body);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    await assertSameHospitalRecord(hospitalId, 'bed', input.toBedId, 'Target Bed');

    const updated = await db.$transaction(async (tx) => {
      const admission = await tx.admission.findUnique({ where: { id } });
      if (!admission || admission.status !== AdmissionStatus.ADMITTED) {
        throw new BadRequestError('Only currently admitted patients can be transferred');
      }
      if (admission.bedId === input.toBedId) {
        throw new BadRequestError('Target bed must be different from current bed');
      }

      const toBed = await tx.bed.findUnique({ where: { id: input.toBedId } });
      if (!toBed || toBed.status !== BedStatus.AVAILABLE) {
        throw new ConflictError('Target bed is not available');
      }

      const fromBedId = admission.bedId;
      await tx.bed.update({ where: { id: fromBedId }, data: { status: BedStatus.AVAILABLE } });
      await tx.bed.update({ where: { id: input.toBedId }, data: { status: BedStatus.OCCUPIED } });

      const nextAdmission = await tx.admission.update({
        where: { id },
        data: { bedId: input.toBedId, activeBedId: input.toBedId }
      });

      await tx.bedTransfer.create({
        data: {
          hospitalId,
          admissionId: id,
          fromBedId,
          toBedId: input.toBedId,
          transferredById: req.auth!.userId,
          reason: input.reason || null
        }
      });

      return nextAdmission;
    });

    emitHospitalEvent(hospitalId, 'bed:updated', { admissionId: id });
    sendSuccess(res, updated);
  }
);

router.post(
  '/admissions/:id/notes',
  requireRoles(Role.HOSPITAL_ADMIN, Role.DOCTOR, Role.NURSE),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const input = noteSchema.parse(req.body);
    const db = req.tenantDb!;

    const admission = await db.admission.findUnique({ where: { id } });
    if (!admission) throw new NotFoundError('Admission not found');

    const created = await db.admissionNote.create({
      data: {
        hospitalId: req.auth!.hospitalId!,
        admissionId: id,
        authorId: req.auth!.userId,
        noteType: input.noteType as NoteType,
        note: input.note
      },
      include: { author: { select: { fullName: true, role: true } } }
    });
    sendSuccess(res, created, 201);
  }
);

router.post(
  '/admissions/:id/vitals',
  requireRoles(Role.HOSPITAL_ADMIN, Role.DOCTOR, Role.NURSE),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const input = vitalsSchema.parse(req.body);
    const db = req.tenantDb!;

    const admission = await db.admission.findUnique({ where: { id } });
    if (!admission) throw new NotFoundError('Admission not found');

    const created = await db.patientVitals.create({
      data: {
        hospitalId: req.auth!.hospitalId!,
        patientId: admission.patientId,
        admissionId: id,
        recordedById: req.auth!.userId,
        bpSystolic: input.bpSystolic,
        bpDiastolic: input.bpDiastolic,
        pulse: input.pulse,
        temperature: input.temperature !== undefined ? decimal(input.temperature.toFixed(1)) : undefined,
        spo2: input.spo2,
        respiratoryRate: input.respiratoryRate,
        weight: input.weight !== undefined ? decimal(input.weight.toFixed(2)) : undefined,
        notes: input.notes
      }
    });
    sendSuccess(res, created, 201);
  }
);

router.post(
  '/admissions/:id/charges',
  requireRoles(Role.HOSPITAL_ADMIN, Role.DOCTOR, Role.NURSE, Role.ACCOUNTANT),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const input = addChargeSchema.parse(req.body);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    const admission = await db.admission.findUnique({ where: { id } });
    if (!admission) throw new NotFoundError('Admission not found');

    const hospital = await prisma.hospital.findUniqueOrThrow({ where: { id: hospitalId } });
    const settings = (hospital.settings as Record<string, unknown>) || {};
    const prefix = String(settings.uhidPrefix || 'HP');
    const year = new Date().getUTCFullYear();

    const unitPrice = decimal(input.unitPrice.toFixed(2));
    const lineTotal = unitPrice.mul(input.quantity).toDecimalPlaces(2);

    const invoice = await db.$transaction(async (tx) => {
      const openInvoice = await tx.invoice.findFirst({
        where: {
          admissionId: id,
          status: { in: [InvoiceStatus.DRAFT, InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] }
        }
      });

      if (openInvoice) {
        await tx.invoiceItem.create({
          data: {
            hospitalId,
            invoiceId: openInvoice.id,
            category: input.category as ChargeCategory,
            referenceId: id,
            description: input.description,
            quantity: input.quantity,
            unitPrice,
            taxPercent: decimal('0.00'),
            lineTotal
          }
        });

        const nextSubtotal = openInvoice.subtotal.add(lineTotal);
        const taxable = nextSubtotal.sub(openInvoice.discountAmount);
        const taxAmount = taxable.mul(openInvoice.taxPercent).div(100).toDecimalPlaces(2);
        const totalAmount = taxable.add(taxAmount);
        const balanceAmount = totalAmount.sub(openInvoice.paidAmount);

        return tx.invoice.update({
          where: { id: openInvoice.id },
          data: { subtotal: nextSubtotal, taxAmount, totalAmount, balanceAmount }
        });
      }

      const count = await tx.invoice.count();
      const invoiceNumber = `INV-${prefix}-${year}-${String(count + 1).padStart(4, '0')}`;
      return tx.invoice.create({
        data: {
          hospitalId,
          invoiceNumber,
          patientId: admission.patientId,
          admissionId: id,
          status: InvoiceStatus.ISSUED,
          subtotal: lineTotal,
          discountAmount: decimal('0.00'),
          taxPercent: decimal('0.00'),
          taxAmount: decimal('0.00'),
          totalAmount: lineTotal,
          paidAmount: decimal('0.00'),
          balanceAmount: lineTotal,
          issuedAt: new Date(),
          createdById: req.auth!.userId,
          items: {
            create: [
              {
                hospitalId,
                category: input.category as ChargeCategory,
                referenceId: id,
                description: input.description,
                quantity: input.quantity,
                unitPrice,
                taxPercent: decimal('0.00'),
                lineTotal
              }
            ]
          }
        }
      });
    });

    emitHospitalEvent(hospitalId, 'billing:updated', { admissionId: id });
    sendSuccess(res, invoice, 201);
  }
);

router.post(
  '/admissions/:id/discharge',
  requireRoles(Role.HOSPITAL_ADMIN, Role.DOCTOR),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const input = dischargeSchema.parse(req.body);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    const hospital = await prisma.hospital.findUniqueOrThrow({ where: { id: hospitalId } });
    const settings = (hospital.settings as Record<string, unknown>) || {};
    const prefix = String(settings.uhidPrefix || 'HP');
    const year = new Date().getUTCFullYear();

    const result = await db.$transaction(async (tx) => {
      const admission = await tx.admission.findUnique({
        where: { id },
        include: { bed: { include: { room: { include: { ward: true } } } } }
      });
      if (!admission) throw new NotFoundError('Admission not found');
      if (admission.status !== AdmissionStatus.ADMITTED) {
        throw new BadRequestError('Patient is already discharged');
      }

      const now = new Date();
      const days = Math.max(1, Math.ceil((now.getTime() - admission.admittedAt.getTime()) / (1000 * 60 * 60 * 24)));
      const dailyRate = admission.bed.dailyRateOverride ?? admission.bed.room.ward.dailyRate;
      const bedChargeTotal = dailyRate.mul(days).toDecimalPlaces(2);

      const updatedAdmission = await tx.admission.update({
        where: { id },
        data: {
          status: AdmissionStatus.DISCHARGED,
          activeBedId: null,
          dischargedAt: now,
          dischargeSummary: input.dischargeSummary,
          dischargeInstructions: input.dischargeInstructions || null,
          followUpDate: input.followUpDate ? new Date(`${input.followUpDate}T00:00:00.000Z`) : null,
          bedDaysBilled: days
        }
      });

      await tx.bed.update({
        where: { id: admission.bedId },
        data: { status: BedStatus.AVAILABLE }
      });

      const openInvoice = await tx.invoice.findFirst({
        where: {
          admissionId: id,
          status: { in: [InvoiceStatus.DRAFT, InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] }
        }
      });

      let invoice;
      if (openInvoice) {
        await tx.invoiceItem.create({
          data: {
            hospitalId,
            invoiceId: openInvoice.id,
            category: ChargeCategory.BED,
            referenceId: admission.id,
            description: `${admission.bed.room.ward.name} (${admission.bed.bedNumber}) — ${days} day(s)`,
            quantity: days,
            unitPrice: dailyRate,
            taxPercent: decimal('0.00'),
            lineTotal: bedChargeTotal
          }
        });
        const nextSubtotal = openInvoice.subtotal.add(bedChargeTotal);
        const taxable = nextSubtotal.sub(openInvoice.discountAmount);
        const taxAmount = taxable.mul(openInvoice.taxPercent).div(100).toDecimalPlaces(2);
        const totalAmount = taxable.add(taxAmount);
        const balanceAmount = totalAmount.sub(openInvoice.paidAmount);
        invoice = await tx.invoice.update({
          where: { id: openInvoice.id },
          data: {
            subtotal: nextSubtotal,
            taxAmount,
            totalAmount,
            balanceAmount,
            status: balanceAmount.lte(0) ? InvoiceStatus.PAID : openInvoice.status
          },
          include: { items: true }
        });
      } else {
        const count = await tx.invoice.count();
        const invoiceNumber = `INV-${prefix}-${year}-${String(count + 1).padStart(4, '0')}`;
        invoice = await tx.invoice.create({
          data: {
            hospitalId,
            invoiceNumber,
            patientId: admission.patientId,
            admissionId: id,
            status: InvoiceStatus.ISSUED,
            subtotal: bedChargeTotal,
            discountAmount: decimal('0.00'),
            taxPercent: decimal('0.00'),
            taxAmount: decimal('0.00'),
            totalAmount: bedChargeTotal,
            paidAmount: decimal('0.00'),
            balanceAmount: bedChargeTotal,
            issuedAt: now,
            createdById: req.auth!.userId,
            items: {
              create: [
                {
                  hospitalId,
                  category: ChargeCategory.BED,
                  referenceId: admission.id,
                  description: `${admission.bed.room.ward.name} (${admission.bed.bedNumber}) — ${days} day(s)`,
                  quantity: days,
                  unitPrice: dailyRate,
                  taxPercent: decimal('0.00'),
                  lineTotal: bedChargeTotal
                }
              ]
            }
          },
          include: { items: true }
        });
      }

      return { admission: updatedAdmission, invoice };
    });

    await recordAuditLog({
      hospitalId,
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      role: req.auth!.role,
      action: 'PATIENT_DISCHARGED',
      entityType: 'Admission',
      entityId: id,
      ipAddress: req.ip
    });

    emitHospitalEvent(hospitalId, 'bed:updated', { admissionId: id });
    emitHospitalEvent(hospitalId, 'billing:updated', { admissionId: id });
    emitHospitalEvent(hospitalId, 'dashboard:updated', { source: 'ipd' });
    sendSuccess(res, result);
  }
);

router.get('/admissions/:id/discharge-pdf', async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const hospitalId = req.auth!.hospitalId!;
  const db = req.tenantDb!;

  const admission = await db.admission.findUnique({
    where: { id },
    include: {
      patient: true,
      doctor: { include: { user: true, department: true } },
      bed: { include: { room: { include: { ward: true } } } },
      notes: { orderBy: { recordedAt: 'asc' }, include: { author: { select: { fullName: true, role: true } } } },
      vitals: { orderBy: { recordedAt: 'desc' }, take: 3 }
    }
  });
  if (!admission) throw new NotFoundError('Admission not found');
  if (req.auth!.role === Role.PATIENT && admission.patientId !== req.auth!.patientId) {
    throw new ForbiddenError('Access denied');
  }

  const hospital = await prisma.hospital.findUniqueOrThrow({ where: { id: hospitalId } });
  const doc = createPdfResponse(res, `discharge-${admission.admissionNumber}.pdf`);
  drawHospitalHeader(doc, hospital, 'IPD DISCHARGE SUMMARY');

  doc
    .fontSize(10)
    .fillColor('#0f172a')
    .text(`Admission No: ${admission.admissionNumber}   |   Status: ${admission.status}`)
    .text(`Patient: ${admission.patient.firstName} ${admission.patient.lastName}   |   UHID: ${admission.patient.uhid}`)
    .text(`Ward / Bed: ${admission.bed.room.ward.name} / ${admission.bed.bedNumber}`)
    .text(`Attending Doctor: ${admission.doctor.user.fullName} (${admission.doctor.department.name})`)
    .text(`Admitted At: ${admission.admittedAt.toISOString().slice(0, 10)}   |   Discharged At: ${admission.dischargedAt ? admission.dischargedAt.toISOString().slice(0, 10) : 'Active'}`);

  doc.moveDown(0.6).fontSize(11).text('Admission & Clinical Course', { underline: true });
  doc
    .fontSize(10)
    .text(`Reason for Admission: ${admission.admissionReason}`)
    .text(`Initial Diagnosis: ${admission.initialDiagnosis || '-'}`)
    .text(`Discharge Summary: ${admission.dischargeSummary || 'Admission currently active'}`)
    .text(`Discharge Instructions: ${admission.dischargeInstructions || '-'}`);

  if (admission.followUpDate) {
    doc.moveDown(0.4).fillColor('#0369a1').text(`Follow-Up Date: ${admission.followUpDate.toISOString().slice(0, 10)}`);
  }

  if (admission.notes.length > 0) {
    doc.moveDown(0.6).fillColor('#0f172a').fontSize(11).text('Clinical & Nursing Notes', { underline: true });
    admission.notes.slice(-5).forEach((n) => {
      doc
        .fontSize(9)
        .fillColor('#334155')
        .text(`[${n.recordedAt.toISOString().slice(0, 10)}] ${n.noteType} (${n.author.fullName}): ${n.note}`);
    });
  }

  doc.moveDown(1.5).fontSize(10).fillColor('#0f172a').text(`Authorized Signatory: ${admission.doctor.user.fullName}`, { align: 'right' });
  doc.end();
});

export default router;
