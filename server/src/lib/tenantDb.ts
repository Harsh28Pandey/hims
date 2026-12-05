import { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from './prisma';
import { BadRequestError, ForbiddenError, NotFoundError } from './errors';

const TENANT_MODELS = new Set([
  'User',
  'Department',
  'Doctor',
  'DoctorSchedule',
  'Patient',
  'Appointment',
  'OpdVisit',
  'Prescription',
  'PrescriptionItem',
  'Ward',
  'Room',
  'Bed',
  'Admission',
  'BedTransfer',
  'AdmissionNote',
  'PatientVitals',
  'LabTestCatalog',
  'LabOrder',
  'LabOrderItem',
  'Medicine',
  'MedicineBatch',
  'PharmacyDispense',
  'PharmacyDispenseItem',
  'Supplier',
  'InventoryItem',
  'InventoryTransaction',
  'Invoice',
  'InvoiceItem',
  'Payment',
  'AuditLog'
]);

const MODEL_KEY_MAP: Record<string, keyof PrismaClient> = {
  User: 'user',
  Department: 'department',
  Doctor: 'doctor',
  DoctorSchedule: 'doctorSchedule',
  Patient: 'patient',
  Appointment: 'appointment',
  OpdVisit: 'opdVisit',
  Prescription: 'prescription',
  PrescriptionItem: 'prescriptionItem',
  Ward: 'ward',
  Room: 'room',
  Bed: 'bed',
  Admission: 'admission',
  BedTransfer: 'bedTransfer',
  AdmissionNote: 'admissionNote',
  PatientVitals: 'patientVitals',
  LabTestCatalog: 'labTestCatalog',
  LabOrder: 'labOrder',
  LabOrderItem: 'labOrderItem',
  Medicine: 'medicine',
  MedicineBatch: 'medicineBatch',
  PharmacyDispense: 'pharmacyDispense',
  PharmacyDispenseItem: 'pharmacyDispenseItem',
  Supplier: 'supplier',
  InventoryItem: 'inventoryItem',
  InventoryTransaction: 'inventoryTransaction',
  Invoice: 'invoice',
  InvoiceItem: 'invoiceItem',
  Payment: 'payment',
  AuditLog: 'auditLog'
};

function stripHospitalOverride(obj: Record<string, unknown>, hospitalId: string) {
  return { ...obj, hospitalId };
}

export function getTenantDb(hospitalId: string) {
  if (!hospitalId) {
    throw new ForbiddenError('Tenant hospital scope is required');
  }

  return prisma.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!model || !TENANT_MODELS.has(model)) {
            return query(args);
          }

          const anyArgs = (args ?? {}) as Record<string, any>;
          const delegateKey = MODEL_KEY_MAP[model];
          const rawDelegate = prisma[delegateKey] as any;

          if (
            operation === 'findMany' ||
            operation === 'findFirst' ||
            operation === 'findFirstOrThrow' ||
            operation === 'count' ||
            operation === 'aggregate' ||
            operation === 'groupBy' ||
            operation === 'updateMany' ||
            operation === 'deleteMany'
          ) {
            anyArgs.where = { AND: [anyArgs.where ?? {}, { hospitalId }] };
            return query(anyArgs);
          }

          if (operation === 'findUnique' || operation === 'findUniqueOrThrow') {
            const found = await rawDelegate.findFirst({
              ...anyArgs,
              where: { AND: [anyArgs.where ?? {}, { hospitalId }] }
            });
            if (!found && operation === 'findUniqueOrThrow') {
              throw new NotFoundError(`${model} not found in hospital scope`);
            }
            return found;
          }

          if (operation === 'create') {
            anyArgs.data = stripHospitalOverride(anyArgs.data ?? {}, hospitalId);
            return query(anyArgs);
          }

          if (operation === 'createMany' || operation === 'createManyAndReturn') {
            if (Array.isArray(anyArgs.data)) {
              anyArgs.data = anyArgs.data.map((row: Record<string, unknown>) =>
                stripHospitalOverride(row, hospitalId)
              );
            } else if (anyArgs.data) {
              anyArgs.data = stripHospitalOverride(anyArgs.data, hospitalId);
            }
            return query(anyArgs);
          }

          if (operation === 'update' || operation === 'delete') {
            const existing = await rawDelegate.findFirst({
              where: { AND: [anyArgs.where ?? {}, { hospitalId }] },
              select: { id: true }
            });
            if (!existing) {
              throw new NotFoundError(`${model} not found in hospital scope`);
            }
            if (operation === 'update' && anyArgs.data) {
              const { hospitalId: _ignored, hospital: _ignoredRel, ...safeData } = anyArgs.data;
              anyArgs.data = safeData;
            }
            return query(anyArgs);
          }

          if (operation === 'upsert') {
            const existing = await rawDelegate.findUnique({
              where: anyArgs.where,
              select: { id: true, hospitalId: true }
            });
            if (existing && existing.hospitalId !== hospitalId) {
              throw new ForbiddenError(`Cross-tenant access denied for ${model}`);
            }
            if (anyArgs.create) {
              anyArgs.create = stripHospitalOverride(anyArgs.create, hospitalId);
            }
            if (anyArgs.update) {
              const { hospitalId: _ignored, hospital: _ignoredRel, ...safeUpdate } = anyArgs.update;
              anyArgs.update = safeUpdate;
            }
            return query(anyArgs);
          }

          return query(args);
        }
      }
    }
  });
}

export type TenantDbClient = ReturnType<typeof getTenantDb>;

export type TenantModelName =
  | 'department'
  | 'doctor'
  | 'patient'
  | 'appointment'
  | 'opdVisit'
  | 'prescription'
  | 'ward'
  | 'room'
  | 'bed'
  | 'admission'
  | 'labTestCatalog'
  | 'labOrder'
  | 'medicine'
  | 'medicineBatch'
  | 'supplier'
  | 'inventoryItem'
  | 'invoice'
  | 'user';

export async function assertSameHospitalRecord(
  hospitalId: string,
  model: TenantModelName,
  id: string | null | undefined,
  label?: string
): Promise<void> {
  if (!id) return;
  const delegate = prisma[model] as any;
  const found = await delegate.findFirst({
    where: { id, hospitalId },
    select: { id: true }
  });
  if (!found) {
    throw new BadRequestError(`${label || model} does not belong to this hospital or does not exist`);
  }
}

export async function assertSameHospitalRelations(
  hospitalId: string,
  checks: Array<{ model: TenantModelName; id: string | null | undefined; label?: string }>
): Promise<void> {
  for (const check of checks) {
    if (check.id) {
      await assertSameHospitalRecord(hospitalId, check.model, check.id, check.label);
    }
  }
}

export function decimal(val: string | number | Prisma.Decimal): Prisma.Decimal {
  return new Prisma.Decimal(val);
}
