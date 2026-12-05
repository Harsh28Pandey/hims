import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Edit3, Eye, Plus, Search, Trash2, UserPlus } from 'lucide-react';
import { apiRequest, apiRequestWithMeta } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { EmptyState, ErrorState, LoadingState, Modal, Pagination, StatusBadge } from '../components/ui';

interface PatientRow {
  id: string;
  uhid: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: 'MALE' | 'FEMALE' | 'OTHER';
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
  isActive: boolean;
  _count: {
    appointments: number;
    opdVisits: number;
    admissions: number;
    invoices: number;
  };
}

const patientSchema = z.object({
  firstName: z.string().min(1, 'First name required'),
  lastName: z.string().min(1, 'Last name required'),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']),
  bloodGroup: z.string().optional(),
  phone: z.string().min(6, 'Phone required'),
  email: z.string().email('Invalid email').optional().or(z.literal('')),
  address: z.string().min(3, 'Address required'),
  city: z.string().optional(),
  state: z.string().optional(),
  allergies: z.string().optional(),
  chronicConditions: z.string().optional(),
  emergencyContactName: z.string().min(2, 'Emergency contact name required'),
  emergencyContactPhone: z.string().min(6, 'Emergency contact phone required'),
  emergencyContactRelation: z.string().min(2, 'Relation required'),
  portalPassword: z.string().min(8).optional().or(z.literal(''))
});

type PatientFormValues = z.infer<typeof patientSchema>;

