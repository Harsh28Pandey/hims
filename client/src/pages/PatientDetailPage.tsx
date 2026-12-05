import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, BedDouble, Calendar, FileText, FlaskConical, IndianRupee, Stethoscope } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ErrorState, LoadingState, StatusBadge } from '../components/ui';

interface PatientDetail {
  id: string;
  uhid: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: string;
  bloodGroup: string | null;
  phone: string;
  email: string | null;
  address: string;
  city: string | null;
  state: string | null;
  allergies: string | null;
  chronicConditions: string | null;
  emergencyContactName: string;
  emergencyContactPhone: string;
  emergencyContactRelation: string;
  appointments: {
    id: string;
    appointmentDate: string;
    slotTime: string;
    status: string;
    reason: string | null;
    doctor: { user: { fullName: string } };
    department: { name: string };
  }[];
  opdVisits: {
    id: string;
    visitDate: string;
    tokenNumber: number;
    status: string;
    diagnosis: string | null;
    doctor: { user: { fullName: string } };
    prescriptions: { id: string; items: { id: string; medicineName: string; dosage: string; frequency: string }[] }[];
  }[];
  admissions: {
    id: string;
    admissionNumber: string;
    status: string;
    admittedAt: string;
    dischargedAt: string | null;
    admissionReason: string;
    bed: { bedNumber: string; room: { roomNumber: string; ward: { name: string } } };
    doctor: { user: { fullName: string } };
  }[];
  labOrders: {
    id: string;
    orderNumber: string;
    status: string;
    orderedAt: string;
    items: { id: string; testName: string; resultValue: string | null; abnormalFlag: string }[];
  }[];
  invoices: {
    id: string;
    invoiceNumber: string;
    status: string;
    totalAmount: string;
    paidAmount: string;
    balanceAmount: string;
    createdAt: string;
  }[];
}

