import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CalendarClock, Edit3, Plus, Search, Stethoscope } from 'lucide-react';
import { apiRequest, apiRequestWithMeta } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { EmptyState, ErrorState, LoadingState, Modal, Pagination, StatusBadge } from '../components/ui';

interface DepartmentRow {
  id: string;
  code: string;
  name: string;
}

interface DoctorScheduleRow {
  id?: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isActive: boolean;
}

interface DoctorRow {
  id: string;
  registrationNo: string;
  specialization: string;
  qualification: string;
  consultationFee: string;
  slotDurationMin: number;
  isAvailable: boolean;
  user: { id: string; fullName: string; email: string; phone: string | null };
  department: { id: string; name: string; code: string };
  schedules: DoctorScheduleRow[];
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const createDoctorSchema = z.object({
  fullName: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(8),
  phone: z.string().optional(),
  departmentId: z.string().uuid(),
  registrationNo: z.string().min(2),
  specialization: z.string().min(2),
  qualification: z.string().min(2),
  consultationFee: z.number().min(0),
  slotDurationMin: z.number().int().min(5).max(120)
});

export default function DoctorsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<DoctorRow | null>(null);
  const [scheduleDoc, setScheduleDoc] = useState<DoctorRow | null>(null);
  const [scheduleRows, setScheduleRows] = useState<DoctorScheduleRow[]>([]);

  const isAdmin = user?.role === 'HOSPITAL_ADMIN';

