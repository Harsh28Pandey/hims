import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { prisma } from '../lib/prisma';

const app = createApp();

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Phase 8: Security Controls, PDF AuthZ & Production Safety', () => {
  it('blocks unauthenticated access to all sensitive report and PDF endpoints', async () => {
    const visit = await prisma.opdVisit.findFirstOrThrow();
    const admission = await prisma.admission.findFirstOrThrow();
    const labOrder = await prisma.labOrder.findFirstOrThrow();
    const invoice = await prisma.invoice.findFirstOrThrow();

    const endpoints = [
      `/api/v1/opd/${visit.id}/prescription-pdf`,
      `/api/v1/ipd/admissions/${admission.id}/discharge-pdf`,
      `/api/v1/lab/orders/${labOrder.id}/report-pdf`,
      `/api/v1/billing/invoices/${invoice.id}/pdf`,
      '/api/v1/reports/analytics',
      '/api/v1/reports/export/csv',
      '/api/v1/reports/export/pdf'
    ];

    for (const url of endpoints) {
      const res = await request(app).get(url);
      expect(res.status).toBe(401);
    }
  });

  it('sets Helmet security headers and rejects disallowed CORS origins', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');

    const badOrigin = await request(app).get('/api/v1/meta').set('Origin', 'https://evil.example.net');
    expect(badOrigin.status).toBe(403);
  });

  it('prevents cross-patient access on patient portal and PDF endpoints', async () => {
    const demoPassword = process.env.DEMO_USER_PASSWORD || 'DemoPass@2026!';
    const patLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'patient@apollocare.demo', password: demoPassword });
    expect(patLogin.status).toBe(200);
    const patToken = patLogin.body.data.accessToken as string;
    const myPatientId = patLogin.body.data.user.patientId as string;

    const hospA = await prisma.hospital.findUniqueOrThrow({ where: { code: 'HOSP-A' } });
    const otherPatient = await prisma.patient.findFirstOrThrow({
      where: { hospitalId: hospA.id, id: { not: myPatientId } }
    });

    const crossPat = await request(app)
      .get(`/api/v1/patients/${otherPatient.id}`)
      .set('Authorization', `Bearer ${patToken}`);
    expect(crossPat.status).toBe(403);

    const otherInvoice = await prisma.invoice.findFirst({
      where: { hospitalId: hospA.id, patientId: { not: myPatientId } }
    });
    if (otherInvoice) {
      const crossInvPdf = await request(app)
        .get(`/api/v1/billing/invoices/${otherInvoice.id}/pdf`)
        .set('Authorization', `Bearer ${patToken}`);
      expect(crossInvPdf.status).toBe(403);
    }
  });
});
