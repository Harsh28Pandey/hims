import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { prisma } from '../lib/prisma';
import { assertSameHospitalRecord, getTenantDb } from '../lib/tenantDb';

const app = createApp();
const demoPassword = process.env.DEMO_USER_PASSWORD || 'DemoPass@2026!';

afterAll(async () => {
  await prisma.hospital.updateMany({
    where: { code: 'HOSP-B' },
    data: { status: 'ACTIVE' }
  });
  await prisma.$disconnect();
});

async function loginAgent(email: string, password = demoPassword) {
  const agent = request.agent(app);
  const res = await agent.post('/api/v1/auth/login').send({ email, password });
  return { agent, res };
}

describe('Phase 2: Auth, CSRF, Rotation, RBAC, Suspension & Multi-Tenant Isolation', () => {
  it('logs in, enforces CSRF on refresh, rotates refresh tokens, and detects token reuse', async () => {
    const { agent, res } = await loginAgent('admin@apollocare.demo');
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.csrfToken).toBeTruthy();

    const rawCookies = res.headers['set-cookie'];
    const setCookieHeader = Array.isArray(rawCookies) ? rawCookies : rawCookies ? [rawCookies] : [];
    expect(setCookieHeader.some((c) => c.includes('hims_refresh=') && c.includes('HttpOnly'))).toBe(true);

    const noCsrf = await agent.post('/api/v1/auth/refresh').send();
    expect(noCsrf.status).toBe(403);

    const csrf1 = res.body.data.csrfToken;
    const oldRefreshCookie = setCookieHeader.find((c) => c.startsWith('hims_refresh='))!.split(';')[0];

    const rotated = await agent.post('/api/v1/auth/refresh').set('X-CSRF-Token', csrf1).send();
    expect(rotated.status).toBe(200);
    expect(rotated.body.data.accessToken).toBeTruthy();
    const csrf2 = rotated.body.data.csrfToken;

    const reuseAttempt = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [oldRefreshCookie, `hims_csrf=${csrf1}`])
      .set('X-CSRF-Token', csrf1)
      .send();
    expect(reuseAttempt.status).toBe(401);

    const afterReuse = await agent.post('/api/v1/auth/refresh').set('X-CSRF-Token', csrf2).send();
    expect(afterReuse.status).toBe(401);
  });

  it('enforces RBAC: Super Admin manages hospitals but cannot access hospital clinical/tenant endpoints', async () => {
    const { res: saLogin } = await loginAgent('superadmin@hims.demo');
    expect(saLogin.status).toBe(200);
    const saToken = saLogin.body.data.accessToken;

    const statsRes = await request(app)
      .get('/api/v1/super-admin/stats')
      .set('Authorization', `Bearer ${saToken}`);
    expect(statsRes.status).toBe(200);
    expect(statsRes.body.data.totalHospitals).toBeGreaterThanOrEqual(2);

    const blockedTenantRes = await request(app)
      .get('/api/v1/hospital/profile')
      .set('Authorization', `Bearer ${saToken}`);
    expect(blockedTenantRes.status).toBe(403);

    const { res: docLogin } = await loginAgent('doctor@apollocare.demo');
    const docToken = docLogin.body.data.accessToken;
    const blockedSaRes = await request(app)
      .get('/api/v1/super-admin/hospitals')
      .set('Authorization', `Bearer ${docToken}`);
    expect(blockedSaRes.status).toBe(403);
  });

  it('blocks suspended hospital users from logging in, refreshing, and using existing tokens', async () => {
    const { res: saLogin } = await loginAgent('superadmin@hims.demo');
    const saToken = saLogin.body.data.accessToken;

    const hospB = await prisma.hospital.findUniqueOrThrow({ where: { code: 'HOSP-B' } });
    const { agent: hospBAgent, res: hospBLogin } = await loginAgent('admin@sunrisemed.demo');
    expect(hospBLogin.status).toBe(200);
    const hospBToken = hospBLogin.body.data.accessToken;
    const hospBCsrf = hospBLogin.body.data.csrfToken;

    const okBefore = await request(app)
      .get('/api/v1/hospital/profile')
      .set('Authorization', `Bearer ${hospBToken}`);
    expect(okBefore.status).toBe(200);

    const suspendRes = await request(app)
      .patch(`/api/v1/super-admin/hospitals/${hospB.id}/status`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ status: 'SUSPENDED' });
    expect(suspendRes.status).toBe(200);

    const blockedTokenRes = await request(app)
      .get('/api/v1/hospital/profile')
      .set('Authorization', `Bearer ${hospBToken}`);
    expect(blockedTokenRes.status).toBe(403);

    const blockedRefreshRes = await hospBAgent
      .post('/api/v1/auth/refresh')
      .set('X-CSRF-Token', hospBCsrf)
      .send();
    expect([401, 403]).toContain(blockedRefreshRes.status);

    const blockedLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'admin@sunrisemed.demo', password: demoPassword });
    expect(blockedLoginRes.status).toBe(403);

    const reactivateRes = await request(app)
      .patch(`/api/v1/super-admin/hospitals/${hospB.id}/status`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ status: 'ACTIVE' });
    expect(reactivateRes.status).toBe(200);
  });

  it('enforces strict tenant isolation in central tenantDb layer between Hospital A and Hospital B', async () => {
    const [hospA, hospB] = await Promise.all([
      prisma.hospital.findUniqueOrThrow({ where: { code: 'HOSP-A' } }),
      prisma.hospital.findUniqueOrThrow({ where: { code: 'HOSP-B' } })
    ]);

    const dbA = getTenantDb(hospA.id);
    const dbB = getTenantDb(hospB.id);

    const patientB = await dbB.patient.findFirstOrThrow();
    const readCross = await dbA.patient.findUnique({ where: { id: patientB.id } });
    expect(readCross).toBeNull();

    const listFromA = await dbA.patient.findMany({ where: { id: patientB.id } });
    expect(listFromA).toHaveLength(0);

    await expect(
      dbA.patient.update({ where: { id: patientB.id }, data: { firstName: 'Hacked' } })
    ).rejects.toThrow();

    await expect(
      dbA.patient.delete({ where: { id: patientB.id } })
    ).rejects.toThrow();

    const verifyBUnchanged = await dbB.patient.findUniqueOrThrow({ where: { id: patientB.id } });
    expect(verifyBUnchanged.firstName).toBe(patientB.firstName);

    await expect(assertSameHospitalRecord(hospA.id, 'patient', patientB.id, 'Patient')).rejects.toThrow();
  });

  it('applies rate limiting on repeated failed logins', async () => {
    const targetEmail = 'rate-limit-probe@apollocare.demo';
    let lastStatus = 0;
    for (let i = 0; i < 16; i++) {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: targetEmail, password: 'WrongPassword123' });
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });
});