  const deptsQuery = useQuery({
    queryKey: ['departments'],
    queryFn: () => apiRequest<DepartmentRow[]>('/hospital/departments?activeOnly=true')
  });

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['doctors', search, deptFilter, page],
    queryFn: () =>
      apiRequestWithMeta<DoctorRow[]>(
        `/doctors?q=${encodeURIComponent(search)}&departmentId=${deptFilter}&page=${page}&limit=15`
      )
  });

  const createForm = useForm<z.infer<typeof createDoctorSchema>>({
    resolver: zodResolver(createDoctorSchema),
    defaultValues: { consultationFee: 700, slotDurationMin: 15 }
  });

  const [editFee, setEditFee] = useState('700');
  const [editSlotMin, setEditSlotMin] = useState('15');
  const [editAvailable, setEditAvailable] = useState(true);

  const createMutation = useMutation({
    mutationFn: (vals: z.infer<typeof createDoctorSchema>) => apiRequest('/doctors', { method: 'POST', body: vals }),
    onSuccess: () => {
      showToast('Doctor added', 'Doctor profile and default Mon-Sat schedule created', 'success');
      setCreateOpen(false);
      createForm.reset();
      qc.invalidateQueries({ queryKey: ['doctors'] });
    },
    onError: (err) => showToast('Create failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const editMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/doctors/${editingDoc!.id}`, {
        method: 'PATCH',
        body: {
          consultationFee: Number(editFee),
          slotDurationMin: Number(editSlotMin),
          isAvailable: editAvailable
        }
      }),
    onSuccess: () => {
      showToast('Doctor updated', 'Consultation fee and availability saved', 'success');
      setEditingDoc(null);
      qc.invalidateQueries({ queryKey: ['doctors'] });
    },
    onError: (err) => showToast('Update failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const scheduleMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/doctors/${scheduleDoc!.id}/schedules`, {
        method: 'PUT',
        body: { schedules: scheduleRows }
      }),
    onSuccess: () => {
      showToast('Schedule saved', 'Weekly consultation hours updated', 'success');
      setScheduleDoc(null);
      qc.invalidateQueries({ queryKey: ['doctors'] });
    },
    onError: (err) => showToast('Save failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  function openScheduleEditor(doc: DoctorRow) {
    setScheduleDoc(doc);
    const byDay = new Map(doc.schedules.map((s) => [s.dayOfWeek, s]));
    const rows: DoctorScheduleRow[] = [0, 1, 2, 3, 4, 5, 6].map((day) => {
      const existing = byDay.get(day);
      return existing
        ? { dayOfWeek: day, startTime: existing.startTime, endTime: existing.endTime, isActive: existing.isActive }
        : { dayOfWeek: day, startTime: '09:00', endTime: '17:00', isActive: day >= 1 && day <= 6 };
    });
    setScheduleRows(rows);
  }

  const doctors = data?.data || [];
  const meta = data?.meta;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Doctors & Schedules</h1>
          <p className="text-sm text-slate-500">Medical specialists, consultation fees, and weekly slot schedules.</p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700"
          >
            <Plus className="h-4 w-4" />
            Add Doctor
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
            placeholder="Search doctor name, specialization, reg no..."
            className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
          />
        </div>
        <select
          value={deptFilter}
          onChange={(e) => {
            setDeptFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">All Departments</option>
          {(deptsQuery.data || []).map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>

      {isLoading ? (
        <LoadingState label="Loading doctors..." />
      ) : isError ? (
        <ErrorState message={error instanceof Error ? error.message : 'Failed to load doctors'} onRetry={() => refetch()} />
      ) : doctors.length === 0 ? (
        <EmptyState title="No doctors found" description="No doctors match your current filter." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {doctors.map((doc) => {
            const canEditSchedule = isAdmin || (user?.role === 'DOCTOR' && user.doctorId === doc.id);
            return (
              <div key={doc.id} className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="rounded-xl bg-sky-50 p-2.5 text-sky-600">
                        <Stethoscope className="h-5 w-5" />
                      </div>
                      <div>
                        <h3 className="font-semibold text-slate-900">{doc.user.fullName}</h3>
                        <p className="text-xs text-sky-700 font-medium">{doc.department.name} · {doc.specialization}</p>
                        <p className="text-xs text-slate-500">{doc.qualification} · Reg: {doc.registrationNo}</p>
                      </div>
                    </div>
                    <StatusBadge status={doc.isAvailable ? 'ACTIVE' : 'SUSPENDED'} />
                  </div>
                  <div className="mt-4 flex flex-wrap gap-3 text-xs text-slate-600">
                    <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-800">
                      Fee: ₹{Number(doc.consultationFee).toLocaleString('en-IN')}
                    </span>
                    <span className="rounded-lg bg-slate-100 px-2.5 py-1">
                      Slot: {doc.slotDurationMin} mins
                    </span>
                    <span className="rounded-lg bg-slate-100 px-2.5 py-1">
                      Active Days: {doc.schedules.filter((s) => s.isActive).length}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                  {canEditSchedule && (
                    <button
                      type="button"
                      onClick={() => openScheduleEditor(doc)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                      Schedules
                    </button>
                  )}
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDoc(doc);
                        setEditFee(String(doc.consultationFee));
                        setEditSlotMin(String(doc.slotDurationMin));
                        setEditAvailable(doc.isAvailable);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit Fee
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {meta && <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onPageChange={setPage} />}

      <Modal open={createOpen} title="Add New Doctor" onClose={() => setCreateOpen(false)} maxWidth="max-w-2xl">
        <form onSubmit={createForm.handleSubmit((vals) => createMutation.mutate(vals))} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
              <input {...createForm.register('fullName')} placeholder="Dr. Neha Kapoor" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
              <input {...createForm.register('email')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Password</label>
              <input type="password" {...createForm.register('password')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Department</label>
              <select {...createForm.register('departmentId')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
                <option value="">Select department</option>
                {(deptsQuery.data || []).map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Registration No.</label>
              <input {...createForm.register('registrationNo')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Specialization</label>
              <input {...createForm.register('specialization')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Qualification</label>
              <input {...createForm.register('qualification')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Consultation Fee (₹)</label>
              <input type="number" {...createForm.register('consultationFee', { valueAsNumber: true })} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="submit" disabled={createMutation.isPending} className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white">Create Doctor</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editingDoc)} title={`Edit ${editingDoc?.user.fullName || ''}`} onClose={() => setEditingDoc(null)}>
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Consultation Fee (₹)</label>
            <input type="number" value={editFee} onChange={(e) => setEditFee(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Slot Duration (Minutes)</label>
            <input type="number" value={editSlotMin} onChange={(e) => setEditSlotMin(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={editAvailable} onChange={(e) => setEditAvailable(e.target.checked)} />
            Available for appointments
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditingDoc(null)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="button" onClick={() => editMutation.mutate()} className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white">Save</button>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(scheduleDoc)} title={`Weekly Schedule — ${scheduleDoc?.user.fullName || ''}`} onClose={() => setScheduleDoc(null)} maxWidth="max-w-2xl">
        <div className="space-y-3">
          {scheduleRows.map((row, idx) => (
            <div key={row.dayOfWeek} className="grid grid-cols-12 items-center gap-2 rounded-xl border border-slate-200 p-3 text-xs">
              <label className="col-span-4 flex items-center gap-2 font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={row.isActive}
                  onChange={(e) =>
                    setScheduleRows((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, isActive: e.target.checked } : item))
                    )
                  }
                />
                {DAY_NAMES[row.dayOfWeek]}
              </label>
              <input
                type="time"
                value={row.startTime}
                disabled={!row.isActive}
                onChange={(e) =>
                  setScheduleRows((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, startTime: e.target.value } : item))
                  )
                }
                className="col-span-4 rounded-lg border border-slate-300 px-2 py-1.5"
              />
              <input
                type="time"
                value={row.endTime}
                disabled={!row.isActive}
                onChange={(e) =>
                  setScheduleRows((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, endTime: e.target.value } : item))
                  )
                }
                className="col-span-4 rounded-lg border border-slate-300 px-2 py-1.5"
              />
            </div>
          ))}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setScheduleDoc(null)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="button" onClick={() => scheduleMutation.mutate()} className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white">Save Schedule</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
