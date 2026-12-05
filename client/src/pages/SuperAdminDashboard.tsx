import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Building2, Calendar, IndianRupee, ShieldCheck, Stethoscope, Users } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiRequest } from '../lib/api';
import { ErrorState, LoadingState, StatCard, StatusBadge } from '../components/ui';

interface PlatformStats {
  totalHospitals: number;
  activeHospitals: number;
  suspendedHospitals: number;
  totalStaffUsers: number;
  totalDoctors: number;
  totalAppointments: number;
  totalPlatformRevenue: number;
  hospitalsOverview: {
    id: string;
    code: string;
    name: string;
    city: string;
    status: string;
    usersCount: number;
    departmentsCount: number;
    doctorsCount: number;
    appointmentsCount: number;
    bedsCount: number;
    revenue: number;
  }[];
}

export default function SuperAdminDashboard() {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['super-admin-stats'],
    queryFn: () => apiRequest<PlatformStats>('/super-admin/stats')
  });

  if (isLoading) return <LoadingState label="Loading platform analytics..." />;
  if (isError || !data) {
    return <ErrorState message={error instanceof Error ? error.message : 'Failed to load stats'} onRetry={() => refetch()} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Platform Overview</h1>
          <p className="text-sm text-slate-500">
            Multi-tenant hospital administration & aggregate platform telemetry (patient clinical records restricted).
          </p>
        </div>
        <Link
          to="/app/super-admin/hospitals"
          className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700"
        >
          Manage Hospitals
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total Hospitals"
          value={data.totalHospitals}
          subtext={`${data.activeHospitals} active · ${data.suspendedHospitals} suspended`}
          icon={<Building2 className="h-5 w-5" />}
          tone="sky"
        />
        <StatCard
          label="Hospital Staff & Doctors"
          value={data.totalStaffUsers}
          subtext={`${data.totalDoctors} registered doctors`}
          icon={<Stethoscope className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          label="Platform Appointments"
          value={data.totalAppointments}
          subtext="Aggregate cross-hospital volume"
          icon={<Calendar className="h-5 w-5" />}
          tone="teal"
        />
        <StatCard
          label="Platform Revenue (INR)"
          value={`₹${data.totalPlatformRevenue.toLocaleString('en-IN')}`}
          subtext="Collected payments aggregate"
          icon={<IndianRupee className="h-5 w-5" />}
          tone="emerald"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900 mb-4">Revenue by Hospital (₹)</h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.hospitalsOverview}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="code" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="revenue" fill="#0284c7" radius={[8, 8, 0, 0]} name="Revenue (₹)" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900 mb-4">Tenant Footprint</h2>
          <div className="space-y-3">
            {data.hospitalsOverview.map((h) => (
              <div key={h.id} className="rounded-xl border border-slate-200 p-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-sky-700">{h.code}</span>
                    <StatusBadge status={h.status} />
                  </div>
                  <div className="font-semibold text-slate-900 truncate mt-0.5">{h.name}</div>
                  <div className="text-xs text-slate-500">
                    {h.city} · {h.departmentsCount} Depts · {h.doctorsCount} Doctors · {h.bedsCount} Beds
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-bold text-slate-900">₹{h.revenue.toLocaleString('en-IN')}</div>
                  <div className="text-xs text-slate-500 flex items-center justify-end gap-1 mt-0.5">
                    <Users className="h-3.5 w-3.5" />
                    {h.usersCount} users
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-sky-100 bg-sky-50/70 p-4 flex items-center gap-3 text-xs text-sky-900">
        <ShieldCheck className="h-5 w-5 text-sky-600 shrink-0" />
        <span>
          Privacy enforcement active: Super Admin has zero access to patient UHIDs, diagnoses, prescriptions, lab results, or clinical records.
        </span>
      </div>
    </div>
  );
}
