import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Building2, Edit3, Plus, Search, ShieldBan, ShieldCheck, UserPlus, Users } from 'lucide-react';
import { apiRequest, apiRequestWithMeta } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { EmptyState, ErrorState, LoadingState, Modal, Pagination, StatusBadge } from '../components/ui';

interface HospitalRow {
  id: string;
  name: string;
  code: string;
  address: string;
  city: string;
  state: string;
  phone: string;
  email: string;
  gstin: string | null;
  status: 'ACTIVE' | 'SUSPENDED';
  _count: {
    users: number;
    departments: number;
    doctors: number;
    beds: number;
  };
}

interface HospitalAdminUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
}

const createHospitalSchema = z.object({
  name: z.string().min(2),
  code: z.string().min(2).max(20),
  address: z.string().min(3),
  city: z.string().min(2),
  state: z.string().min(2),
  phone: z.string().min(6),
  email: z.string().email(),
  gstin: z.string().optional(),
  adminFullName: z.string().min(2),
  adminEmail: z.string().email(),
  adminPassword: z.string().min(8)
});

const editHospitalSchema = z.object({
  name: z.string().min(2),
  address: z.string().min(3),
  city: z.string().min(2),
  state: z.string().min(2),
  phone: z.string().min(6),
  email: z.string().email(),
  gstin: z.string().optional()
});

const createAdminSchema = z.object({
  fullName: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(8),
  phone: z.string().optional()
});

