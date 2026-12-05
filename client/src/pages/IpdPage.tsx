import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowRightLeft,
  BedDouble,
  ClipboardList,
  FileDown,
  LogOut,
  Plus,
  Search
} from 'lucide-react';
import { apiRequest, apiRequestWithMeta, downloadAuthorizedFile } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { EmptyState, ErrorState, LoadingState, Modal, Pagination, StatusBadge } from '../components/ui';

interface BedItem {
  id: string;
  bedNumber: string;
  status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | 'RESERVED';
  activeAdmission: {
    id: string;
    admissionNumber: string;
    admittedAt: string;
    patient: { id: string; uhid: string; firstName: string; lastName: string };
    doctor: { user: { fullName: string } };
  } | null;
}

interface WardMap {
  id: string;
  code: string;
  name: string;
  type: string;
  floor: string;
  dailyRate: string;
  rooms: {
    id: string;
    roomNumber: string;
    beds: BedItem[];
  }[];
}

interface AdmissionRow {
  id: string;
  admissionNumber: string;
  status: 'ADMITTED' | 'DISCHARGED';
  admittedAt: string;
  dischargedAt: string | null;
  admissionReason: string;
  patient: { id: string; uhid: string; firstName: string; lastName: string; phone: string };
  doctor: { id: string; user: { fullName: string }; department: { name: string } };
  bed: { id: string; bedNumber: string; room: { roomNumber: string; ward: { name: string; dailyRate: string } } };
}

interface AdmissionDetail extends AdmissionRow {
  initialDiagnosis: string | null;
  dischargeSummary: string | null;
  dischargeInstructions: string | null;
  notes: { id: string; noteType: string; note: string; recordedAt: string; author: { fullName: string; role: string } }[];
  vitals: { id: string; bpSystolic: number | null; bpDiastolic: number | null; pulse: number | null; spo2: number | null; recordedAt: string }[];
}

