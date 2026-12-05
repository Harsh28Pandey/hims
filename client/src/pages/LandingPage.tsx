import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BarChart3,
  BedDouble,
  Boxes,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Database,
  FlaskConical,
  Globe,
  HeartPulse,
  Lock,
  Pill,
  Server,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Users,
  Workflow
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DemoBanner } from '../components/AppLayout';

const OBJECTIVES = [
  {
    title: 'Streamline Operations',
    description: 'Eliminate paper handoffs across reception, OPD triage, inpatient wards, diagnostics, pharmacy, and billing.',
    icon: <Workflow className="h-5 w-5 text-sky-600" />,
    bg: 'bg-sky-50 border-sky-100'
  },
  {
    title: 'Improve Patient Experience',
    description: 'Real-time OPD token queues, conflict-free appointment slots, and instant portal access to reports and bills.',
    icon: <HeartPulse className="h-5 w-5 text-rose-600" />,
    bg: 'bg-rose-50 border-rose-100'
  },
  {
    title: 'Centralized Secure Data',
    description: 'Multi-tenant PostgreSQL isolation scoped strictly by hospital ID from verified tokens, with full audit trails.',
    icon: <ShieldCheck className="h-5 w-5 text-emerald-600" />,
    bg: 'bg-emerald-50 border-emerald-100'
  },
  {
    title: 'Real-Time Analytics',
    description: 'Live bed occupancy, revenue trends in INR, lab turnaround, and reorder alerts powered by auto-refreshing queries & SQL.',
    icon: <BarChart3 className="h-5 w-5 text-indigo-600" />,
    bg: 'bg-indigo-50 border-indigo-100'
  }
];

const MODULES = [
  { name: 'Role Dashboards', desc: 'Live KPIs & charts per hospital role', color: 'bg-sky-50 border-sky-200 text-sky-700', icon: <Activity className="h-5 w-5" /> },
  { name: 'Patient Registry', desc: 'Auto UHID, allergies, 360° visit timeline', color: 'bg-blue-50 border-blue-200 text-blue-700', icon: <Users className="h-5 w-5" /> },
  { name: 'OPD Queue', desc: 'Token queue, vitals, diagnosis & Rx PDF', color: 'bg-indigo-50 border-indigo-200 text-indigo-700', icon: <ClipboardList className="h-5 w-5" /> },
  { name: 'IPD & Live Beds', desc: 'Ward bed map, atomic locking & discharge', color: 'bg-rose-50 border-rose-200 text-rose-700', icon: <BedDouble className="h-5 w-5" /> },
  { name: 'Appointments', desc: 'Doctor schedules & double-book guard', color: 'bg-teal-50 border-teal-200 text-teal-700', icon: <CalendarCheck className="h-5 w-5" /> },
  { name: 'Billing (INR ₹)', desc: 'Decimal invoices, partial pay & receipts', color: 'bg-emerald-50 border-emerald-200 text-emerald-700', icon: <CreditCard className="h-5 w-5" /> },
  { name: 'Laboratory', desc: 'Sample tracking, abnormal flags & PDFs', color: 'bg-amber-50 border-amber-200 text-amber-700', icon: <FlaskConical className="h-5 w-5" /> },
  { name: 'Pharmacy (FEFO)', desc: 'Earliest-expiry-first & expiry block', color: 'bg-cyan-50 border-cyan-200 text-cyan-700', icon: <Pill className="h-5 w-5" /> },
  { name: 'Store Inventory', desc: 'Suppliers, purchase/issue ledger & alerts', color: 'bg-violet-50 border-violet-200 text-violet-700', icon: <Boxes className="h-5 w-5" /> },
  { name: 'Reports & Export', desc: 'Date-range analytics with CSV & PDF', color: 'bg-slate-100 border-slate-300 text-slate-800', icon: <BarChart3 className="h-5 w-5" /> }
];

const PIPELINE = [
  { step: '01', name: 'Plan', detail: 'Multi-tenant RBAC matrix, PostgreSQL constraints, and clinical workflow mapping.' },
  { step: '02', name: 'Design', detail: 'Normalized Prisma schema, medical blue/white design system, and serverless-ready REST APIs.' },
  { step: '03', name: 'Develop', detail: '10 connected hospital modules backed by transactional Decimal and isolation guards.' },
  { step: '04', name: 'Test', detail: 'Vitest + Supertest API suite and Playwright end-to-end multi-role verification.' },
  { step: '05', name: 'Deploy', detail: 'Non-root multi-stage Docker images, Nginx SSL proxy, and automated pg_dump backups.' }
];

const TECH_STACK = [
  'React 19 + TypeScript',
  'Vite + Tailwind CSS v4',
  'TanStack Query + Recharts',
  'React Hook Form + Zod',
  'Node.js LTS + Express 5',
  'Prisma ORM + PostgreSQL 16',
  'TanStack Query 10s Live Polling',
  'JWT + Rotating Refresh Cookies',
  'Docker Compose + Nginx + SSL',
  'Vitest + Supertest + Playwright'
];

