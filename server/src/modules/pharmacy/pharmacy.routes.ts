import { Request, Response, Router } from 'express';
import { z } from 'zod';
import {
  ChargeCategory,
  DosageForm,
  InvoiceStatus,
  PrescriptionStatus,
  Prisma,
  Role
} from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequestError, NotFoundError, sendSuccess } from '../../lib/errors';
import { assertSameHospitalRecord, assertSameHospitalRelations, decimal } from '../../lib/tenantDb';
import { authenticate, requireRoles, requireTenant } from '../../middleware/auth';
import { emitHospitalEvent } from '../../lib/realtime';
import { recordAuditLog } from '../../lib/audit';

const router = Router();

router.use(authenticate, requireTenant);

const createMedicineSchema = z.object({
  code: z.string().min(2).max(30).trim().toUpperCase(),
  name: z.string().min(2).max(150).trim(),
  genericName: z.string().min(2).max(150).trim(),
  manufacturer: z.string().min(2).max(120).trim(),
  category: z.string().min(2).max(80).trim(),
  dosageForm: z.enum(['TABLET', 'CAPSULE', 'SYRUP', 'INJECTION', 'OINTMENT', 'DROPS', 'INHALER', 'OTHER']),
  strength: z.string().min(1).max(60).trim(),
  unitPrice: z.coerce.number().min(0),
  gstPercent: z.coerce.number().min(0).max(28).default(5),
  reorderLevel: z.coerce.number().int().min(0).default(50)
});

const updateMedicineSchema = createMedicineSchema.partial().extend({
  isActive: z.boolean().optional()
});

const addBatchSchema = z.object({
  batchNumber: z.string().min(2).max(60).trim(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  quantityReceived: z.coerce.number().int().min(1),
  purchasePrice: z.coerce.number().min(0),
  sellingPrice: z.coerce.number().min(0)
});

const dispenseSchema = z.object({
  patientId: z.string().uuid(),
  prescriptionId: z.string().uuid().optional(),
  items: z
    .array(
      z.object({
        medicineId: z.string().uuid(),
        quantity: z.coerce.number().int().min(1)
      })
    )
    .min(1)
});

router.get('/medicines', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const q = String(req.query.q || '').trim();
  const filter = String(req.query.filter || 'ALL');
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));

  const where: Prisma.MedicineWhereInput = {};
  if (q) {
    where.OR = [
      { code: { contains: q, mode: 'insensitive' } },
      { name: { contains: q, mode: 'insensitive' } },
      { genericName: { contains: q, mode: 'insensitive' } },
      { category: { contains: q, mode: 'insensitive' } }
    ];
  }

  const now = new Date();
  const nearExpiryThreshold = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  const medicines = await db.medicine.findMany({
    where,
    orderBy: { name: 'asc' },
    include: {
      batches: {
        orderBy: { expiryDate: 'asc' }
      }
    }
  });

  const enriched = medicines
    .map((m) => {
      const validBatches = m.batches.filter((b) => b.quantityAvailable > 0 && b.expiryDate > now);
      const expiredBatches = m.batches.filter((b) => b.quantityAvailable > 0 && b.expiryDate <= now);
      const nearExpiryBatches = validBatches.filter((b) => b.expiryDate <= nearExpiryThreshold);
      const availableStock = validBatches.reduce((sum, b) => sum + b.quantityAvailable, 0);
      const expiredStock = expiredBatches.reduce((sum, b) => sum + b.quantityAvailable, 0);
      return {
        ...m,
        availableStock,
        expiredStock,
        isLowStock: availableStock <= m.reorderLevel,
        hasNearExpiry: nearExpiryBatches.length > 0,
        nearestExpiryDate: validBatches[0]?.expiryDate ?? null
      };
    })
    .filter((m) => {
      if (filter === 'LOW_STOCK') return m.isLowStock;
      if (filter === 'NEAR_EXPIRY') return m.hasNearExpiry;
      if (filter === 'EXPIRED') return m.expiredStock > 0;
      return true;
    });

  const total = enriched.length;
  const paged = enriched.slice((page - 1) * limit, page * limit);

  sendSuccess(res, paged, 200, {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit))
  });
});

