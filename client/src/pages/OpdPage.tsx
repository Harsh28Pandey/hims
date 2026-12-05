import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  FileDown,
  Play,
  Plus,
  Search,
  Stethoscope,
  Trash2,
  XCircle
} from 'lucide-react';
import { apiRequest, apiRequestWithMeta, downloadAuthorizedFile } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { EmptyState, ErrorState, LoadingState, Modal, Pagination, StatusBadge } from '../components/ui';

interface OpdVisitRow {
  id: string;
  tokenNumber: number;
  visitDate: string;
  status: 'WAITING' | 'IN_CONSULTATION' | 'COMPLETED' | 'CANCELLED';
  chiefComplaint: string | null;
  symptoms: string | null;
  diagnosis: string | null;
  vitals: Record<string, number> | null;
  patient: { id: string; uhid: string; firstName: string; lastName: string; phone: string; allergies: string | null };
  doctor: { id: string; user: { fullName: string }; department: { name: string } };
  prescriptions: { id: string; items: { id: string; medicineName: string; dosage: string; frequency: string }[] }[];
  labOrders: { id: string; orderNumber: string; status: string }[];
}

interface OpdOptions {
  medicines: { id: string; code: string; name: string; strength: string }[];
  labTests: { id: string; code: string; name: string; price: string }[];
  patients: { id: string; uhid: string; firstName: string; lastName: string }[];
  doctors: { id: string; user: { fullName: string }; department: { name: string } }[];
}

interface RxDraft {
  medicineId: string;
  medicineName: string;
  dosage: string;
  frequency: string;
  durationDays: number;
  quantityPrescribed: number;
  instructions: string;
}

