import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { prisma } from '../lib/prisma';

const app = createApp();
const demoPassword = process.env.DEMO_USER_PASSWORD || 'DemoPass@2026!';
const createdInvoiceIds: string[] = [];

afterAll(async () => {
  if (createdInvoiceIds.length > 0) {
    await prisma.payment.deleteMany({ where: { invoiceId: { in: createdInvoiceIds } } });
    await prisma.invoice.deleteMany({ where: { id: { in: createdInvoiceIds } } });
  }
  await prisma.$disconnect();
});

async function getToken(email: string) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: demoPassword });
  return res.body.data.accessToken as string;
}

describe('Phase 6: INR Decimal Billing, Partial Payments, Dashboard & Reports', () => {
  it('computes exact Decimal totals, handles partial payments, prevents overpayment, and streams authorized PDFs', async () => {
    const acctToken = await getToken('accountant@apollocare.demo');
    const hospBToken = await getToken('accountant@sunrisemed.demo');
    const hospA = await prisma.hospital.findUniqueOrThrow({ where: { code: 'HOSP-A' } });
    const patientA = await prisma.patient.findFirstOrThrow({ where: { hospitalId: hospA.id } });

    const invRes = await request(app)
      .post('/api/v1/billing/invoices')
      .set('Authorization', `Bearer ${acctToken}`)
      .send({
        patientId: patientA.id,
        discountAmount: 10.25,
        taxPercent: 5,
        items: [
          { category: 'CONSULTATION', description: 'Follow-up fee', quantity: 1, unitPrice: 100.1 },
          { category: 'PHARMACY', description: 'Medication pack', quantity: 3, unitPrice: 33.35 }
        ]
      });
    expect(invRes.status).toBe(201);
    const inv = invRes.body.data;
    createdInvoiceIds.push(inv.id);

    expect(inv.subtotal).toBe('200.15');
    expect(inv.taxAmount).toBe('9.5');
    expect(inv.totalAmount).toBe('199.4');
    expect(inv.balanceAmount).toBe('199.4');

    const part1 = await request(app)
      .post(`/api/v1/billing/invoices/${inv.id}/payments`)
      .set('Authorization', `Bearer ${acctToken}`)
      .send({ amount: 100, method: 'UPI_DEMO', referenceNumber: 'UPI-DEMO-001' });
    expect(part1.status).toBe(201);
    expect(part1.body.data.invoice.status).toBe('PARTIALLY_PAID');
    expect(part1.body.data.invoice.balanceAmount).toBe('99.4');

    const overpay = await request(app)
      .post(`/api/v1/billing/invoices/${inv.id}/payments`)
      .set('Authorization', `Bearer ${acctToken}`)
      .send({ amount: 120, method: 'CASH' });
    expect(overpay.status).toBe(400);

    const part2 = await request(app)
      .post(`/api/v1/billing/invoices/${inv.id}/payments`)
      .set('Authorization', `Bearer ${acctToken}`)
      .send({ amount: 99.4, method: 'CARD_DEMO' });
    expect(part2.status).toBe(201);
    expect(part2.body.data.invoice.status).toBe('PAID');
    expect(part2.body.data.invoice.balanceAmount).toBe('0');

    const unauthPdf = await request(app).get(`/api/v1/billing/invoices/${inv.id}/pdf`);
    expect(unauthPdf.status).toBe(401);

    const crossHospitalPdf = await request(app)
      .get(`/api/v1/billing/invoices/${inv.id}/pdf`)
      .set('Authorization', `Bearer ${hospBToken}`);
    expect(crossHospitalPdf.status).toBe(404);

    const okPdf = await request(app)
      .get(`/api/v1/billing/invoices/${inv.id}/pdf`)
      .set('Authorization', `Bearer ${acctToken}`);
    expect(okPdf.status).toBe(200);
    expect(okPdf.headers['content-type']).toContain('application/pdf');
  });

  it('serves live dashboard metrics and date-range CSV/PDF reports with strict RBAC', async () => {
    const adminToken = await getToken('admin@apollocare.demo');
    const patientToken = await getToken('patient@apollocare.demo');

    const dashRes = await request(app)
      .get('/api/v1/dashboard/metrics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.kpis.totalPatients).toBeGreaterThanOrEqual(25);
    expect(dashRes.body.data.dailyActivity).toHaveLength(14);

    const blockedReport = await request(app)
      .get('/api/v1/reports/analytics')
      .set('Authorization', `Bearer ${patientToken}`);
    expect(blockedReport.status).toBe(403);

    const reportRes = await request(app)
      .get('/api/v1/reports/analytics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reportRes.status).toBe(200);
    expect(reportRes.body.data.revenue.totalCollected).toBeGreaterThan(0);

    const csvRes = await request(app)
      .get('/api/v1/reports/export/csv')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Total Collected (INR)');

    const pdfRes = await request(app)
      .get('/api/v1/reports/export/pdf')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
  });
});