router.post(
  '/medicines',
  requireRoles(Role.HOSPITAL_ADMIN, Role.PHARMACIST),
  async (req: Request, res: Response) => {
    const input = createMedicineSchema.parse(req.body);
    const created = await req.tenantDb!.medicine.create({
      data: {
        hospitalId: req.auth!.hospitalId!,
        code: input.code,
        name: input.name,
        genericName: input.genericName,
        manufacturer: input.manufacturer,
        category: input.category,
        dosageForm: input.dosageForm as DosageForm,
        strength: input.strength,
        unitPrice: decimal(input.unitPrice.toFixed(2)),
        gstPercent: decimal(input.gstPercent.toFixed(2)),
        reorderLevel: input.reorderLevel
      }
    });
    sendSuccess(res, created, 201);
  }
);

router.patch(
  '/medicines/:id',
  requireRoles(Role.HOSPITAL_ADMIN, Role.PHARMACIST),
  async (req: Request, res: Response) => {
    const input = updateMedicineSchema.parse(req.body);
    const updated = await req.tenantDb!.medicine.update({
      where: { id: String(req.params.id) },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.genericName !== undefined ? { genericName: input.genericName } : {}),
        ...(input.manufacturer !== undefined ? { manufacturer: input.manufacturer } : {}),
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.dosageForm !== undefined ? { dosageForm: input.dosageForm as DosageForm } : {}),
        ...(input.strength !== undefined ? { strength: input.strength } : {}),
        ...(input.unitPrice !== undefined ? { unitPrice: decimal(input.unitPrice.toFixed(2)) } : {}),
        ...(input.gstPercent !== undefined ? { gstPercent: decimal(input.gstPercent.toFixed(2)) } : {}),
        ...(input.reorderLevel !== undefined ? { reorderLevel: input.reorderLevel } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {})
      }
    });
    sendSuccess(res, updated);
  }
);

router.post(
  '/medicines/:id/batches',
  requireRoles(Role.HOSPITAL_ADMIN, Role.PHARMACIST),
  async (req: Request, res: Response) => {
    const medicineId = String(req.params.id);
    const hospitalId = req.auth!.hospitalId!;
    const input = addBatchSchema.parse(req.body);

    await assertSameHospitalRecord(hospitalId, 'medicine', medicineId, 'Medicine');

    const batch = await req.tenantDb!.medicineBatch.create({
      data: {
        hospitalId,
        medicineId,
        batchNumber: input.batchNumber,
        expiryDate: new Date(`${input.expiryDate}T00:00:00.000Z`),
        quantityReceived: input.quantityReceived,
        quantityAvailable: input.quantityReceived,
        purchasePrice: decimal(input.purchasePrice.toFixed(2)),
        sellingPrice: decimal(input.sellingPrice.toFixed(2))
      }
    });
    sendSuccess(res, batch, 201);
  }
);

router.get('/prescriptions', requireRoles(Role.HOSPITAL_ADMIN, Role.PHARMACIST, Role.DOCTOR), async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const status = String(req.query.status || 'ALL');
  const where: Prisma.PrescriptionWhereInput = {};
  if (status !== 'ALL') {
    where.status = status as PrescriptionStatus;
  }

  const items = await db.prescription.findMany({
    where,
    take: 50,
    orderBy: { createdAt: 'desc' },
    include: {
      patient: { select: { id: true, uhid: true, firstName: true, lastName: true } },
      doctor: { select: { id: true, user: { select: { fullName: true } } } },
      items: { include: { medicine: { select: { id: true, name: true, unitPrice: true } } } }
    }
  });
  sendSuccess(res, items);
});

