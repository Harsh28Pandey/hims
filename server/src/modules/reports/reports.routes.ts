import { Request, Response, Router } from 'express';
import { Role } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { sendSuccess } from '../../lib/errors';
import { authenticate, requireRoles, requireTenant } from '../../middleware/auth';
import { createPdfResponse, drawHospitalHeader, finalizePdfResponse } from '../../lib/pdf';
import { recordAuditLog } from '../../lib/audit';

const router = Router();

const REPORT_ROLES: Role[] = [
  Role.HOSPITAL_ADMIN,
  Role.ACCOUNTANT,
  Role.DOCTOR,
  Role.LAB_TECH,
  Role.PHARMACIST,
  Role.INVENTORY_MANAGER
];

router.use(authenticate, requireTenant, requireRoles(...REPORT_ROLES));

function parseRange(fromStr: string, toStr: string) {
  const now = new Date();
  const defaultTo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999));
  const defaultFrom = new Date(defaultTo.getTime() - 29 * 86400000);
  defaultFrom.setUTCHours(0, 0, 0, 0);

  const from = /^\d{4}-\d{2}-\d{2}$/.test(fromStr) ? new Date(`${fromStr}T00:00:00.000Z`) : defaultFrom;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(toStr) ? new Date(`${toStr}T23:59:59.999Z`) : defaultTo;
  return { from, to };
}

async function buildReportData(req: Request, from: Date, to: Date) {
  const db = req.tenantDb!;

  const [
    payments,
    invoices,
    newPatients,
    appointments,
    admissions,
    totalBeds,
    occupiedBeds,
    labOrders,
    dispenses,
    medicines,
    invTransactions,
    invItems
  ] = await Promise.all([
    db.payment.findMany({
      where: { paidAt: { gte: from, lte: to } },
      orderBy: { paidAt: 'asc' },
      include: { invoice: { select: { invoiceNumber: true, patient: { select: { uhid: true, firstName: true, lastName: true } } } } }
    }),
    db.invoice.findMany({
      where: { createdAt: { gte: from, lte: to }, status: { not: 'CANCELLED' } },
      select: { totalAmount: true, paidAmount: true, balanceAmount: true, status: true }
    }),
    db.patient.count({ where: { createdAt: { gte: from, lte: to } } }),
    db.appointment.findMany({
      where: { appointmentDate: { gte: from, lte: to } },
      select: { status: true, appointmentDate: true }
    }),
    db.admission.findMany({
      where: { admittedAt: { gte: from, lte: to } },
      select: { status: true, bedDaysBilled: true }
    }),
    db.bed.count({ where: { isActive: true } }),
    db.bed.count({ where: { isActive: true, status: 'OCCUPIED' } }),
    db.labOrder.findMany({
      where: { orderedAt: { gte: from, lte: to } },
      include: { items: { select: { isAbnormal: true } } }
    }),
    db.pharmacyDispense.findMany({
      where: { dispensedAt: { gte: from, lte: to } },
      select: { totalAmount: true, dispensedAt: true }
    }),
    db.medicine.findMany({
      include: { batches: { where: { quantityAvailable: { gt: 0 }, expiryDate: { gt: new Date() } } } }
    }),
    db.inventoryTransaction.findMany({
      where: { createdAt: { gte: from, lte: to } },
      select: { type: true, totalCost: true, quantity: true }
    }),
    db.inventoryItem.findMany()
  ]);

  const totalCollected = payments.reduce((sum, p) => sum + Number(p.amount), 0);
  const totalBilled = invoices.reduce((sum, i) => sum + Number(i.totalAmount), 0);
  const totalOutstanding = invoices.reduce((sum, i) => sum + Number(i.balanceAmount), 0);

  const dailyRevenueMap = new Map<string, number>();
  for (const p of payments) {
    const d = p.paidAt.toISOString().slice(0, 10);
    dailyRevenueMap.set(d, (dailyRevenueMap.get(d) || 0) + Number(p.amount));
  }

  const apptByStatus = appointments.reduce<Record<string, number>>((acc, a) => {
    acc[a.status] = (acc[a.status] || 0) + 1;
    return acc;
  }, {});

  const abnormalLabItems = labOrders.flatMap((o) => o.items).filter((i) => i.isAbnormal).length;
  const pharmacyRevenue = dispenses.reduce((s, d) => s + Number(d.totalAmount), 0);
  const lowStockMedicinesCount = medicines.filter(
    (m) => m.batches.reduce((s, b) => s + b.quantityAvailable, 0) <= m.reorderLevel
  ).length;
  const lowStockInventoryCount = invItems.filter((i) => i.currentStock <= i.reorderLevel).length;
  const purchaseSpend = invTransactions
    .filter((t) => t.type === 'PURCHASE')
    .reduce((s, t) => s + Number(t.totalCost), 0);

  return {
    range: { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) },
    revenue: {
      totalBilled,
      totalCollected,
      totalOutstanding,
      paymentsCount: payments.length,
      dailySeries: Array.from(dailyRevenueMap.entries()).map(([date, amount]) => ({ date, amount })),
      recentPayments: payments.slice(-50).map((p) => ({
        receiptNumber: p.receiptNumber,
        date: p.paidAt.toISOString().slice(0, 10),
        method: p.method,
        amount: Number(p.amount),
        invoiceNumber: p.invoice.invoiceNumber,
        patient: `${p.invoice.patient.firstName} ${p.invoice.patient.lastName} (${p.invoice.patient.uhid})`
      }))
    },
    patients: {
      newRegistrations: newPatients,
      totalActive: await db.patient.count({ where: { isActive: true } })
    },
    appointments: {
      total: appointments.length,
      byStatus: Object.entries(apptByStatus).map(([status, count]) => ({ status, count }))
    },
    occupancy: {
      totalBeds,
      occupiedBeds,
      occupancyRatePercent: totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 100) : 0,
      admissionsInRange: admissions.length
    },
    lab: {
      totalOrders: labOrders.length,
      completedOrders: labOrders.filter((l) => l.status === 'COMPLETED').length,
      abnormalFindings: abnormalLabItems
    },
    pharmacy: {
      dispensesCount: dispenses.length,
      pharmacyRevenue,
      lowStockMedicinesCount
    },
    inventory: {
      transactionsCount: invTransactions.length,
      purchaseSpend,
      lowStockInventoryCount
    }
  };
}

