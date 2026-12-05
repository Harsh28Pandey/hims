import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, CheckCircle2, Clock, RefreshCw, Search, XCircle } from 'lucide-react';
import { apiRequest, apiRequestWithMeta } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { EmptyState, ErrorState, LoadingState, Modal, Pagination, StatusBadge } from '../components/ui';

interface AppointmentRow {
  id: string;
  appointmentDate: string;
  slotTime: string;
  status: string;
  reason: string | null;
  patient: { id: string; uhid: string; firstName: string; lastName: string; phone: string };
  doctor: { id: string; specialization: string; consultationFee: string; user: { fullName: string } };
  department: { id: string; name: string };
  opdVisit: { id: string; tokenNumber: number; status: string } | null;
}

interface PatientOption {
  id: string;
  uhid: string;
  firstName: string;
  lastName: string;
}

interface DoctorOption {
  id: string;
  specialization: string;
  consultationFee: string;
  user: { fullName: string };
  department: { name: string };
}

interface SlotItem {
  slotTime: string;
  available: boolean;
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function AppointmentsPage() {
  const { user } = useAuth();
  const { showToast, confirm } = useToast();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const [bookOpen, setBookOpen] = useState(false);
  const [patientId, setPatientId] = useState(user?.patientId || '');
  const [doctorId, setDoctorId] = useState('');
  const [apptDate, setApptDate] = useState(todayStr());
  const [selectedSlot, setSelectedSlot] = useState('');
  const [reason, setReason] = useState('');

  const [rescheduleRow, setRescheduleRow] = useState<AppointmentRow | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState(todayStr());
  const [rescheduleSlot, setRescheduleSlot] = useState('');

  const canBook = ['HOSPITAL_ADMIN', 'RECEPTIONIST', 'DOCTOR', 'PATIENT'].includes(user?.role || '');
  const canCheckIn = ['HOSPITAL_ADMIN', 'RECEPTIONIST', 'NURSE'].includes(user?.role || '');

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['appointments', search, statusFilter, page],
    queryFn: () =>
      apiRequestWithMeta<AppointmentRow[]>(
        `/appointments?q=${encodeURIComponent(search)}&status=${statusFilter}&page=${page}&limit=15`
      )
  });

  const doctorsQuery = useQuery({
    queryKey: ['doctors-options'],
    enabled: bookOpen,
    queryFn: () => apiRequest<DoctorOption[]>('/doctors?availableOnly=true&limit=100')
  });

  const patientsQuery = useQuery({
    queryKey: ['patients-options'],
    enabled: bookOpen && user?.role !== 'PATIENT',
    queryFn: () => apiRequest<PatientOption[]>('/patients?status=ACTIVE&limit=100')
  });

  const slotsQuery = useQuery({
    queryKey: ['doctor-slots', doctorId, apptDate],
    enabled: Boolean(bookOpen && doctorId && apptDate),
    queryFn: () => apiRequest<{ slots: SlotItem[] }>(`/doctors/${doctorId}/available-slots?date=${apptDate}`)
  });

  const rescheduleSlotsQuery = useQuery({
    queryKey: ['reschedule-slots', rescheduleRow?.doctor.id, rescheduleDate],
    enabled: Boolean(rescheduleRow && rescheduleDate),
    queryFn: () =>
      apiRequest<{ slots: SlotItem[] }>(`/doctors/${rescheduleRow!.doctor.id}/available-slots?date=${rescheduleDate}`)
  });

  const bookMutation = useMutation({
    mutationFn: () =>
      apiRequest('/appointments', {
        method: 'POST',
        body: {
          ...(user?.role !== 'PATIENT' ? { patientId } : {}),
          doctorId,
          appointmentDate: apptDate,
          slotTime: selectedSlot,
          reason
        }
      }),
    onSuccess: () => {
      showToast('Appointment booked', `Slot ${selectedSlot} confirmed for ${apptDate}`, 'success');
      setBookOpen(false);
      setSelectedSlot('');
      setReason('');
      qc.invalidateQueries({ queryKey: ['appointments'] });
      qc.invalidateQueries({ queryKey: ['doctor-slots'] });
    },
    onError: (err) => showToast('Booking failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const checkInMutation = useMutation({
    mutationFn: (id: string) => apiRequest<{ opdVisit: { tokenNumber: number } }>(`/appointments/${id}/check-in`, { method: 'POST' }),
    onSuccess: (res) => {
      showToast('Checked In', `OPD Token #${res.opdVisit.tokenNumber} issued`, 'success');
      qc.invalidateQueries({ queryKey: ['appointments'] });
    },
    onError: (err) => showToast('Check-in failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const rescheduleMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/appointments/${rescheduleRow!.id}/reschedule`, {
        method: 'PATCH',
        body: { appointmentDate: rescheduleDate, slotTime: rescheduleSlot }
      }),
    onSuccess: () => {
      showToast('Rescheduled', `Moved to ${rescheduleDate} at ${rescheduleSlot}`, 'success');
      setRescheduleRow(null);
      qc.invalidateQueries({ queryKey: ['appointments'] });
    },
    onError: (err) => showToast('Reschedule failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/appointments/${id}/cancel`, { method: 'PATCH' }),
    onSuccess: () => {
      showToast('Appointment cancelled', 'Time slot is now open for booking', 'info');
      qc.invalidateQueries({ queryKey: ['appointments'] });
    },
    onError: (err) => showToast('Cancel failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  async function handleCancel(row: AppointmentRow) {
    const ok = await confirm({
      title: 'Cancel Appointment?',
      description: `Cancel ${row.patient.firstName} ${row.patient.lastName}'s appointment with ${row.doctor.user.fullName} at ${row.slotTime}?`,
      confirmLabel: 'Cancel Appointment',
      danger: true
    });
    if (ok) cancelMutation.mutate(row.id);
  }

  const appointments = data?.data || [];
  const meta = data?.meta;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Appointments</h1>
          <p className="text-sm text-slate-500">Live doctor slot availability, double-booking protection, and OPD check-in.</p>
        </div>
        {canBook && (
          <button
            type="button"
            onClick={() => setBookOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700"
          >
            <CalendarPlus className="h-4 w-4" />
            Book Appointment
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
            placeholder="Search patient, UHID, doctor, reason..."
            className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="ALL">All Statuses</option>
          <option value="SCHEDULED">Scheduled</option>
          <option value="CHECKED_IN">Checked In</option>
          <option value="IN_CONSULTATION">In Consultation</option>
          <option value="COMPLETED">Completed</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
      </div>

      {isLoading ? (
        <LoadingState label="Loading appointments..." />
      ) : isError ? (
        <ErrorState message={error instanceof Error ? error.message : 'Failed to load appointments'} onRetry={() => refetch()} />
      ) : appointments.length === 0 ? (
        <EmptyState title="No appointments found" description="Adjust filters or book a new appointment slot." />
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Date & Slot</th>
                  <th className="px-4 py-3 font-semibold">Patient</th>
                  <th className="px-4 py-3 font-semibold">Doctor</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {appointments.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/50">
                    <td className="px-4 py-3.5 text-xs">
                      <div className="font-semibold text-slate-900">{a.appointmentDate.slice(0, 10)}</div>
                      <div className="text-sky-700 font-medium inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {a.slotTime}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-900">
                        {a.patient.firstName} {a.patient.lastName}
                      </div>
                      <div className="text-xs text-slate-500">{a.patient.uhid} · {a.patient.phone}</div>
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <div className="font-semibold text-slate-900">{a.doctor.user.fullName}</div>
                      <div className="text-slate-500">{a.department.name}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex flex-col gap-1 items-start">
                        <StatusBadge status={a.status} />
                        {a.opdVisit && (
                          <span className="text-[11px] font-semibold text-indigo-700">
                            OPD Token #{a.opdVisit.tokenNumber}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-2">
                        {canCheckIn && a.status === 'SCHEDULED' && (
                          <button
                            type="button"
                            onClick={() => checkInMutation.mutate(a.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Check In
                          </button>
                        )}
                        {a.status === 'SCHEDULED' && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setRescheduleRow(a);
                                setRescheduleDate(a.appointmentDate.slice(0, 10));
                                setRescheduleSlot('');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              Reschedule
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCancel(a)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Cancel
                            </button>
                          </>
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

      <Modal open={bookOpen} title="Book Appointment Slot" onClose={() => setBookOpen(false)} maxWidth="max-w-2xl">
        <div className="space-y-4">
          {user?.role !== 'PATIENT' && (
            <div>
              <label htmlFor="appt-patient" className="block text-xs font-semibold text-slate-700 mb-1">Patient</label>
              <select
                id="appt-patient"
                value={patientId}
                onChange={(e) => setPatientId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">Select patient</option>
                {(patientsQuery.data || []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.uhid} — {p.firstName} {p.lastName}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="appt-doctor" className="block text-xs font-semibold text-slate-700 mb-1">Doctor</label>
              <select
                id="appt-doctor"
                value={doctorId}
                onChange={(e) => {
                  setDoctorId(e.target.value);
                  setSelectedSlot('');
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">Select doctor</option>
                {(doctorsQuery.data || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.user.fullName} ({d.department.name}) — ₹{Number(d.consultationFee)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="appt-date" className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
              <input
                id="appt-date"
                type="date"
                value={apptDate}
                onChange={(e) => {
                  setApptDate(e.target.value);
                  setSelectedSlot('');
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          {doctorId && (
            <div>
              <div className="text-xs font-semibold text-slate-700 mb-2">Available Time Slots</div>
              {slotsQuery.isLoading ? (
                <p className="text-xs text-slate-500">Checking doctor schedule...</p>
              ) : (slotsQuery.data?.slots || []).length === 0 ? (
                <p className="text-xs text-amber-700">Doctor has no scheduled consultation hours on this day.</p>
              ) : (
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-44 overflow-y-auto p-1">
                  {slotsQuery.data!.slots.map((slot) => (
                    <button
                      key={slot.slotTime}
                      type="button"
                      disabled={!slot.available}
                      onClick={() => setSelectedSlot(slot.slotTime)}
                      className={`rounded-lg border px-2 py-1.5 text-xs font-semibold transition-colors ${
                        !slot.available
                          ? 'bg-slate-100 text-slate-400 border-slate-200 line-through cursor-not-allowed'
                          : selectedSlot === slot.slotTime
                            ? 'bg-sky-600 text-white border-sky-600'
                            : 'bg-white text-slate-700 border-slate-300 hover:border-sky-500'
                      }`}
                    >
                      {slot.slotTime}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div>
            <label htmlFor="appt-reason" className="block text-xs font-semibold text-slate-700 mb-1">Reason for Visit</label>
            <input
              id="appt-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Follow-up consultation, fever, routine check..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setBookOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">
              Cancel
            </button>
            <button
              type="button"
              disabled={!doctorId || !selectedSlot || (user?.role !== 'PATIENT' && !patientId) || bookMutation.isPending}
              onClick={() => bookMutation.mutate()}
              className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
            >
              {bookMutation.isPending ? 'Booking...' : 'Confirm Booking'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(rescheduleRow)} title="Reschedule Appointment" onClose={() => setRescheduleRow(null)}>
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">New Date</label>
            <input
              type="date"
              value={rescheduleDate}
              onChange={(e) => {
                setRescheduleDate(e.target.value);
                setRescheduleSlot('');
              }}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-4 gap-2 max-h-44 overflow-y-auto">
            {(rescheduleSlotsQuery.data?.slots || []).map((slot) => (
              <button
                key={slot.slotTime}
                type="button"
                disabled={!slot.available}
                onClick={() => setRescheduleSlot(slot.slotTime)}
                className={`rounded-lg border px-2 py-1.5 text-xs font-semibold ${
                  !slot.available
                    ? 'bg-slate-100 text-slate-400 line-through'
                    : rescheduleSlot === slot.slotTime
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-white text-slate-700 border-slate-300'
                }`}
              >
                {slot.slotTime}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRescheduleRow(null)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button
              type="button"
              disabled={!rescheduleSlot || rescheduleMutation.isPending}
              onClick={() => rescheduleMutation.mutate()}
              className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
            >
              Confirm Reschedule
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
