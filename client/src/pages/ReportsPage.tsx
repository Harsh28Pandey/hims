import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BedDouble, Calendar, FileDown, FileSpreadsheet, FlaskConical, IndianRupee, Pill, Users } from 'lucide-react';
import { apiRequest, downloadAuthorizedFile } from '../lib/api';
import { ErrorState, LoadingState, StatCard } from '../components/ui';

interface ReportAnalytics {
  range: { from: string; to: string };
  revenue: {
    totalBilled: number;
    totalCollected: number;
    totalOutstanding: number;
    paymentsCount: number;
    dailySeries: { date: string; amount: number }[];
  };
  patients: { newRegistrations: number; totalActive: number };
  appointments: { total: number; byStatus: { status: string; count: number }[] };
  occupancy: { totalBeds: number; occupiedBeds: number; occupancyRatePercent: number; admissionsInRange: number };
  lab: { totalOrders: number; completedOrders: number; abnormalFindings: number };
  pharmacy: { dispensesCount: number; pharmacyRevenue: number; lowStockMedicinesCount: number };
  inventory: { transactionsCount: number; purchaseSpend: number; lowStockInventoryCount: number };
}

function defaultDates() {
  const now = new Date();
  const from = new Date(now.getTime() - 29 * 86400000);
  return { from: from.toISOString().slice(0, 10), to: now.toISOString().slice(0, 10) };
}

export default function ReportsPage() {
  const defaults = defaultDates();
  const [from, setFrom] = useState(defaults.from);
  const [to, setTo] = useState(defaults.to);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['reports-analytics', from, to],
    queryFn: () => apiRequest<ReportAnalytics>(`/reports/analytics?from=${from}&to=${to}`)
  });

  if (isLoading) return <LoadingState label="Generating date-range analytics..." />;
  if (isError || !data) {
    return <ErrorState message={error instanceof Error ? error.message : 'Failed to load reports'} onRetry={() => refetch()} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Reports & Analytics</h1>
          <p className="text-sm text-slate-500">Live date-range hospital metrics with authorized CSV and PDF exports.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs" />
          <span className="text-xs text-slate-500">to</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs" />
          <button
            type="button"
            onClick={() => downloadAuthorizedFile(`/reports/export/csv?from=${from}&to=${to}`, `hims-report-${from}-to-${to}.csv`)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => downloadAuthorizedFile(`/reports/export/pdf?from=${from}&to=${to}`, `hims-report-${from}-to-${to}.pdf`)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-700"
          >
            <FileDown className="h-4 w-4" />
            Export PDF
          </button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          label="Revenue Collected"
          value={`₹${data.revenue.totalCollected.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          subtext={`Billed: ₹${data.revenue.totalBilled.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · Due: ₹${data.revenue.totalOutstanding.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          icon={<IndianRupee className="h-5 w-5" />}
          tone="emerald"
        />
        <StatCard
          label="Patients"
          value={data.patients.totalActive}
          subtext={`${data.patients.newRegistrations} registered in date range`}
          icon={<Users className="h-5 w-5" />}
          tone="sky"
        />
        <StatCard
          label="Appointments"
          value={data.appointments.total}
          subtext={`${data.occupancy.admissionsInRange} IPD admissions in range`}
          icon={<Calendar className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          label="Bed Occupancy"
          value={`${data.occupancy.occupancyRatePercent}%`}
          subtext={`${data.occupancy.occupiedBeds} / ${data.occupancy.totalBeds} beds currently occupied`}
          icon={<BedDouble className="h-5 w-5" />}
          tone="rose"
        />
        <StatCard
          label="Laboratory"
          value={`${data.lab.completedOrders} / ${data.lab.totalOrders}`}
          subtext={`${data.lab.abnormalFindings} abnormal findings`}
          icon={<FlaskConical className="h-5 w-5" />}
          tone="amber"
        />
        <StatCard
          label="Pharmacy & Inventory"
          value={`₹${data.pharmacy.pharmacyRevenue.toLocaleString('en-IN')}`}
          subtext={`${data.pharmacy.lowStockMedicinesCount} low-stock meds · ${data.inventory.lowStockInventoryCount} low store items`}
          icon={<Pill className="h-5 w-5" />}
          tone="teal"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900 mb-4">Daily Collections (₹)</h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.revenue.dailySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="amount" fill="#0284c7" radius={[6, 6, 0, 0]} name="Collected (₹)" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900 mb-4">Appointments Breakdown</h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.appointments.byStatus}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="status" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#0d9488" radius={[6, 6, 0, 0]} name="Count" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
