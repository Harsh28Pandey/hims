import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Calendar, FileDown, FileText, FlaskConical, IndianRupee, ShieldAlert, User } from 'lucide-react';
import { apiRequest, downloadAuthorizedFile } from '../lib/api';
import { ErrorState, LoadingState, StatusBadge } from '../components/ui';

interface PortalData {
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
  }[];
  prescriptions: {
    id: string;
    opdVisitId: string | null;
    createdAt: string;
    status: string;
    doctor: { user: { fullName: string } };
    items: { id: string; medicineName: string; dosage: string; frequency: string; durationDays: number }[];
  }[];
  labOrders: {
    id: string;
    orderNumber: string;
    status: string;
    orderedAt: string;
    items: { id: string; testName: string; resultValue: string | null; unit: string; abnormalFlag: string }[];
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

export default function PatientPortalPage() {
  const [tab, setTab] = useState<'profile' | 'appointments' | 'prescriptions' | 'labs' | 'bills'>('profile');

  const { data: p, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['patient-portal-me'],
    queryFn: () => apiRequest<PortalData>('/patients/me/portal')
  });

  if (isLoading) return <LoadingState label="Loading your health portal..." />;
  if (isError || !p) {
    return <ErrorState message={error instanceof Error ? error.message : 'Unable to load portal'} onRetry={() => refetch()} />;
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="inline-block rounded-lg bg-sky-50 border border-sky-200 px-2.5 py-0.5 font-mono text-xs font-bold text-sky-700">
            {p.uhid}
          </span>
          <h1 className="mt-2 text-2xl font-bold text-slate-900">
            {p.firstName} {p.lastName} — Patient Health Portal
          </h1>
          <p className="text-xs text-slate-500">
            {p.gender} · Blood Group: {p.bloodGroup || 'N/A'} · DOB: {p.dateOfBirth.slice(0, 10)} · {p.phone}
          </p>
        </div>
        <Link
          to="/app/appointments"
          className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700"
        >
          <Calendar className="h-4 w-4" />
          Book / Manage Appointments
        </Link>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { key: 'profile', label: 'My Profile', icon: <User className="h-3.5 w-3.5" /> },
          { key: 'appointments', label: `Appointments (${p.appointments.length})`, icon: <Calendar className="h-3.5 w-3.5" /> },
          { key: 'prescriptions', label: `Prescriptions (${p.prescriptions.length})`, icon: <FileText className="h-3.5 w-3.5" /> },
          { key: 'labs', label: `Lab Reports (${p.labOrders.length})`, icon: <FlaskConical className="h-3.5 w-3.5" /> },
          { key: 'bills', label: `Bills & Receipts (${p.invoices.length})`, icon: <IndianRupee className="h-3.5 w-3.5" /> }
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key as typeof tab)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold border ${
              tab === item.key ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-slate-700 border-slate-200'
            }`}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        {tab === 'profile' && (
          <div className="grid sm:grid-cols-2 gap-4 text-sm">
            <div className="rounded-xl border border-slate-200 p-4 space-y-1.5">
              <div className="text-xs font-bold uppercase text-slate-500">Contact & Demographics</div>
              <div><strong>Email:</strong> {p.email || '—'}</div>
              <div><strong>Phone:</strong> {p.phone}</div>
              <div><strong>Address:</strong> {p.address}</div>
            </div>
            <div className="rounded-xl border border-slate-200 p-4 space-y-1.5">
              <div className="text-xs font-bold uppercase text-slate-500">Medical Alerts & Emergency</div>
              <div className="flex items-center gap-1.5 text-rose-700 font-medium">
                <ShieldAlert className="h-4 w-4" />
                <span>Allergies: {p.allergies || 'None reported'}</span>
              </div>
              <div><strong>Chronic Conditions:</strong> {p.chronicConditions || 'None reported'}</div>
              <div>
                <strong>Emergency Contact:</strong> {p.emergencyContactName} ({p.emergencyContactRelation}) · {p.emergencyContactPhone}
              </div>
            </div>
          </div>
        )}

        {tab === 'appointments' && (
          <div className="space-y-3">
            {p.appointments.map((a) => (
              <div key={a.id} className="rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-sm text-slate-900">{a.doctor.user.fullName} · {a.department.name}</div>
                  <div className="text-xs text-slate-500">{a.appointmentDate.slice(0, 10)} at {a.slotTime} · {a.reason || 'Consultation'}</div>
                </div>
                <StatusBadge status={a.status} />
              </div>
            ))}
          </div>
        )}

        {tab === 'prescriptions' && (
          <div className="space-y-3">
            {p.prescriptions.map((rx) => (
              <div key={rx.id} className="rounded-xl border border-slate-200 p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-slate-900">
                    {rx.doctor.user.fullName} · {rx.createdAt.slice(0, 10)}
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={rx.status} />
                    {rx.opdVisitId && (
                      <button
                        type="button"
                        onClick={() => downloadAuthorizedFile(`/opd/${rx.opdVisitId}/prescription-pdf`, `rx-${p.uhid}.pdf`)}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700"
                      >
                        <FileDown className="h-3.5 w-3.5" />
                        Prescription PDF
                      </button>
                    )}
                  </div>
                </div>
                <div className="text-xs text-slate-600 space-y-1">
                  {rx.items.map((it) => (
                    <div key={it.id}>• {it.medicineName} — {it.dosage}, {it.frequency} for {it.durationDays} days</div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'labs' && (
          <div className="space-y-3">
            {p.labOrders.map((lo) => (
              <div key={lo.id} className="rounded-xl border border-slate-200 p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-sm text-slate-900">
                    {lo.orderNumber} · Ordered {lo.orderedAt.slice(0, 10)}
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={lo.status} />
                    {lo.status === 'COMPLETED' && (
                      <button
                        type="button"
                        onClick={() => downloadAuthorizedFile(`/lab/orders/${lo.id}/report-pdf`, `lab-${lo.orderNumber}.pdf`)}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-700"
                      >
                        <FileDown className="h-3.5 w-3.5" />
                        Report PDF
                      </button>
                    )}
                  </div>
                </div>
                <div className="text-xs text-slate-600 space-y-1">
                  {lo.items.map((it) => (
                    <div key={it.id} className="flex items-center justify-between">
                      <span>{it.testName}</span>
                      <span>
                        {it.resultValue ? `${it.resultValue} ${it.unit}` : 'Pending'} <StatusBadge status={it.abnormalFlag} />
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'bills' && (
          <div className="space-y-3">
            {p.invoices.map((inv) => (
              <div key={inv.id} className="rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-mono font-semibold text-sm text-sky-700">{inv.invoiceNumber}</div>
                  <div className="text-xs text-slate-600">
                    Total: ₹{Number(inv.totalAmount).toFixed(2)} · Paid: ₹{Number(inv.paidAmount).toFixed(2)} · Balance: ₹{Number(inv.balanceAmount).toFixed(2)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={inv.status} />
                  <button
                    type="button"
                    onClick={() => downloadAuthorizedFile(`/billing/invoices/${inv.id}/pdf`, `invoice-${inv.invoiceNumber}.pdf`)}
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-700"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    Receipt PDF
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
