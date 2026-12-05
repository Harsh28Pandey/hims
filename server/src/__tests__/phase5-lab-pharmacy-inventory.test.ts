import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { prisma } from '../lib/prisma';

const app = createApp();
const demoPassword = process.env.DEMO_USER_PASSWORD || 'DemoPass@2026!';

const createdLabOrderIds: string[] = [];
const createdDispenseIds: string[] = [];
const createdMedIds: string[] = [];
const createdInvItemIds: string[] = [];

afterAll(async () => {
  if (createdLabOrderIds.length > 0) {
    await prisma.labOrder.deleteMany({ where: { id: { in: createdLabOrderIds } } });
  }
  for (const dispId of createdDispenseIds) {
    const d = await prisma.pharmacyDispense.findUnique({
      where: { id: dispId },
      include: { items: true }
    });
    if (d) {
      const batchIds = d.items.map((it) => it.batchId);
      await prisma.invoiceItem.deleteMany({
        where: { invoiceId: d.invoiceId ?? undefined, referenceId: { in: batchIds } }
      });
      await prisma.pharmacyDispense.delete({ where: { id: dispId } });
      if (d.invoiceId) {
        const remainingItems = await prisma.invoiceItem.count({ where: { invoiceId: d.invoiceId } });
        const existingPayments = await prisma.payment.count({ where: { invoiceId: d.invoiceId } });
        if (remainingItems === 0 && existingPayments === 0) {
          await prisma.invoice.deleteMany({ where: { id: d.invoiceId } });
        }
      }
    }
  }
  if (createdMedIds.length > 0) {
    await prisma.medicineBatch.deleteMany({ where: { medicineId: { in: createdMedIds } } });
    await prisma.medicine.deleteMany({ where: { id: { in: createdMedIds } } });
  }
  if (createdInvItemIds.length > 0) {
    await prisma.inventoryTransaction.deleteMany({ where: { itemId: { in: createdInvItemIds } } });
    await prisma.inventoryItem.deleteMany({ where: { id: { in: createdInvItemIds } } });
  }
  await prisma.$disconnect();
});

async function getToken(email: string) {
  const res = await request(app).post('/api/v1/auth/login').send({ email, password: demoPassword });
  return res.body.data.accessToken as string;
}

