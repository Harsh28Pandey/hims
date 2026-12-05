import { Request, Response, Router } from 'express';
import { z } from 'zod';
import {
  AppointmentStatus,
  ChargeCategory,
  InvoiceStatus,
  LabOrderStatus,
  LabPriority,
  OpdStatus,
  Prisma,
  Role
} from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequestError, ForbiddenError, NotFoundError, sendSuccess } from '../../lib/errors';
import { assertSameHospitalRelations, decimal } from '../../lib/tenantDb';
import { authenticate, requireRoles, requireTenant } from '../../middleware/auth';
import { emitHospitalEvent } from '../../lib/realtime';
import { createPdfResponse, drawHospitalHeader } from '../../lib/pdf';
import { recordAuditLog } from '../../lib/audit';

const router = Router();

router.use(authenticate, requireTenant);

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

const createOpdSchema = z.object({
  patientId: z.string().uuid(),
  doctorId: z.string().uuid(),
  chiefComplaint: z.string().max(400).trim().optional(),
  vitals: vitalsSchema.optional()
});

const completeOpdSchema = z.object({
  symptoms: z.string().min(2).max(2000).trim(),
  diagnosis: z.string().min(2).max(2000).trim(),
  clinicalNotes: z.string().max(3000).trim().optional(),
  followUpDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  prescriptionNotes: z.string().max(500).trim().optional(),
  prescriptions: z
    .array(
      z.object({
        medicineId: z.string().uuid().optional().nullable(),
        medicineName: z.string().min(1).max(200),
        dosage: z.string().min(1).max(100),
        frequency: z.string().min(1).max(100),
        durationDays: z.coerce.number().int().min(1).max(365),
        quantityPrescribed: z.coerce.number().int().min(1).max(1000),
        instructions: z.string().max(300).optional()
      })
    )
    .optional(),
  labOrder: z
    .object({
      priority: z.enum(['ROUTINE', 'URGENT', 'STAT']).default('ROUTINE'),
      clinicalNotes: z.string().max(500).optional(),
      testCatalogIds: z.array(z.string().uuid()).min(1)
    })
    .optional()
});

router.get('/', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || 'ALL');
  const dateFilter = String(req.query.date || '');
  const doctorId = String(req.query.doctorId || '');
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));

  const where: Prisma.OpdVisitWhereInput = {};
  if (req.auth!.role === Role.PATIENT) {
    if (!req.auth!.patientId) throw new ForbiddenError('Patient profile missing');
    where.patientId = req.auth!.patientId;
  } else if (req.auth!.role === Role.DOCTOR && req.query.mine === 'true' && req.auth!.doctorId) {
    where.doctorId = req.auth!.doctorId;
  } else if (doctorId) {
    where.doctorId = doctorId;
  }

  if (status !== 'ALL') {
    where.status = status as OpdStatus;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateFilter)) {
    where.visitDate = new Date(`${dateFilter}T00:00:00.000Z`);
  }
  if (q) {
    where.OR = [
      { patient: { uhid: { contains: q, mode: 'insensitive' } } },
      { patient: { firstName: { contains: q, mode: 'insensitive' } } },
      { patient: { lastName: { contains: q, mode: 'insensitive' } } },
      { doctor: { user: { fullName: { contains: q, mode: 'insensitive' } } } },
      { diagnosis: { contains: q, mode: 'insensitive' } }
    ];
  }

  const [total, items] = await Promise.all([
    db.opdVisit.count({ where }),
    db.opdVisit.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ visitDate: 'desc' }, { tokenNumber: 'asc' }],
      include: {
        patient: { select: { id: true, uhid: true, firstName: true, lastName: true, phone: true, allergies: true } },
        doctor: {
          select: {
            id: true,
            specialization: true,
            consultationFee: true,
            user: { select: { fullName: true } },
            department: { select: { name: true } }
          }
        },
        prescriptions: { include: { items: true } },
        labOrders: { select: { id: true, orderNumber: true, status: true } }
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

router.get('/options', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const [medicines, labTests, patients, doctors] = await Promise.all([
    db.medicine.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, code: true, name: true, strength: true, dosageForm: true }
    }),
    db.labTestCatalog.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: { id: true, code: true, name: true, category: true, price: true }
    }),
    db.patient.findMany({
      where: { isActive: true },
      take: 100,
      orderBy: { createdAt: 'desc' },
      select: { id: true, uhid: true, firstName: true, lastName: true }
    }),
    db.doctor.findMany({
      where: { isAvailable: true },
      select: { id: true, user: { select: { fullName: true } }, department: { select: { name: true } } }
    })
  ]);
  sendSuccess(res, { medicines, labTests, patients, doctors });
});

