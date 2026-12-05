import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { AbnormalFlag, LabOrderStatus, LabPriority, Prisma, Role } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequestError, ForbiddenError, NotFoundError, sendSuccess } from '../../lib/errors';
import { assertSameHospitalRelations, decimal } from '../../lib/tenantDb';
import { authenticate, requireRoles, requireTenant } from '../../middleware/auth';
import { emitHospitalEvent } from '../../lib/realtime';
import { createPdfResponse, drawHospitalHeader } from '../../lib/pdf';
import { recordAuditLog } from '../../lib/audit';

const router = Router();

router.use(authenticate, requireTenant);

const createCatalogSchema = z.object({
  code: z.string().min(2).max(20).trim().toUpperCase(),
  name: z.string().min(2).max(150).trim(),
  category: z.string().min(2).max(80).trim(),
  sampleType: z.string().min(2).max(80).trim(),
  unit: z.string().min(1).max(30).trim(),
  normalRangeMin: z.coerce.number().optional().nullable(),
  normalRangeMax: z.coerce.number().optional().nullable(),
  referenceText: z.string().max(200).trim().optional(),
  price: z.coerce.number().min(0),
  turnaroundHours: z.coerce.number().int().min(1).max(720).default(24)
});

const updateCatalogSchema = createCatalogSchema.partial().extend({
  isActive: z.boolean().optional()
});

const createOrderSchema = z.object({
  patientId: z.string().uuid(),
  doctorId: z.string().uuid().optional(),
  opdVisitId: z.string().uuid().optional(),
  admissionId: z.string().uuid().optional(),
  priority: z.enum(['ROUTINE', 'URGENT', 'STAT']).default('ROUTINE'),
  clinicalNotes: z.string().max(500).trim().optional(),
  testCatalogIds: z.array(z.string().uuid()).min(1)
});

const enterResultsSchema = z.object({
  items: z
    .array(
      z.object({
        itemId: z.string().uuid(),
        resultValue: z.string().min(1).max(200).trim(),
        numericResult: z.coerce.number().optional().nullable(),
        abnormalFlag: z.enum(['NORMAL', 'LOW', 'HIGH', 'CRITICAL']).optional(),
        remarks: z.string().max(300).trim().optional()
      })
    )
    .min(1)
});

router.get('/catalog', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const q = String(req.query.q || '').trim();
  const category = String(req.query.category || 'ALL');
  const activeOnly = req.query.activeOnly === 'true';

  const where: Prisma.LabTestCatalogWhereInput = {};
  if (activeOnly) where.isActive = true;
  if (category !== 'ALL') where.category = category;
  if (q) {
    where.OR = [
      { code: { contains: q, mode: 'insensitive' } },
      { name: { contains: q, mode: 'insensitive' } },
      { category: { contains: q, mode: 'insensitive' } }
    ];
  }

  const items = await db.labTestCatalog.findMany({ where, orderBy: { name: 'asc' } });
  sendSuccess(res, items);
});

router.post('/catalog', requireRoles(Role.HOSPITAL_ADMIN, Role.LAB_TECH), async (req: Request, res: Response) => {
  const input = createCatalogSchema.parse(req.body);
  const created = await req.tenantDb!.labTestCatalog.create({
    data: {
      hospitalId: req.auth!.hospitalId!,
      code: input.code,
      name: input.name,
      category: input.category,
      sampleType: input.sampleType,
      unit: input.unit,
      normalRangeMin: input.normalRangeMin != null ? decimal(input.normalRangeMin.toFixed(2)) : null,
      normalRangeMax: input.normalRangeMax != null ? decimal(input.normalRangeMax.toFixed(2)) : null,
      referenceText: input.referenceText || null,
      price: decimal(input.price.toFixed(2)),
      turnaroundHours: input.turnaroundHours
    }
  });
  sendSuccess(res, created, 201);
});

