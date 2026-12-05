import path from 'path';
import dotenv from 'dotenv';
import bcrypt from 'bcrypt';
import {
  AbnormalFlag,
  AppointmentStatus,
  BedStatus,
  ChargeCategory,
  DosageForm,
  Gender,
  HospitalStatus,
  InventoryCategory,
  InventoryTxnType,
  InvoiceStatus,
  LabOrderStatus,
  LabPriority,
  NoteType,
  OpdStatus,
  PaymentMethod,
  PrescriptionStatus,
  Prisma,
  PrismaClient,
  Role,
  WardType
} from '@prisma/client';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });

const prisma = new PrismaClient();

function addDays(base: Date, days: number): Date {
  const result = new Date(base);
  result.setDate(result.getDate() + days);
  return result;
}

function dateOnly(base: Date): Date {
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
}

function pad(num: number, size = 4): string {
  return String(num).padStart(size, '0');
}

function decimal(val: string | number): Prisma.Decimal {
  return new Prisma.Decimal(val);
}

interface HospitalSeedSpec {
  code: string;
  slug: string;
  name: string;
  address: string;
  city: string;
  state: string;
  phone: string;
  email: string;
  gstin: string;
  domain: string;
  uhidPrefix: string;
  doctorNames: { fullName: string; deptCode: string; spec: string; qual: string; fee: string }[];
}

const HOSPITAL_SPECS: HospitalSeedSpec[] = [
  {
    code: 'HOSP-A',
    slug: 'apollo-care-metro',
    name: 'Apollo Care Metro Hospital',
    address: '42 Marine Drive Medical Enclave',
    city: 'Mumbai',
    state: 'Maharashtra',
    phone: '+91-22-4001-8800',
    email: 'contact@apollocare.demo',
    gstin: '27AABCA1234F1Z5',
    domain: 'apollocare.demo',
    uhidPrefix: 'HA',
    doctorNames: [
      {
        fullName: 'Dr. Aarav Mehta',
        deptCode: 'CARD',
        spec: 'Interventional Cardiology',
        qual: 'MD, DM (Cardiology)',
        fee: '1000.00'
      },
      {
        fullName: 'Dr. Priya Nair',
        deptCode: 'MED',
        spec: 'Internal Medicine',
        qual: 'MBBS, MD (General Medicine)',
        fee: '700.00'
      },
      {
        fullName: 'Dr. Rohan Deshmukh',
        deptCode: 'ORTH',
        spec: 'Joint Replacement & Trauma',
        qual: 'MBBS, MS (Orthopedics)',
        fee: '900.00'
      },
      {
        fullName: 'Dr. Kavita Kulkarni',
        deptCode: 'MED',
        spec: 'Diabetology & Family Care',
        qual: 'MBBS, DNB (Medicine)',
        fee: '650.00'
      }
    ]
  },
  {
    code: 'HOSP-B',
    slug: 'sunrise-multispeciality',
    name: 'Sunrise Multispeciality Hospital',
    address: '108 Indiranagar Health Corridor',
    city: 'Bengaluru',
    state: 'Karnataka',
    phone: '+91-80-4112-9900',
    email: 'contact@sunrisemed.demo',
    gstin: '29AABCS5678K1Z2',
    domain: 'sunrisemed.demo',
    uhidPrefix: 'HB',
    doctorNames: [
      {
        fullName: 'Dr. Vikram Rao',
        deptCode: 'CARD',
        spec: 'Clinical Cardiology',
        qual: 'MD, DM (Cardiology)',
        fee: '950.00'
      },
      {
        fullName: 'Dr. Sneha Iyer',
        deptCode: 'MED',
        spec: 'General Physician',
        qual: 'MBBS, MD (Medicine)',
        fee: '600.00'
      },
      {
        fullName: 'Dr. Arjun Hegde',
        deptCode: 'ORTH',
        spec: 'Spine & Sports Orthopedics',
        qual: 'MBBS, MS (Ortho)',
        fee: '850.00'
      },
      {
        fullName: 'Dr. Meera Menon',
        deptCode: 'MED',
        spec: 'Pulmonology & Internal Medicine',
        qual: 'MBBS, MD (Chest & Med)',
        fee: '750.00'
      }
    ]
  }
];

const FIRST_NAMES = [
  'Aarohi', 'Vivaan', 'Ananya', 'Kabir', 'Diya', 'Aditya', 'Ishaan', 'Sanya', 'Vihaan', 'Nisha',
  'Siddharth', 'Meenakshi', 'Pranav', 'Ritika', 'Devansh', 'Tanvi', 'Karthik', 'Pooja', 'Nikhil', 'Shreya',
  'Manish', 'Deepika', 'Harsh', 'Komal', 'Rakesh'
];

const LAST_NAMES = [
  'Sharma', 'Patel', 'Verma', 'Gupta', 'Reddy', 'Joshi', 'Kulkarni', 'Iyer', 'Nair', 'Bhat',
  'Choudhary', 'Desai', 'Pillai', 'Malhotra', 'Kapoor', 'Kaur', 'Saxena', 'Tiwari', 'Bose', 'Menon',
  'Mishra', 'Sinha', 'Rao', 'Srinivasan', 'Bansal'
];

const BLOOD_GROUPS = ['O+', 'A+', 'B+', 'AB+', 'O-', 'A-', 'B-', 'AB-'];

