import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { prisma } from '../lib/prisma';

const app = createApp();
const demoPassword = process.env.DEMO_USER_PASSWORD || 'DemoPass@2026!';

const createdPatientIds: string[] = [];
const createdAppointmentIds: string[] = [];

afterAll(async () => {
  if (createdAppointmentIds.length > 0) {
    await prisma.appointment.deleteMany({ where: { id: { in: createdAppointmentIds } } });
  }
  if (createdPatientIds.length > 0) {
    await prisma.patient.deleteMany({ where: { id: { in: createdPatientIds } } });
  }
  await prisma.$disconnect();
});

async function getToken(email: string) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: demoPassword });
  return res.body.data.accessToken as string;
}

describe('Phase 3: Patients, Auto-UHID, Doctors & Double-Booking Prevention', () => {
  it('registers a patient with auto-generated hospital-scoped UHID and prevents cross-hospital access', async () => {
    const recepAToken = await getToken('receptionist@apollocare.demo');
    const recepBToken = await getToken('receptionist@sunrisemed.demo');

    const createRes = await request(app)
      .post('/api/v1/patients')
      .set('Authorization', `Bearer ${recepAToken}`)
      .send({
        firstName: 'Kiran',
        lastName: 'Chauhan',
        dateOfBirth: '1992-05-14',
        gender: 'MALE',
        bloodGroup: 'B+',
        phone: '+91-98999-12345',
        address: '15 Linking Road, Bandra',
        allergies: 'None',
        emergencyContactName: 'Meena Chauhan',
        emergencyContactPhone: '+91-98999-54321',
        emergencyContactRelation: 'Mother'
      });

    expect(createRes.status).toBe(201);
    const createdPatient = createRes.body.data;
    createdPatientIds.push(createdPatient.id);
    expect(createdPatient.uhid).toMatch(/^HA-\d{4}-\d{4}$/);

    const crossRead = await request(app)
      .get(`/api/v1/patients/${createdPatient.id}`)
      .set('Authorization', `Bearer ${recepBToken}`);
    expect(crossRead.status).toBe(404);

    const crossUpdate = await request(app)
      .patch(`/api/v1/patients/${createdPatient.id}`)
      .set('Authorization', `Bearer ${recepBToken}`)
      .send({ firstName: 'Tampered' });
    expect(crossUpdate.status).toBe(404);
  });

  it('prevents double booking for the same doctor and slot, and reopens the slot when cancelled', async () => {
    const recepToken = await getToken('receptionist@apollocare.demo');
    const hospA = await prisma.hospital.findUniqueOrThrow({ where: { code: 'HOSP-A' } });
    const doctorA = await prisma.doctor.findFirstOrThrow({ where: { hospitalId: hospA.id } });
    const patientsA = await prisma.patient.findMany({ where: { hospitalId: hospA.id }, take: 2 });

    const futureDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const slotTime = '16:15';
    await prisma.appointment.deleteMany({
      where: {
        doctorId: doctorA.id,
        appointmentDate: new Date(`${futureDate}T00:00:00.000Z`),
        slotTime
      }
    });

    const firstBook = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${recepToken}`)
      .send({
        patientId: patientsA[0].id,
        doctorId: doctorA.id,
        appointmentDate: futureDate,
        slotTime,
        reason: 'Double-booking verification 1'
      });
    expect(firstBook.status).toBe(201);
    createdAppointmentIds.push(firstBook.body.data.id);

    const secondBook = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${recepToken}`)
      .send({
        patientId: patientsA[1].id,
        doctorId: doctorA.id,
        appointmentDate: futureDate,
        slotTime,
        reason: 'Double-booking verification 2'
      });
    expect(secondBook.status).toBe(409);

    const cancelRes = await request(app)
      .patch(`/api/v1/appointments/${firstBook.body.data.id}/cancel`)
      .set('Authorization', `Bearer ${recepToken}`);
    expect(cancelRes.status).toBe(200);

    const rebookRes = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${recepToken}`)
      .send({
        patientId: patientsA[1].id,
        doctorId: doctorA.id,
        appointmentDate: futureDate,
        slotTime,
        reason: 'Rebooked after cancellation'
      });
    expect(rebookRes.status).toBe(201);
    createdAppointmentIds.push(rebookRes.body.data.id);
  });

  it('blocks cross-hospital booking when Hospital A passes a Hospital B doctorId', async () => {
    const recepAToken = await getToken('receptionist@apollocare.demo');
    const [hospA, hospB] = await Promise.all([
      prisma.hospital.findUniqueOrThrow({ where: { code: 'HOSP-A' } }),
      prisma.hospital.findUniqueOrThrow({ where: { code: 'HOSP-B' } })
    ]);
    const patientA = await prisma.patient.findFirstOrThrow({ where: { hospitalId: hospA.id } });
    const doctorB = await prisma.doctor.findFirstOrThrow({ where: { hospitalId: hospB.id } });
    const futureDate = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const res = await request(app)
      .post('/api/v1/appointments')
      .set('Authorization', `Bearer ${recepAToken}`)
      .send({
        patientId: patientA.id,
        doctorId: doctorB.id,
        appointmentDate: futureDate,
        slotTime: '11:00'
      });
    expect(res.status).toBe(400);
  });
});