describe('Phase 5: Laboratory, Pharmacy FEFO & Inventory Ledger', () => {
  it('completes lab order lifecycle with automatic abnormal flagging and PDF report', async () => {
    const docToken = await getToken('doctor@apollocare.demo');
    const labToken = await getToken('labtech@apollocare.demo');
    const hospA = await prisma.hospital.findUniqueOrThrow({ where: { code: 'HOSP-A' } });
    const [patient, fbsTest] = await Promise.all([
      prisma.patient.findFirstOrThrow({ where: { hospitalId: hospA.id } }),
      prisma.labTestCatalog.findFirstOrThrow({ where: { hospitalId: hospA.id, code: 'FBS' } })
    ]);

    const orderRes = await request(app)
      .post('/api/v1/lab/orders')
      .set('Authorization', `Bearer ${docToken}`)
      .send({ patientId: patient.id, priority: 'URGENT', testCatalogIds: [fbsTest.id] });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.data.id as string;
    const itemId = orderRes.body.data.items[0].id as string;
    createdLabOrderIds.push(orderId);

    const collectRes = await request(app)
      .patch(`/api/v1/lab/orders/${orderId}/collect-sample`)
      .set('Authorization', `Bearer ${labToken}`);
    expect(collectRes.status).toBe(200);
    expect(collectRes.body.data.status).toBe('SAMPLE_COLLECTED');

    const processRes = await request(app)
      .patch(`/api/v1/lab/orders/${orderId}/process`)
      .set('Authorization', `Bearer ${labToken}`);
    expect(processRes.status).toBe(200);
    expect(processRes.body.data.status).toBe('PROCESSING');

    const resultRes = await request(app)
      .post(`/api/v1/lab/orders/${orderId}/results`)
      .set('Authorization', `Bearer ${labToken}`)
      .send({ items: [{ itemId, resultValue: '195', numericResult: 195 }] });
    expect(resultRes.status).toBe(200);
    expect(resultRes.body.data.status).toBe('COMPLETED');
    expect(resultRes.body.data.items[0].isAbnormal).toBe(true);
    expect(resultRes.body.data.items[0].abnormalFlag).toBe('CRITICAL');

    const pdfRes = await request(app)
      .get(`/api/v1/lab/orders/${orderId}/report-pdf`)
      .set('Authorization', `Bearer ${labToken}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
  });

  it('dispenses earliest-expiry-first (FEFO), skips expired batches, and blocks insufficient stock', async () => {
    const pharmToken = await getToken('pharmacist@apollocare.demo');
    const hospA = await prisma.hospital.findUniqueOrThrow({ where: { code: 'HOSP-A' } });
    const patient = await prisma.patient.findFirstOrThrow({ where: { hospitalId: hospA.id } });

    const medRes = await request(app)
      .post('/api/v1/pharmacy/medicines')
      .set('Authorization', `Bearer ${pharmToken}`)
      .send({
        code: `FEFO-${Date.now().toString().slice(-5)}`,
        name: 'FEFO Test Drug',
        genericName: 'TestGeneric',
        manufacturer: 'TestLab',
        category: 'Test',
        dosageForm: 'TABLET',
        strength: '100 mg',
        unitPrice: 20,
        gstPercent: 5
      });
    expect(medRes.status).toBe(201);
    const medId = medRes.body.data.id as string;
    createdMedIds.push(medId);

    const pastDate = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);
    const soonDate = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
    const laterDate = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10);

    await request(app)
      .post(`/api/v1/pharmacy/medicines/${medId}/batches`)
      .set('Authorization', `Bearer ${pharmToken}`)
      .send({ batchNumber: 'B-EXPIRED', expiryDate: pastDate, quantityReceived: 50, purchasePrice: 10, sellingPrice: 20 });

    const soonBatch = await request(app)
      .post(`/api/v1/pharmacy/medicines/${medId}/batches`)
      .set('Authorization', `Bearer ${pharmToken}`)
      .send({ batchNumber: 'B-SOON', expiryDate: soonDate, quantityReceived: 5, purchasePrice: 10, sellingPrice: 20 });

    const laterBatch = await request(app)
      .post(`/api/v1/pharmacy/medicines/${medId}/batches`)
      .set('Authorization', `Bearer ${pharmToken}`)
      .send({ batchNumber: 'B-LATER', expiryDate: laterDate, quantityReceived: 10, purchasePrice: 10, sellingPrice: 20 });

    const tooMuchRes = await request(app)
      .post('/api/v1/pharmacy/dispense')
      .set('Authorization', `Bearer ${pharmToken}`)
      .send({ patientId: patient.id, items: [{ medicineId: medId, quantity: 20 }] });
    expect(tooMuchRes.status).toBe(400);

    const dispRes = await request(app)
      .post('/api/v1/pharmacy/dispense')
      .set('Authorization', `Bearer ${pharmToken}`)
      .send({ patientId: patient.id, items: [{ medicineId: medId, quantity: 7 }] });
    expect(dispRes.status).toBe(201);
    createdDispenseIds.push(dispRes.body.data.id);

    const [bSoonAfter, bLaterAfter] = await Promise.all([
      prisma.medicineBatch.findUniqueOrThrow({ where: { id: soonBatch.body.data.id } }),
      prisma.medicineBatch.findUniqueOrThrow({ where: { id: laterBatch.body.data.id } })
    ]);
    expect(bSoonAfter.quantityAvailable).toBe(0);
    expect(bLaterAfter.quantityAvailable).toBe(8);
  });

  it('tracks inventory purchase/issue ledger and prevents issuing beyond available stock', async () => {
    const invToken = await getToken('inventory@apollocare.demo');
    const hospA = await prisma.hospital.findUniqueOrThrow({ where: { code: 'HOSP-A' } });
    const dept = await prisma.department.findFirstOrThrow({ where: { hospitalId: hospA.id } });

    const itemRes = await request(app)
      .post('/api/v1/inventory/items')
      .set('Authorization', `Bearer ${invToken}`)
      .send({
        code: `INV-T-${Date.now().toString().slice(-5)}`,
        name: 'Test Catheter Kit',
        category: 'SURGICAL',
        unit: 'Kit',
        currentStock: 0,
        reorderLevel: 5,
        unitCost: 150
      });
    expect(itemRes.status).toBe(201);
    const itemId = itemRes.body.data.id as string;
    createdInvItemIds.push(itemId);

    const purchaseRes = await request(app)
      .post('/api/v1/inventory/transactions')
      .set('Authorization', `Bearer ${invToken}`)
      .send({ itemId, type: 'PURCHASE', quantity: 10, referenceNo: 'PO-TEST-1' });
    expect(purchaseRes.status).toBe(201);
    expect(purchaseRes.body.data.item.currentStock).toBe(10);

    const overIssue = await request(app)
      .post('/api/v1/inventory/transactions')
      .set('Authorization', `Bearer ${invToken}`)
      .send({ itemId, type: 'ISSUE', quantity: 15, departmentId: dept.id });
    expect(overIssue.status).toBe(400);

    const issueRes = await request(app)
      .post('/api/v1/inventory/transactions')
      .set('Authorization', `Bearer ${invToken}`)
      .send({ itemId, type: 'ISSUE', quantity: 4, departmentId: dept.id });
    expect(issueRes.status).toBe(201);
    expect(issueRes.body.data.item.currentStock).toBe(6);
  });
});
