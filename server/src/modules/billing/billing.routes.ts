import { Request, Response, Router } from 'express';
import { z } from 'zod';
import { ChargeCategory, InvoiceStatus, PaymentMethod, Prisma, Role } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { BadRequestError, ForbiddenError, NotFoundError, sendSuccess } from '../../lib/errors';
import { assertSameHospitalRelations, decimal } from '../../lib/tenantDb';
import { authenticate, requireRoles, requireTenant } from '../../middleware/auth';
import { emitHospitalEvent } from '../../lib/realtime';
import { createPdfResponse, drawHospitalHeader } from '../../lib/pdf';
import { recordAuditLog } from '../../lib/audit';

const router = Router();

router.use(authenticate, requireTenant);

const createInvoiceSchema = z.object({
  patientId: z.string().uuid(),
  opdVisitId: z.string().uuid().optional().nullable(),
  admissionId: z.string().uuid().optional().nullable(),
  discountAmount: z.coerce.number().min(0).default(0),
  taxPercent: z.coerce.number().min(0).max(28).default(0),
  notes: z.string().max(400).trim().optional(),
  items: z
    .array(
      z.object({
        category: z.enum(['CONSULTATION', 'BED', 'LAB', 'PHARMACY', 'PROCEDURE', 'OTHER']),
        description: z.string().min(2).max(250),
        quantity: z.coerce.number().int().min(1),
        unitPrice: z.coerce.number().min(0),
        taxPercent: z.coerce.number().min(0).max(28).default(0)
      })
    )
    .min(1)
});

const updateInvoiceSchema = z.object({
  discountAmount: z.coerce.number().min(0).optional(),
  taxPercent: z.coerce.number().min(0).max(28).optional(),
  notes: z.string().max(400).trim().optional().nullable(),
  addItems: z
    .array(
      z.object({
        category: z.enum(['CONSULTATION', 'BED', 'LAB', 'PHARMACY', 'PROCEDURE', 'OTHER']),
        description: z.string().min(2).max(250),
        quantity: z.coerce.number().int().min(1),
        unitPrice: z.coerce.number().min(0),
        taxPercent: z.coerce.number().min(0).max(28).default(0)
      })
    )
    .optional()
});

const recordPaymentSchema = z.object({
  amount: z.coerce.number().positive(),
  method: z.enum(['CASH', 'UPI_DEMO', 'CARD_DEMO']),
  referenceNumber: z.string().max(80).trim().optional(),
  notes: z.string().max(300).trim().optional()
});