router.get('/:id', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const visit = await db.opdVisit.findUnique({
    where: { id: String(req.params.id) },
    include: {
      patient: true,
      doctor: { include: { user: { select: { fullName: true } }, department: true } },
      prescriptions: { include: { items: true } },
      labOrders: { include: { items: true } },
      invoices: { include: { items: true, payments: true } }
    }
  });
  if (!visit) {
    throw new NotFoundError('OPD visit not found');
  }
  if (req.auth!.role === Role.PATIENT && visit.patientId !== req.auth!.patientId) {
    throw new ForbiddenError('Access denied');
  }
  sendSuccess(res, visit);
});

router.post(
  '/',
  requireRoles(Role.HOSPITAL_ADMIN, Role.RECEPTIONIST, Role.NURSE, Role.DOCTOR),
  async (req: Request, res: Response) => {
    const input = createOpdSchema.parse(req.body);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    await assertSameHospitalRelations(hospitalId, [
      { model: 'patient', id: input.patientId, label: 'Patient' },
      { model: 'doctor', id: input.doctorId, label: 'Doctor' }
    ]);

    const doctor = await db.doctor.findUniqueOrThrow({ where: { id: input.doctorId } });
    const now = new Date();
    const visitDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

    const created = await db.$transaction(async (tx) => {
      const last = await tx.opdVisit.findFirst({
        where: { visitDate },
        orderBy: { tokenNumber: 'desc' },
        select: { tokenNumber: true }
      });
      const tokenNumber = (last?.tokenNumber ?? 0) + 1;

      const visit = await tx.opdVisit.create({
        data: {
          hospitalId,
          patientId: input.patientId,
          doctorId: input.doctorId,
          tokenNumber,
          visitDate,
          status: OpdStatus.WAITING,
          vitals: (input.vitals ?? undefined) as Prisma.InputJsonValue | undefined,
          chiefComplaint: input.chiefComplaint || null,
          consultationFee: doctor.consultationFee
        },
        include: {
          patient: { select: { id: true, uhid: true, firstName: true, lastName: true } },
          doctor: { include: { user: { select: { fullName: true } } } }
        }
      });

      if (input.vitals) {
        await tx.patientVitals.create({
          data: {
            hospitalId,
            patientId: input.patientId,
            opdVisitId: visit.id,
            recordedById: req.auth!.userId,
            bpSystolic: input.vitals.bpSystolic,
            bpDiastolic: input.vitals.bpDiastolic,
            pulse: input.vitals.pulse,
            temperature:
              input.vitals.temperature !== undefined ? decimal(input.vitals.temperature.toFixed(1)) : undefined,
            spo2: input.vitals.spo2,
            respiratoryRate: input.vitals.respiratoryRate,
            weight: input.vitals.weight !== undefined ? decimal(input.vitals.weight.toFixed(2)) : undefined,
            notes: input.vitals.notes
          }
        });
      }

      return visit;
    });

    emitHospitalEvent(hospitalId, 'opd:updated', { visitId: created.id });
    emitHospitalEvent(hospitalId, 'dashboard:updated', { source: 'opd' });
    sendSuccess(res, created, 201);
  }
);

router.patch(
  '/:id/vitals',
  requireRoles(Role.HOSPITAL_ADMIN, Role.RECEPTIONIST, Role.NURSE, Role.DOCTOR),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const vitals = vitalsSchema.parse(req.body);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    const visit = await db.opdVisit.findUnique({ where: { id } });
    if (!visit) throw new NotFoundError('OPD visit not found');

    const updated = await db.$transaction(async (tx) => {
      const next = await tx.opdVisit.update({
        where: { id },
        data: { vitals: vitals as Prisma.InputJsonValue }
      });
      await tx.patientVitals.create({
        data: {
          hospitalId,
          patientId: visit.patientId,
          opdVisitId: visit.id,
          recordedById: req.auth!.userId,
          bpSystolic: vitals.bpSystolic,
          bpDiastolic: vitals.bpDiastolic,
          pulse: vitals.pulse,
          temperature: vitals.temperature !== undefined ? decimal(vitals.temperature.toFixed(1)) : undefined,
          spo2: vitals.spo2,
          respiratoryRate: vitals.respiratoryRate,
          weight: vitals.weight !== undefined ? decimal(vitals.weight.toFixed(2)) : undefined,
          notes: vitals.notes
        }
      });
      return next;
    });

    emitHospitalEvent(hospitalId, 'opd:updated', { visitId: id });
    sendSuccess(res, updated);
  }
);

