import { ReactNode, useMemo, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  BedDouble,
  Boxes,
  Building2,
  Calendar,
  ChevronRight,
  ClipboardList,
  CreditCard,
  FileSpreadsheet,
  FlaskConical,
  LayoutDashboard,
  LogOut,
  Menu,
  Pill,
  Settings,
  ShieldAlert,
  Stethoscope,
  Users,
  X
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useHospitalSocket } from '../hooks/useHospitalSocket';
import { Role } from '../types/auth';

interface NavItem {
  label: string;
  to: string;
  roles: Role[];
  icon: ReactNode;
}

const NAV_ITEMS: NavItem[] = [
  {
    label: 'Platform Overview',
    to: '/app/super-admin',
    roles: ['SUPER_ADMIN'],
    icon: <LayoutDashboard className="h-4 w-4" />
  },
  {
    label: 'Hospitals & Admins',
    to: '/app/super-admin/hospitals',
    roles: ['SUPER_ADMIN'],
    icon: <Building2 className="h-4 w-4" />
  },
  {
    label: 'Platform Audit Logs',
    to: '/app/super-admin/audit',
    roles: ['SUPER_ADMIN'],
    icon: <FileSpreadsheet className="h-4 w-4" />
  },
  {
    label: 'My Health Portal',
    to: '/app/portal',
    roles: ['PATIENT'],
    icon: <Users className="h-4 w-4" />
  },
  {
    label: 'Dashboard',
    to: '/app/dashboard',
    roles: [
      'HOSPITAL_ADMIN',
      'DOCTOR',
      'RECEPTIONIST',
      'NURSE',
      'LAB_TECH',
      'PHARMACIST',
      'ACCOUNTANT',
      'INVENTORY_MANAGER',
      'PATIENT'
    ],
    icon: <LayoutDashboard className="h-4 w-4" />
  },
  {
    label: 'Patients',
    to: '/app/patients',
    roles: ['HOSPITAL_ADMIN', 'DOCTOR', 'RECEPTIONIST', 'NURSE', 'LAB_TECH', 'PHARMACIST', 'ACCOUNTANT'],
    icon: <Users className="h-4 w-4" />
  },
  {
    label: 'Appointments',
    to: '/app/appointments',
    roles: ['HOSPITAL_ADMIN', 'DOCTOR', 'RECEPTIONIST', 'NURSE', 'PATIENT'],
    icon: <Calendar className="h-4 w-4" />
  },
  {
    label: 'OPD Queue',
    to: '/app/opd',
    roles: ['HOSPITAL_ADMIN', 'DOCTOR', 'RECEPTIONIST', 'NURSE'],
    icon: <ClipboardList className="h-4 w-4" />
  },
  {
    label: 'IPD & Beds',
    to: '/app/ipd',
    roles: ['HOSPITAL_ADMIN', 'DOCTOR', 'RECEPTIONIST', 'NURSE', 'ACCOUNTANT'],
    icon: <BedDouble className="h-4 w-4" />
  },
  {
    label: 'Laboratory',
    to: '/app/lab',
    roles: ['HOSPITAL_ADMIN', 'DOCTOR', 'LAB_TECH', 'NURSE', 'PATIENT'],
    icon: <FlaskConical className="h-4 w-4" />
  },
  {
    label: 'Pharmacy',
    to: '/app/pharmacy',
    roles: ['HOSPITAL_ADMIN', 'PHARMACIST', 'DOCTOR'],
    icon: <Pill className="h-4 w-4" />
  },
  {
    label: 'Inventory',
    to: '/app/inventory',
    roles: ['HOSPITAL_ADMIN', 'INVENTORY_MANAGER'],
    icon: <Boxes className="h-4 w-4" />
  },
  {
    label: 'Billing & Payments',
    to: '/app/billing',
    roles: ['HOSPITAL_ADMIN', 'ACCOUNTANT', 'RECEPTIONIST', 'PATIENT'],
    icon: <CreditCard className="h-4 w-4" />
  },
  {
    label: 'Reports & Analytics',
    to: '/app/reports',
    roles: ['HOSPITAL_ADMIN', 'ACCOUNTANT', 'DOCTOR', 'LAB_TECH', 'PHARMACIST', 'INVENTORY_MANAGER'],
    icon: <BarChart3 className="h-4 w-4" />
  },
  {
    label: 'Doctors & Schedules',
    to: '/app/doctors',
    roles: ['HOSPITAL_ADMIN', 'DOCTOR', 'RECEPTIONIST', 'NURSE', 'PATIENT'],
    icon: <Stethoscope className="h-4 w-4" />
  },
  {
    label: 'Hospital Setup',
    to: '/app/admin/hospital',
    roles: ['HOSPITAL_ADMIN'],
    icon: <Settings className="h-4 w-4" />
  }
];