export default function PatientsPage() {
  const { user } = useAuth();
  const { showToast, confirm } = useToast();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ACTIVE');
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PatientRow | null>(null);

  const canCreate = user?.role === 'HOSPITAL_ADMIN' || user?.role === 'RECEPTIONIST';
  const canEdit = canCreate || user?.role === 'DOCTOR';
  const canDelete = canCreate;

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['patients', search, genderFilter, statusFilter, page],
    queryFn: () =>
      apiRequestWithMeta<PatientRow[]>(
        `/patients?q=${encodeURIComponent(search)}&gender=${genderFilter}&status=${statusFilter}&page=${page}&limit=15`
      )
  });

  const form = useForm<PatientFormValues>({
    resolver: zodResolver(patientSchema),
    defaultValues: {
      gender: 'MALE',
      emergencyContactRelation: 'Spouse'
    }
  });

  const saveMutation = useMutation({
    mutationFn: async (values: PatientFormValues) => {
      const payload = {
        ...values,
        portalPassword: values.portalPassword ? values.portalPassword : undefined
      };
      if (editing) {
        return apiRequest<PatientRow>(`/patients/${editing.id}`, { method: 'PATCH', body: payload });
      }
      return apiRequest<PatientRow>('/patients', { method: 'POST', body: payload });
    },
    onSuccess: (saved) => {
      showToast(
        editing ? 'Patient updated' : 'Patient registered',
        `${saved.firstName} ${saved.lastName} (${saved.uhid})`,
        'success'
      );
      setModalOpen(false);
      setEditing(null);
      form.reset({ gender: 'MALE', emergencyContactRelation: 'Spouse' });
      qc.invalidateQueries({ queryKey: ['patients'] });
    },
    onError: (err) => showToast('Save failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const deactivateMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/patients/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      showToast('Patient deactivated', 'Patient record archived safely', 'success');
      qc.invalidateQueries({ queryKey: ['patients'] });
    },
    onError: (err) => showToast('Action failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  function openCreate() {
    setEditing(null);
    form.reset({
      firstName: '',
      lastName: '',
      dateOfBirth: '1990-01-01',
      gender: 'MALE',
      bloodGroup: 'O+',
      phone: '',
      email: '',
      address: '',
      city: '',
      state: '',
      allergies: '',
      chronicConditions: '',
      emergencyContactName: '',
      emergencyContactPhone: '',
      emergencyContactRelation: 'Spouse',
      portalPassword: ''
    });
    setModalOpen(true);
  }

  function openEdit(row: PatientRow) {
    setEditing(row);
    form.reset({
      firstName: row.firstName,
      lastName: row.lastName,
      dateOfBirth: row.dateOfBirth.slice(0, 10),
      gender: row.gender,
      bloodGroup: row.bloodGroup || '',
      phone: row.phone,
      email: row.email || '',
      address: row.address,
      city: row.city || '',
      state: row.state || '',
      allergies: row.allergies || '',
      chronicConditions: row.chronicConditions || '',
      emergencyContactName: row.emergencyContactName,
      emergencyContactPhone: row.emergencyContactPhone,
      emergencyContactRelation: row.emergencyContactRelation,
      portalPassword: ''
    });
    setModalOpen(true);
  }

  async function handleDeactivate(row: PatientRow) {
    const ok = await confirm({
      title: `Deactivate ${row.firstName} ${row.lastName}?`,
      description: `UHID ${row.uhid} will be archived while preserving clinical history.`,
      confirmLabel: 'Deactivate',
      danger: true
    });
    if (ok) {
      deactivateMutation.mutate(row.id);
    }
  }

  const patients = data?.data || [];
  const meta = data?.meta;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Patient Registry</h1>
          <p className="text-sm text-slate-500">Auto-generated UHID per hospital, demographics, allergies, and full medical history.</p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700"
          >
            <UserPlus className="h-4 w-4" />
            Register Patient
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search UHID, name, phone, email..."
            className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
          />
        </div>
        <select
          value={genderFilter}
          onChange={(e) => {
            setGenderFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="ALL">All Genders</option>
          <option value="MALE">Male</option>
          <option value="FEMALE">Female</option>
          <option value="OTHER">Other</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="ACTIVE">Active</option>
          <option value="INACTIVE">Archived</option>
          <option value="ALL">All</option>
        </select>
      </div>

      {isLoading ? (
        <LoadingState label="Loading patients..." />
      ) : isError ? (
        <ErrorState message={error instanceof Error ? error.message : 'Failed to load patients'} onRetry={() => refetch()} />
      ) : patients.length === 0 ? (
        <EmptyState
          title="No patients found"
          description="Adjust your search filter or register a new patient."
          action={
            canCreate ? (
              <button type="button" onClick={openCreate} className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white">
                <Plus className="h-3.5 w-3.5" />
                Register Patient
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">UHID</th>
                  <th className="px-4 py-3 font-semibold">Patient</th>
                  <th className="px-4 py-3 font-semibold">Demographics</th>
                  <th className="px-4 py-3 font-semibold">Alerts</th>
                  <th className="px-4 py-3 font-semibold">Visits</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {patients.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/50">
                    <td className="px-4 py-3.5 font-mono text-xs font-semibold text-sky-700 whitespace-nowrap">{p.uhid}</td>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-900">
                        {p.firstName} {p.lastName}
                      </div>
                      <div className="text-xs text-slate-500">{p.phone}</div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      <div>
                        {p.gender} · {p.bloodGroup || 'N/A'}
                      </div>
                      <div>DOB: {p.dateOfBirth.slice(0, 10)}</div>
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <div className="text-slate-700">{p.allergies || 'No known allergies'}</div>
                      {p.chronicConditions && <div className="text-amber-700 font-medium">{p.chronicConditions}</div>}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      {p._count.appointments} appts · {p._count.opdVisits} OPD · {p._count.admissions} IPD
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={p.isActive ? 'ACTIVE' : 'SUSPENDED'} />
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-2">
                        <Link
                          to={`/app/patients/${p.id}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View
                        </Link>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            Edit
                          </button>
                        )}
                        {canDelete && p.isActive && (
                          <button
                            type="button"
                            onClick={() => handleDeactivate(p)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Archive
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {meta && (
            <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onPageChange={setPage} />
          )}
        </div>
      )}

      <Modal
        open={modalOpen}
        title={editing ? `Edit Patient (${editing.uhid})` : 'Register New Patient'}
        onClose={() => setModalOpen(false)}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={form.handleSubmit((vals) => saveMutation.mutate(vals))} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="p-firstName" className="block text-xs font-semibold text-slate-700 mb-1">First Name</label>
              <input id="p-firstName" {...form.register('firstName')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              {form.formState.errors.firstName && <p className="text-xs text-rose-600 mt-1">{form.formState.errors.firstName.message}</p>}
            </div>
            <div>
              <label htmlFor="p-lastName" className="block text-xs font-semibold text-slate-700 mb-1">Last Name</label>
              <input id="p-lastName" {...form.register('lastName')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              {form.formState.errors.lastName && <p className="text-xs text-rose-600 mt-1">{form.formState.errors.lastName.message}</p>}
            </div>
            <div>
              <label htmlFor="p-dob" className="block text-xs font-semibold text-slate-700 mb-1">Date of Birth</label>
              <input id="p-dob" type="date" {...form.register('dateOfBirth')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="p-gender" className="block text-xs font-semibold text-slate-700 mb-1">Gender</label>
              <select id="p-gender" {...form.register('gender')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            <div>
              <label htmlFor="p-blood" className="block text-xs font-semibold text-slate-700 mb-1">Blood Group</label>
              <input id="p-blood" {...form.register('bloodGroup')} placeholder="O+" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="p-phone" className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
              <input id="p-phone" {...form.register('phone')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="p-email" className="block text-xs font-semibold text-slate-700 mb-1">Email (Optional)</label>
              <input id="p-email" type="email" {...form.register('email')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            {!editing && (
              <div>
                <label htmlFor="p-portalPassword" className="block text-xs font-semibold text-slate-700 mb-1">Portal Password (Optional)</label>
                <input id="p-portalPassword" type="password" {...form.register('portalPassword')} placeholder="Min 8 chars if email set" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              </div>
            )}
            <div className="sm:col-span-2">
              <label htmlFor="p-address" className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
              <input id="p-address" {...form.register('address')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="p-allergies" className="block text-xs font-semibold text-slate-700 mb-1">Allergies</label>
              <input id="p-allergies" {...form.register('allergies')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="p-chronic" className="block text-xs font-semibold text-slate-700 mb-1">Chronic Conditions</label>
              <input id="p-chronic" {...form.register('chronicConditions')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="p-ecName" className="block text-xs font-semibold text-slate-700 mb-1">Emergency Contact Name</label>
              <input id="p-ecName" {...form.register('emergencyContactName')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="p-ecPhone" className="block text-xs font-semibold text-slate-700 mb-1">Emergency Contact Phone</label>
              <input id="p-ecPhone" {...form.register('emergencyContactPhone')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="p-ecRel" className="block text-xs font-semibold text-slate-700 mb-1">Emergency Relation</label>
              <input id="p-ecRel" {...form.register('emergencyContactRelation')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setModalOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">
              Cancel
            </button>
            <button type="submit" disabled={saveMutation.isPending} className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white">
              {saveMutation.isPending ? 'Saving...' : editing ? 'Save Patient' : 'Register Patient'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