export default function SuperAdminHospitalsPage() {
  const { showToast, confirm } = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'SUSPENDED'>('ALL');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [editingHospital, setEditingHospital] = useState<HospitalRow | null>(null);
  const [adminsHospital, setAdminsHospital] = useState<HospitalRow | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['super-admin-hospitals', search, statusFilter, page],
    queryFn: () =>
      apiRequestWithMeta<HospitalRow[]>(
        `/super-admin/hospitals?q=${encodeURIComponent(search)}&status=${statusFilter}&page=${page}&limit=10`
      )
  });

  const adminsQuery = useQuery({
    queryKey: ['super-admin-hospital-admins', adminsHospital?.id],
    enabled: Boolean(adminsHospital),
    queryFn: () =>
      apiRequest<{ hospital: { id: string; name: string }; admins: HospitalAdminUser[] }>(
        `/super-admin/hospitals/${adminsHospital!.id}/admins`
      )
  });

  const createForm = useForm<z.infer<typeof createHospitalSchema>>({
    resolver: zodResolver(createHospitalSchema)
  });

  const editForm = useForm<z.infer<typeof editHospitalSchema>>({
    resolver: zodResolver(editHospitalSchema)
  });

  const adminForm = useForm<z.infer<typeof createAdminSchema>>({
    resolver: zodResolver(createAdminSchema)
  });

  const createMutation = useMutation({
    mutationFn: (payload: z.infer<typeof createHospitalSchema>) =>
      apiRequest('/super-admin/hospitals', { method: 'POST', body: payload }),
    onSuccess: () => {
      showToast('Hospital created', 'Tenant hospital and initial admin created', 'success');
      setCreateOpen(false);
      createForm.reset();
      qc.invalidateQueries({ queryKey: ['super-admin-hospitals'] });
      qc.invalidateQueries({ queryKey: ['super-admin-stats'] });
    },
    onError: (err) => showToast('Create failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const editMutation = useMutation({
    mutationFn: (payload: z.infer<typeof editHospitalSchema>) =>
      apiRequest(`/super-admin/hospitals/${editingHospital!.id}`, { method: 'PATCH', body: payload }),
    onSuccess: () => {
      showToast('Hospital updated', 'Hospital profile saved', 'success');
      setEditingHospital(null);
      qc.invalidateQueries({ queryKey: ['super-admin-hospitals'] });
      qc.invalidateQueries({ queryKey: ['super-admin-stats'] });
    },
    onError: (err) => showToast('Update failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'SUSPENDED' }) =>
      apiRequest(`/super-admin/hospitals/${id}/status`, { method: 'PATCH', body: { status } }),
    onSuccess: (_res, vars) => {
      showToast(
        vars.status === 'SUSPENDED' ? 'Hospital suspended' : 'Hospital activated',
        vars.status === 'SUSPENDED' ? 'All active tenant sessions have been revoked' : 'Tenant access restored',
        'success'
      );
      qc.invalidateQueries({ queryKey: ['super-admin-hospitals'] });
      qc.invalidateQueries({ queryKey: ['super-admin-stats'] });
    },
    onError: (err) => showToast('Status update failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const addAdminMutation = useMutation({
    mutationFn: (payload: z.infer<typeof createAdminSchema>) =>
      apiRequest(`/super-admin/hospitals/${adminsHospital!.id}/admins`, { method: 'POST', body: payload }),
    onSuccess: () => {
      showToast('Hospital admin added', 'Admin user can now log in', 'success');
      adminForm.reset();
      qc.invalidateQueries({ queryKey: ['super-admin-hospital-admins', adminsHospital?.id] });
    },
    onError: (err) => showToast('Failed to add admin', err instanceof Error ? err.message : 'Error', 'error')
  });

  async function handleToggleStatus(row: HospitalRow) {
    const nextStatus = row.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    const ok = await confirm({
      title: `${nextStatus === 'SUSPENDED' ? 'Suspend' : 'Activate'} ${row.name}?`,
      description:
        nextStatus === 'SUSPENDED'
          ? 'All users in this hospital will be immediately logged out and blocked from signing in.'
          : 'Staff and patients in this hospital will regain platform access.',
      confirmLabel: nextStatus === 'SUSPENDED' ? 'Suspend Hospital' : 'Activate Hospital',
      danger: nextStatus === 'SUSPENDED'
    });
    if (ok) {
      statusMutation.mutate({ id: row.id, status: nextStatus });
    }
  }

  function openEdit(row: HospitalRow) {
    setEditingHospital(row);
    editForm.reset({
      name: row.name,
      address: row.address,
      city: row.city,
      state: row.state,
      phone: row.phone,
      email: row.email,
      gstin: row.gstin || ''
    });
  }

  const hospitals = data?.data || [];
  const meta = data?.meta;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Hospitals & Admins</h1>
          <p className="text-sm text-slate-500">Provision tenant hospitals, manage hospital admins, or suspend access.</p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700"
        >
          <Plus className="h-4 w-4" />
          New Hospital
        </button>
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
            placeholder="Search by hospital name, code, city, email..."
            className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'SUSPENDED');
            setPage(1);
          }}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="ALL">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
        </select>
      </div>

      {isLoading ? (
        <LoadingState label="Loading hospitals..." />
      ) : isError ? (
        <ErrorState message={error instanceof Error ? error.message : 'Failed to load hospitals'} onRetry={() => refetch()} />
      ) : hospitals.length === 0 ? (
        <EmptyState
          title="No hospitals found"
          description="Try adjusting your search criteria or provision a new hospital."
          action={
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white"
            >
              Create Hospital
            </button>
          }
        />
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Hospital</th>
                  <th className="px-4 py-3 font-semibold">Location & Contact</th>
                  <th className="px-4 py-3 font-semibold">Footprint</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {hospitals.map((h) => (
                  <tr key={h.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <div className="rounded-lg bg-sky-50 p-2 text-sky-600">
                          <Building2 className="h-4 w-4" />
                        </div>
                        <div>
                          <div className="font-semibold text-slate-900">{h.name}</div>
                          <div className="text-xs text-slate-500">{h.code}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      <div className="font-medium text-slate-800">
                        {h.city}, {h.state}
                      </div>
                      <div>{h.email}</div>
                      <div>{h.phone}</div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      <div>{h._count.users} users · {h._count.doctors} doctors</div>
                      <div>{h._count.departments} depts · {h._count.beds} beds</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={h.status} />
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openEdit(h)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setAdminsHospital(h)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Users className="h-3.5 w-3.5" />
                          Admins
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(h)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white ${
                            h.status === 'ACTIVE'
                              ? 'bg-rose-600 hover:bg-rose-700'
                              : 'bg-emerald-600 hover:bg-emerald-700'
                          }`}
                        >
                          {h.status === 'ACTIVE' ? (
                            <>
                              <ShieldBan className="h-3.5 w-3.5" />
                              Suspend
                            </>
                          ) : (
                            <>
                              <ShieldCheck className="h-3.5 w-3.5" />
                              Activate
                            </>
                          )}
                        </button>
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

      <Modal open={createOpen} title="Provision New Hospital" onClose={() => setCreateOpen(false)} maxWidth="max-w-2xl">
        <form onSubmit={createForm.handleSubmit((vals) => createMutation.mutate(vals))} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Hospital Name</label>
              <input {...createForm.register('name')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Hospital Code</label>
              <input {...createForm.register('code')} placeholder="HOSP-C" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
              <input {...createForm.register('address')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">City</label>
              <input {...createForm.register('city')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">State</label>
              <input {...createForm.register('state')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
              <input {...createForm.register('phone')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Hospital Email</label>
              <input {...createForm.register('email')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-3">Initial Hospital Admin</h3>
            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Admin Full Name</label>
                <input {...createForm.register('adminFullName')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Admin Email</label>
                <input {...createForm.register('adminEmail')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
                <input type="password" {...createForm.register('adminPassword')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              {createMutation.isPending ? 'Creating...' : 'Create Hospital'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editingHospital)} title="Edit Hospital Details" onClose={() => setEditingHospital(null)}>
        <form onSubmit={editForm.handleSubmit((vals) => editMutation.mutate(vals))} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Hospital Name</label>
              <input {...editForm.register('name')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Address</label>
              <input {...editForm.register('address')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">City</label>
              <input {...editForm.register('city')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">State</label>
              <input {...editForm.register('state')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
              <input {...editForm.register('phone')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
              <input {...editForm.register('email')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditingHospital(null)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">
              Cancel
            </button>
            <button type="submit" disabled={editMutation.isPending} className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white">
              Save Changes
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(adminsHospital)}
        title={`Hospital Admins — ${adminsHospital?.name || ''}`}
        onClose={() => setAdminsHospital(null)}
        maxWidth="max-w-2xl"
      >
        <div className="space-y-5">
          {adminsQuery.isLoading ? (
            <LoadingState label="Loading hospital admins..." />
          ) : (
            <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
              {adminsQuery.data?.admins.map((a) => (
                <div key={a.id} className="p-3 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <div className="font-semibold text-slate-900">{a.fullName}</div>
                    <div className="text-xs text-slate-500">{a.email}</div>
                  </div>
                  <StatusBadge status={a.isActive ? 'ACTIVE' : 'SUSPENDED'} />
                </div>
              ))}
            </div>
          )}

          <form
            onSubmit={adminForm.handleSubmit((vals) => addAdminMutation.mutate(vals))}
            className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-bold uppercase text-slate-700">
              <UserPlus className="h-4 w-4 text-sky-600" />
              Add Hospital Admin
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <input placeholder="Full Name" {...adminForm.register('fullName')} className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" />
              <input placeholder="Email" {...adminForm.register('email')} className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" />
              <input type="password" placeholder="Password (min 8)" {...adminForm.register('password')} className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" />
            </div>
            <div className="flex justify-end">
              <button type="submit" disabled={addAdminMutation.isPending} className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white">
                Add Admin
              </button>
            </div>
          </form>
        </div>
      </Modal>
    </div>
  );
}
