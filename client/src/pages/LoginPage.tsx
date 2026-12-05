import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Activity, ArrowLeft, Lock, Mail, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { DemoBanner } from '../components/AppLayout';
import { Role } from '../types/auth';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required')
});

type LoginForm = z.infer<typeof loginSchema>;

const DEMO_ACCOUNTS: { group: string; accounts: { label: string; role: string; email: string }[] }[] = [
  {
    group: 'Platform Administration',
    accounts: [{ label: 'Super Admin', role: 'SUPER_ADMIN', email: 'superadmin@hims.demo' }]
  },
  {
    group: 'Hospital A — Apollo Care Metro',
    accounts: [
      { label: 'Hospital Admin', role: 'HOSPITAL_ADMIN', email: 'admin@apollocare.demo' },
      { label: 'Doctor', role: 'DOCTOR', email: 'doctor@apollocare.demo' },
      { label: 'Receptionist', role: 'RECEPTIONIST', email: 'receptionist@apollocare.demo' },
      { label: 'Nurse', role: 'NURSE', email: 'nurse@apollocare.demo' },
      { label: 'Lab Tech', role: 'LAB_TECH', email: 'labtech@apollocare.demo' },
      { label: 'Pharmacist', role: 'PHARMACIST', email: 'pharmacist@apollocare.demo' },
      { label: 'Accountant', role: 'ACCOUNTANT', email: 'accountant@apollocare.demo' },
      { label: 'Inventory Mgr', role: 'INVENTORY_MANAGER', email: 'inventory@apollocare.demo' },
      { label: 'Patient Portal', role: 'PATIENT', email: 'patient@apollocare.demo' }
    ]
  },
  {
    group: 'Hospital B — Sunrise Multispeciality',
    accounts: [
      { label: 'Hospital B Admin', role: 'HOSPITAL_ADMIN', email: 'admin@sunrisemed.demo' },
      { label: 'Hospital B Doctor', role: 'DOCTOR', email: 'doctor@sunrisemed.demo' },
      { label: 'Hospital B Patient', role: 'PATIENT', email: 'patient@sunrisemed.demo' }
    ]
  }
];

function homeRouteForRole(role: Role): string {
  if (role === 'SUPER_ADMIN') return '/app/super-admin';
  if (role === 'PATIENT') return '/app/portal';
  return '/app/dashboard';
}

export default function LoginPage() {
  const { login, demoLogin, demoMode } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors }
  } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema)
  });

  async function onSubmit(values: LoginForm) {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const loggedUser = await login(values.email, values.password);
      showToast('Welcome back', `Signed in as ${loggedUser.fullName}`, 'success');
      navigate(homeRouteForRole(loggedUser.role), { replace: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDemoClick(email: string) {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const loggedUser = await demoLogin(email);
      showToast('Demo session started', `${loggedUser.fullName} (${loggedUser.role})`, 'success');
      navigate(homeRouteForRole(loggedUser.role), { replace: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-sky-50 via-white to-blue-50">
      <DemoBanner />
      <div className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className={`w-full ${demoMode ? 'max-w-5xl grid lg:grid-cols-12 gap-6' : 'max-w-md'} items-start`}>
          <div className={`${demoMode ? 'lg:col-span-5' : ''} rounded-2xl bg-white p-8 shadow-sm border border-slate-200`}>
            <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 hover:underline mb-6">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Home
            </Link>

            <div className="flex items-center gap-2.5 mb-2">
              <div className="rounded-xl bg-sky-600 p-2 text-white">
                <Activity className="h-5 w-5" />
              </div>
              <span className="text-lg font-bold text-slate-900">HIMS Portal</span>
            </div>
            <p className="text-sm text-slate-500 mb-6">Sign in to your hospital workspace</p>

            {errorMsg && (
              <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <div>
                <label htmlFor="email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    placeholder="user@hospital.demo"
                    {...register('email')}
                    className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
                {errors.email && <p className="mt-1 text-xs text-rose-600">{errors.email.message}</p>}
              </div>

              <div>
                <label htmlFor="password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                  <input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    placeholder="Enter password"
                    {...register('password')}
                    className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
                {errors.password && <p className="mt-1 text-xs text-rose-600">{errors.password.message}</p>}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-sky-600 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50 transition-colors"
              >
                {submitting ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          </div>

          {demoMode && (
            <div className="lg:col-span-7 rounded-2xl bg-white p-6 sm:p-8 shadow-sm border border-slate-200">
              <div className="flex items-center gap-2 text-sky-700 mb-1">
                <Sparkles className="h-4 w-4" />
                <span className="text-xs font-bold uppercase tracking-wider">One-Click Demo Access</span>
              </div>
              <p className="text-xs text-slate-500 mb-5">
                Explore role-based access control and multi-tenant isolation across Hospital A and Hospital B.
              </p>

              <div className="space-y-5">
                {DEMO_ACCOUNTS.map((section) => (
                  <div key={section.group}>
                    <h3 className="text-xs font-semibold text-slate-700 mb-2">{section.group}</h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {section.accounts.map((acc) => (
                        <button
                          key={acc.email}
                          type="button"
                          disabled={submitting}
                          onClick={() => handleDemoClick(acc.email)}
                          className="rounded-xl border border-slate-200 bg-slate-50 hover:bg-sky-50 hover:border-sky-300 px-3 py-2 text-left transition-colors disabled:opacity-50"
                        >
                          <div className="text-xs font-semibold text-slate-900">{acc.label}</div>
                          <div className="text-[10px] text-slate-500 truncate">{acc.email}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