router.patch(
  '/:id/start',
  requireRoles(Role.HOSPITAL_ADMIN, Role.DOCTOR),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    const visit = await db.opdVisit.findUnique({ where: { id } });
    if (!visit) throw new NotFoundError('OPD visit not found');
    if (visit.status !== OpdStatus.WAITING) {
      throw new BadRequestError(`Visit is already ${visit.status}`);
    }

    const updated = await db.$transaction(async (tx) => {
      const v = await tx.opdVisit.update({
        where: { id },
        data: { status: OpdStatus.IN_CONSULTATION, startedAt: new Date() }
      });
      if (visit.appointmentId) {
        await tx.appointment.update({
          where: { id: visit.appointmentId },
          data: { status: AppointmentStatus.IN_CONSULTATION }
        });
      }
      return v;
    });

    emitHospitalEvent(hospitalId, 'opd:updated', { visitId: id });
    sendSuccess(res, updated);
  }
);

router.post(
  '/:id/complete',
  requireRoles(Role.HOSPITAL_ADMIN, Role.DOCTOR),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const input = completeOpdSchema.parse(req.body);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    const visit = await db.opdVisit.findUnique({ where: { id } });
    if (!visit) throw new NotFoundError('OPD visit not found');
    if (visit.status === OpdStatus.COMPLETED || visit.status === OpdStatus.CANCELLED) {
      throw new BadRequestError(`Cannot complete OPD visit in status ${visit.status}`);
    }

    if (input.prescriptions) {
      for (const p of input.prescriptions) {
        if (p.medicineId) {
          await assertSameHospitalRelations(hospitalId, [
            { model: 'medicine', id: p.medicineId, label: 'Medicine' }
          ]);
        }
      }
    }

    if (input.labOrder) {
      await assertSameHospitalRelations(
        hospitalId,
        input.labOrder.testCatalogIds.map((testId) => ({
          model: 'labTestCatalog',
          id: testId,
          label: 'Lab Test'
        }))
      );
    }

    const hospital = await prisma.hospital.findUniqueOrThrow({ where: { id: hospitalId } });
    const settings = (hospital.settings as Record<string, unknown>) || {};
    const prefix = String(settings.uhidPrefix || 'HP');
    const year = new Date().getUTCFullYear();

    const result = await db.$transaction(async (tx) => {
      const completedVisit = await tx.opdVisit.update({
        where: { id },
        data: {
          status: OpdStatus.COMPLETED,
          startedAt: visit.startedAt || new Date(),
          completedAt: new Date(),
          symptoms: input.symptoms,
          diagnosis: input.diagnosis,
          clinicalNotes: input.clinicalNotes || null,
          followUpDate: input.followUpDate ? new Date(`${input.followUpDate}T00:00:00.000Z`) : null
        }
      });

      if (visit.appointmentId) {
        await tx.appointment.update({
          where: { id: visit.appointmentId },
          data: { status: AppointmentStatus.COMPLETED }
        });
      }

      let prescription = null;
      if (input.prescriptions && input.prescriptions.length > 0) {
        prescription = await tx.prescription.create({
          data: {
            hospitalId,
            opdVisitId: visit.id,
            patientId: visit.patientId,
            doctorId: visit.doctorId,
            notes: input.prescriptionNotes || null,
            items: {
              create: input.prescriptions.map((item) => ({
                hospitalId,
                medicineId: item.medicineId || null,
                medicineName: item.medicineName,
                dosage: item.dosage,
                frequency: item.frequency,
                durationDays: item.durationDays,
                quantityPrescribed: item.quantityPrescribed,
                instructions: item.instructions || null
              }))
            }
          },
          include: { items: true }
        });
      }

      let labOrder = null;
      const invoiceItemsData: {
        hospitalId: string;
        category: ChargeCategory;
        referenceId: string;
        description: string;
        quantity: number;
        unitPrice: Prisma.Decimal;
        taxPercent: Prisma.Decimal;
        lineTotal: Prisma.Decimal;
      }[] = [
        {
          hospitalId,
          category: ChargeCategory.CONSULTATION,
          referenceId: visit.id,
          description: `OPD Consultation (Token #${visit.tokenNumber})`,
          quantity: 1,
          unitPrice: visit.consultationFee,
          taxPercent: decimal('0.00'),
          lineTotal: visit.consultationFee
        }
      ];

      if (input.labOrder && input.labOrder.testCatalogIds.length > 0) {
        const tests = await tx.labTestCatalog.findMany({
          where: { id: { in: input.labOrder.testCatalogIds } }
        });
        const count = await tx.labOrder.count();
        const orderNumber = `LAB-${prefix}-${String(count + 1).padStart(4, '0')}`;

        labOrder = await tx.labOrder.create({
          data: {
            hospitalId,
            orderNumber,
            patientId: visit.patientId,
            doctorId: visit.doctorId,
            opdVisitId: visit.id,
            status: LabOrderStatus.ORDERED,
            priority: input.labOrder.priority as LabPriority,
            clinicalNotes: input.labOrder.clinicalNotes || null,
            items: {
              create: tests.map((t) => ({
                hospitalId,
                testCatalogId: t.id,
                testName: t.name,
                price: t.price,
                unit: t.unit,
                referenceRange:
                  t.referenceText ||
                  `${t.normalRangeMin ?? ''} - ${t.normalRangeMax ?? ''} ${t.unit}`.trim()
              }))
            }
          },
          include: { items: true }
        });

        for (const t of tests) {
          invoiceItemsData.push({
            hospitalId,
            category: ChargeCategory.LAB,
            referenceId: labOrder.id,
            description: `Lab Test: ${t.name}`,
            quantity: 1,
            unitPrice: t.price,
            taxPercent: decimal('0.00'),
            lineTotal: t.price
          });
        }
      }

      const existingInvoice = await tx.invoice.findFirst({
        where: {
          opdVisitId: visit.id,
          status: { in: [InvoiceStatus.DRAFT, InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] }
        }
      });

      if (!existingInvoice) {
        const invCount = await tx.invoice.count();
        const invoiceNumber = `INV-${prefix}-${year}-${String(invCount + 1).padStart(4, '0')}`;
        const subtotal = invoiceItemsData.reduce((acc, it) => acc.add(it.lineTotal), decimal('0.00'));
        await tx.invoice.create({
          data: {
            hospitalId,
            invoiceNumber,
            patientId: visit.patientId,
            opdVisitId: visit.id,
            status: InvoiceStatus.ISSUED,
            subtotal,
            discountAmount: decimal('0.00'),
            taxPercent: decimal('0.00'),
            taxAmount: decimal('0.00'),
            totalAmount: subtotal,
            paidAmount: decimal('0.00'),
            balanceAmount: subtotal,
            issuedAt: new Date(),
            createdById: req.auth!.userId,
            items: { create: invoiceItemsData }
          }
        });
      }

      return { visit: completedVisit, prescription, labOrder };
    });

    emitHospitalEvent(hospitalId, 'opd:updated', { visitId: id });
    emitHospitalEvent(hospitalId, 'lab:updated', { source: 'opd' });
    emitHospitalEvent(hospitalId, 'billing:updated', { source: 'opd' });
    emitHospitalEvent(hospitalId, 'dashboard:updated', { source: 'opd' });

    sendSuccess(res, result);
  }
);