router.get('/invoices', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || 'ALL');
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));

  const where: Prisma.InvoiceWhereInput = {};
  if (req.auth!.role === Role.PATIENT) {
    if (!req.auth!.patientId) throw new ForbiddenError('Patient profile missing');
    where.patientId = req.auth!.patientId;
  }
  if (status !== 'ALL') {
    where.status = status as InvoiceStatus;
  }
  if (q) {
    where.OR = [
      { invoiceNumber: { contains: q, mode: 'insensitive' } },
      { patient: { uhid: { contains: q, mode: 'insensitive' } } },
      { patient: { firstName: { contains: q, mode: 'insensitive' } } },
      { patient: { lastName: { contains: q, mode: 'insensitive' } } }
    ];
  }

  const [total, items] = await Promise.all([
    db.invoice.count({ where }),
    db.invoice.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        patient: { select: { id: true, uhid: true, firstName: true, lastName: true, phone: true } },
        items: true,
        payments: { orderBy: { paidAt: 'desc' } }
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

router.get('/invoices/:id', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const invoice = await db.invoice.findUnique({
    where: { id: String(req.params.id) },
    include: {
      patient: true,
      items: true,
      payments: { orderBy: { paidAt: 'desc' }, include: { receivedBy: { select: { fullName: true } } } }
    }
  });
  if (!invoice) throw new NotFoundError('Invoice not found');
  if (req.auth!.role === Role.PATIENT && invoice.patientId !== req.auth!.patientId) {
    throw new ForbiddenError('Access denied');
  }
  sendSuccess(res, invoice);
});

router.post(
  '/invoices',
  requireRoles(Role.HOSPITAL_ADMIN, Role.ACCOUNTANT, Role.RECEPTIONIST),
  async (req: Request, res: Response) => {
    const input = createInvoiceSchema.parse(req.body);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    await assertSameHospitalRelations(hospitalId, [
      { model: 'patient', id: input.patientId, label: 'Patient' },
      { model: 'opdVisit', id: input.opdVisitId, label: 'OPD Visit' },
      { model: 'admission', id: input.admissionId, label: 'Admission' }
    ]);

    const hospital = await prisma.hospital.findUniqueOrThrow({ where: { id: hospitalId } });
    const prefix = String(((hospital.settings as Record<string, unknown>) || {}).uhidPrefix || 'HP');
    const year = new Date().getUTCFullYear();

    const itemsComputed = input.items.map((it) => {
      const unitPrice = decimal(it.unitPrice.toFixed(2));
      const lineTotal = unitPrice.mul(it.quantity).toDecimalPlaces(2);
      return {
        hospitalId,
        category: it.category as ChargeCategory,
        description: it.description,
        quantity: it.quantity,
        unitPrice,
        taxPercent: decimal(it.taxPercent.toFixed(2)),
        lineTotal
      };
    });

    const subtotal = itemsComputed.reduce((sum, it) => sum.add(it.lineTotal), decimal('0.00'));
    const discountAmount = decimal(input.discountAmount.toFixed(2));
    if (discountAmount.gt(subtotal)) {
      throw new BadRequestError('Discount cannot exceed subtotal');
    }

    const taxPercent = decimal(input.taxPercent.toFixed(2));
    const taxable = subtotal.sub(discountAmount);
    const taxAmount = taxable.mul(taxPercent).div(100).toDecimalPlaces(2);
    const totalAmount = taxable.add(taxAmount);

    const created = await db.$transaction(async (tx) => {
      const count = await tx.invoice.count();
      const invoiceNumber = `INV-${prefix}-${year}-${String(count + 1).padStart(4, '0')}`;

      return tx.invoice.create({
        data: {
          hospitalId,
          invoiceNumber,
          patientId: input.patientId,
          opdVisitId: input.opdVisitId || null,
          admissionId: input.admissionId || null,
          status: InvoiceStatus.ISSUED,
          subtotal,
          discountAmount,
          taxPercent,
          taxAmount,
          totalAmount,
          paidAmount: decimal('0.00'),
          balanceAmount: totalAmount,
          notes: input.notes || null,
          issuedAt: new Date(),
          createdById: req.auth!.userId,
          items: { create: itemsComputed }
        },
        include: { items: true, patient: { select: { uhid: true, firstName: true, lastName: true } } }
      });
    });

    emitHospitalEvent(hospitalId, 'billing:updated', { invoiceId: created.id });
    emitHospitalEvent(hospitalId, 'dashboard:updated', { source: 'billing' });
    sendSuccess(res, created, 201);
  }
);

router.patch(
  '/invoices/:id',
  requireRoles(Role.HOSPITAL_ADMIN, Role.ACCOUNTANT),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const input = updateInvoiceSchema.parse(req.body);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    const updated = await db.$transaction(async (tx) => {
      const invoice = await tx.invoice.findUnique({ where: { id }, include: { items: true } });
      if (!invoice) throw new NotFoundError('Invoice not found');
      if (invoice.status === InvoiceStatus.PAID || invoice.status === InvoiceStatus.CANCELLED) {
        throw new BadRequestError(`Cannot edit invoice in status ${invoice.status}`);
      }

      if (input.addItems && input.addItems.length > 0) {
        await tx.invoiceItem.createMany({
          data: input.addItems.map((it) => {
            const unitPrice = decimal(it.unitPrice.toFixed(2));
            return {
              hospitalId,
              invoiceId: id,
              category: it.category as ChargeCategory,
              description: it.description,
              quantity: it.quantity,
              unitPrice,
              taxPercent: decimal(it.taxPercent.toFixed(2)),
              lineTotal: unitPrice.mul(it.quantity).toDecimalPlaces(2)
            };
          })
        });
      }

      const items = await tx.invoiceItem.findMany({ where: { invoiceId: id } });
      const subtotal = items.reduce((sum, it) => sum.add(it.lineTotal), decimal('0.00'));
      const discountAmount =
        input.discountAmount !== undefined ? decimal(input.discountAmount.toFixed(2)) : invoice.discountAmount;
      if (discountAmount.gt(subtotal)) {
        throw new BadRequestError('Discount cannot exceed subtotal');
      }

      const taxPercent =
        input.taxPercent !== undefined ? decimal(input.taxPercent.toFixed(2)) : invoice.taxPercent;
      const taxable = subtotal.sub(discountAmount);
      const taxAmount = taxable.mul(taxPercent).div(100).toDecimalPlaces(2);
      const totalAmount = taxable.add(taxAmount);
      if (totalAmount.lt(invoice.paidAmount)) {
        throw new BadRequestError('Total amount cannot be less than amount already paid');
      }

      const balanceAmount = totalAmount.sub(invoice.paidAmount);
      const nextStatus = balanceAmount.eq(0)
        ? InvoiceStatus.PAID
        : invoice.paidAmount.gt(0)
          ? InvoiceStatus.PARTIALLY_PAID
          : InvoiceStatus.ISSUED;

      return tx.invoice.update({
        where: { id },
        data: {
          subtotal,
          discountAmount,
          taxPercent,
          taxAmount,
          totalAmount,
          balanceAmount,
          status: nextStatus,
          ...(input.notes !== undefined ? { notes: input.notes } : {})
        },
        include: {
          patient: { select: { id: true, uhid: true, firstName: true, lastName: true, phone: true } },
          items: true,
          payments: true
        }
      });
    });

    emitHospitalEvent(hospitalId, 'billing:updated', { invoiceId: id });
    sendSuccess(res, updated);
  }
);