export default function LandingPage() {
  const { user } = useAuth();
  const portalHref = user ? (user.role === 'SUPER_ADMIN' ? '/app/super-admin' : user.role === 'PATIENT' ? '/app/portal' : '/app/dashboard') : '/login';

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900">
      <DemoBanner />

      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 font-bold text-lg text-sky-700">
            <div className="rounded-xl bg-sky-600 p-1.5 text-white">
              <Activity className="h-5 w-5" />
            </div>
            <span>HIMS</span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-xs font-semibold text-slate-600">
            <a href="#overview" className="hover:text-sky-700">Overview</a>
            <a href="#architecture" className="hover:text-sky-700">Architecture</a>
            <a href="#modules" className="hover:text-sky-700">Modules</a>
            <a href="#pipeline" className="hover:text-sky-700">Pipeline</a>
            <a href="#security" className="hover:text-sky-700">Security</a>
          </nav>

          <Link
            to={portalHref}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-sky-700 shadow-xs"
          >
            {user ? 'Open Workspace' : 'Login'}
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </header>

      <section className="relative overflow-hidden bg-gradient-to-br from-sky-50 via-white to-blue-50 border-b border-slate-200">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-16 sm:py-24 grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full bg-sky-100 px-3.5 py-1 text-xs font-bold text-sky-800 border border-sky-200">
              <Sparkles className="h-3.5 w-3.5" />
              Multi-Tenant SaaS Hospital Information Management System
            </div>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 leading-tight">
              Complete Digital Solution for Modern Hospitals
            </h1>
            <p className="text-base sm:text-lg text-slate-600 max-w-2xl">
              Unify outpatient queues, inpatient bed management, diagnostic laboratory reporting, FEFO pharmacy dispensing, store inventory, and INR billing inside one tenant-isolated healthcare platform.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                to={portalHref}
                className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-6 py-3 text-sm font-semibold text-white hover:bg-sky-700 shadow-sm"
              >
                {user ? 'Go to Dashboard' : 'Login to Demo Platform'}
                <ArrowRight className="h-4 w-4" />
              </Link>
              <a
                href="#modules"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Explore 10 Core Modules
              </a>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-3xl bg-white p-6 shadow-md border border-slate-200 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Stethoscope className="h-5 w-5 text-sky-600" />
                  <span className="text-sm font-bold text-slate-900">Clinical Command Preview</span>
                </div>
                <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                  10 Role Portals
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-2xl bg-sky-50 border border-sky-100 p-3.5">
                  <div className="text-sky-700 font-semibold">Tenant Isolation</div>
                  <div className="mt-1 text-slate-700">Strict hospital_id scoping per token</div>
                </div>
                <div className="rounded-2xl bg-emerald-50 border border-emerald-100 p-3.5">
                  <div className="text-emerald-700 font-semibold">INR Decimal Billing</div>
                  <div className="mt-1 text-slate-700">Exact GST, partial pay & PDFs</div>
                </div>
                <div className="rounded-2xl bg-rose-50 border border-rose-100 p-3.5">
                  <div className="text-rose-700 font-semibold">Bed Exclusivity</div>
                  <div className="mt-1 text-slate-700">Unique DB lock + transactional map</div>
                </div>
                <div className="rounded-2xl bg-amber-50 border border-amber-100 p-3.5">
                  <div className="text-amber-800 font-semibold">FEFO Pharmacy</div>
                  <div className="mt-1 text-slate-700">Earliest expiry & expired block</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="overview" className="mx-auto max-w-7xl px-4 sm:px-6 py-16 space-y-12">
        <div className="max-w-3xl">
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">Project Overview & Key Objectives</h2>
          <p className="mt-3 text-slate-600">
            Designed to serve independent clinics and multi-branch hospital networks on a single multi-tenant deployment while preserving strict clinical data boundaries between tenants.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {OBJECTIVES.map((obj) => (
            <div key={obj.title} className={`rounded-2xl border p-6 ${obj.bg}`}>
              <div className="mb-3 inline-flex rounded-xl bg-white p-2.5 shadow-xs">{obj.icon}</div>
              <h3 className="text-base font-bold text-slate-900">{obj.title}</h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-600">{obj.description}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="architecture" className="bg-slate-50 border-y border-slate-200 py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">System Architecture</h2>
              <p className="mt-2 text-sm text-slate-600">End-to-end layered flow from browser client to tenant-scoped PostgreSQL storage.</p>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs">
            <div className="grid gap-4 md:grid-cols-5 items-center text-center">
              <div className="rounded-2xl border border-sky-200 bg-sky-50 p-4">
                <Globe className="h-6 w-6 text-sky-600 mx-auto mb-2" />
                <div className="text-xs font-bold text-slate-900">React + Vite SPA</div>
                <div className="text-[11px] text-slate-600 mt-1">10 Role Portals & Auto-Polling</div>
              </div>
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-4">
                <Server className="h-6 w-6 text-indigo-600 mx-auto mb-2" />
                <div className="text-xs font-bold text-slate-900">Nginx + SSL</div>
                <div className="text-[11px] text-slate-600 mt-1">HTTPS Termination & /api + WS Proxy</div>
              </div>
              <div className="rounded-2xl border border-teal-200 bg-teal-50 p-4">
                <Lock className="h-6 w-6 text-teal-600 mx-auto mb-2" />
                <div className="text-xs font-bold text-slate-900">Express API + RBAC</div>
                <div className="text-[11px] text-slate-600 mt-1">JWT, CSRF, Rate Limit & Zod</div>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                <ShieldCheck className="h-6 w-6 text-amber-700 mx-auto mb-2" />
                <div className="text-xs font-bold text-slate-900">Central Tenant Layer</div>
                <div className="text-[11px] text-slate-600 mt-1">Prisma $extends hospital_id Guard</div>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                <Database className="h-6 w-6 text-emerald-600 mx-auto mb-2" />
                <div className="text-xs font-bold text-slate-900">PostgreSQL 16</div>
                <div className="text-[11px] text-slate-600 mt-1">Unique Locks, Decimal & Backups</div>
              </div>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500 mb-4">Technology Stack</h3>
            <div className="flex flex-wrap gap-2.5">
              {TECH_STACK.map((tech) => (
                <span
                  key={tech}
                  className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs"
                >
                  {tech}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section id="modules" className="mx-auto max-w-7xl px-4 sm:px-6 py-16 space-y-8">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">Core Modules</h2>
          <p className="mt-2 text-sm text-slate-600">Every module connects directly to PostgreSQL with search, filters, pagination, and audit logs.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {MODULES.map((m) => (
            <div key={m.name} className={`rounded-2xl border p-5 ${m.color}`}>
              <div className="mb-3">{m.icon}</div>
              <h3 className="text-sm font-bold text-slate-900">{m.name}</h3>
              <p className="mt-1 text-xs text-slate-600">{m.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="pipeline" className="bg-sky-900 text-white py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-8">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold">Development Pipeline</h2>
            <p className="mt-2 text-sm text-sky-200">Structured phase-by-phase engineering with automated verification at every stage.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {PIPELINE.map((p) => (
              <div key={p.step} className="rounded-2xl bg-sky-800/70 border border-sky-700 p-5">
                <div className="text-xs font-bold text-sky-300">STAGE {p.step}</div>
                <div className="mt-1 text-lg font-bold">{p.name}</div>
                <p className="mt-2 text-xs text-sky-100 leading-relaxed">{p.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="security" className="mx-auto max-w-7xl px-4 sm:px-6 py-16 grid gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
          <h3 className="text-base font-bold text-slate-900">Security & Isolation</h3>
          <ul className="space-y-2 text-xs text-slate-600">
            <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" /> Helmet headers, strict CORS, login rate limiting & Zod validation</li>
            <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" /> Rotating httpOnly refresh tokens with reuse detection & CSRF checks</li>
            <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" /> Authorized-only PDF reports & instant suspended-hospital lockout</li>
          </ul>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
          <h3 className="text-base font-bold text-slate-900">Production Deployment</h3>
          <ul className="space-y-2 text-xs text-slate-600">
            <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-sky-600 shrink-0" /> Non-root multi-stage Docker images & private PostgreSQL network</li>
            <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-sky-600 shrink-0" /> Serverless API + SPA CDN rewrites, or Docker + Nginx + Let&apos;s Encrypt SSL</li>
            <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-sky-600 shrink-0" /> Daily automated pg_dump backups with retention & verified restore script</li>
          </ul>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
          <h3 className="text-base font-bold text-slate-900">Clinical & Business Benefits</h3>
          <ul className="space-y-2 text-xs text-slate-600">
            <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-indigo-600 shrink-0" /> Zero double-booked doctor slots or dual-occupied hospital beds</li>
            <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-indigo-600 shrink-0" /> Automatic OPD/IPD/Lab/Pharmacy charge rollup into INR invoices</li>
            <li className="flex items-start gap-2"><CheckCircle2 className="h-4 w-4 text-indigo-600 shrink-0" /> Dedicated Patient Portal for appointments, prescriptions, labs & receipts</li>
          </ul>
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-slate-50 py-8">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <div className="font-semibold text-slate-700">HIMS — Complete Digital Solution for Modern Hospitals</div>
          <Link to={portalHref} className="font-semibold text-sky-700 hover:underline">
            {user ? 'Open Workspace' : 'Sign In to Portal'}
          </Link>
        </div>
      </footer>
    </div>
  );
}