export default function PatientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [tab, setTab] = useState<'appointments' | 'opd' | 'admissions' | 'labs' | 'invoices'>('appointments');

  const { data: patient, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['patient-detail', id],
    enabled: Boolean(id),
    queryFn: () => apiRequest<PatientDetail>(`/patients/${id}`)
  });

  if (isLoading) return <LoadingState label="Loading patient medical history..." />;
  if (isError || !patient) {
    return <ErrorState message={error instanceof Error ? error.message : 'Patient not found'} onRetry={() => refetch()} />;
  }

  return (
    <div className="space-y-6">
      <Link to="/app/patients" className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:underline">
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Patient Registry
      </Link>

      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-block rounded-lg bg-sky-50 px-2.5 py-1 font-mono text-xs font-bold text-sky-700 border border-sky-200">
              {patient.uhid}
            </span>
            <h1 className="mt-2 text-2xl font-bold text-slate-900">
              {patient.firstName} {patient.lastName}
            </h1>
            <p className="text-sm text-slate-600">
              {patient.gender} · Blood Group: {patient.bloodGroup || 'N/A'} · DOB: {patient.dateOfBirth.slice(0, 10)}
            </p>
          </div>
          <div className="text-sm text-slate-600 space-y-1">
            <div><strong className="text-slate-800">Phone:</strong> {patient.phone}</div>
            <div><strong className="text-slate-800">Email:</strong> {patient.email || '—'}</div>
            <div><strong className="text-slate-800">Address:</strong> {patient.address}</div>
          </div>
        </div>

        <div className="mt-5 grid sm:grid-cols-3 gap-4 border-t border-slate-200 pt-4 text-xs">
          <div className="rounded-xl bg-rose-50/70 border border-rose-200 p-3">
            <div className="font-semibold text-rose-800">Allergies</div>
            <div className="mt-1 text-rose-900">{patient.allergies || 'None reported'}</div>
          </div>
          <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-3">
            <div className="font-semibold text-amber-800">Chronic Conditions</div>
            <div className="mt-1 text-amber-900">{patient.chronicConditions || 'None reported'}</div>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
            <div className="font-semibold text-slate-800">Emergency Contact</div>
            <div className="mt-1 text-slate-700">
              {patient.emergencyContactName} ({patient.emergencyContactRelation}) · {patient.emergencyContactPhone}
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { key: 'appointments', label: `Appointments (${patient.appointments.length})`, icon: <Calendar className="h-3.5 w-3.5" /> },
          { key: 'opd', label: `OPD Visits (${patient.opdVisits.length})`, icon: <Stethoscope className="h-3.5 w-3.5" /> },
          { key: 'admissions', label: `IPD Admissions (${patient.admissions.length})`, icon: <BedDouble className="h-3.5 w-3.5" /> },
          { key: 'labs', label: `Lab Orders (${patient.labOrders.length})`, icon: <FlaskConical className="h-3.5 w-3.5" /> },
          { key: 'invoices', label: `Invoices (${patient.invoices.length})`, icon: <IndianRupee className="h-3.5 w-3.5" /> }
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key as typeof tab)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold border transition-colors ${
              tab === item.key
                ? 'bg-sky-600 text-white border-sky-600'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        {tab === 'appointments' && (
          <div className="space-y-3">
            {patient.appointments.map((a) => (
              <div key={a.id} className="rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-900 text-sm">
                    {a.doctor.user.fullName} · {a.department.name}
                  </div>
                  <div className="text-xs text-slate-500">
                    {a.appointmentDate.slice(0, 10)} at {a.slotTime} · {a.reason || 'Consultation'}
                  </div>
                </div>
                <StatusBadge status={a.status} />
              </div>
            ))}
            {patient.appointments.length === 0 && <p className="text-sm text-slate-500">No appointments recorded.</p>}
          </div>
        )}

        {tab === 'opd' && (
          <div className="space-y-3">
            {patient.opdVisits.map((v) => (
              <div key={v.id} className="rounded-xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-semibold text-slate-900">
                    Token #{v.tokenNumber} · {v.doctor.user.fullName}
                  </div>
                  <StatusBadge status={v.status} />
                </div>
                <div className="text-xs text-slate-600">
                  Date: {v.visitDate.slice(0, 10)} · Diagnosis: {v.diagnosis || 'Pending'}
                </div>
                {v.prescriptions.length > 0 && (
                  <div className="rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700 flex items-start gap-2">
                    <FileText className="h-4 w-4 text-sky-600 shrink-0 mt-0.5" />
                    <div>
                      {v.prescriptions.flatMap((p) => p.items).map((it) => `${it.medicineName} (${it.dosage}, ${it.frequency})`).join(' · ')}
                    </div>
                  </div>
                )}
              </div>
            ))}
            {patient.opdVisits.length === 0 && <p className="text-sm text-slate-500">No OPD visits recorded.</p>}
          </div>
        )}

        {tab === 'admissions' && (
          <div className="space-y-3">
            {patient.admissions.map((ad) => (
              <div key={ad.id} className="rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-900 text-sm">
                    {ad.admissionNumber} · {ad.bed.room.ward.name} / {ad.bed.bedNumber}
                  </div>
                  <div className="text-xs text-slate-500">
                    Doctor: {ad.doctor.user.fullName} · Reason: {ad.admissionReason}
                  </div>
                </div>
                <StatusBadge status={ad.status} />
              </div>
            ))}
            {patient.admissions.length === 0 && <p className="text-sm text-slate-500">No IPD admissions recorded.</p>}
          </div>
        )}

        {tab === 'labs' && (
          <div className="space-y-3">
            {patient.labOrders.map((lo) => (
              <div key={lo.id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="font-semibold text-sm text-slate-900">{lo.orderNumber}</div>
                  <StatusBadge status={lo.status} />
                </div>
                <div className="space-y-1 text-xs text-slate-600">
                  {lo.items.map((it) => (
                    <div key={it.id} className="flex items-center justify-between">
                      <span>{it.testName}</span>
                      <span>
                        {it.resultValue || 'Pending'} <StatusBadge status={it.abnormalFlag} />
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {patient.labOrders.length === 0 && <p className="text-sm text-slate-500">No lab orders recorded.</p>}
          </div>
        )}

        {tab === 'invoices' && (
          <div className="space-y-3">
            {patient.invoices.map((inv) => (
              <div key={inv.id} className="rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-sm text-slate-900">{inv.invoiceNumber}</div>
                  <div className="text-xs text-slate-500">
                    Total: ₹{Number(inv.totalAmount).toLocaleString('en-IN')} · Paid: ₹{Number(inv.paidAmount).toLocaleString('en-IN')} · Balance: ₹{Number(inv.balanceAmount).toLocaleString('en-IN')}
                  </div>
                </div>
                <StatusBadge status={inv.status} />
              </div>
            ))}
            {patient.invoices.length === 0 && <p className="text-sm text-slate-500">No invoices recorded.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