router.get('/dispenses', requireRoles(Role.HOSPITAL_ADMIN, Role.PHARMACIST, Role.ACCOUNTANT), async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));

  const [total, items] = await Promise.all([
    db.pharmacyDispense.count(),
    db.pharmacyDispense.findMany({
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { dispensedAt: 'desc' },
      include: {
        patient: { select: { id: true, uhid: true, firstName: true, lastName: true } },
        dispensedBy: { select: { fullName: true } },
        invoice: { select: { id: true, invoiceNumber: true, status: true } },
        items: {
          include: {
            medicine: { select: { name: true, strength: true } },
            batch: { select: { batchNumber: true, expiryDate: true } }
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

router.post(
  '/dispense',
  requireRoles(Role.HOSPITAL_ADMIN, Role.PHARMACIST),
  async (req: Request, res: Response) => {
    const input = dispenseSchema.parse(req.body);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    await assertSameHospitalRelations(hospitalId, [
      { model: 'patient', id: input.patientId, label: 'Patient' },
      { model: 'prescription', id: input.prescriptionId, label: 'Prescription' },
      ...input.items.map((i) => ({ model: 'medicine' as const, id: i.medicineId, label: 'Medicine' }))
    ]);

    const hospital = await prisma.hospital.findUniqueOrThrow({ where: { id: hospitalId } });
    const prefix = String(((hospital.settings as Record<string, unknown>) || {}).uhidPrefix || 'HP');
    const year = new Date().getUTCFullYear();

    const result = await db.$transaction(async (tx) => {
      const now = new Date();
      const todayCutoff = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      const dispenseLines: {
        hospitalId: string;
        medicineId: string;
        medicineName: string;
        batchId: string;
        quantity: number;
        unitPrice: Prisma.Decimal;
        gstPercent: Prisma.Decimal;
        lineTotal: Prisma.Decimal;
      }[] = [];

      for (const reqItem of input.items) {
        const medicine = await tx.medicine.findUnique({ where: { id: reqItem.medicineId } });
        if (!medicine || !medicine.isActive) {
          throw new NotFoundError('Medicine not found or inactive');
        }

        const validBatches = await tx.medicineBatch.findMany({
          where: {
            medicineId: reqItem.medicineId,
            quantityAvailable: { gt: 0 },
            expiryDate: { gt: todayCutoff }
          },
          orderBy: { expiryDate: 'asc' }
        });

        const totalValid = validBatches.reduce((sum, b) => sum + b.quantityAvailable, 0);
        if (totalValid < reqItem.quantity) {
          throw new BadRequestError(
            `Insufficient non-expired stock for ${medicine.name} (requested ${reqItem.quantity}, available ${totalValid})`
          );
        }

        let remaining = reqItem.quantity;
        for (const batch of validBatches) {
          if (remaining <= 0) break;
          const takeQty = Math.min(remaining, batch.quantityAvailable);

          await tx.medicineBatch.update({
            where: { id: batch.id },
            data: { quantityAvailable: batch.quantityAvailable - takeQty }
          });

          const baseTotal = batch.sellingPrice.mul(takeQty);
          const taxMultiplier = decimal('1').add(medicine.gstPercent.div(100));
          const lineTotal = baseTotal.mul(taxMultiplier).toDecimalPlaces(2);

          dispenseLines.push({
            hospitalId,
            medicineId: medicine.id,
            medicineName: `${medicine.name} (${batch.batchNumber})`,
            batchId: batch.id,
            quantity: takeQty,
            unitPrice: batch.sellingPrice,
            gstPercent: medicine.gstPercent,
            lineTotal
          });

          remaining -= takeQty;
        }
      }

      const totalAmount = dispenseLines.reduce((acc, l) => acc.add(l.lineTotal), decimal('0.00'));

      let opdVisitId: string | null = null;
      let admissionId: string | null = null;
      if (input.prescriptionId) {
        const rx = await tx.prescription.findUnique({
          where: { id: input.prescriptionId },
          include: { items: true }
        });
        if (rx) {
          opdVisitId = rx.opdVisitId;
          admissionId = rx.admissionId;

          for (const reqItem of input.items) {
            const rxItem = rx.items.find((ri) => ri.medicineId === reqItem.medicineId);
            if (rxItem) {
              await tx.prescriptionItem.update({
                where: { id: rxItem.id },
                data: { quantityDispensed: rxItem.quantityDispensed + reqItem.quantity }
              });
            }
          }

          const updatedRxItems = await tx.prescriptionItem.findMany({ where: { prescriptionId: rx.id } });
          const allDispensed = updatedRxItems.every((ri) => ri.quantityDispensed >= ri.quantityPrescribed);
          await tx.prescription.update({
            where: { id: rx.id },
            data: {
              status: allDispensed ? PrescriptionStatus.DISPENSED : PrescriptionStatus.PARTIALLY_DISPENSED
            }
          });
        }
      }

      let invoice = await tx.invoice.findFirst({
        where: {
          patientId: input.patientId,
          ...(opdVisitId ? { opdVisitId } : admissionId ? { admissionId } : {}),
          status: { in: [InvoiceStatus.DRAFT, InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] }
        },
        orderBy: { createdAt: 'desc' }
      });

      const invoiceItemsData = dispenseLines.map((l) => ({
        hospitalId,
        category: ChargeCategory.PHARMACY,
        referenceId: l.batchId,
        description: `Pharmacy: ${l.medicineName}`,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        taxPercent: l.gstPercent,
        lineTotal: l.lineTotal
      }));

      if (invoice) {
        await tx.invoiceItem.createMany({
          data: invoiceItemsData.map((it) => ({ ...it, invoiceId: invoice!.id }))
        });
        const nextSubtotal = invoice.subtotal.add(totalAmount);
        const taxable = nextSubtotal.sub(invoice.discountAmount);
        const nextTotal = taxable.add(invoice.taxAmount);
        const nextBalance = nextTotal.sub(invoice.paidAmount);
        invoice = await tx.invoice.update({
          where: { id: invoice.id },
          data: {
            subtotal: nextSubtotal,
            totalAmount: nextTotal,
            balanceAmount: nextBalance
          }
        });
      } else {
        const invCount = await tx.invoice.count();
        const invoiceNumber = `INV-${prefix}-${year}-${String(invCount + 1).padStart(4, '0')}`;
        invoice = await tx.invoice.create({
          data: {
            hospitalId,
            invoiceNumber,
            patientId: input.patientId,
            opdVisitId,
            admissionId,
            status: InvoiceStatus.ISSUED,
            subtotal: totalAmount,
            discountAmount: decimal('0.00'),
            taxPercent: decimal('0.00'),
            taxAmount: decimal('0.00'),
            totalAmount,
            paidAmount: decimal('0.00'),
            balanceAmount: totalAmount,
            issuedAt: now,
            createdById: req.auth!.userId,
            items: { create: invoiceItemsData }
          }
        });
      }

      const dispCount = await tx.pharmacyDispense.count();
      const dispenseNumber = `DISP-${prefix}-${String(dispCount + 1).padStart(4, '0')}`;

      const dispense = await tx.pharmacyDispense.create({
        data: {
          hospitalId,
          dispenseNumber,
          patientId: input.patientId,
          prescriptionId: input.prescriptionId || null,
          dispensedById: req.auth!.userId,
          totalAmount,
          invoiceId: invoice.id,
          items: {
            create: dispenseLines.map((l) => ({
              hospitalId,
              medicineId: l.medicineId,
              batchId: l.batchId,
              quantity: l.quantity,
              unitPrice: l.unitPrice,
              gstPercent: l.gstPercent,
              lineTotal: l.lineTotal
            }))
          }
        },
        include: {
          items: { include: { batch: true, medicine: true } },
          invoice: { select: { id: true, invoiceNumber: true, totalAmount: true } }
        }
      });

      return dispense;
    });

    await recordAuditLog({
      hospitalId,
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      role: req.auth!.role,
      action: 'PHARMACY_DISPENSED',
      entityType: 'PharmacyDispense',
      entityId: result.id,
      details: { dispenseNumber: result.dispenseNumber, totalAmount: result.totalAmount.toString() },
      ipAddress: req.ip
    });

    emitHospitalEvent(hospitalId, 'billing:updated', { source: 'pharmacy' });
    emitHospitalEvent(hospitalId, 'dashboard:updated', { source: 'pharmacy' });
    sendSuccess(res, result, 201);
  }
);

export default router;