async function seedHospital(spec: HospitalSeedSpec, passwordHash: string, now: Date) {
  const year = now.getUTCFullYear();
  const today = dateOnly(now);

  const hospital = await prisma.hospital.upsert({
    where: { code: spec.code },
    update: {
      name: spec.name,
      address: spec.address,
      city: spec.city,
      state: spec.state,
      phone: spec.phone,
      email: spec.email,
      gstin: spec.gstin,
      status: HospitalStatus.ACTIVE
    },
    create: {
      code: spec.code,
      slug: spec.slug,
      name: spec.name,
      address: spec.address,
      city: spec.city,
      state: spec.state,
      phone: spec.phone,
      email: spec.email,
      gstin: spec.gstin,
      status: HospitalStatus.ACTIVE,
      settings: {
        uhidPrefix: spec.uhidPrefix,
        currency: 'INR',
        defaultTaxPercent: 5,
        defaultConsultationFee: 700
      }
    }
  });

  const deptDefs = [
    { code: 'MED', name: 'General Medicine', description: 'Primary care, internal medicine, and chronic disease management' },
    { code: 'CARD', name: 'Cardiology', description: 'Non-invasive and interventional cardiac diagnostics and care' },
    { code: 'ORTH', name: 'Orthopedics', description: 'Bone, joint, trauma, and spine surgical services' }
  ];

  const departments = new Map<string, string>();
  for (const d of deptDefs) {
    const dept = await prisma.department.upsert({
      where: { hospitalId_code: { hospitalId: hospital.id, code: d.code } },
      update: { name: d.name, description: d.description, isActive: true },
      create: {
        hospitalId: hospital.id,
        code: d.code,
        name: d.name,
        description: d.description
      }
    });
    departments.set(d.code, dept.id);
  }

  const staffDefs: { email: string; fullName: string; role: Role; phone: string }[] = [
    { email: `admin@${spec.domain}`, fullName: `${spec.uhidPrefix} Hospital Admin`, role: Role.HOSPITAL_ADMIN, phone: '+91-98100-10001' },
    { email: `receptionist@${spec.domain}`, fullName: `${spec.uhidPrefix} Front Desk`, role: Role.RECEPTIONIST, phone: '+91-98100-10002' },
    { email: `nurse@${spec.domain}`, fullName: `${spec.uhidPrefix} Senior Nurse`, role: Role.NURSE, phone: '+91-98100-10003' },
    { email: `labtech@${spec.domain}`, fullName: `${spec.uhidPrefix} Lab Technologist`, role: Role.LAB_TECH, phone: '+91-98100-10004' },
    { email: `pharmacist@${spec.domain}`, fullName: `${spec.uhidPrefix} Chief Pharmacist`, role: Role.PHARMACIST, phone: '+91-98100-10005' },
    { email: `accountant@${spec.domain}`, fullName: `${spec.uhidPrefix} Billing Officer`, role: Role.ACCOUNTANT, phone: '+91-98100-10006' },
    { email: `inventory@${spec.domain}`, fullName: `${spec.uhidPrefix} Store Manager`, role: Role.INVENTORY_MANAGER, phone: '+91-98100-10007' },
    { email: `patient@${spec.domain}`, fullName: `${FIRST_NAMES[0]} ${LAST_NAMES[0]}`, role: Role.PATIENT, phone: '+91-98100-10008' }
  ];

  const usersByRole = new Map<string, string>();
  for (const s of staffDefs) {
    const u = await prisma.user.upsert({
      where: { email: s.email },
      update: { fullName: s.fullName, role: s.role, hospitalId: hospital.id, isActive: true },
      create: {
        hospitalId: hospital.id,
        email: s.email,
        passwordHash,
        fullName: s.fullName,
        phone: s.phone,
        role: s.role
      }
    });
    usersByRole.set(s.role, u.id);
  }

  const doctors: { id: string; userId: string; departmentId: string; consultationFee: Prisma.Decimal }[] = [];
  for (let i = 0; i < spec.doctorNames.length; i++) {
    const docSpec = spec.doctorNames[i];
    const email = i === 0 ? `doctor@${spec.domain}` : `doctor${i + 1}@${spec.domain}`;
    const docUser = await prisma.user.upsert({
      where: { email },
      update: { fullName: docSpec.fullName, role: Role.DOCTOR, hospitalId: hospital.id, isActive: true },
      create: {
        hospitalId: hospital.id,
        email,
        passwordHash,
        fullName: docSpec.fullName,
        phone: `+91-98200-1000${i + 1}`,
        role: Role.DOCTOR
      }
    });
    if (i === 0) {
      usersByRole.set('DOCTOR', docUser.id);
    }

    const departmentId = departments.get(docSpec.deptCode)!;
    const doctor = await prisma.doctor.upsert({
      where: { userId: docUser.id },
      update: {
        departmentId,
        specialization: docSpec.spec,
        qualification: docSpec.qual,
        consultationFee: decimal(docSpec.fee),
        isAvailable: true
      },
      create: {
        hospitalId: hospital.id,
        userId: docUser.id,
        departmentId,
        registrationNo: `${spec.uhidPrefix}-MCI-${1001 + i}`,
        specialization: docSpec.spec,
        qualification: docSpec.qual,
        consultationFee: decimal(docSpec.fee),
        slotDurationMin: 15
      }
    });
    doctors.push({
      id: doctor.id,
      userId: docUser.id,
      departmentId,
      consultationFee: doctor.consultationFee
    });

    for (let day = 1; day <= 6; day++) {
      await prisma.doctorSchedule.upsert({
        where: {
          hospitalId_doctorId_dayOfWeek_startTime: {
            hospitalId: hospital.id,
            doctorId: doctor.id,
            dayOfWeek: day,
            startTime: '09:00'
          }
        },
        update: { endTime: '17:00', isActive: true },
        create: {
          hospitalId: hospital.id,
          doctorId: doctor.id,
          dayOfWeek: day,
          startTime: '09:00',
          endTime: '17:00'
        }
      });
    }
  }

  const patients: { id: string; uhid: string; fullName: string }[] = [];
  for (let i = 0; i < 25; i++) {
    const uhid = `${spec.uhidPrefix}-${year}-${pad(i + 1)}`;
    const firstName = FIRST_NAMES[i];
    const lastName = LAST_NAMES[i];
    const patientUserId = i === 0 ? usersByRole.get(Role.PATIENT)! : null;
    const dob = new Date(Date.UTC(1962 + (i % 38), i % 12, (i % 27) + 1));

    const patient = await prisma.patient.upsert({
      where: { hospitalId_uhid: { hospitalId: hospital.id, uhid } },
      update: {
        firstName,
        lastName,
        userId: patientUserId ?? undefined
      },
      create: {
        hospitalId: hospital.id,
        userId: patientUserId,
        uhid,
        firstName,
        lastName,
        dateOfBirth: dob,
        gender: i % 3 === 0 ? Gender.FEMALE : i % 3 === 1 ? Gender.MALE : Gender.OTHER,
        bloodGroup: BLOOD_GROUPS[i % BLOOD_GROUPS.length],
        phone: `+91-98${spec.uhidPrefix === 'HA' ? '11' : '22'}0-${pad(10000 + i, 5)}`,
        email: i === 0 ? `patient@${spec.domain}` : `${firstName.toLowerCase()}.${lastName.toLowerCase()}.${spec.uhidPrefix.toLowerCase()}@patient.demo`,
        address: `${10 + i} MG Road, Sector ${(i % 8) + 1}`,
        city: spec.city,
        state: spec.state,
        allergies: i % 4 === 0 ? 'Penicillin' : i % 5 === 0 ? 'Sulfa Drugs' : 'None reported',
        chronicConditions: i % 3 === 0 ? 'Hypertension' : i % 5 === 0 ? 'Type 2 Diabetes' : null,
        emergencyContactName: `${FIRST_NAMES[(i + 5) % 25]} ${lastName}`,
        emergencyContactPhone: `+91-97000-${pad(20000 + i, 5)}`,
        emergencyContactRelation: i % 2 === 0 ? 'Spouse' : 'Sibling'
      }
    });
    patients.push({ id: patient.id, uhid, fullName: `${firstName} ${lastName}` });
  }

  const wardSpecs: { code: string; name: string; type: WardType; floor: string; rate: string }[] = [
    { code: 'GEN', name: 'General Medicine Ward', type: WardType.GENERAL, floor: '1st Floor', rate: '1500.00' },
    { code: 'SEMI', name: 'Semi-Private Ward', type: WardType.SEMI_PRIVATE, floor: '2nd Floor', rate: '3200.00' },
    { code: 'PRIV', name: 'Private Deluxe Wing', type: WardType.PRIVATE, floor: '3rd Floor', rate: '5500.00' },
    { code: 'ICU', name: 'Intensive Care Unit', type: WardType.ICU, floor: '2nd Floor', rate: '9500.00' }
  ];

  const allBeds: { id: string; code: string; rate: Prisma.Decimal }[] = [];
  for (const ws of wardSpecs) {
    const ward = await prisma.ward.upsert({
      where: { hospitalId_code: { hospitalId: hospital.id, code: ws.code } },
      update: { name: ws.name, dailyRate: decimal(ws.rate) },
      create: {
        hospitalId: hospital.id,
        code: ws.code,
        name: ws.name,
        type: ws.type,
        floor: ws.floor,
        dailyRate: decimal(ws.rate)
      }
    });

    for (let r = 1; r <= 2; r++) {
      const roomNumber = `${ws.code}-${r}01`;
      const room = await prisma.room.upsert({
        where: { hospitalId_wardId_roomNumber: { hospitalId: hospital.id, wardId: ward.id, roomNumber } },
        update: {},
        create: {
          hospitalId: hospital.id,
          wardId: ward.id,
          roomNumber,
          floor: ws.floor
        }
      });

      for (let b = 1; b <= 2; b++) {
        const bedNumber = `${roomNumber}-B${b}`;
        const existingBed = await prisma.bed.findUnique({
          where: { hospitalId_roomId_bedNumber: { hospitalId: hospital.id, roomId: room.id, bedNumber } }
        });
        const bed =
          existingBed ??
          (await prisma.bed.create({
            data: {
              hospitalId: hospital.id,
              roomId: room.id,
              bedNumber,
              status: BedStatus.AVAILABLE
            }
          }));
        allBeds.push({ id: bed.id, code: bedNumber, rate: decimal(ws.rate) });
      }
    }
  }

  const labCatalogDefs = [
    { code: 'CBC', name: 'Complete Blood Count (CBC)', category: 'Hematology', sampleType: 'Whole Blood (EDTA)', unit: 'g/dL', min: '12.00', max: '17.00', ref: 'Hemoglobin 12.0 - 17.0 g/dL', price: '450.00', tat: 4 },
    { code: 'FBS', name: 'Fasting Blood Glucose', category: 'Biochemistry', sampleType: 'Serum / Fluoride', unit: 'mg/dL', min: '70.00', max: '100.00', ref: '70 - 100 mg/dL', price: '250.00', tat: 2 },
    { code: 'HBA1C', name: 'Glycated Hemoglobin (HbA1c)', category: 'Biochemistry', sampleType: 'Whole Blood', unit: '%', min: '4.00', max: '5.60', ref: '4.0 - 5.6 %', price: '650.00', tat: 6 },
    { code: 'LIPID', name: 'Lipid Profile (Total Cholesterol)', category: 'Biochemistry', sampleType: 'Serum', unit: 'mg/dL', min: '120.00', max: '200.00', ref: '< 200 mg/dL', price: '850.00', tat: 8 },
    { code: 'LFT', name: 'Liver Function Test (SGOT/AST)', category: 'Biochemistry', sampleType: 'Serum', unit: 'U/L', min: '8.00', max: '40.00', ref: '8 - 40 U/L', price: '900.00', tat: 8 },
    { code: 'KFT', name: 'Kidney Function Test (Creatinine)', category: 'Biochemistry', sampleType: 'Serum', unit: 'mg/dL', min: '0.60', max: '1.20', ref: '0.6 - 1.2 mg/dL', price: '800.00', tat: 6 },
    { code: 'TSH', name: 'Thyroid Stimulating Hormone (TSH)', category: 'Endocrinology', sampleType: 'Serum', unit: 'mIU/L', min: '0.40', max: '4.20', ref: '0.4 - 4.2 mIU/L', price: '550.00', tat: 12 },
    { code: 'URINE', name: 'Urine Routine & Microscopy', category: 'Pathology', sampleType: 'Urine Midstream', unit: 'pH', min: '5.00', max: '7.50', ref: 'pH 5.0 - 7.5', price: '300.00', tat: 4 }
  ];

  const labTests: { id: string; name: string; price: Prisma.Decimal; unit: string; ref: string }[] = [];
  for (const t of labCatalogDefs) {
    const test = await prisma.labTestCatalog.upsert({
      where: { hospitalId_code: { hospitalId: hospital.id, code: t.code } },
      update: { price: decimal(t.price), isActive: true },
      create: {
        hospitalId: hospital.id,
        code: t.code,
        name: t.name,
        category: t.category,
        sampleType: t.sampleType,
        unit: t.unit,
        normalRangeMin: decimal(t.min),
        normalRangeMax: decimal(t.max),
        referenceText: t.ref,
        price: decimal(t.price),
        turnaroundHours: t.tat
      }
    });
    labTests.push({
      id: test.id,
      name: test.name,
      price: test.price,
      unit: test.unit,
      ref: test.referenceText || `${t.min}-${t.max} ${t.unit}`
    });
  }

  const medicineDefs: {
    code: string;
    name: string;
    genericName: string;
    manufacturer: string;
    category: string;
    form: DosageForm;
    strength: string;
    price: string;
    reorder: number;
    batches: { suffix: string; daysOffset: number; qty: number; buy: string }[];
  }[] = [
    {
      code: 'MED-PCM500',
      name: 'Dolo-500 Tablet',
      genericName: 'Paracetamol',
      manufacturer: 'Micro Labs',
      category: 'Analgesic',
      form: DosageForm.TABLET,
      strength: '500 mg',
      price: '3.50',
      reorder: 100,
      batches: [
        { suffix: 'B1', daysOffset: 25, qty: 180, buy: '1.80' },
        { suffix: 'B2', daysOffset: 365, qty: 400, buy: '1.75' }
      ]
    },
    {
      code: 'MED-AMOX500',
      name: 'Mox-500 Capsule',
      genericName: 'Amoxicillin',
      manufacturer: 'Sun Pharma',
      category: 'Antibiotic',
      form: DosageForm.CAPSULE,
      strength: '500 mg',
      price: '12.00',
      reorder: 80,
      batches: [
        { suffix: 'B1', daysOffset: 18, qty: 60, buy: '7.00' },
        { suffix: 'B2', daysOffset: 290, qty: 240, buy: '6.80' }
      ]
    },
    {
      code: 'MED-ATOR20',
      name: 'Atorva-20 Tablet',
      genericName: 'Atorvastatin',
      manufacturer: 'Zydus Cadila',
      category: 'Cardiology',
      form: DosageForm.TABLET,
      strength: '20 mg',
      price: '18.50',
      reorder: 60,
      batches: [{ suffix: 'B1', daysOffset: 240, qty: 300, buy: '10.20' }]
    },
    {
      code: 'MED-MET500',
      name: 'Glycomet-500 Tablet',
      genericName: 'Metformin HCl',
      manufacturer: 'USV Pharma',
      category: 'Antidiabetic',
      form: DosageForm.TABLET,
      strength: '500 mg',
      price: '6.00',
      reorder: 100,
      batches: [{ suffix: 'B1', daysOffset: 320, qty: 350, buy: '3.10' }]
    },
    {
      code: 'MED-PANT40',
      name: 'Pan-40 Tablet',
      genericName: 'Pantoprazole',
      manufacturer: 'Alkem Labs',
      category: 'Gastroenterology',
      form: DosageForm.TABLET,
      strength: '40 mg',
      price: '14.00',
      reorder: 100,
      batches: [
        { suffix: 'EXP', daysOffset: -10, qty: 40, buy: '7.50' },
        { suffix: 'B1', daysOffset: 210, qty: 280, buy: '7.50' }
      ]
    },
    {
      code: 'MED-AZI500',
      name: 'Azithral-500 Tablet',
      genericName: 'Azithromycin',
      manufacturer: 'Alembic',
      category: 'Antibiotic',
      form: DosageForm.TABLET,
      strength: '500 mg',
      price: '24.00',
      reorder: 50,
      batches: [{ suffix: 'B1', daysOffset: 190, qty: 28, buy: '14.00' }]
    },
    {
      code: 'MED-LOS50',
      name: 'Losar-50 Tablet',
      genericName: 'Losartan Potassium',
      manufacturer: 'Unichem',
      category: 'Cardiology',
      form: DosageForm.TABLET,
      strength: '50 mg',
      price: '11.50',
      reorder: 80,
      batches: [{ suffix: 'B1', daysOffset: 300, qty: 220, buy: '6.00' }]
    },
    {
      code: 'MED-CEFIX200',
      name: 'Taxim-O 200 Tablet',
      genericName: 'Cefixime',
      manufacturer: 'Alkem Labs',
      category: 'Antibiotic',
      form: DosageForm.TABLET,
      strength: '200 mg',
      price: '19.00',
      reorder: 60,
      batches: [{ suffix: 'B1', daysOffset: 260, qty: 45, buy: '11.00' }]
    },
    {
      code: 'MED-SYRUP',
      name: 'Ascoril LS Syrup',
      genericName: 'Levosalbutamol + Ambroxol',
      manufacturer: 'Glenmark',
      category: 'Respiratory',
      form: DosageForm.SYRUP,
      strength: '100 mL',
      price: '118.00',
      reorder: 30,
      batches: [{ suffix: 'B1', daysOffset: 150, qty: 75, buy: '72.00' }]
    },
    {
      code: 'MED-INSULIN',
      name: 'Lantus Penfill',
      genericName: 'Insulin Glargine',
      manufacturer: 'Sanofi',
      category: 'Antidiabetic',
      form: DosageForm.INJECTION,
      strength: '100 IU/mL',
      price: '580.00',
      reorder: 20,
      batches: [{ suffix: 'B1', daysOffset: 15, qty: 14, buy: '420.00' }]
    }
  ];

  const medicines: { id: string; name: string; price: Prisma.Decimal; gst: Prisma.Decimal; batchId: string }[] = [];
  for (const m of medicineDefs) {
    const med = await prisma.medicine.upsert({
      where: { hospitalId_code: { hospitalId: hospital.id, code: m.code } },
      update: { unitPrice: decimal(m.price), reorderLevel: m.reorder },
      create: {
        hospitalId: hospital.id,
        code: m.code,
        name: m.name,
        genericName: m.genericName,
        manufacturer: m.manufacturer,
        category: m.category,
        dosageForm: m.form,
        strength: m.strength,
        unitPrice: decimal(m.price),
        gstPercent: decimal('5.00'),
        reorderLevel: m.reorder
      }
    });

    let primaryBatchId = '';
    for (const b of m.batches) {
      const batchNumber = `${m.code}-${b.suffix}`;
      const batch = await prisma.medicineBatch.upsert({
        where: { hospitalId_medicineId_batchNumber: { hospitalId: hospital.id, medicineId: med.id, batchNumber } },
        update: {},
        create: {
          hospitalId: hospital.id,
          medicineId: med.id,
          batchNumber,
          expiryDate: addDays(today, b.daysOffset),
          quantityReceived: b.qty,
          quantityAvailable: b.qty,
          purchasePrice: decimal(b.buy),
          sellingPrice: decimal(m.price)
        }
      });
      if (b.daysOffset > 0) {
        primaryBatchId = batch.id;
      }
    }
    medicines.push({ id: med.id, name: med.name, price: med.unitPrice, gst: med.gstPercent, batchId: primaryBatchId });
  }

  const supplierDefs = [
    { code: 'SUP-01', name: 'Medline Surgical Supplies Pvt Ltd', contact: 'Rajesh Gupta', phone: '+91-98201-44001', email: 'orders@medlinesurg.demo', address: 'MIDC Phase 2, Pune', gstin: '27AADCM1122G1Z1' },
    { code: 'SUP-02', name: 'Apex Hospital Consumables', contact: 'Sunita Kapoor', phone: '+91-98201-44002', email: 'sales@apexconsumables.demo', address: 'Peenya Industrial Estate, Bengaluru', gstin: '29AABCA7788H1Z9' },
    { code: 'SUP-03', name: 'VitalCare Diagnostics & Linen', contact: 'Mahesh Kulkarni', phone: '+91-98201-44003', email: 'supply@vitalcare.demo', address: 'Andheri East, Mumbai', gstin: '27AAACV9012M1Z3' }
  ];

  const supplierIds: string[] = [];
  for (const s of supplierDefs) {
    const sup = await prisma.supplier.upsert({
      where: { hospitalId_code: { hospitalId: hospital.id, code: s.code } },
      update: {},
      create: {
        hospitalId: hospital.id,
        code: s.code,
        name: s.name,
        contactPerson: s.contact,
        phone: s.phone,
        email: s.email,
        address: s.address,
        gstin: s.gstin
      }
    });
    supplierIds.push(sup.id);
  }

  const inventoryDefs = [
    { code: 'INV-GLOVE', name: 'Sterile Surgical Gloves (Pair)', cat: InventoryCategory.SURGICAL, unit: 'Box (50 Pairs)', stock: 45, reorder: 20, cost: '420.00' },
    { code: 'INV-SYR5', name: 'Disposable Syringe 5 mL', cat: InventoryCategory.CONSUMABLE, unit: 'Box (100 Pcs)', stock: 12, reorder: 25, cost: '360.00' },
    { code: 'INV-IVSET', name: 'IV Infusion Set', cat: InventoryCategory.CONSUMABLE, unit: 'Piece', stock: 180, reorder: 50, cost: '38.00' },
    { code: 'INV-N95', name: 'N95 Respirator Mask', cat: InventoryCategory.CONSUMABLE, unit: 'Box (20 Pcs)', stock: 8, reorder: 15, cost: '680.00' },
    { code: 'INV-OXMASK', name: 'Oxygen Non-Rebreather Mask', cat: InventoryCategory.EQUIPMENT, unit: 'Piece', stock: 34, reorder: 15, cost: '145.00' },
    { code: 'INV-LINEN', name: 'Hospital Bed Sheet Set (White)', cat: InventoryCategory.LINEN, unit: 'Set', stock: 65, reorder: 20, cost: '540.00' },
    { code: 'INV-GAUZE', name: 'Sterile Cotton Gauze Roll', cat: InventoryCategory.SURGICAL, unit: 'Roll', stock: 9, reorder: 20, cost: '95.00' },
    { code: 'INV-SUTURE', name: 'Vicryl Absorbable Suture 2-0', cat: InventoryCategory.SURGICAL, unit: 'Box (12 Pcs)', stock: 26, reorder: 10, cost: '2400.00' }
  ];

  const existingInvTxnCount = await prisma.inventoryTransaction.count({ where: { hospitalId: hospital.id } });
  const storeUserId = usersByRole.get(Role.INVENTORY_MANAGER)!;
  const medDeptId = departments.get('MED')!;

  for (let i = 0; i < inventoryDefs.length; i++) {
    const itemDef = inventoryDefs[i];
    const item = await prisma.inventoryItem.upsert({
      where: { hospitalId_code: { hospitalId: hospital.id, code: itemDef.code } },
      update: {},
      create: {
        hospitalId: hospital.id,
        code: itemDef.code,
        name: itemDef.name,
        category: itemDef.cat,
        unit: itemDef.unit,
        currentStock: itemDef.stock,
        reorderLevel: itemDef.reorder,
        unitCost: decimal(itemDef.cost),
        supplierId: supplierIds[i % supplierIds.length]
      }
    });

    if (existingInvTxnCount === 0) {
      const purchaseQty = itemDef.stock + 10;
      await prisma.inventoryTransaction.create({
        data: {
          hospitalId: hospital.id,
          itemId: item.id,
          supplierId: supplierIds[i % supplierIds.length],
          type: InventoryTxnType.PURCHASE,
          quantity: purchaseQty,
          unitCost: decimal(itemDef.cost),
          totalCost: decimal(itemDef.cost).mul(purchaseQty),
          referenceNo: `PO-${spec.uhidPrefix}-${pad(i + 1)}`,
          notes: 'Initial stock purchase',
          performedById: storeUserId,
          createdAt: addDays(now, -14 + i)
        }
      });
      await prisma.inventoryTransaction.create({
        data: {
          hospitalId: hospital.id,
          itemId: item.id,
          departmentId: medDeptId,
          type: InventoryTxnType.ISSUE,
          quantity: 10,
          unitCost: decimal(itemDef.cost),
          totalCost: decimal(itemDef.cost).mul(10),
          referenceNo: `ISS-${spec.uhidPrefix}-${pad(i + 1)}`,
          notes: 'Issued to General Medicine ward',
          performedById: storeUserId,
          createdAt: addDays(now, -5 + (i % 4))
        }
      });
    }
  }

  const existingAppointments = await prisma.appointment.count({ where: { hospitalId: hospital.id } });
  if (existingAppointments === 0) {
    const receptionistId = usersByRole.get(Role.RECEPTIONIST)!;
    const nurseId = usersByRole.get(Role.NURSE)!;
    const labTechId = usersByRole.get(Role.LAB_TECH)!;
    const pharmacistId = usersByRole.get(Role.PHARMACIST)!;
    const accountantId = usersByRole.get(Role.ACCOUNTANT)!;

    const slotTimes = ['09:30', '10:00', '10:30', '11:00', '11:30', '14:00', '14:30', '15:00'];
    const createdOpdVisits: { id: string; patientId: string; doctorId: string; fee: Prisma.Decimal; visitDate: Date }[] = [];

    for (let i = 0; i < 32; i++) {
      const dayOffset = i < 24 ? -28 + Math.floor((i * 28) / 24) : i < 29 ? 0 : 1;
      const apptDate = dateOnly(addDays(now, dayOffset));
      const doc = doctors[i % doctors.length];
      const pat = patients[i % patients.length];
      const slot = slotTimes[i % slotTimes.length];
      const [hh, mm] = slot.split(':').map(Number);
      const slotStartAt = new Date(Date.UTC(apptDate.getUTCFullYear(), apptDate.getUTCMonth(), apptDate.getUTCDate(), hh, mm));
      const slotEndAt = new Date(slotStartAt.getTime() + 15 * 60 * 1000);

      let status: AppointmentStatus = AppointmentStatus.COMPLETED;
      if (dayOffset === 0) {
        if (i === 24 || i === 25) status = AppointmentStatus.CHECKED_IN;
        else if (i === 26) status = AppointmentStatus.IN_CONSULTATION;
        else if (i === 27) status = AppointmentStatus.SCHEDULED;
        else status = AppointmentStatus.COMPLETED;
      } else if (dayOffset > 0) {
        status = AppointmentStatus.SCHEDULED;
      } else if (i % 9 === 0) {
        status = AppointmentStatus.CANCELLED;
      }

      const activeSlotKey =
        status === AppointmentStatus.CANCELLED ? null : `${doc.id}:${slotStartAt.toISOString()}`;

      const appt = await prisma.appointment.create({
        data: {
          hospitalId: hospital.id,
          patientId: pat.id,
          doctorId: doc.id,
          departmentId: doc.departmentId,
          appointmentDate: apptDate,
          slotTime: slot,
          slotStartAt,
          slotEndAt,
          activeSlotKey,
          status,
          reason: i % 3 === 0 ? 'Routine cardiac follow-up' : i % 3 === 1 ? 'Fever and seasonal cough' : 'Joint pain evaluation',
          createdById: receptionistId
        }
      });

      if (
        status === AppointmentStatus.COMPLETED ||
        status === AppointmentStatus.CHECKED_IN ||
        status === AppointmentStatus.IN_CONSULTATION
      ) {
        const tokenNumber = (await prisma.opdVisit.count({ where: { hospitalId: hospital.id, visitDate: apptDate } })) + 1;
        const opdStatus =
          status === AppointmentStatus.CHECKED_IN
            ? OpdStatus.WAITING
            : status === AppointmentStatus.IN_CONSULTATION
              ? OpdStatus.IN_CONSULTATION
              : OpdStatus.COMPLETED;

        const opd = await prisma.opdVisit.create({
          data: {
            hospitalId: hospital.id,
            patientId: pat.id,
            doctorId: doc.id,
            appointmentId: appt.id,
            tokenNumber,
            visitDate: apptDate,
            status: opdStatus,
            vitals: {
              bpSystolic: 118 + (i % 25),
              bpDiastolic: 76 + (i % 14),
              pulse: 72 + (i % 18),
              temperature: 98.4 + (i % 3) * 0.6,
              spo2: 97 + (i % 3),
              weight: 62 + (i % 20)
            },
            chiefComplaint: appt.reason,
            symptoms: opdStatus === OpdStatus.WAITING ? null : 'Mild fatigue, intermittent discomfort over 3 days',
            diagnosis: opdStatus === OpdStatus.COMPLETED ? 'Essential hypertension / Upper respiratory tract infection' : null,
            clinicalNotes: opdStatus === OpdStatus.COMPLETED ? 'Advise low-sodium diet, adequate hydration, and scheduled follow-up.' : null,
            followUpDate: opdStatus === OpdStatus.COMPLETED ? addDays(apptDate, 14) : null,
            consultationFee: doc.consultationFee,
            checkedInAt: slotStartAt,
            startedAt: opdStatus !== OpdStatus.WAITING ? slotStartAt : null,
            completedAt: opdStatus === OpdStatus.COMPLETED ? slotEndAt : null
          }
        });
        createdOpdVisits.push({ id: opd.id, patientId: pat.id, doctorId: doc.id, fee: doc.consultationFee, visitDate: apptDate });
      }
    }

    for (let i = 0; i < Math.min(8, createdOpdVisits.length); i++) {
      const visit = createdOpdVisits[i];
      const med1 = medicines[i % medicines.length];
      const med2 = medicines[(i + 2) % medicines.length];
      const isDispensed = i < 5;

      const prescription = await prisma.prescription.create({
        data: {
          hospitalId: hospital.id,
          opdVisitId: visit.id,
          patientId: visit.patientId,
          doctorId: visit.doctorId,
          notes: 'Take after meals with warm water',
          status: isDispensed ? PrescriptionStatus.DISPENSED : PrescriptionStatus.PENDING,
          items: {
            create: [
              {
                hospitalId: hospital.id,
                medicineId: med1.id,
                medicineName: med1.name,
                dosage: '1 tab',
                frequency: 'BD (Twice daily)',
                durationDays: 5,
                quantityPrescribed: 10,
                quantityDispensed: isDispensed ? 10 : 0,
                instructions: 'After breakfast and dinner'
              },
              {
                hospitalId: hospital.id,
                medicineId: med2.id,
                medicineName: med2.name,
                dosage: '1 tab',
                frequency: 'OD (Once daily)',
                durationDays: 10,
                quantityPrescribed: 10,
                quantityDispensed: isDispensed ? 10 : 0,
                instructions: 'At bedtime'
              }
            ]
          }
        }
      });

      if (isDispensed && med1.batchId && med2.batchId) {
        const line1Total = med1.price.mul(10).mul(decimal('1.05')).toDecimalPlaces(2);
        const line2Total = med2.price.mul(10).mul(decimal('1.05')).toDecimalPlaces(2);
        const dispenseTotal = line1Total.add(line2Total);

        await prisma.pharmacyDispense.create({
          data: {
            hospitalId: hospital.id,
            dispenseNumber: `DISP-${spec.uhidPrefix}-${pad(i + 1)}`,
            patientId: visit.patientId,
            prescriptionId: prescription.id,
            dispensedById: pharmacistId,
            totalAmount: dispenseTotal,
            dispensedAt: visit.visitDate,
            items: {
              create: [
                {
                  hospitalId: hospital.id,
                  medicineId: med1.id,
                  batchId: med1.batchId,
                  quantity: 10,
                  unitPrice: med1.price,
                  gstPercent: med1.gst,
                  lineTotal: line1Total
                },
                {
                  hospitalId: hospital.id,
                  medicineId: med2.id,
                  batchId: med2.batchId,
                  quantity: 10,
                  unitPrice: med2.price,
                  gstPercent: med2.gst,
                  lineTotal: line2Total
                }
              ]
            }
          }
        });
      }
    }

    for (let i = 0; i < 12; i++) {
      const pat = patients[i % patients.length];
      const doc = doctors[i % doctors.length];
      const test1 = labTests[i % labTests.length];
      const test2 = labTests[(i + 1) % labTests.length];
      const statuses: LabOrderStatus[] = [
        LabOrderStatus.COMPLETED,
        LabOrderStatus.COMPLETED,
        LabOrderStatus.COMPLETED,
        LabOrderStatus.PROCESSING,
        LabOrderStatus.SAMPLE_COLLECTED,
        LabOrderStatus.ORDERED
      ];
      const status = statuses[i % statuses.length];
      const orderedAt = addDays(now, -12 + i);

      await prisma.labOrder.create({
        data: {
          hospitalId: hospital.id,
          orderNumber: `LAB-${spec.uhidPrefix}-${pad(i + 1)}`,
          patientId: pat.id,
          doctorId: doc.id,
          opdVisitId: i < createdOpdVisits.length ? createdOpdVisits[i].id : null,
          status,
          priority: i % 4 === 0 ? LabPriority.URGENT : LabPriority.ROUTINE,
          clinicalNotes: 'Routine diagnostic panel',
          orderedAt,
          sampleCollectedAt: status !== LabOrderStatus.ORDERED ? addDays(orderedAt, 0) : null,
          completedAt: status === LabOrderStatus.COMPLETED ? addDays(orderedAt, 0) : null,
          collectedById: status !== LabOrderStatus.ORDERED ? labTechId : null,
          verifiedById: status === LabOrderStatus.COMPLETED ? labTechId : null,
          items: {
            create: [
              {
                hospitalId: hospital.id,
                testCatalogId: test1.id,
                testName: test1.name,
                price: test1.price,
                unit: test1.unit,
                referenceRange: test1.ref,
                resultValue: status === LabOrderStatus.COMPLETED ? (i % 2 === 0 ? '14.2' : '235.0') : null,
                numericResult: status === LabOrderStatus.COMPLETED ? decimal(i % 2 === 0 ? '14.2' : '235.0') : null,
                isAbnormal: status === LabOrderStatus.COMPLETED && i % 2 !== 0,
                abnormalFlag:
                  status === LabOrderStatus.COMPLETED && i % 2 !== 0 ? AbnormalFlag.HIGH : AbnormalFlag.NORMAL,
                enteredById: status === LabOrderStatus.COMPLETED ? labTechId : null,
                enteredAt: status === LabOrderStatus.COMPLETED ? orderedAt : null
              },
              {
                hospitalId: hospital.id,
                testCatalogId: test2.id,
                testName: test2.name,
                price: test2.price,
                unit: test2.unit,
                referenceRange: test2.ref,
                resultValue: status === LabOrderStatus.COMPLETED ? '92.5' : null,
                numericResult: status === LabOrderStatus.COMPLETED ? decimal('92.5') : null,
                isAbnormal: false,
                abnormalFlag: AbnormalFlag.NORMAL,
                enteredById: status === LabOrderStatus.COMPLETED ? labTechId : null,
                enteredAt: status === LabOrderStatus.COMPLETED ? orderedAt : null
              }
            ]
          }
        }
      });
    }

    for (let i = 0; i < 9; i++) {
      const isAdmitted = i < 5;
      const bed = allBeds[i];
      const pat = patients[10 + i];
      const doc = doctors[i % doctors.length];
      const admittedAt = addDays(now, isAdmitted ? -(i + 1) : -(18 - i));
      const dischargedAt = isAdmitted ? null : addDays(admittedAt, 3);

      const admission = await prisma.admission.create({
        data: {
          hospitalId: hospital.id,
          admissionNumber: `IPD-${spec.uhidPrefix}-${pad(i + 1)}`,
          patientId: pat.id,
          doctorId: doc.id,
          bedId: bed.id,
          activeBedId: isAdmitted ? bed.id : null,
          status: isAdmitted ? 'ADMITTED' : 'DISCHARGED',
          admittedAt,
          dischargedAt,
          admissionReason: i % 2 === 0 ? 'Acute chest observation and monitoring' : 'Post-operative orthopedic recovery',
          initialDiagnosis: i % 2 === 0 ? 'Unstable angina observation' : 'Total knee arthroplasty recovery',
          dischargeSummary: isAdmitted ? null : 'Patient stabilized, vitals within normal limits, discharged with oral medication.',
          dischargeInstructions: isAdmitted ? null : 'Follow up in OPD after 7 days; avoid strenuous activity.',
          bedDaysBilled: isAdmitted ? 0 : 3,
          createdById: receptionistId
        }
      });

      if (isAdmitted) {
        await prisma.bed.update({
          where: { id: bed.id },
          data: { status: BedStatus.OCCUPIED }
        });
      }

      await prisma.admissionNote.createMany({
        data: [
          {
            hospitalId: hospital.id,
            admissionId: admission.id,
            authorId: doc.userId,
            noteType: NoteType.DOCTOR_ROUND,
            note: 'Patient alert and oriented. Continue prescribed IV antibiotics and monitor vitals 6-hourly.',
            recordedAt: admittedAt
          },
          {
            hospitalId: hospital.id,
            admissionId: admission.id,
            authorId: nurseId,
            noteType: NoteType.NURSING,
            note: 'Vitals recorded, IV line patent, patient comfortable and resting.',
            recordedAt: addDays(admittedAt, 1)
          }
        ]
      });

      await prisma.patientVitals.create({
        data: {
          hospitalId: hospital.id,
          patientId: pat.id,
          admissionId: admission.id,
          recordedById: nurseId,
          bpSystolic: 122 + i,
          bpDiastolic: 78 + (i % 8),
          pulse: 76 + i,
          temperature: decimal('98.6'),
          spo2: 98,
          respiratoryRate: 16,
          weight: decimal('68.5'),
          recordedAt: addDays(admittedAt, 1)
        }
      });
    }

    for (let i = 0; i < 16; i++) {
      const pat = patients[i % patients.length];
      const issuedAt = addDays(now, -26 + Math.floor((i * 26) / 16));
      const consultPrice = decimal(i % 2 === 0 ? '800.00' : '1000.00');
      const labPrice = decimal(i % 3 === 0 ? '1300.00' : '650.00');
      const pharmPrice = decimal(i % 2 === 0 ? '420.00' : '290.00');
      const bedPrice = i % 4 === 0 ? decimal('4500.00') : decimal('0.00');
      const subtotal = consultPrice.add(labPrice).add(pharmPrice).add(bedPrice);
      const discount = i % 5 === 0 ? decimal('150.00') : decimal('0.00');
      const taxAmount = subtotal.sub(discount).mul(decimal('0.05')).toDecimalPlaces(2);
      const totalAmount = subtotal.sub(discount).add(taxAmount);

      let status: InvoiceStatus = InvoiceStatus.PAID;
      let paidAmount = totalAmount;
      if (i >= 13) {
        status = InvoiceStatus.ISSUED;
        paidAmount = decimal('0.00');
      } else if (i >= 10) {
        status = InvoiceStatus.PARTIALLY_PAID;
        paidAmount = totalAmount.div(2).toDecimalPlaces(2);
      }
      const balanceAmount = totalAmount.sub(paidAmount);

      const itemsData: {
        hospitalId: string;
        category: ChargeCategory;
        description: string;
        quantity: number;
        unitPrice: Prisma.Decimal;
        taxPercent: Prisma.Decimal;
        lineTotal: Prisma.Decimal;
      }[] = [
        {
          hospitalId: hospital.id,
          category: ChargeCategory.CONSULTATION,
          description: 'Specialist OPD Consultation',
          quantity: 1,
          unitPrice: consultPrice,
          taxPercent: decimal('0.00'),
          lineTotal: consultPrice
        },
        {
          hospitalId: hospital.id,
          category: ChargeCategory.LAB,
          description: 'Diagnostic Laboratory Panel',
          quantity: 1,
          unitPrice: labPrice,
          taxPercent: decimal('0.00'),
          lineTotal: labPrice
        },
        {
          hospitalId: hospital.id,
          category: ChargeCategory.PHARMACY,
          description: 'Dispensed Prescription Medicines',
          quantity: 1,
          unitPrice: pharmPrice,
          taxPercent: decimal('5.00'),
          lineTotal: pharmPrice
        }
      ];

      if (bedPrice.gt(0)) {
        itemsData.push({
          hospitalId: hospital.id,
          category: ChargeCategory.BED,
          description: 'Inpatient Ward Bed Charges (3 Days)',
          quantity: 3,
          unitPrice: decimal('1500.00'),
          taxPercent: decimal('0.00'),
          lineTotal: bedPrice
        });
      }

      const invoice = await prisma.invoice.create({
        data: {
          hospitalId: hospital.id,
          invoiceNumber: `INV-${spec.uhidPrefix}-${year}-${pad(i + 1)}`,
          patientId: pat.id,
          opdVisitId: i < createdOpdVisits.length ? createdOpdVisits[i].id : null,
          status,
          subtotal,
          discountAmount: discount,
          taxPercent: decimal('5.00'),
          taxAmount,
          totalAmount,
          paidAmount,
          balanceAmount,
          issuedAt,
          dueDate: addDays(issuedAt, 7),
          createdById: accountantId,
          items: { create: itemsData }
        }
      });

      if (paidAmount.gt(0)) {
        const methods: PaymentMethod[] = [PaymentMethod.CASH, PaymentMethod.UPI_DEMO, PaymentMethod.CARD_DEMO];
        const method = methods[i % methods.length];
        await prisma.payment.create({
          data: {
            hospitalId: hospital.id,
            invoiceId: invoice.id,
            receiptNumber: `RCPT-${spec.uhidPrefix}-${year}-${pad(i + 1)}`,
            amount: paidAmount,
            method,
            referenceNumber: method === PaymentMethod.CASH ? null : `DEMO-${pad(7000 + i)}`,
            notes: method === PaymentMethod.CASH ? 'Cash settlement at counter' : 'Demo digital payment',
            receivedById: accountantId,
            paidAt: issuedAt
          }
        });
      }
    }
  }
}

async function main() {
  const demoPassword = process.env.DEMO_USER_PASSWORD || process.env.DEMO_PASSWORD || 'DemoPass@2026!';
  const rounds = Number(process.env.BCRYPT_ROUNDS || 10);
  const passwordHash = await bcrypt.hash(demoPassword, rounds);
  const now = new Date();

  await prisma.user.upsert({
    where: { email: 'superadmin@hims.demo' },
    update: { fullName: 'Platform Super Admin', role: Role.SUPER_ADMIN, hospitalId: null, isActive: true },
    create: {
      email: 'superadmin@hims.demo',
      passwordHash,
      fullName: 'Platform Super Admin',
      phone: '+91-98000-00001',
      role: Role.SUPER_ADMIN,
      hospitalId: null
    }
  });

  for (const spec of HOSPITAL_SPECS) {
    await seedHospital(spec, passwordHash, now);
  }

  console.log('Seed completed successfully for Hospital A, Hospital B, and Super Admin.');
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
