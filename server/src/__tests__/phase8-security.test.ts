import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';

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

  it('protects cron cleanup with CRON_SECRET and persists login rate limits in PostgreSQL', async () => {
    const unauthorizedCron = await request(app).get('/api/v1/cron/cleanup');
    expect(unauthorizedCron.status).toBe(401);

    const wrongCron = await request(app)
      .get('/api/v1/cron/cleanup')
      .set('Authorization', 'Bearer wrong-secret-value');
    expect(wrongCron.status).toBe(401);

    const authorizedCron = await request(app)
      .get('/api/v1/cron/cleanup')
      .set('Authorization', `Bearer ${env.CRON_SECRET}`);
    expect(authorizedCron.status).toBe(200);
    expect(authorizedCron.body.success).toBe(true);

    const testEmail = `ratelimit-${Date.now()}@apollocare.demo`;
    await prisma.rateLimitBucket.deleteMany({ where: { key: { contains: testEmail } } });

    const firstAttempt = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: testEmail, password: 'WrongPassword123!' });
    expect(firstAttempt.status).toBe(401);

    const bucket = await prisma.rateLimitBucket.findFirst({ where: { key: { contains: testEmail } } });
    expect(bucket).not.toBeNull();
    expect(bucket!.count).toBeGreaterThanOrEqual(1);

    await prisma.rateLimitBucket.deleteMany({ where: { key: { contains: testEmail } } });
  });
});