export default function IpdPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [tab, setTab] = useState<'bedmap' | 'admissions'>('bedmap');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ADMITTED');
  const [page, setPage] = useState(1);

  const [admitOpen, setAdmitOpen] = useState(false);
  const [admitPatientId, setAdmitPatientId] = useState('');
  const [admitDoctorId, setAdmitDoctorId] = useState('');
  const [admitBedId, setAdmitBedId] = useState('');
  const [admitReason, setAdmitReason] = useState('');
  const [admitDiagnosis, setAdmitDiagnosis] = useState('');

  const [selectedAdmissionId, setSelectedAdmissionId] = useState<string | null>(null);
  const [noteType, setNoteType] = useState('NURSING');
  const [noteText, setNoteText] = useState('');
  const [transferBedId, setTransferBedId] = useState('');
  const [chargeDesc, setChargeDesc] = useState('');
  const [chargePrice, setChargePrice] = useState('');
  const [dischargeSummary, setDischargeSummary] = useState('');
  const [dischargeInstructions, setDischargeInstructions] = useState('');
  const [dischargeOpen, setDischargeOpen] = useState(false);

  const canAdmit = ['HOSPITAL_ADMIN', 'RECEPTIONIST', 'DOCTOR'].includes(user?.role || '');
  const canNote = ['HOSPITAL_ADMIN', 'DOCTOR', 'NURSE'].includes(user?.role || '');
  const canDischarge = ['HOSPITAL_ADMIN', 'DOCTOR'].includes(user?.role || '');

  const bedMapQuery = useQuery({
    queryKey: ['ipd-bed-map'],
    queryFn: () => apiRequest<WardMap[]>('/ipd/bed-map'),
    refetchInterval: 10000
  });

  const admissionsQuery = useQuery({
    queryKey: ['ipd-admissions', search, statusFilter, page],
    queryFn: () =>
      apiRequestWithMeta<AdmissionRow[]>(
        `/ipd/admissions?q=${encodeURIComponent(search)}&status=${statusFilter}&page=${page}&limit=15`
      ),
    refetchInterval: 10000
  });

  const detailQuery = useQuery({
    queryKey: ['ipd-admission-detail', selectedAdmissionId],
    enabled: Boolean(selectedAdmissionId),
    queryFn: () => apiRequest<AdmissionDetail>(`/ipd/admissions/${selectedAdmissionId}`)
  });

  const optionsQuery = useQuery({
    queryKey: ['opd-options'],
    enabled: admitOpen,
    queryFn: () =>
      apiRequest<{
        patients: { id: string; uhid: string; firstName: string; lastName: string }[];
        doctors: { id: string; user: { fullName: string }; department: { name: string } }[];
      }>('/opd/options')
  });

  const availableBeds = (bedMapQuery.data || []).flatMap((w) =>
    w.rooms.flatMap((r) =>
      r.beds
        .filter((b) => b.status === 'AVAILABLE')
        .map((b) => ({ id: b.id, label: `${w.name} · ${r.roomNumber} · ${b.bedNumber} (₹${Number(w.dailyRate)}/day)` }))
    )
  );

  const admitMutation = useMutation({
    mutationFn: () =>
      apiRequest('/ipd/admissions', {
        method: 'POST',
        body: {
          patientId: admitPatientId,
          doctorId: admitDoctorId,
          bedId: admitBedId,
          admissionReason: admitReason,
          initialDiagnosis: admitDiagnosis
        }
      }),
    onSuccess: () => {
      showToast('Patient admitted', 'Bed locked and IPD admission created', 'success');
      setAdmitOpen(false);
      setAdmitReason('');
      setAdmitDiagnosis('');
      qc.invalidateQueries({ queryKey: ['ipd-bed-map'] });
      qc.invalidateQueries({ queryKey: ['ipd-admissions'] });
    },
    onError: (err) => showToast('Admission failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const addNoteMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/ipd/admissions/${selectedAdmissionId}/notes`, {
        method: 'POST',
        body: { noteType, note: noteText }
      }),
    onSuccess: () => {
      showToast('Note added', 'Clinical / nursing note recorded', 'success');
      setNoteText('');
      qc.invalidateQueries({ queryKey: ['ipd-admission-detail', selectedAdmissionId] });
    }
  });

  const transferMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/ipd/admissions/${selectedAdmissionId}/transfer`, {
        method: 'POST',
        body: { toBedId: transferBedId, reason: 'Clinical ward transfer' }
      }),
    onSuccess: () => {
      showToast('Bed transferred', 'Patient moved and previous bed freed', 'success');
      setTransferBedId('');
      qc.invalidateQueries({ queryKey: ['ipd-bed-map'] });
      qc.invalidateQueries({ queryKey: ['ipd-admissions'] });
      qc.invalidateQueries({ queryKey: ['ipd-admission-detail', selectedAdmissionId] });
    },
    onError: (err) => showToast('Transfer failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const addChargeMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/ipd/admissions/${selectedAdmissionId}/charges`, {
        method: 'POST',
        body: { category: 'PROCEDURE', description: chargeDesc, quantity: 1, unitPrice: Number(chargePrice) }
      }),
    onSuccess: () => {
      showToast('Charge added', 'IPD procedure charge added to invoice', 'success');
      setChargeDesc('');
      setChargePrice('');
    },
    onError: (err) => showToast('Charge failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const dischargeMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/ipd/admissions/${selectedAdmissionId}/discharge`, {
        method: 'POST',
        body: { dischargeSummary, dischargeInstructions }
      }),
    onSuccess: () => {
      showToast('Patient discharged', 'Bed released and final bed charges billed', 'success');
      setDischargeOpen(false);
      qc.invalidateQueries({ queryKey: ['ipd-bed-map'] });
      qc.invalidateQueries({ queryKey: ['ipd-admissions'] });
      qc.invalidateQueries({ queryKey: ['ipd-admission-detail', selectedAdmissionId] });
    },
    onError: (err) => showToast('Discharge failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const detail = detailQuery.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">IPD & Bed Management</h1>
          <p className="text-sm text-slate-500">Live ward occupancy map, exclusive bed locking, nursing notes, and discharge billing.</p>
        </div>
        {canAdmit && (
          <button
            type="button"
            onClick={() => setAdmitOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700"
          >
            <Plus className="h-4 w-4" />
            Admit Patient
          </button>
        )}
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTab('bedmap')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold border ${
            tab === 'bedmap' ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-slate-700 border-slate-200'
          }`}
        >
          <BedDouble className="h-4 w-4" />
          Live Bed Map
        </button>
        <button
          type="button"
          onClick={() => setTab('admissions')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold border ${
            tab === 'admissions' ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-slate-700 border-slate-200'
          }`}
        >
          <ClipboardList className="h-4 w-4" />
          Admissions List
        </button>
      </div>

      {tab === 'bedmap' && (
        <div>
          {bedMapQuery.isLoading ? (
            <LoadingState label="Loading live ward bed map..." />
          ) : bedMapQuery.isError ? (
            <ErrorState message="Failed to load bed map" onRetry={() => bedMapQuery.refetch()} />
          ) : (
            <div className="space-y-6">
              {(bedMapQuery.data || []).map((ward) => (
                <div key={ward.id} className="rounded-2xl border border-slate-200 bg-white p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div>
                      <h2 className="text-base font-bold text-slate-900">{ward.name}</h2>
                      <p className="text-xs text-slate-500">
                        {ward.floor} · {ward.type.replace(/_/g, ' ')} · ₹{Number(ward.dailyRate).toLocaleString('en-IN')}/day
                      </p>
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {ward.rooms.flatMap((room) =>
                      room.beds.map((bed) => {
                        const occupied = bed.status === 'OCCUPIED' && bed.activeAdmission;
                        return (
                          <div
                            key={bed.id}
                            onClick={() => {
                              if (occupied && bed.activeAdmission) {
                                setSelectedAdmissionId(bed.activeAdmission.id);
                              }
                            }}
                            className={`rounded-xl border p-3.5 transition-colors ${
                              occupied
                                ? 'border-rose-200 bg-rose-50/70 cursor-pointer hover:border-rose-300'
                                : bed.status === 'AVAILABLE'
                                  ? 'border-emerald-200 bg-emerald-50/60'
                                  : 'border-slate-200 bg-slate-100'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono text-xs font-bold text-slate-900">{bed.bedNumber}</span>
                              <StatusBadge status={bed.status} />
                            </div>
                            {occupied && bed.activeAdmission ? (
                              <div className="mt-2 text-xs">
                                <div className="font-semibold text-slate-900">
                                  {bed.activeAdmission.patient.firstName} {bed.activeAdmission.patient.lastName}
                                </div>
                                <div className="text-slate-600">{bed.activeAdmission.patient.uhid}</div>
                                <div className="text-slate-500 truncate mt-0.5">{bed.activeAdmission.doctor.user.fullName}</div>
                              </div>
                            ) : (
                              <div className="mt-3 text-xs text-emerald-700 font-medium">
                                {bed.status === 'AVAILABLE' ? 'Ready for admission' : bed.status}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'admissions' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search IPD no, UHID, patient, doctor..."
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
              <option value="ADMITTED">Currently Admitted</option>
              <option value="DISCHARGED">Discharged</option>
              <option value="ALL">All Admissions</option>
            </select>
          </div>

          {admissionsQuery.isLoading ? (
            <LoadingState label="Loading admissions..." />
          ) : (admissionsQuery.data?.data || []).length === 0 ? (
            <EmptyState title="No admissions found" description="No IPD admissions match your current filter." />
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Admission</th>
                      <th className="px-4 py-3 font-semibold">Patient</th>
                      <th className="px-4 py-3 font-semibold">Ward & Bed</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {admissionsQuery.data!.data.map((ad) => (
                      <tr key={ad.id}>
                        <td className="px-4 py-3.5 text-xs">
                          <div className="font-mono font-semibold text-sky-700">{ad.admissionNumber}</div>
                          <div className="text-slate-500">{ad.admittedAt.slice(0, 10)}</div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-semibold text-slate-900">{ad.patient.firstName} {ad.patient.lastName}</div>
                          <div className="text-xs text-slate-500">{ad.patient.uhid}</div>
                        </td>
                        <td className="px-4 py-3.5 text-xs">
                          <div className="font-medium text-slate-900">{ad.bed.room.ward.name}</div>
                          <div className="text-slate-500">{ad.bed.bedNumber}</div>
                        </td>
                        <td className="px-4 py-3.5"><StatusBadge status={ad.status} /></td>
                        <td className="px-4 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedAdmissionId(ad.id)}
                            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Manage IPD
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {admissionsQuery.data?.meta && (
                <Pagination
                  page={admissionsQuery.data.meta.page}
                  totalPages={admissionsQuery.data.meta.totalPages}
                  total={admissionsQuery.data.meta.total}
                  onPageChange={setPage}
                />
              )}
            </div>
          )}
        </div>
      )}

      <Modal open={admitOpen} title="Admit Inpatient (IPD)" onClose={() => setAdmitOpen(false)} maxWidth="max-w-xl">
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Patient</label>
            <select value={admitPatientId} onChange={(e) => setAdmitPatientId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value="">Select patient</option>
              {(optionsQuery.data?.patients || []).map((p) => (
                <option key={p.id} value={p.id}>{p.uhid} — {p.firstName} {p.lastName}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Attending Doctor</label>
            <select value={admitDoctorId} onChange={(e) => setAdmitDoctorId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value="">Select doctor</option>
              {(optionsQuery.data?.doctors || []).map((d) => (
                <option key={d.id} value={d.id}>{d.user.fullName} ({d.department.name})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Available Bed</label>
            <select value={admitBedId} onChange={(e) => setAdmitBedId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value="">Select available bed</option>
              {availableBeds.map((b) => (
                <option key={b.id} value={b.id}>{b.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Admission Reason</label>
            <input value={admitReason} onChange={(e) => setAdmitReason(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Initial Diagnosis</label>
            <input value={admitDiagnosis} onChange={(e) => setAdmitDiagnosis(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAdmitOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button
              type="button"
              disabled={!admitPatientId || !admitDoctorId || !admitBedId || !admitReason || admitMutation.isPending}
              onClick={() => admitMutation.mutate()}
              className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
            >
              Confirm Admission
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(selectedAdmissionId)}
        title={`IPD Chart — ${detail?.admissionNumber || ''}`}
        onClose={() => {
          setSelectedAdmissionId(null);
          setDischargeOpen(false);
        }}
        maxWidth="max-w-3xl"
      >
        {detailQuery.isLoading || !detail ? (
          <LoadingState label="Loading IPD chart..." />
        ) : (
          <div className="space-y-5">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-bold text-slate-900">
                  {detail.patient.firstName} {detail.patient.lastName} ({detail.patient.uhid})
                </div>
                <div className="text-xs text-slate-600">
                  {detail.bed.room.ward.name} · {detail.bed.bedNumber} · {detail.doctor.user.fullName}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={detail.status} />
                <button
                  type="button"
                  onClick={() =>
                    downloadAuthorizedFile(`/ipd/admissions/${detail.id}/discharge-pdf`, `discharge-${detail.admissionNumber}.pdf`)
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-700"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  Summary PDF
                </button>
              </div>
            </div>

            {detail.status === 'ADMITTED' && (
              <div className="grid sm:grid-cols-2 gap-4">
                {canNote && (
                  <div className="rounded-xl border border-slate-200 p-3.5 space-y-2">
                    <div className="text-xs font-bold uppercase text-slate-700 flex items-center gap-1.5">
                      <Activity className="h-3.5 w-3.5 text-sky-600" />
                      Add Round / Nursing Note
                    </div>
                    <select value={noteType} onChange={(e) => setNoteType(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white">
                      <option value="NURSING">Nursing Note</option>
                      <option value="DOCTOR_ROUND">Doctor Round</option>
                      <option value="PROCEDURE">Procedure</option>
                      <option value="PROGRESS">Progress</option>
                    </select>
                    <textarea
                      rows={2}
                      value={noteText}
                      onChange={(e) => setNoteText(e.target.value)}
                      placeholder="Enter clinical observation..."
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={!noteText.trim() || addNoteMutation.isPending}
                      onClick={() => addNoteMutation.mutate()}
                      className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                    >
                      Save Note
                    </button>
                  </div>
                )}

                <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
                  <div className="text-xs font-bold uppercase text-slate-700 flex items-center gap-1.5">
                    <ArrowRightLeft className="h-3.5 w-3.5 text-indigo-600" />
                    Transfer Bed / Add Charge
                  </div>
                  <div className="flex gap-2">
                    <select value={transferBedId} onChange={(e) => setTransferBedId(e.target.value)} className="flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs bg-white">
                      <option value="">Transfer to bed...</option>
                      {availableBeds.map((b) => (
                        <option key={b.id} value={b.id}>{b.label}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!transferBedId}
                      onClick={() => transferMutation.mutate()}
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                    >
                      Transfer
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input value={chargeDesc} onChange={(e) => setChargeDesc(e.target.value)} placeholder="IPD Charge" className="flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs" />
                    <input type="number" value={chargePrice} onChange={(e) => setChargePrice(e.target.value)} placeholder="₹" className="w-20 rounded-lg border border-slate-300 px-2 py-1.5 text-xs" />
                    <button
                      type="button"
                      disabled={!chargeDesc || !chargePrice}
                      onClick={() => addChargeMutation.mutate()}
                      className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                    >
                      Bill
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div>
              <h3 className="text-xs font-bold uppercase text-slate-600 mb-2">Clinical Notes Timeline</h3>
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {detail.notes.map((n) => (
                  <div key={n.id} className="rounded-xl border border-slate-200 p-3 text-xs">
                    <div className="flex justify-between font-semibold text-slate-800">
                      <span>{n.noteType} · {n.author.fullName}</span>
                      <span className="text-slate-400">{new Date(n.recordedAt).toLocaleString()}</span>
                    </div>
                    <p className="mt-1 text-slate-600">{n.note}</p>
                  </div>
                ))}
              </div>
            </div>

            {detail.status === 'ADMITTED' && canDischarge && !dischargeOpen && (
              <div className="flex justify-end border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() => setDischargeOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Discharge Patient & Free Bed
                </button>
              </div>
            )}

            {dischargeOpen && (
              <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4 space-y-3">
                <div className="text-xs font-bold text-rose-900">Discharge Summary & Final Bed Billing</div>
                <textarea
                  rows={2}
                  value={dischargeSummary}
                  onChange={(e) => setDischargeSummary(e.target.value)}
                  placeholder="Discharge summary & condition at discharge..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                />
                <input
                  value={dischargeInstructions}
                  onChange={(e) => setDischargeInstructions(e.target.value)}
                  placeholder="Home care & follow-up instructions..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                />
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setDischargeOpen(false)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs">Cancel</button>
                  <button
                    type="button"
                    disabled={!dischargeSummary.trim() || dischargeMutation.isPending}
                    onClick={() => dischargeMutation.mutate()}
                    className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Confirm Discharge
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
