import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { prisma } from '../lib/prisma';

const app = createApp();

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Phase 1: Health, Docs & Seed Verification', () => {
  it('returns healthy status with connected database on /api/health and /api/v1/health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.database).toBe('connected');

    const v1Res = await request(app).get('/api/v1/health');
    expect(v1Res.status).toBe(200);
    expect(v1Res.body.success).toBe(true);
    expect(v1Res.body.data.status).toBe('ok');
    expect(v1Res.body.data.database).toBe('connected');
  });

  it('serves API v1 metadata endpoint', async () => {
    const res = await request(app).get('/api/v1/meta');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.name).toContain('HIMS');
  });

  it('serves Swagger documentation at /api/docs/', async () => {
    const res = await request(app).get('/api/docs/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Swagger UI');
  });

  it('has seeded super admin, 2 hospitals, 25 patients per hospital, wards, beds, labs, medicines, inventory, invoices', async () => {
    const hospitals = await prisma.hospital.findMany({
      where: { code: { in: ['HOSP-A', 'HOSP-B'] } },
      orderBy: { code: 'asc' }
    });
    expect(hospitals).toHaveLength(2);
    expect(hospitals.map((h) => h.code)).toEqual(['HOSP-A', 'HOSP-B']);

    const superAdmin = await prisma.user.findUnique({ where: { email: 'superadmin@hims.demo' } });
    expect(superAdmin).not.toBeNull();
    expect(superAdmin?.role).toBe('SUPER_ADMIN');
    expect(superAdmin?.hospitalId).toBeNull();

    for (const h of hospitals) {
      const [depts, doctors, patients, beds, labTests, medicines, invItems, invoices] = await Promise.all([
        prisma.department.count({ where: { hospitalId: h.id } }),
        prisma.doctor.count({ where: { hospitalId: h.id } }),
        prisma.patient.count({ where: { hospitalId: h.id } }),
        prisma.bed.count({ where: { hospitalId: h.id } }),
        prisma.labTestCatalog.count({ where: { hospitalId: h.id } }),
        prisma.medicine.count({ where: { hospitalId: h.id } }),
        prisma.inventoryItem.count({ where: { hospitalId: h.id } }),
        prisma.invoice.count({ where: { hospitalId: h.id } })
      ]);

      expect(depts).toBeGreaterThanOrEqual(3);
      expect(doctors).toBeGreaterThanOrEqual(4);
      expect(patients).toBeGreaterThanOrEqual(25);
      expect(beds).toBeGreaterThanOrEqual(16);
      expect(labTests).toBeGreaterThanOrEqual(8);
      expect(medicines).toBeGreaterThanOrEqual(10);
      expect(invItems).toBeGreaterThanOrEqual(8);
      expect(invoices).toBeGreaterThanOrEqual(16);
    }
  });
});