export default function OpdPage() {
  const { user } = useAuth();
  const { showToast, confirm } = useToast();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const [walkInOpen, setWalkInOpen] = useState(false);
  const [walkPatientId, setWalkPatientId] = useState('');
  const [walkDoctorId, setWalkDoctorId] = useState('');
  const [walkComplaint, setWalkComplaint] = useState('');

  const [vitalsVisit, setVitalsVisit] = useState<OpdVisitRow | null>(null);
  const [bpSys, setBpSys] = useState('120');
  const [bpDia, setBpDia] = useState('80');
  const [pulse, setPulse] = useState('76');
  const [temp, setTemp] = useState('98.6');
  const [spo2, setSpo2] = useState('98');
  const [weight, setWeight] = useState('68');

  const [consultVisit, setConsultVisit] = useState<OpdVisitRow | null>(null);
  const [symptoms, setSymptoms] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [followUpDate, setFollowUpDate] = useState('');
  const [rxList, setRxList] = useState<RxDraft[]>([]);
  const [selectedTestIds, setSelectedTestIds] = useState<string[]>([]);

  const canCreate = ['HOSPITAL_ADMIN', 'RECEPTIONIST', 'NURSE', 'DOCTOR'].includes(user?.role || '');
  const canConsult = ['HOSPITAL_ADMIN', 'DOCTOR'].includes(user?.role || '');

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['opd-visits', search, statusFilter, page],
    queryFn: () =>
      apiRequestWithMeta<OpdVisitRow[]>(
        `/opd?q=${encodeURIComponent(search)}&status=${statusFilter}&page=${page}&limit=20`
      ),
    refetchInterval: 10000
  });

  const optionsQuery = useQuery({
    queryKey: ['opd-options'],
    enabled: walkInOpen || Boolean(consultVisit),
    queryFn: () => apiRequest<OpdOptions>('/opd/options')
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest('/opd', {
        method: 'POST',
        body: {
          patientId: walkPatientId,
          doctorId: walkDoctorId,
          chiefComplaint: walkComplaint
        }
      }),
    onSuccess: () => {
      showToast('OPD Token issued', 'Patient added to waiting queue', 'success');
      setWalkInOpen(false);
      setWalkComplaint('');
      qc.invalidateQueries({ queryKey: ['opd-visits'] });
    },
    onError: (err) => showToast('Failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const vitalsMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/opd/${vitalsVisit!.id}/vitals`, {
        method: 'PATCH',
        body: {
          bpSystolic: Number(bpSys),
          bpDiastolic: Number(bpDia),
          pulse: Number(pulse),
          temperature: Number(temp),
          spo2: Number(spo2),
          weight: Number(weight)
        }
      }),
    onSuccess: () => {
      showToast('Vitals recorded', 'Patient vitals updated', 'success');
      setVitalsVisit(null);
      qc.invalidateQueries({ queryKey: ['opd-visits'] });
    },
    onError: (err) => showToast('Error', err instanceof Error ? err.message : 'Error', 'error')
  });

  const startMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/opd/${id}/start`, { method: 'PATCH' }),
    onSuccess: () => {
      showToast('Consultation started', 'Visit moved to In Consultation', 'success');
      qc.invalidateQueries({ queryKey: ['opd-visits'] });
    },
    onError: (err) => showToast('Error', err instanceof Error ? err.message : 'Error', 'error')
  });

  const completeMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/opd/${consultVisit!.id}/complete`, {
        method: 'POST',
        body: {
          symptoms,
          diagnosis,
          clinicalNotes,
          followUpDate: followUpDate || undefined,
          prescriptions: rxList.length > 0 ? rxList : undefined,
          labOrder: selectedTestIds.length > 0 ? { priority: 'ROUTINE', testCatalogIds: selectedTestIds } : undefined
        }
      }),
    onSuccess: () => {
      showToast('Consultation completed', 'Prescription, lab orders, and bill items generated', 'success');
      setConsultVisit(null);
      setRxList([]);
      setSelectedTestIds([]);
      qc.invalidateQueries({ queryKey: ['opd-visits'] });
    },
    onError: (err) => showToast('Failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/opd/${id}/cancel`, { method: 'PATCH' }),
    onSuccess: () => {
      showToast('Visit cancelled', 'OPD visit cancelled', 'info');
      qc.invalidateQueries({ queryKey: ['opd-visits'] });
    }
  });

  function openConsult(visit: OpdVisitRow) {
    setConsultVisit(visit);
    setSymptoms(visit.symptoms || visit.chiefComplaint || '');
    setDiagnosis(visit.diagnosis || '');
    setClinicalNotes('');
    setFollowUpDate('');
    setRxList([]);
    setSelectedTestIds([]);
  }

  function addMedicineRow(medId: string) {
    const med = optionsQuery.data?.medicines.find((m) => m.id === medId);
    if (!med) return;
    setRxList((prev) => [
      ...prev,
      {
        medicineId: med.id,
        medicineName: `${med.name} (${med.strength})`,
        dosage: '1 unit',
        frequency: 'BD (Twice daily)',
        durationDays: 5,
        quantityPrescribed: 10,
        instructions: 'After meals'
      }
    ]);
  }

  async function handleCancel(v: OpdVisitRow) {
    const ok = await confirm({
      title: `Cancel OPD Token #${v.tokenNumber}?`,
      description: `Cancel visit for ${v.patient.firstName} ${v.patient.lastName}?`,
      confirmLabel: 'Cancel Visit',
      danger: true
    });
    if (ok) cancelMutation.mutate(v.id);
  }

  const visits = data?.data || [];
  const meta = data?.meta;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">OPD Queue & Consultations</h1>
          <p className="text-sm text-slate-500">Live token queue, triage vitals, diagnosis, prescriptions, and lab orders.</p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={() => setWalkInOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700"
          >
            <Plus className="h-4 w-4" />
            New Walk-In Token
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
            placeholder="Search UHID, patient, doctor, diagnosis..."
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
          <option value="WAITING">Waiting</option>
          <option value="IN_CONSULTATION">In Consultation</option>
          <option value="COMPLETED">Completed</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
      </div>

      {isLoading ? (
        <LoadingState label="Loading OPD queue..." />
      ) : isError ? (
        <ErrorState message={error instanceof Error ? error.message : 'Failed to load OPD queue'} onRetry={() => refetch()} />
      ) : visits.length === 0 ? (
        <EmptyState title="No OPD visits found" description="Check in an appointment or issue a walk-in token." />
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Token</th>
                  <th className="px-4 py-3 font-semibold">Patient</th>
                  <th className="px-4 py-3 font-semibold">Doctor</th>
                  <th className="px-4 py-3 font-semibold">Vitals & Diagnosis</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {visits.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50/50">
                    <td className="px-4 py-3.5">
                      <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-sky-100 font-bold text-sky-800 text-sm">
                        #{v.tokenNumber}
                      </span>
                      <div className="text-[11px] text-slate-500 mt-1">{v.visitDate.slice(0, 10)}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-900">
                        {v.patient.firstName} {v.patient.lastName}
                      </div>
                      <div className="text-xs text-slate-500">{v.patient.uhid}</div>
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <div className="font-semibold text-slate-900">{v.doctor.user.fullName}</div>
                      <div className="text-slate-500">{v.doctor.department.name}</div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      {v.vitals ? (
                        <div>
                          BP {v.vitals.bpSystolic ?? '-'}/{v.vitals.bpDiastolic ?? '-'} · Pulse {v.vitals.pulse ?? '-'} · SpO2 {v.vitals.spo2 ?? '-'}%
                        </div>
                      ) : (
                        <div className="text-slate-400">Vitals pending</div>
                      )}
                      <div className="font-medium text-slate-800 mt-0.5">
                        {v.diagnosis || v.chiefComplaint || 'Awaiting assessment'}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={v.status} />
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center justify-end gap-2 flex-wrap">
                        {v.status !== 'COMPLETED' && v.status !== 'CANCELLED' && canCreate && (
                          <button
                            type="button"
                            onClick={() => {
                              setVitalsVisit(v);
                              setBpSys(String(v.vitals?.bpSystolic || 120));
                              setBpDia(String(v.vitals?.bpDiastolic || 80));
                              setPulse(String(v.vitals?.pulse || 76));
                              setTemp(String(v.vitals?.temperature || 98.6));
                              setSpo2(String(v.vitals?.spo2 || 98));
                              setWeight(String(v.vitals?.weight || 68));
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Activity className="h-3.5 w-3.5" />
                            Vitals
                          </button>
                        )}
                        {v.status === 'WAITING' && canConsult && (
                          <button
                            type="button"
                            onClick={() => startMutation.mutate(v.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                          >
                            <Play className="h-3.5 w-3.5" />
                            Start
                          </button>
                        )}
                        {(v.status === 'WAITING' || v.status === 'IN_CONSULTATION') && canConsult && (
                          <button
                            type="button"
                            onClick={() => openConsult(v)}
                            className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
                          >
                            <Stethoscope className="h-3.5 w-3.5" />
                            Consult
                          </button>
                        )}
                        {v.status === 'COMPLETED' && (
                          <button
                            type="button"
                            onClick={() =>
                              downloadAuthorizedFile(`/opd/${v.id}/prescription-pdf`, `prescription-${v.patient.uhid}.pdf`)
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100"
                          >
                            <FileDown className="h-3.5 w-3.5" />
                            Rx PDF
                          </button>
                        )}
                        {(v.status === 'WAITING' || v.status === 'IN_CONSULTATION') && canCreate && (
                          <button
                            type="button"
                            onClick={() => handleCancel(v)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1.5 text-xs text-rose-700 hover:bg-rose-50"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {meta && <Pagination page={meta.page} totalPages={meta.totalPages} total={meta.total} onPageChange={setPage} />}
        </div>
      )}

      <Modal open={walkInOpen} title="Issue Walk-In OPD Token" onClose={() => setWalkInOpen(false)}>
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Patient</label>
            <select value={walkPatientId} onChange={(e) => setWalkPatientId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value="">Select patient</option>
              {(optionsQuery.data?.patients || []).map((p) => (
                <option key={p.id} value={p.id}>{p.uhid} — {p.firstName} {p.lastName}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Doctor</label>
            <select value={walkDoctorId} onChange={(e) => setWalkDoctorId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value="">Select doctor</option>
              {(optionsQuery.data?.doctors || []).map((d) => (
                <option key={d.id} value={d.id}>{d.user.fullName} ({d.department.name})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Chief Complaint</label>
            <input value={walkComplaint} onChange={(e) => setWalkComplaint(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setWalkInOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button
              type="button"
              disabled={!walkPatientId || !walkDoctorId || createMutation.isPending}
              onClick={() => createMutation.mutate()}
              className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
            >
              Issue Token
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(vitalsVisit)} title={`Record Vitals — Token #${vitalsVisit?.tokenNumber || ''}`} onClose={() => setVitalsVisit(null)}>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">BP Systolic</label>
            <input type="number" value={bpSys} onChange={(e) => setBpSys(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">BP Diastolic</label>
            <input type="number" value={bpDia} onChange={(e) => setBpDia(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Pulse (bpm)</label>
            <input type="number" value={pulse} onChange={(e) => setPulse(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Temp (°F)</label>
            <input type="number" step="0.1" value={temp} onChange={(e) => setTemp(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">SpO2 (%)</label>
            <input type="number" value={spo2} onChange={(e) => setSpo2(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Weight (kg)</label>
            <input type="number" step="0.1" value={weight} onChange={(e) => setWeight(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => setVitalsVisit(null)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
          <button type="button" onClick={() => vitalsMutation.mutate()} className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white">Save Vitals</button>
        </div>
      </Modal>

      <Modal
        open={Boolean(consultVisit)}
        title={`OPD Consultation — ${consultVisit?.patient.firstName || ''} ${consultVisit?.patient.lastName || ''}`}
        onClose={() => setConsultVisit(null)}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-4">
          {consultVisit?.patient.allergies && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
              Allergy Alert: {consultVisit.patient.allergies}
            </div>
          )}
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Symptoms</label>
              <textarea rows={2} value={symptoms} onChange={(e) => setSymptoms(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Diagnosis</label>
              <textarea rows={2} value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Clinical Notes</label>
              <input value={clinicalNotes} onChange={(e) => setClinicalNotes(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Follow-Up Date</label>
              <input type="date" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-3 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-bold uppercase text-slate-700">Prescribe Medicines</span>
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) addMedicineRow(e.target.value);
                }}
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs bg-white"
              >
                <option value="">+ Add Medicine to Rx</option>
                {(optionsQuery.data?.medicines || []).map((m) => (
                  <option key={m.id} value={m.id}>{m.name} ({m.strength})</option>
                ))}
              </select>
            </div>
            {rxList.map((rx, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center rounded-xl bg-slate-50 p-2 text-xs">
                <div className="col-span-4 font-semibold text-slate-800 truncate">{rx.medicineName}</div>
                <input
                  value={rx.dosage}
                  onChange={(e) => setRxList((prev) => prev.map((it, i) => (i === idx ? { ...it, dosage: e.target.value } : it)))}
                  placeholder="Dosage"
                  className="col-span-2 rounded-lg border border-slate-300 px-2 py-1 bg-white"
                />
                <input
                  value={rx.frequency}
                  onChange={(e) => setRxList((prev) => prev.map((it, i) => (i === idx ? { ...it, frequency: e.target.value } : it)))}
                  placeholder="Freq"
                  className="col-span-3 rounded-lg border border-slate-300 px-2 py-1 bg-white"
                />
                <input
                  type="number"
                  value={rx.quantityPrescribed}
                  onChange={(e) =>
                    setRxList((prev) =>
                      prev.map((it, i) => (i === idx ? { ...it, quantityPrescribed: Number(e.target.value) || 1 } : it))
                    )
                  }
                  className="col-span-2 rounded-lg border border-slate-300 px-2 py-1 bg-white"
                />
                <button
                  type="button"
                  onClick={() => setRxList((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 text-rose-600 flex justify-center"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="border-t border-slate-200 pt-3">
            <div className="text-xs font-bold uppercase text-slate-700 mb-2">Order Laboratory Tests</div>
            <div className="grid sm:grid-cols-2 gap-2 max-h-36 overflow-y-auto">
              {(optionsQuery.data?.labTests || []).map((t) => {
                const checked = selectedTestIds.includes(t.id);
                return (
                  <label key={t.id} className="flex items-center gap-2 rounded-xl border border-slate-200 p-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        setSelectedTestIds((prev) =>
                          e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)
                        );
                      }}
                    />
                    <span className="flex-1 truncate font-medium text-slate-800">{t.name}</span>
                    <span className="text-slate-500">₹{Number(t.price)}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setConsultVisit(null)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button
              type="button"
              disabled={!symptoms.trim() || !diagnosis.trim() || completeMutation.isPending}
              onClick={() => completeMutation.mutate()}
              className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
            >
              {completeMutation.isPending ? 'Completing...' : 'Complete Consultation'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