router.patch('/catalog/:id', requireRoles(Role.HOSPITAL_ADMIN, Role.LAB_TECH), async (req: Request, res: Response) => {
  const input = updateCatalogSchema.parse(req.body);
  const updated = await req.tenantDb!.labTestCatalog.update({
    where: { id: String(req.params.id) },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.sampleType !== undefined ? { sampleType: input.sampleType } : {}),
      ...(input.unit !== undefined ? { unit: input.unit } : {}),
      ...(input.normalRangeMin !== undefined
        ? { normalRangeMin: input.normalRangeMin != null ? decimal(input.normalRangeMin.toFixed(2)) : null }
        : {}),
      ...(input.normalRangeMax !== undefined
        ? { normalRangeMax: input.normalRangeMax != null ? decimal(input.normalRangeMax.toFixed(2)) : null }
        : {}),
      ...(input.referenceText !== undefined ? { referenceText: input.referenceText } : {}),
      ...(input.price !== undefined ? { price: decimal(input.price.toFixed(2)) } : {}),
      ...(input.turnaroundHours !== undefined ? { turnaroundHours: input.turnaroundHours } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {})
    }
  });
  sendSuccess(res, updated);
});

router.get('/orders', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || 'ALL');
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));

  const where: Prisma.LabOrderWhereInput = {};
  if (req.auth!.role === Role.PATIENT) {
    if (!req.auth!.patientId) throw new ForbiddenError('Patient profile missing');
    where.patientId = req.auth!.patientId;
  }
  if (status !== 'ALL') {
    where.status = status as LabOrderStatus;
  }
  if (q) {
    where.OR = [
      { orderNumber: { contains: q, mode: 'insensitive' } },
      { patient: { uhid: { contains: q, mode: 'insensitive' } } },
      { patient: { firstName: { contains: q, mode: 'insensitive' } } },
      { patient: { lastName: { contains: q, mode: 'insensitive' } } }
    ];
  }

  const [total, items] = await Promise.all([
    db.labOrder.count({ where }),
    db.labOrder.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { orderedAt: 'desc' },
      include: {
        patient: { select: { id: true, uhid: true, firstName: true, lastName: true, phone: true } },
        doctor: { select: { id: true, user: { select: { fullName: true } } } },
        items: { include: { testCatalog: { select: { normalRangeMin: true, normalRangeMax: true } } } }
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
  '/orders',
  requireRoles(Role.HOSPITAL_ADMIN, Role.DOCTOR, Role.RECEPTIONIST, Role.LAB_TECH),
  async (req: Request, res: Response) => {
    const input = createOrderSchema.parse(req.body);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    let doctorId = input.doctorId || req.auth!.doctorId;
    if (!doctorId) {
      const firstDoc = await db.doctor.findFirst({ select: { id: true } });
      if (!firstDoc) throw new BadRequestError('No doctor available in hospital');
      doctorId = firstDoc.id;
    }

    await assertSameHospitalRelations(hospitalId, [
      { model: 'patient', id: input.patientId, label: 'Patient' },
      { model: 'doctor', id: doctorId, label: 'Doctor' },
      { model: 'opdVisit', id: input.opdVisitId, label: 'OPD Visit' },
      { model: 'admission', id: input.admissionId, label: 'Admission' },
      ...input.testCatalogIds.map((id) => ({ model: 'labTestCatalog' as const, id, label: 'Lab Test' }))
    ]);

    const tests = await db.labTestCatalog.findMany({ where: { id: { in: input.testCatalogIds } } });
    const hospital = await prisma.hospital.findUniqueOrThrow({ where: { id: hospitalId } });
    const prefix = String(((hospital.settings as Record<string, unknown>) || {}).uhidPrefix || 'HP');

    const created = await db.$transaction(async (tx) => {
      const count = await tx.labOrder.count();
      const orderNumber = `LAB-${prefix}-${String(count + 1).padStart(4, '0')}`;

      return tx.labOrder.create({
        data: {
          hospitalId,
          orderNumber,
          patientId: input.patientId,
          doctorId: doctorId!,
          opdVisitId: input.opdVisitId || null,
          admissionId: input.admissionId || null,
          status: LabOrderStatus.ORDERED,
          priority: input.priority as LabPriority,
          clinicalNotes: input.clinicalNotes || null,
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
        include: { items: true, patient: { select: { uhid: true, firstName: true, lastName: true } } }
      });
    });

    emitHospitalEvent(hospitalId, 'lab:updated', { orderId: created.id });
    emitHospitalEvent(hospitalId, 'dashboard:updated', { source: 'lab' });
    sendSuccess(res, created, 201);
  }
);

router.patch(
  '/orders/:id/collect-sample',
  requireRoles(Role.HOSPITAL_ADMIN, Role.LAB_TECH, Role.NURSE),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const db = req.tenantDb!;
    const order = await db.labOrder.findUnique({ where: { id } });
    if (!order) throw new NotFoundError('Lab order not found');
    if (order.status !== LabOrderStatus.ORDERED) {
      throw new BadRequestError(`Sample already collected or order is ${order.status}`);
    }

    const updated = await db.labOrder.update({
      where: { id },
      data: {
        status: LabOrderStatus.SAMPLE_COLLECTED,
        sampleCollectedAt: new Date(),
        collectedById: req.auth!.userId
      }
    });
    emitHospitalEvent(req.auth!.hospitalId!, 'lab:updated', { orderId: id });
    sendSuccess(res, updated);
  }
);

router.patch(
  '/orders/:id/process',
  requireRoles(Role.HOSPITAL_ADMIN, Role.LAB_TECH),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const db = req.tenantDb!;
    const order = await db.labOrder.findUnique({ where: { id } });
    if (!order) throw new NotFoundError('Lab order not found');
    if (order.status !== LabOrderStatus.SAMPLE_COLLECTED && order.status !== LabOrderStatus.ORDERED) {
      throw new BadRequestError(`Cannot move order from ${order.status} to PROCESSING`);
    }

    const updated = await db.labOrder.update({
      where: { id },
      data: {
        status: LabOrderStatus.PROCESSING,
        sampleCollectedAt: order.sampleCollectedAt || new Date(),
        collectedById: order.collectedById || req.auth!.userId
      }
    });
    emitHospitalEvent(req.auth!.hospitalId!, 'lab:updated', { orderId: id });
    sendSuccess(res, updated);
  }
);

router.post(
  '/orders/:id/results',
  requireRoles(Role.HOSPITAL_ADMIN, Role.LAB_TECH),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const input = enterResultsSchema.parse(req.body);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    const order = await db.labOrder.findUnique({
      where: { id },
      include: { items: { include: { testCatalog: true } } }
    });
    if (!order) throw new NotFoundError('Lab order not found');
    if (order.status === LabOrderStatus.CANCELLED) {
      throw new BadRequestError('Cannot enter results for a cancelled order');
    }

    const updated = await db.$transaction(async (tx) => {
      for (const entry of input.items) {
        const orderItem = order.items.find((it) => it.id === entry.itemId);
        if (!orderItem) {
          throw new BadRequestError(`Lab order item ${entry.itemId} not found in this order`);
        }

        const parsedNum =
          entry.numericResult !== undefined && entry.numericResult !== null
            ? entry.numericResult
            : Number.isFinite(Number(entry.resultValue))
              ? Number(entry.resultValue)
              : null;

        let flag: AbnormalFlag = (entry.abnormalFlag as AbnormalFlag) || AbnormalFlag.NORMAL;
        if (!entry.abnormalFlag && parsedNum !== null) {
          const min = orderItem.testCatalog.normalRangeMin ? Number(orderItem.testCatalog.normalRangeMin) : null;
          const max = orderItem.testCatalog.normalRangeMax ? Number(orderItem.testCatalog.normalRangeMax) : null;
          if (min !== null && parsedNum < min) {
            flag = parsedNum < min * 0.7 ? AbnormalFlag.CRITICAL : AbnormalFlag.LOW;
          } else if (max !== null && parsedNum > max) {
            flag = parsedNum > max * 1.5 ? AbnormalFlag.CRITICAL : AbnormalFlag.HIGH;
          } else {
            flag = AbnormalFlag.NORMAL;
          }
        }

        await tx.labOrderItem.update({
          where: { id: orderItem.id },
          data: {
            resultValue: entry.resultValue,
            numericResult: parsedNum !== null ? decimal(parsedNum.toFixed(4)) : null,
            abnormalFlag: flag,
            isAbnormal: flag !== AbnormalFlag.NORMAL,
            remarks: entry.remarks || null,
            enteredById: req.auth!.userId,
            enteredAt: new Date()
          }
        });
      }

      return tx.labOrder.update({
        where: { id },
        data: {
          status: LabOrderStatus.COMPLETED,
          sampleCollectedAt: order.sampleCollectedAt || new Date(),
          completedAt: new Date(),
          verifiedById: req.auth!.userId
        },
        include: { items: true }
      });
    });

    emitHospitalEvent(hospitalId, 'lab:updated', { orderId: id });
    emitHospitalEvent(hospitalId, 'dashboard:updated', { source: 'lab' });
    sendSuccess(res, updated);
  }
);

