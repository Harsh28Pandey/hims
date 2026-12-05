import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  BedDouble,
  Calendar,
  FlaskConical,
  IndianRupee,
  Pill,
  Users
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { ErrorState, LoadingState, StatCard } from '../components/ui';

interface DashboardMetricsResponse {
  role: string;
  patientSummary?: {
    appointmentsCount: number;
    upcomingAppointment: {
      appointmentDate: string;
      slotTime: string;
      doctor: { user: { fullName: string } };
      department: { name: string };
    } | null;
    labOrdersCount: number;
    outstandingBalance: number;
    totalPaid: number;
  };
  kpis?: {
    totalPatients: number;
    todaysAppointments: number;
    todaysOpdVisits: number;
    opdWaitingCount: number;
    occupiedBeds: number;
    totalBeds: number;
    occupancyRatePercent: number;
    revenueToday: number;
    revenueLast30Days: number;
    outstandingBalance: number;
    unpaidInvoicesCount: number;
    pendingLabOrders: number;
    lowStockMedicines: number;
    nearExpiryMedicines: number;
    lowStockInventory: number;
    totalInventoryItems: number;
  };
  doctorMetrics?: {
    myTodayAppts: number;
    myWaitingOpd: number;
    myAdmitted: number;
  } | null;
  dailyActivity?: { date: string; appointments: number; revenue: number }[];
  departmentDistribution?: { department: string; appointments: number }[];
  paymentMix?: { method: string; amount: number }[];
}

export default function DashboardPage() {
  const { user, hospital } = useAuth();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['dashboard-metrics', hospital?.id],
    queryFn: () => apiRequest<DashboardMetricsResponse>('/dashboard/metrics'),
    refetchInterval: 10000
  });

  if (isLoading) return <LoadingState label="Loading live dashboard metrics..." />;
  if (isError || !data) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : 'Failed to load dashboard'}
        onRetry={() => refetch()}
      />
    );
  }

  if (data.role === 'PATIENT' && data.patientSummary) {
    const ps = data.patientSummary;
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Patient Portal Dashboard</h1>
          <p className="text-sm text-slate-500">
            Welcome, <strong className="text-slate-800">{user?.fullName}</strong> · UHID: {user?.patientUhid}
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="My Appointments" value={ps.appointmentsCount} icon={<Calendar className="h-5 w-5" />} tone="sky" />
          <StatCard label="Lab Reports" value={ps.labOrdersCount} icon={<FlaskConical className="h-5 w-5" />} tone="indigo" />
          <StatCard
            label="Total Paid (INR)"
            value={`₹${ps.totalPaid.toLocaleString('en-IN')}`}
            icon={<IndianRupee className="h-5 w-5" />}
            tone="emerald"
          />
          <StatCard
            label="Balance Due (INR)"
            value={`₹${ps.outstandingBalance.toLocaleString('en-IN')}`}
            icon={<IndianRupee className="h-5 w-5" />}
            tone="rose"
          />
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900 mb-2">Next Upcoming Appointment</h2>
          {ps.upcomingAppointment ? (
            <div className="text-sm text-slate-700">
              <strong>{ps.upcomingAppointment.appointmentDate.slice(0, 10)}</strong> at{' '}
              <strong>{ps.upcomingAppointment.slotTime}</strong> with{' '}
              <strong>{ps.upcomingAppointment.doctor.user.fullName}</strong> ({ps.upcomingAppointment.department.name})
            </div>
          ) : (
            <p className="text-sm text-slate-500">No upcoming scheduled appointments.</p>
          )}
        </div>
      </div>
    );
  }

  const kpis = data.kpis!;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{hospital?.name} — Live Operations Dashboard</h1>
        <p className="text-sm text-slate-500">
          Real-time PostgreSQL metrics for <strong className="text-slate-800">{user?.fullName}</strong> ({user?.role.replace(/_/g, ' ')})
        </p>
      </div>

      {data.doctorMetrics && (
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard label="My Appointments Today" value={data.doctorMetrics.myTodayAppts} icon={<Calendar className="h-5 w-5" />} tone="sky" />
          <StatCard label="My OPD Queue Waiting" value={data.doctorMetrics.myWaitingOpd} icon={<Activity className="h-5 w-5" />} tone="indigo" />
          <StatCard label="My Admitted IPD Patients" value={data.doctorMetrics.myAdmitted} icon={<BedDouble className="h-5 w-5" />} tone="rose" />
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active Patients" value={kpis.totalPatients} icon={<Users className="h-5 w-5" />} tone="sky" />
        <StatCard
          label="Today's Appointments / OPD"
          value={`${kpis.todaysAppointments} / ${kpis.todaysOpdVisits}`}
          subtext={`${kpis.opdWaitingCount} waiting in OPD queue`}
          icon={<Calendar className="h-5 w-5" />}
          tone="indigo"
        />
        <StatCard
          label="Bed Occupancy"
          value={`${kpis.occupiedBeds} / ${kpis.totalBeds}`}
          subtext={`${kpis.occupancyRatePercent}% occupied`}
          icon={<BedDouble className="h-5 w-5" />}
          tone="rose"
        />
        <StatCard
          label="30-Day Revenue (INR)"
          value={`₹${kpis.revenueLast30Days.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          subtext={`Today: ₹${kpis.revenueToday.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · Due: ₹${kpis.outstandingBalance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          icon={<IndianRupee className="h-5 w-5" />}
          tone="emerald"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Pending Lab Tests"
          value={kpis.pendingLabOrders}
          subtext="Ordered, collected & processing"
          icon={<FlaskConical className="h-5 w-5" />}
          tone="amber"
        />
        <StatCard
          label="Pharmacy Alerts"
          value={kpis.lowStockMedicines}
          subtext={`${kpis.nearExpiryMedicines} near-expiry medicines`}
          icon={<Pill className="h-5 w-5" />}
          tone="rose"
        />
        <StatCard
          label="Low Inventory Items"
          value={kpis.lowStockInventory}
          subtext={`Out of ${kpis.totalInventoryItems} store items`}
          icon={<AlertTriangle className="h-5 w-5" />}
          tone="amber"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900 mb-4">14-Day Revenue Trend (₹)</h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.dailyActivity || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Area type="monotone" dataKey="revenue" stroke="#0284c7" fill="#bae6fd" name="Revenue (₹)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900 mb-4">Appointments by Department</h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.departmentDistribution || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="department" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="appointments" fill="#0d9488" radius={[8, 8, 0, 0]} name="Appointments" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