router.patch(
  '/:id/cancel',
  requireRoles(Role.HOSPITAL_ADMIN, Role.RECEPTIONIST, Role.DOCTOR),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const db = req.tenantDb!;
    const visit = await db.opdVisit.findUnique({ where: { id } });
    if (!visit) throw new NotFoundError('OPD visit not found');
    if (visit.status === OpdStatus.COMPLETED) {
      throw new BadRequestError('Completed consultation cannot be cancelled');
    }

    const updated = await db.opdVisit.update({
      where: { id },
      data: { status: OpdStatus.CANCELLED }
    });
    emitHospitalEvent(req.auth!.hospitalId!, 'opd:updated', { visitId: id });
    sendSuccess(res, updated);
  }
);

router.get('/:id/prescription-pdf', async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const hospitalId = req.auth!.hospitalId!;
  const db = req.tenantDb!;

  const visit = await db.opdVisit.findUnique({
    where: { id },
    include: {
      patient: true,
      doctor: { include: { user: true, department: true } },
      prescriptions: { include: { items: true } },
      labOrders: { include: { items: true } }
    }
  });
  if (!visit) throw new NotFoundError('OPD visit not found');
  if (req.auth!.role === Role.PATIENT && visit.patientId !== req.auth!.patientId) {
    throw new ForbiddenError('Cannot download another patient prescription');
  }

  const hospital = await prisma.hospital.findUniqueOrThrow({ where: { id: hospitalId } });

  await recordAuditLog({
    hospitalId,
    userId: req.auth!.userId,
    userEmail: req.auth!.email,
    role: req.auth!.role,
    action: 'PRESCRIPTION_PDF_DOWNLOADED',
    entityType: 'OpdVisit',
    entityId: id,
    ipAddress: req.ip
  });

  const doc = createPdfResponse(res, `prescription-${visit.patient.uhid}-token-${visit.tokenNumber}.pdf`);
  drawHospitalHeader(doc, hospital, 'OUTPATIENT PRESCRIPTION');

  doc
    .fontSize(10)
    .fillColor('#0f172a')
    .text(`Patient: ${visit.patient.firstName} ${visit.patient.lastName}   |   UHID: ${visit.patient.uhid}`)
    .text(`Gender / Phone: ${visit.patient.gender}   |   ${visit.patient.phone}`)
    .text(`Doctor: ${visit.doctor.user.fullName} (${visit.doctor.department.name})   |   Reg: ${visit.doctor.registrationNo}`)
    .text(`Visit Date: ${visit.visitDate.toISOString().slice(0, 10)}   |   Token #${visit.tokenNumber}`);

  if (visit.patient.allergies) {
    doc.moveDown(0.3).fillColor('#b91c1c').text(`Allergies: ${visit.patient.allergies}`);
  }

  const vitals = (visit.vitals as Record<string, unknown>) || {};
  if (Object.keys(vitals).length > 0) {
    doc
      .moveDown(0.4)
      .fillColor('#334155')
      .text(
        `Vitals: BP ${vitals.bpSystolic ?? '-'}/${vitals.bpDiastolic ?? '-'} mmHg | Pulse ${vitals.pulse ?? '-'} bpm | Temp ${vitals.temperature ?? '-'} °F | SpO2 ${vitals.spo2 ?? '-'}% | Wt ${vitals.weight ?? '-'} kg`
      );
  }

  doc.moveDown(0.6).fillColor('#0f172a').fontSize(11).text('Clinical Assessment', { underline: true });
  doc
    .fontSize(10)
    .text(`Symptoms: ${visit.symptoms || visit.chiefComplaint || '-'}`)
    .text(`Diagnosis: ${visit.diagnosis || '-'}`)
    .text(`Notes: ${visit.clinicalNotes || '-'}`);

  doc.moveDown(0.7).fontSize(11).text('Rx — Prescribed Medicines', { underline: true });
  doc.moveDown(0.3);

  const rxItems = visit.prescriptions.flatMap((p) => p.items);
  if (rxItems.length === 0) {
    doc.fontSize(10).text('No medications prescribed.');
  } else {
    rxItems.forEach((item, index) => {
      doc
        .fontSize(10)
        .fillColor('#0f172a')
        .text(`${index + 1}. ${item.medicineName} — ${item.dosage} · ${item.frequency} · ${item.durationDays} days (Qty: ${item.quantityPrescribed})`);
      if (item.instructions) {
        doc.fontSize(9).fillColor('#475569').text(`   Instructions: ${item.instructions}`);
      }
    });
  }

  if (visit.labOrders.length > 0) {
    doc.moveDown(0.7).fillColor('#0f172a').fontSize(11).text('Ordered Laboratory Investigations', { underline: true });
    visit.labOrders.flatMap((l) => l.items).forEach((t, idx) => {
      doc.fontSize(10).text(`${idx + 1}. ${t.testName}`);
    });
  }

  if (visit.followUpDate) {
    doc
      .moveDown(0.7)
      .fontSize(10)
      .fillColor('#0369a1')
      .text(`Follow-up Date: ${visit.followUpDate.toISOString().slice(0, 10)}`);
  }

  doc.moveDown(1.5).fontSize(10).fillColor('#0f172a').text(`Signed: ${visit.doctor.user.fullName}`, { align: 'right' });
  doc.end();
});

export default router;
