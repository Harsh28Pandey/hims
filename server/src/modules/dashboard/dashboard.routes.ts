import { Request, Response, Router } from 'express';
import { Role } from '@prisma/client';
import { sendSuccess } from '../../lib/errors';
import { authenticate, requireTenant } from '../../middleware/auth';

const router = Router();

router.use(authenticate, requireTenant);

router.get('/metrics', async (req: Request, res: Response) => {
  const db = req.tenantDb!;
  const now = new Date();
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const tomorrowStart = new Date(todayStart.getTime() + 86400000);
  const thirtyDaysAgo = new Date(todayStart.getTime() - 29 * 86400000);
  const fourteenDaysAgo = new Date(todayStart.getTime() - 13 * 86400000);
  const nearExpiryEnd = new Date(todayStart.getTime() + 30 * 86400000);

  if (req.auth!.role === Role.PATIENT && req.auth!.patientId) {
    const patientId = req.auth!.patientId;
    const [appointmentsCount, upcoming, labCount, invoices] = await Promise.all([
      db.appointment.count({ where: { patientId } }),
      db.appointment.findFirst({
        where: { patientId, status: 'SCHEDULED', appointmentDate: { gte: todayStart } },
        orderBy: { slotStartAt: 'asc' },
        include: { doctor: { include: { user: { select: { fullName: true } } } }, department: { select: { name: true } } }
      }),
      db.labOrder.count({ where: { patientId } }),
      db.invoice.findMany({ where: { patientId, status: { not: 'CANCELLED' } } })
    ]);
    const outstandingBalance = invoices.reduce((sum, inv) => sum + Number(inv.balanceAmount), 0);
    const totalPaid = invoices.reduce((sum, inv) => sum + Number(inv.paidAmount), 0);

    sendSuccess(res, {
      role: req.auth!.role,
      patientSummary: {
        appointmentsCount,
        upcomingAppointment: upcoming,
        labOrdersCount: labCount,
        outstandingBalance,
        totalPaid
      }
    });
    return;
  }

  const [
    totalPatients,
    todaysAppointments,
    todaysOpdVisits,
    opdWaitingCount,
    totalBeds,
    occupiedBeds,
    pendingLabOrders,
    revenueTodayAgg,
    revenue30Agg,
    unpaidAgg,
    medicines,
    inventoryItems,
    recentAppointments,
    recentPayments,
    departments,
    deptApptCounts,
    paymentMix
  ] = await Promise.all([
    db.patient.count({ where: { isActive: true } }),
    db.appointment.count({ where: { appointmentDate: todayStart, status: { not: 'CANCELLED' } } }),
    db.opdVisit.count({ where: { visitDate: todayStart, status: { not: 'CANCELLED' } } }),
    db.opdVisit.count({ where: { visitDate: todayStart, status: 'WAITING' } }),
    db.bed.count({ where: { isActive: true } }),
    db.bed.count({ where: { isActive: true, status: 'OCCUPIED' } }),
    db.labOrder.count({ where: { status: { in: ['ORDERED', 'SAMPLE_COLLECTED', 'PROCESSING'] } } }),
    db.payment.aggregate({ where: { paidAt: { gte: todayStart, lt: tomorrowStart } }, _sum: { amount: true } }),
    db.payment.aggregate({ where: { paidAt: { gte: thirtyDaysAgo } }, _sum: { amount: true } }),
    db.invoice.aggregate({
      where: { status: { in: ['ISSUED', 'PARTIALLY_PAID'] } },
      _sum: { balanceAmount: true },
      _count: true
    }),
    db.medicine.findMany({
      where: { isActive: true },
      include: { batches: { where: { expiryDate: { gt: todayStart }, quantityAvailable: { gt: 0 } } } }
    }),
    db.inventoryItem.findMany({ where: { isActive: true } }),
    db.appointment.findMany({
      where: { appointmentDate: { gte: fourteenDaysAgo, lte: todayStart }, status: { not: 'CANCELLED' } },
      select: { appointmentDate: true }
    }),
    db.payment.findMany({
      where: { paidAt: { gte: fourteenDaysAgo } },
      select: { paidAt: true, amount: true }
    }),
    db.department.findMany({ select: { id: true, name: true } }),
    db.appointment.groupBy({
      by: ['departmentId'],
      where: { status: { not: 'CANCELLED' } },
      _count: true
    }),
    db.payment.groupBy({
      by: ['method'],
      _sum: { amount: true }
    })
  ]);

  const lowStockMedicines = medicines.filter((m) => {
    const validStock = m.batches.reduce((s, b) => s + b.quantityAvailable, 0);
    return validStock <= m.reorderLevel;
  }).length;

  const nearExpiryMedicines = medicines.filter((m) =>
    m.batches.some((b) => b.expiryDate <= nearExpiryEnd)
  ).length;

  const lowStockInventory = inventoryItems.filter((i) => i.currentStock <= i.reorderLevel).length;

  const dayMap = new Map<string, { date: string; appointments: number; revenue: number }>();
  for (let i = 0; i < 14; i++) {
    const d = new Date(fourteenDaysAgo.getTime() + i * 86400000);
    const key = d.toISOString().slice(0, 10);
    dayMap.set(key, { date: key.slice(5), appointments: 0, revenue: 0 });
  }
  for (const a of recentAppointments) {
    const key = a.appointmentDate.toISOString().slice(0, 10);
    const entry = dayMap.get(key);
    if (entry) entry.appointments += 1;
  }
  for (const p of recentPayments) {
    const key = p.paidAt.toISOString().slice(0, 10);
    const entry = dayMap.get(key);
    if (entry) entry.revenue += Number(p.amount);
  }

  const deptNameMap = new Map(departments.map((d) => [d.id, d.name]));
  const departmentDistribution = deptApptCounts.map((row) => ({
    department: deptNameMap.get(row.departmentId) || 'Other',
    appointments: row._count
  }));

  const occupancyRatePercent = totalBeds > 0 ? Math.round((occupiedBeds / totalBeds) * 100) : 0;

  let doctorMetrics = null;
  if (req.auth!.role === Role.DOCTOR && req.auth!.doctorId) {
    const [myTodayAppts, myWaitingOpd, myAdmitted] = await Promise.all([
      db.appointment.count({
        where: { doctorId: req.auth!.doctorId, appointmentDate: todayStart, status: { not: 'CANCELLED' } }
      }),
      db.opdVisit.count({
        where: { doctorId: req.auth!.doctorId, visitDate: todayStart, status: { in: ['WAITING', 'IN_CONSULTATION'] } }
      }),
      db.admission.count({ where: { doctorId: req.auth!.doctorId, status: 'ADMITTED' } })
    ]);
    doctorMetrics = { myTodayAppts, myWaitingOpd, myAdmitted };
  }

  sendSuccess(res, {
    role: req.auth!.role,
    kpis: {
      totalPatients,
      todaysAppointments,
      todaysOpdVisits,
      opdWaitingCount,
      occupiedBeds,
      totalBeds,
      occupancyRatePercent,
      revenueToday: Number(revenueTodayAgg._sum.amount || 0),
      revenueLast30Days: Number(revenue30Agg._sum.amount || 0),
      outstandingBalance: Number(unpaidAgg._sum.balanceAmount || 0),
      unpaidInvoicesCount: unpaidAgg._count,
      pendingLabOrders,
      lowStockMedicines,
      nearExpiryMedicines,
      lowStockInventory,
      totalInventoryItems: inventoryItems.length
    },
    doctorMetrics,
    dailyActivity: Array.from(dayMap.values()),
    departmentDistribution,
    paymentMix: paymentMix.map((pm) => ({
      method: pm.method === 'CASH' ? 'Cash' : pm.method === 'UPI_DEMO' ? 'UPI (Demo)' : 'Card (Demo)',
      amount: Number(pm._sum.amount || 0)
    }))
  });
});

export default router;