router.post(
  '/invoices/:id/payments',
  requireRoles(Role.HOSPITAL_ADMIN, Role.ACCOUNTANT, Role.RECEPTIONIST),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const input = recordPaymentSchema.parse(req.body);
    const hospitalId = req.auth!.hospitalId!;
    const db = req.tenantDb!;

    const hospital = await prisma.hospital.findUniqueOrThrow({ where: { id: hospitalId } });
    const prefix = String(((hospital.settings as Record<string, unknown>) || {}).uhidPrefix || 'HP');
    const year = new Date().getUTCFullYear();
    const payAmount = decimal(input.amount.toFixed(2));

    const result = await db.$transaction(async (tx) => {
      const invoice = await tx.invoice.findUnique({ where: { id } });
      if (!invoice) throw new NotFoundError('Invoice not found');
      if (invoice.status === InvoiceStatus.CANCELLED || invoice.status === InvoiceStatus.PAID) {
        throw new BadRequestError(`Cannot record payment for invoice in status ${invoice.status}`);
      }
      if (payAmount.gt(invoice.balanceAmount)) {
        throw new BadRequestError(
          `Payment amount (₹${payAmount.toFixed(2)}) exceeds balance due (₹${invoice.balanceAmount.toFixed(2)})`
        );
      }

      const payCount = await tx.payment.count();
      const receiptNumber = `RCPT-${prefix}-${year}-${String(payCount + 1).padStart(4, '0')}`;

      const payment = await tx.payment.create({
        data: {
          hospitalId,
          invoiceId: invoice.id,
          receiptNumber,
          amount: payAmount,
          method: input.method as PaymentMethod,
          referenceNumber: input.referenceNumber || (input.method === 'CASH' ? null : `DEMO-${Date.now().toString().slice(-6)}`),
          notes: input.notes || (input.method === 'CASH' ? 'Cash payment' : 'Simulated Demo payment'),
          receivedById: req.auth!.userId
        }
      });

      const nextPaid = invoice.paidAmount.add(payAmount);
      const nextBalance = invoice.totalAmount.sub(nextPaid);
      const nextStatus = nextBalance.eq(0) ? InvoiceStatus.PAID : InvoiceStatus.PARTIALLY_PAID;

      const updatedInvoice = await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          paidAmount: nextPaid,
          balanceAmount: nextBalance,
          status: nextStatus
        },
        include: {
          patient: { select: { id: true, uhid: true, firstName: true, lastName: true, phone: true } },
          items: true,
          payments: true
        }
      });

      return { payment, invoice: updatedInvoice };
    });

    await recordAuditLog({
      hospitalId,
      userId: req.auth!.userId,
      userEmail: req.auth!.email,
      role: req.auth!.role,
      action: 'PAYMENT_RECORDED',
      entityType: 'Payment',
      entityId: result.payment.id,
      details: { receiptNumber: result.payment.receiptNumber, amount: payAmount.toString(), method: input.method },
      ipAddress: req.ip
    });

    emitHospitalEvent(hospitalId, 'billing:updated', { invoiceId: id });
    emitHospitalEvent(hospitalId, 'dashboard:updated', { source: 'billing' });
    sendSuccess(res, result, 201);
  }
);