router.get('/analytics', async (req: Request, res: Response) => {
  const { from, to } = parseRange(String(req.query.from || ''), String(req.query.to || ''));
  const report = await buildReportData(req, from, to);
  sendSuccess(res, report);
});

router.get('/export/csv', async (req: Request, res: Response) => {
  const { from, to } = parseRange(String(req.query.from || ''), String(req.query.to || ''));
  const report = await buildReportData(req, from, to);

  await recordAuditLog({
    hospitalId: req.auth!.hospitalId,
    userId: req.auth!.userId,
    userEmail: req.auth!.email,
    role: req.auth!.role,
    action: 'REPORT_CSV_EXPORTED',
    entityType: 'Report',
    details: report.range,
    ipAddress: req.ip
  });

  const rows: string[][] = [
    ['Section', 'Metric', 'Value'],
    ['Range', 'From', report.range.from],
    ['Range', 'To', report.range.to],
    ['Revenue', 'Total Billed (INR)', report.revenue.totalBilled.toFixed(2)],
    ['Revenue', 'Total Collected (INR)', report.revenue.totalCollected.toFixed(2)],
    ['Revenue', 'Outstanding Balance (INR)', report.revenue.totalOutstanding.toFixed(2)],
    ['Patients', 'New Registrations', String(report.patients.newRegistrations)],
    ['Patients', 'Total Active', String(report.patients.totalActive)],
    ['Appointments', 'Total Appointments', String(report.appointments.total)],
    ['Occupancy', 'Occupied / Total Beds', `${report.occupancy.occupiedBeds}/${report.occupancy.totalBeds}`],
    ['Occupancy', 'Occupancy Rate (%)', String(report.occupancy.occupancyRatePercent)],
    ['Laboratory', 'Orders / Completed / Abnormal', `${report.lab.totalOrders}/${report.lab.completedOrders}/${report.lab.abnormalFindings}`],
    ['Pharmacy', 'Dispenses / Revenue (INR)', `${report.pharmacy.dispensesCount}/${report.pharmacy.pharmacyRevenue.toFixed(2)}`],
    ['Inventory', 'Purchase Spend (INR) / Low Stock', `${report.inventory.purchaseSpend.toFixed(2)}/${report.inventory.lowStockInventoryCount}`],
    [],
    ['Receipt #', 'Date', 'Method', 'Amount (INR)', 'Invoice #', 'Patient']
  ];

  for (const p of report.revenue.recentPayments) {
    rows.push([p.receiptNumber, p.date, p.method, p.amount.toFixed(2), p.invoiceNumber, p.patient]);
  }

  const csv = rows
    .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\r\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="hims-report-${report.range.from}-to-${report.range.to}.csv"`
  );
  res.status(200).send(csv);
});

router.get('/export/pdf', async (req: Request, res: Response) => {
  const { from, to } = parseRange(String(req.query.from || ''), String(req.query.to || ''));
  const report = await buildReportData(req, from, to);
  const hospital = await prisma.hospital.findUniqueOrThrow({ where: { id: req.auth!.hospitalId! } });

  await recordAuditLog({
    hospitalId: req.auth!.hospitalId,
    userId: req.auth!.userId,
    userEmail: req.auth!.email,
    role: req.auth!.role,
    action: 'REPORT_PDF_EXPORTED',
    entityType: 'Report',
    details: report.range,
    ipAddress: req.ip
  });

  const doc = createPdfResponse(res, `hims-analytics-${report.range.from}-to-${report.range.to}.pdf`);
  drawHospitalHeader(doc, hospital, `HOSPITAL ANALYTICS REPORT (${report.range.from} to ${report.range.to})`);

  doc
    .fontSize(11)
    .fillColor('#0f172a')
    .text('Financial Summary', { underline: true })
    .fontSize(10)
    .text(`Total Billed: INR ${report.revenue.totalBilled.toFixed(2)}`)
    .text(`Total Collected: INR ${report.revenue.totalCollected.toFixed(2)}`)
    .text(`Outstanding Balance: INR ${report.revenue.totalOutstanding.toFixed(2)}`)
    .text(`Payments Recorded: ${report.revenue.paymentsCount}`);

  doc.moveDown(0.7).fontSize(11).text('Clinical & Operations Summary', { underline: true }).fontSize(10);
  doc
    .text(`Patients Registered in Period: ${report.patients.newRegistrations} (Active Total: ${report.patients.totalActive})`)
    .text(`Appointments in Period: ${report.appointments.total}`)
    .text(`Bed Occupancy: ${report.occupancy.occupiedBeds} / ${report.occupancy.totalBeds} (${report.occupancy.occupancyRatePercent}%)`)
    .text(`Laboratory: ${report.lab.totalOrders} orders, ${report.lab.completedOrders} completed, ${report.lab.abnormalFindings} abnormal findings`)
    .text(`Pharmacy: ${report.pharmacy.dispensesCount} dispenses, INR ${report.pharmacy.pharmacyRevenue.toFixed(2)} total, ${report.pharmacy.lowStockMedicinesCount} low stock`)
    .text(`Inventory: ${report.inventory.transactionsCount} movements, INR ${report.inventory.purchaseSpend.toFixed(2)} purchases, ${report.inventory.lowStockInventoryCount} low stock`);

  if (report.revenue.recentPayments.length > 0) {
    doc.moveDown(0.8).fontSize(11).text('Recent Payment Receipts', { underline: true });
    report.revenue.recentPayments.slice(0, 25).forEach((p) => {
      doc
        .fontSize(9)
        .text(`${p.receiptNumber} | ${p.date} | ${p.method} | INR ${p.amount.toFixed(2)} | ${p.patient}`);
    });
  }

  await finalizePdfResponse(doc, res);
});

export default router;
