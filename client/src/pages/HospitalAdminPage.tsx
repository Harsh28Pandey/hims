import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building, Layers, Plus, ShieldCheck, Users } from 'lucide-react';
import { apiRequest, apiRequestWithMeta } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { LoadingState, Modal, StatusBadge } from '../components/ui';

interface HospitalProfile {
  id: string;
  name: string;
  code: string;
  address: string;
  city: string;
  state: string;
  phone: string;
  email: string;
  gstin: string | null;
  settings: {
    uhidPrefix?: string;
    defaultTaxPercent?: number;
    defaultConsultationFee?: number;
  };
}

interface DepartmentRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
  _count: { doctors: number };
}

interface StaffRow {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: string;
  isActive: boolean;
}

export default function HospitalAdminPage() {
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'settings' | 'departments' | 'staff'>('settings');

  const profileQuery = useQuery({
    queryKey: ['hospital-profile'],
    queryFn: () => apiRequest<HospitalProfile>('/hospital/profile')
  });

  const deptsQuery = useQuery({
    queryKey: ['hospital-departments'],
    queryFn: () => apiRequest<DepartmentRow[]>('/hospital/departments')
  });

  const staffQuery = useQuery({
    queryKey: ['hospital-staff'],
    queryFn: () => apiRequestWithMeta<StaffRow[]>('/hospital/staff?limit=50')
  });

  const [deptOpen, setDeptOpen] = useState(false);
  const [deptCode, setDeptCode] = useState('');
  const [deptName, setDeptName] = useState('');
  const [deptDesc, setDeptDesc] = useState('');

  const [staffOpen, setStaffOpen] = useState(false);
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffRole, setStaffRole] = useState('RECEPTIONIST');

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [taxPercent, setTaxPercent] = useState('');
  const [defaultFee, setDefaultFee] = useState('');

  const profile = profileQuery.data;

  const settingsMutation = useMutation({
    mutationFn: () =>
      apiRequest('/hospital/settings', {
        method: 'PATCH',
        body: {
          name: name || profile?.name,
          phone: phone || profile?.phone,
          defaultTaxPercent: taxPercent !== '' ? Number(taxPercent) : profile?.settings?.defaultTaxPercent ?? 5,
          defaultConsultationFee:
            defaultFee !== '' ? Number(defaultFee) : profile?.settings?.defaultConsultationFee ?? 700
        }
      }),
    onSuccess: () => {
      showToast('Settings saved', 'Hospital configuration updated', 'success');
      qc.invalidateQueries({ queryKey: ['hospital-profile'] });
    },
    onError: (err) => showToast('Save failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const createDeptMutation = useMutation({
    mutationFn: () =>
      apiRequest('/hospital/departments', {
        method: 'POST',
        body: { code: deptCode, name: deptName, description: deptDesc }
      }),
    onSuccess: () => {
      showToast('Department added', `${deptName} is now active`, 'success');
      setDeptOpen(false);
      setDeptCode('');
      setDeptName('');
      setDeptDesc('');
      qc.invalidateQueries({ queryKey: ['hospital-departments'] });
    },
    onError: (err) => showToast('Failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const createStaffMutation = useMutation({
    mutationFn: () =>
      apiRequest('/hospital/staff', {
        method: 'POST',
        body: { fullName: staffName, email: staffEmail, password: staffPassword, role: staffRole }
      }),
    onSuccess: () => {
      showToast('Staff user created', `${staffEmail} added as ${staffRole}`, 'success');
      setStaffOpen(false);
      setStaffName('');
      setStaffEmail('');
      setStaffPassword('');
      qc.invalidateQueries({ queryKey: ['hospital-staff'] });
    },
    onError: (err) => showToast('Failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const toggleStaffMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiRequest(`/hospital/staff/${id}`, { method: 'PATCH', body: { isActive } }),
    onSuccess: () => {
      showToast('Staff updated', 'Account status updated', 'success');
      qc.invalidateQueries({ queryKey: ['hospital-staff'] });
    }
  });

  if (profileQuery.isLoading) return <LoadingState label="Loading hospital setup..." />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Hospital Administration</h1>
        <p className="text-sm text-slate-500">Manage hospital fees, departments, and staff role accounts.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { key: 'settings', label: 'Hospital & Fees', icon: <Building className="h-4 w-4" /> },
          { key: 'departments', label: 'Departments', icon: <Layers className="h-4 w-4" /> },
          { key: 'staff', label: 'Staff Accounts', icon: <Users className="h-4 w-4" /> }
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key as typeof tab)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold border ${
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

      {tab === 'settings' && profile && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4 max-w-2xl">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Hospital Name</label>
              <input
                defaultValue={profile.name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
              <input
                defaultValue={profile.phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Default GST / Tax (%)</label>
              <input
                type="number"
                defaultValue={profile.settings?.defaultTaxPercent ?? 5}
                onChange={(e) => setTaxPercent(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Default Consultation Fee (₹)</label>
              <input
                type="number"
                defaultValue={profile.settings?.defaultConsultationFee ?? 700}
                onChange={(e) => setDefaultFee(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => settingsMutation.mutate()}
              className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700"
            >
              Save Settings
            </button>
          </div>
        </div>
      )}

      {tab === 'departments' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setDeptOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white"
            >
              <Plus className="h-4 w-4" />
              Add Department
            </button>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {(deptsQuery.data || []).map((d) => (
              <div key={d.id} className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-sky-700">{d.code}</span>
                  <StatusBadge status={d.isActive ? 'ACTIVE' : 'SUSPENDED'} />
                </div>
                <h3 className="mt-1 font-semibold text-slate-900">{d.name}</h3>
                <p className="mt-1 text-xs text-slate-500">{d.description || 'Clinical department'}</p>
                <div className="mt-3 text-xs font-medium text-slate-700">{d._count.doctors} Doctors assigned</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'staff' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setStaffOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white"
            >
              <ShieldCheck className="h-4 w-4" />
              Create Staff User
            </button>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Name</th>
                  <th className="px-4 py-3 font-semibold">Email</th>
                  <th className="px-4 py-3 font-semibold">Role</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {(staffQuery.data?.data || []).map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3 font-medium text-slate-900">{s.fullName}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{s.email}</td>
                    <td className="px-4 py-3 text-xs font-semibold text-sky-700">{s.role.replace(/_/g, ' ')}</td>
                    <td className="px-4 py-3"><StatusBadge status={s.isActive ? 'ACTIVE' : 'SUSPENDED'} /></td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => toggleStaffMutation.mutate({ id: s.id, isActive: !s.isActive })}
                        className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {s.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={deptOpen} title="New Department" onClose={() => setDeptOpen(false)}>
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Code</label>
            <input value={deptCode} onChange={(e) => setDeptCode(e.target.value)} placeholder="NEURO" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Name</label>
            <input value={deptName} onChange={(e) => setDeptName(e.target.value)} placeholder="Neurology" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
            <input value={deptDesc} onChange={(e) => setDeptDesc(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDeptOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="button" onClick={() => createDeptMutation.mutate()} className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white">Create</button>
          </div>
        </div>
      </Modal>

      <Modal open={staffOpen} title="Create Staff Account" onClose={() => setStaffOpen(false)}>
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
            <input value={staffName} onChange={(e) => setStaffName(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
            <input value={staffEmail} onChange={(e) => setStaffEmail(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
            <input type="password" value={staffPassword} onChange={(e) => setStaffPassword(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Role</label>
            <select value={staffRole} onChange={(e) => setStaffRole(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value="RECEPTIONIST">Receptionist</option>
              <option value="NURSE">Nurse</option>
              <option value="LAB_TECH">Lab Tech</option>
              <option value="PHARMACIST">Pharmacist</option>
              <option value="ACCOUNTANT">Accountant</option>
              <option value="INVENTORY_MANAGER">Inventory Manager</option>
              <option value="HOSPITAL_ADMIN">Hospital Admin</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setStaffOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="button" onClick={() => createStaffMutation.mutate()} className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white">Create Staff</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