router.patch(
  '/invoices/:id/cancel',
  requireRoles(Role.HOSPITAL_ADMIN, Role.ACCOUNTANT),
  async (req: Request, res: Response) => {
    const id = String(req.params.id);
    const db = req.tenantDb!;
    const invoice = await db.invoice.findUnique({ where: { id } });
    if (!invoice) throw new NotFoundError('Invoice not found');
    if (invoice.paidAmount.gt(0)) {
      throw new BadRequestError('Cannot cancel an invoice that already has payments recorded');
    }
    const updated = await db.invoice.update({
      where: { id },
      data: { status: InvoiceStatus.CANCELLED, balanceAmount: decimal('0.00') }
    });
    emitHospitalEvent(req.auth!.hospitalId!, 'billing:updated', { invoiceId: id });
    sendSuccess(res, updated);
  }
);

router.get('/invoices/:id/pdf', async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const hospitalId = req.auth!.hospitalId!;
  const db = req.tenantDb!;

  const invoice = await db.invoice.findUnique({
    where: { id },
    include: {
      patient: true,
      items: true,
      payments: { orderBy: { paidAt: 'asc' } }
    }
  });
  if (!invoice) throw new NotFoundError('Invoice not found');
  if (req.auth!.role === Role.PATIENT && invoice.patientId !== req.auth!.patientId) {
    throw new ForbiddenError('Cannot download another patient invoice');
  }

  const hospital = await prisma.hospital.findUniqueOrThrow({ where: { id: hospitalId } });
  await recordAuditLog({
    hospitalId,
    userId: req.auth!.userId,
    userEmail: req.auth!.email,
    role: req.auth!.role,
    action: 'INVOICE_PDF_DOWNLOADED',
    entityType: 'Invoice',
    entityId: id,
    ipAddress: req.ip
  });

  const doc = createPdfResponse(res, `invoice-${invoice.invoiceNumber}.pdf`);
  drawHospitalHeader(doc, hospital, 'TAX INVOICE & PAYMENT RECEIPT (INR)');

  doc
    .fontSize(10)
    .fillColor('#0f172a')
    .text(`Invoice No: ${invoice.invoiceNumber}   |   Status: ${invoice.status}`)
    .text(`Patient: ${invoice.patient.firstName} ${invoice.patient.lastName}   |   UHID: ${invoice.patient.uhid}`)
    .text(`Phone: ${invoice.patient.phone}   |   Date: ${(invoice.issuedAt || invoice.createdAt).toISOString().slice(0, 10)}`);

  doc.moveDown(0.7).fontSize(11).text('Itemized Charges', { underline: true });
  doc.moveDown(0.3);

  invoice.items.forEach((it, idx) => {
    doc
      .fontSize(10)
      .fillColor('#0f172a')
      .text(
        `${idx + 1}. [${it.category}] ${it.description}  —  ${it.quantity} x INR ${it.unitPrice.toFixed(2)}  =  INR ${it.lineTotal.toFixed(2)}`
      );
  });

  doc.moveDown(0.6);
  doc.moveTo(42, doc.y).lineTo(553, doc.y).strokeColor('#cbd5e1').stroke();
  doc.moveDown(0.4);

  doc
    .fontSize(10)
    .text(`Subtotal: INR ${invoice.subtotal.toFixed(2)}`, { align: 'right' })
    .text(`Discount: - INR ${invoice.discountAmount.toFixed(2)}`, { align: 'right' })
    .text(`Tax (${invoice.taxPercent.toFixed(2)}%): INR ${invoice.taxAmount.toFixed(2)}`, { align: 'right' })
    .fontSize(11)
    .text(`Total Amount: INR ${invoice.totalAmount.toFixed(2)}`, { align: 'right' })
    .fillColor('#15803d')
    .text(`Paid Amount: INR ${invoice.paidAmount.toFixed(2)}`, { align: 'right' })
    .fillColor(invoice.balanceAmount.gt(0) ? '#b91c1c' : '#0f172a')
    .text(`Balance Due: INR ${invoice.balanceAmount.toFixed(2)}`, { align: 'right' });

  if (invoice.payments.length > 0) {
    doc.moveDown(0.8).fillColor('#0f172a').fontSize(11).text('Payment Receipts', { underline: true });
    invoice.payments.forEach((p) => {
      const label = p.method === 'CASH' ? 'Cash' : p.method === 'UPI_DEMO' ? 'UPI (Demo)' : 'Card (Demo)';
      doc
        .fontSize(9.5)
        .text(
          `${p.receiptNumber}  |  ${p.paidAt.toISOString().slice(0, 10)}  |  ${label}  |  INR ${p.amount.toFixed(2)}${p.referenceNumber ? `  |  Ref: ${p.referenceNumber}` : ''}`
        );
    });
  }

  doc.moveDown(1.2).fontSize(8.5).fillColor('#64748b').text('Demo application - simulated billing & receipt document.');
  doc.end();
});

export default router;
