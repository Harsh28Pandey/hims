import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { prisma } from '../lib/prisma';

const app = createApp();
const demoPassword = process.env.DEMO_USER_PASSWORD || 'DemoPass@2026!';

const createdVisitIds: string[] = [];
const createdAdmissionIds: string[] = [];

afterAll(async () => {
  for (const admId of createdAdmissionIds) {
    const adm = await prisma.admission.findUnique({ where: { id: admId } });
    if (adm) {
      await prisma.invoice.deleteMany({ where: { admissionId: adm.id } });
      await prisma.admission.delete({ where: { id: adm.id } });
      await prisma.bed.update({ where: { id: adm.bedId }, data: { status: 'AVAILABLE' } });
    }
  }
  if (createdVisitIds.length > 0) {
    await prisma.invoice.deleteMany({ where: { opdVisitId: { in: createdVisitIds } } });
    await prisma.labOrder.deleteMany({ where: { opdVisitId: { in: createdVisitIds } } });
    await prisma.prescription.deleteMany({ where: { opdVisitId: { in: createdVisitIds } } });
    await prisma.opdVisit.deleteMany({ where: { id: { in: createdVisitIds } } });
  }
  await prisma.$disconnect();
});

async function getToken(email: string) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: demoPassword });
  return res.body.data.accessToken as string;
}

describe('Phase 4: OPD Consultation, IPD Bed Locking, Discharge & PDFs', () => {
  it('runs OPD walk-in -> start -> complete consultation -> authorized prescription PDF', async () => {
    const recepToken = await getToken('receptionist@apollocare.demo');
    const docToken = await getToken('doctor@apollocare.demo');
    const hospA = await prisma.hospital.findUniqueOrThrow({ where: { code: 'HOSP-A' } });
    const [patient, doctor, medicine, labTest] = await Promise.all([
      prisma.patient.findFirstOrThrow({ where: { hospitalId: hospA.id } }),
      prisma.doctor.findFirstOrThrow({ where: { hospitalId: hospA.id } }),
      prisma.medicine.findFirstOrThrow({ where: { hospitalId: hospA.id } }),
      prisma.labTestCatalog.findFirstOrThrow({ where: { hospitalId: hospA.id } })
    ]);

    const walkRes = await request(app)
      .post('/api/v1/opd')
      .set('Authorization', `Bearer ${recepToken}`)
      .send({
        patientId: patient.id,
        doctorId: doctor.id,
        chiefComplaint: 'Persistent headache',
        vitals: { bpSystolic: 128, bpDiastolic: 84, pulse: 78, temperature: 98.8, spo2: 99 }
      });
    expect(walkRes.status).toBe(201);
    const visitId = walkRes.body.data.id as string;
    createdVisitIds.push(visitId);

    const startRes = await request(app)
      .patch(`/api/v1/opd/${visitId}/start`)
      .set('Authorization', `Bearer ${docToken}`);
    expect(startRes.status).toBe(200);
    expect(startRes.body.data.status).toBe('IN_CONSULTATION');

    const completeRes = await request(app)
      .post(`/api/v1/opd/${visitId}/complete`)
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        symptoms: 'Frontal headache for 2 days',
        diagnosis: 'Tension headache',
        clinicalNotes: 'Hydration and rest',
        prescriptions: [
          {
            medicineId: medicine.id,
            medicineName: medicine.name,
            dosage: '1 tab',
            frequency: 'SOS',
            durationDays: 3,
            quantityPrescribed: 6
          }
        ],
        labOrder: {
          priority: 'ROUTINE',
          testCatalogIds: [labTest.id]
        }
      });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.visit.status).toBe('COMPLETED');
    expect(completeRes.body.data.prescription.items).toHaveLength(1);
    expect(completeRes.body.data.labOrder.items).toHaveLength(1);

    const unauthPdf = await request(app).get(`/api/v1/opd/${visitId}/prescription-pdf`);
    expect(unauthPdf.status).toBe(401);

    const authPdf = await request(app)
      .get(`/api/v1/opd/${visitId}/prescription-pdf`)
      .set('Authorization', `Bearer ${docToken}`);
    expect(authPdf.status).toBe(200);
    expect(authPdf.headers['content-type']).toContain('application/pdf');
  });

  it('prevents two patients occupying the same bed and frees the bed upon discharge', async () => {
    const recepToken = await getToken('receptionist@apollocare.demo');
    const docToken = await getToken('doctor@apollocare.demo');
    const hospA = await prisma.hospital.findUniqueOrThrow({ where: { code: 'HOSP-A' } });

    const [availableBed, doctor, patients] = await Promise.all([
      prisma.bed.findFirstOrThrow({ where: { hospitalId: hospA.id, status: 'AVAILABLE' } }),
      prisma.doctor.findFirstOrThrow({ where: { hospitalId: hospA.id } }),
      prisma.patient.findMany({
        where: {
          hospitalId: hospA.id,
          admissions: { none: { status: 'ADMITTED' } }
        },
        take: 2
      })
    ]);

    const admit1 = await request(app)
      .post('/api/v1/ipd/admissions')
      .set('Authorization', `Bearer ${recepToken}`)
      .send({
        patientId: patients[0].id,
        doctorId: doctor.id,
        bedId: availableBed.id,
        admissionReason: 'Observation after syncope'
      });
    expect(admit1.status).toBe(201);
    const admId = admit1.body.data.id as string;
    createdAdmissionIds.push(admId);

    const admit2Conflict = await request(app)
      .post('/api/v1/ipd/admissions')
      .set('Authorization', `Bearer ${recepToken}`)
      .send({
        patientId: patients[1].id,
        doctorId: doctor.id,
        bedId: availableBed.id,
        admissionReason: 'Should fail bed conflict'
      });
    expect(admit2Conflict.status).toBe(409);

    const dischargeRes = await request(app)
      .post(`/api/v1/ipd/admissions/${admId}/discharge`)
      .set('Authorization', `Bearer ${docToken}`)
      .send({
        dischargeSummary: 'Patient stable and cleared for discharge.',
        dischargeInstructions: 'Oral hydration and follow up in 1 week.'
      });
    expect(dischargeRes.status).toBe(200);
    expect(dischargeRes.body.data.admission.status).toBe('DISCHARGED');
    expect(dischargeRes.body.data.admission.activeBedId).toBeNull();

    const bedAfter = await prisma.bed.findUniqueOrThrow({ where: { id: availableBed.id } });
    expect(bedAfter.status).toBe('AVAILABLE');

    const pdfRes = await request(app)
      .get(`/api/v1/ipd/admissions/${admId}/discharge-pdf`)
      .set('Authorization', `Bearer ${docToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
  });
});