router.patch(
  '/orders/:id/cancel',
  requireRoles(Role.HOSPITAL_ADMIN, Role.DOCTOR, Role.LAB_TECH),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const db = req.tenantDb!;
    const order = await db.labOrder.findUnique({ where: { id } });
    if (!order) throw new NotFoundError('Lab order not found');
    if (order.status === LabOrderStatus.COMPLETED) {
      throw new BadRequestError('Completed lab order cannot be cancelled');
    }
    const updated = await db.labOrder.update({
      where: { id },
      data: { status: LabOrderStatus.CANCELLED }
    });
    emitHospitalEvent(req.auth!.hospitalId!, 'lab:updated', { orderId: id });
    sendSuccess(res, updated);
  }
);

router.get('/orders/:id/report-pdf', async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const hospitalId = req.auth!.hospitalId!;
  const db = req.tenantDb!;

  const order = await db.labOrder.findUnique({
    where: { id },
    include: {
      patient: true,
      doctor: { include: { user: true } },
      verifiedBy: { select: { fullName: true } },
      items: true
    }
  });
  if (!order) throw new NotFoundError('Lab order not found');
  if (req.auth!.role === Role.PATIENT && order.patientId !== req.auth!.patientId) {
    throw new ForbiddenError('Cannot access another patient lab report');
  }

  const hospital = await prisma.hospital.findUniqueOrThrow({ where: { id: hospitalId } });
  await recordAuditLog({
    hospitalId,
    userId: req.auth!.userId,
    userEmail: req.auth!.email,
    role: req.auth!.role,
    action: 'LAB_REPORT_PDF_DOWNLOADED',
    entityType: 'LabOrder',
    entityId: id,
    ipAddress: req.ip
  });

  const doc = createPdfResponse(res, `lab-report-${order.orderNumber}.pdf`);
  drawHospitalHeader(doc, hospital, 'DIAGNOSTIC LABORATORY REPORT');

  doc
    .fontSize(10)
    .fillColor('#0f172a')
    .text(`Order No: ${order.orderNumber}   |   Priority: ${order.priority}   |   Status: ${order.status}`)
    .text(`Patient: ${order.patient.firstName} ${order.patient.lastName}   |   UHID: ${order.patient.uhid}`)
    .text(`Referring Doctor: ${order.doctor.user.fullName}`)
    .text(`Ordered: ${order.orderedAt.toISOString().slice(0, 10)}   |   Completed: ${order.completedAt ? order.completedAt.toISOString().slice(0, 10) : 'Pending'}`);

  doc.moveDown(0.7).fontSize(11).text('Test Results', { underline: true });
  doc.moveDown(0.3);

  order.items.forEach((it, idx) => {
    const color = it.isAbnormal ? '#b91c1c' : '#0f172a';
    doc
      .fontSize(10)
      .fillColor(color)
      .text(
        `${idx + 1}. ${it.testName}:  ${it.resultValue ?? 'Pending'} ${it.unit}   [${it.abnormalFlag}]   (Ref: ${it.referenceRange})`
      );
    if (it.remarks) {
      doc.fontSize(9).fillColor('#475569').text(`   Remarks: ${it.remarks}`);
    }
  });

  doc
    .moveDown(1.5)
    .fontSize(10)
    .fillColor('#0f172a')
    .text(`Verified By: ${order.verifiedBy?.fullName || 'Authorized Lab Staff'}`, { align: 'right' });
  doc.end();
});

export default router;