export function DemoBanner() {
  return (
    <div className="bg-amber-50 border-b border-amber-200 px-4 py-1.5 text-center text-xs font-medium text-amber-900 flex items-center justify-center gap-2">
      <ShieldAlert className="h-3.5 w-3.5 text-amber-700 shrink-0" />
      <span>Demo application - do not enter real patient data</span>
    </div>
  );
}

export function AppLayout({ children }: { children: ReactNode }) {
  useHospitalSocket();
  const { user, hospital, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const visibleNav = useMemo(() => {
    if (!user) return [];
    return NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  }, [user]);

  const breadcrumbs = useMemo(() => {
    const parts = location.pathname.split('/').filter(Boolean);
    return parts.map((segment, index) => ({
      label: segment.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      to: '/' + parts.slice(0, index + 1).join('/')
    }));
  }, [location.pathname]);

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <DemoBanner />
      <div className="flex flex-1 min-h-0">
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-40 bg-slate-900/50 lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        <aside
          className={`fixed inset-y-0 left-0 z-50 w-64 bg-white border-r border-slate-200 flex flex-col transition-transform lg:static lg:translate-x-0 ${
            sidebarOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="flex items-center justify-between h-16 px-5 border-b border-slate-200">
            <Link to="/" className="flex items-center gap-2.5 text-sky-700 font-bold text-lg">
              <div className="rounded-lg bg-sky-600 p-1.5 text-white">
                <Activity className="h-5 w-5" />
              </div>
              <span>HIMS</span>
            </Link>
            <button
              type="button"
              className="lg:hidden rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close navigation"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {hospital && (
            <div className="mx-3 mt-3 rounded-xl bg-sky-50 border border-sky-100 px-3 py-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-600">
                {hospital.code}
              </div>
              <div className="text-xs font-semibold text-slate-900 truncate">{hospital.name}</div>
            </div>
          )}

          <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
            {visibleNav.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/app/super-admin' || item.to === '/app/dashboard'}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                {item.icon}
                <span>{item.label}</span>
              </NavLink>
            ))}
          </nav>

          <div className="border-t border-slate-200 p-4">
            <div className="text-xs font-semibold text-slate-900 truncate">{user?.fullName}</div>
            <div className="text-[11px] text-slate-500 truncate">{user?.email}</div>
            <div className="mt-1 inline-block rounded-md bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 border border-sky-200">
              {user?.role.replace(/_/g, ' ')}
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </aside>

        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100"
                onClick={() => setSidebarOpen(true)}
                aria-label="Open navigation"
              >
                <Menu className="h-5 w-5" />
              </button>
              <nav className="flex items-center gap-1.5 text-xs text-slate-500 truncate" aria-label="Breadcrumb">
                {breadcrumbs.map((crumb, idx) => (
                  <span key={crumb.to} className="flex items-center gap-1.5">
                    {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-slate-400" />}
                    <span className={idx === breadcrumbs.length - 1 ? 'font-semibold text-slate-900' : ''}>
                      {crumb.label}
                    </span>
                  </span>
                ))}
              </nav>
            </div>
            <div className="flex items-center gap-3">
              <span className="hidden sm:inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                {user?.role.replace(/_/g, ' ')}
              </span>
            </div>
          </header>

          <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">{children}</main>
        </div>
      </div>
    </div>
  );
}
