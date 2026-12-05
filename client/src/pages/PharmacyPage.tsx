import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, PackagePlus, Pill, Plus, Search, ShoppingBag } from 'lucide-react';
import { apiRequest, apiRequestWithMeta } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { EmptyState, ErrorState, LoadingState, Modal, Pagination, StatusBadge } from '../components/ui';

interface BatchRow {
  id: string;
  batchNumber: string;
  expiryDate: string;
  quantityAvailable: number;
  sellingPrice: string;
}

interface MedicineRow {
  id: string;
  code: string;
  name: string;
  genericName: string;
  manufacturer: string;
  category: string;
  dosageForm: string;
  strength: string;
  unitPrice: string;
  gstPercent: string;
  reorderLevel: number;
  availableStock: number;
  expiredStock: number;
  isLowStock: boolean;
  hasNearExpiry: boolean;
  nearestExpiryDate: string | null;
  batches: BatchRow[];
}

interface PrescriptionRow {
  id: string;
  status: string;
  createdAt: string;
  patient: { id: string; uhid: string; firstName: string; lastName: string };
  doctor: { user: { fullName: string } };
  items: {
    id: string;
    medicineId: string | null;
    medicineName: string;
    quantityPrescribed: number;
    quantityDispensed: number;
  }[];
}

export default function PharmacyPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [tab, setTab] = useState<'catalog' | 'prescriptions' | 'dispenses'>('catalog');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const [medOpen, setMedOpen] = useState(false);
  const [medCode, setMedCode] = useState('');
  const [medName, setMedName] = useState('');
  const [medGeneric, setMedGeneric] = useState('');
  const [medStrength, setMedStrength] = useState('500 mg');
  const [medPrice, setMedPrice] = useState('10');

  const [batchMed, setBatchMed] = useState<MedicineRow | null>(null);
  const [batchNo, setBatchNo] = useState('');
  const [batchExpiry, setBatchExpiry] = useState('');
  const [batchQty, setBatchQty] = useState('100');
  const [batchCost, setBatchCost] = useState('6');
  const [batchSell, setBatchSell] = useState('10');

  const [dispenseOpen, setDispenseOpen] = useState(false);
  const [dispPatientId, setDispPatientId] = useState('');
  const [dispMedId, setDispMedId] = useState('');
  const [dispQty, setDispQty] = useState('10');

  const canManage = ['HOSPITAL_ADMIN', 'PHARMACIST'].includes(user?.role || '');

  const medicinesQuery = useQuery({
    queryKey: ['pharmacy-medicines', search, filter, page],
    queryFn: () =>
      apiRequestWithMeta<MedicineRow[]>(
        `/pharmacy/medicines?q=${encodeURIComponent(search)}&filter=${filter}&page=${page}&limit=15`
      )
  });

  const rxQuery = useQuery({
    queryKey: ['pharmacy-prescriptions'],
    enabled: tab === 'prescriptions',
    queryFn: () => apiRequest<PrescriptionRow[]>('/pharmacy/prescriptions')
  });

  const dispensesQuery = useQuery({
    queryKey: ['pharmacy-dispenses'],
    enabled: tab === 'dispenses',
    queryFn: () =>
      apiRequestWithMeta<{
        id: string;
        dispenseNumber: string;
        totalAmount: string;
        dispensedAt: string;
        patient: { uhid: string; firstName: string; lastName: string };
        invoice: { invoiceNumber: string } | null;
      }[]>('/pharmacy/dispenses')
  });

  const patientsQuery = useQuery({
    queryKey: ['patients-options-pharm'],
    enabled: dispenseOpen,
    queryFn: () => apiRequest<{ id: string; uhid: string; firstName: string; lastName: string }[]>('/patients?status=ACTIVE&limit=100')
  });

  const createMedMutation = useMutation({
    mutationFn: () =>
      apiRequest('/pharmacy/medicines', {
        method: 'POST',
        body: {
          code: medCode,
          name: medName,
          genericName: medGeneric,
          manufacturer: 'Standard Pharma',
          category: 'General',
          dosageForm: 'TABLET',
          strength: medStrength,
          unitPrice: Number(medPrice)
        }
      }),
    onSuccess: () => {
      showToast('Medicine added', `${medName} created`, 'success');
      setMedOpen(false);
      qc.invalidateQueries({ queryKey: ['pharmacy-medicines'] });
    },
    onError: (err) => showToast('Error', err instanceof Error ? err.message : 'Error', 'error')
  });

  const addBatchMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/pharmacy/medicines/${batchMed!.id}/batches`, {
        method: 'POST',
        body: {
          batchNumber: batchNo,
          expiryDate: batchExpiry,
          quantityReceived: Number(batchQty),
          purchasePrice: Number(batchCost),
          sellingPrice: Number(batchSell)
        }
      }),
    onSuccess: () => {
      showToast('Batch received', `Stock added to ${batchMed!.name}`, 'success');
      setBatchMed(null);
      setBatchNo('');
      qc.invalidateQueries({ queryKey: ['pharmacy-medicines'] });
    },
    onError: (err) => showToast('Error', err instanceof Error ? err.message : 'Error', 'error')
  });

  const dispenseMutation = useMutation({
    mutationFn: (payload: { patientId: string; prescriptionId?: string; items: { medicineId: string; quantity: number }[] }) =>
      apiRequest<{ dispenseNumber: string; invoice: { invoiceNumber: string } }>('/pharmacy/dispense', {
        method: 'POST',
        body: payload
      }),
    onSuccess: (res) => {
      showToast('Dispensed (FEFO)', `${res.dispenseNumber} billed to ${res.invoice?.invoiceNumber}`, 'success');
      setDispenseOpen(false);
      qc.invalidateQueries({ queryKey: ['pharmacy-medicines'] });
      qc.invalidateQueries({ queryKey: ['pharmacy-prescriptions'] });
      qc.invalidateQueries({ queryKey: ['pharmacy-dispenses'] });
    },
    onError: (err) => showToast('Dispense blocked', err instanceof Error ? err.message : 'Error', 'error')
  });

  function dispensePrescription(rx: PrescriptionRow) {
    const items = rx.items
      .filter((it) => it.medicineId && it.quantityPrescribed > it.quantityDispensed)
      .map((it) => ({
        medicineId: it.medicineId!,
        quantity: it.quantityPrescribed - it.quantityDispensed
      }));
    if (items.length === 0) return;
    dispenseMutation.mutate({ patientId: rx.patient.id, prescriptionId: rx.id, items });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Pharmacy & Dispensing (FEFO)</h1>
          <p className="text-sm text-slate-500">Batch expiry control, earliest-expiry-first dispensing, and automatic bill generation.</p>
        </div>
        {canManage && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setMedOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-4 w-4" />
              Add Medicine
            </button>
            <button
              type="button"
              onClick={() => setDispenseOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700"
            >
              <ShoppingBag className="h-4 w-4" />
              Quick Dispense
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { key: 'catalog', label: 'Medicines & Batches' },
          { key: 'prescriptions', label: 'Prescriptions Queue' },
          { key: 'dispenses', label: 'Dispense History' }
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key as typeof tab)}
            className={`rounded-xl px-4 py-2 text-xs font-semibold border ${
              tab === item.key ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-slate-700 border-slate-200'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'catalog' && (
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
                placeholder="Search medicine name, generic, code..."
                className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-sm"
              />
            </div>
            <select
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="ALL">All Medicines</option>
              <option value="LOW_STOCK">Low Stock</option>
              <option value="NEAR_EXPIRY">Near Expiry (30 Days)</option>
              <option value="EXPIRED">Has Expired Batches</option>
            </select>
          </div>

          {medicinesQuery.isLoading ? (
            <LoadingState label="Loading pharmacy stock..." />
          ) : medicinesQuery.isError ? (
            <ErrorState message="Failed to load medicines" onRetry={() => medicinesQuery.refetch()} />
          ) : (medicinesQuery.data?.data || []).length === 0 ? (
            <EmptyState title="No medicines found" description="Try another search or stock filter." />
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Medicine</th>
                      <th className="px-4 py-3 font-semibold">Price (₹)</th>
                      <th className="px-4 py-3 font-semibold">Valid Stock</th>
                      <th className="px-4 py-3 font-semibold">Expiry Alerts</th>
                      <th className="px-4 py-3 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {medicinesQuery.data!.data.map((m) => (
                      <tr key={m.id}>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2">
                            <Pill className="h-4 w-4 text-sky-600" />
                            <div>
                              <div className="font-semibold text-slate-900">{m.name} ({m.strength})</div>
                              <div className="text-xs text-slate-500">{m.code} · {m.genericName} · {m.category}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-xs font-semibold text-slate-800">
                          ₹{Number(m.unitPrice).toFixed(2)} (+{Number(m.gstPercent)}% GST)
                        </td>
                        <td className="px-4 py-3.5 text-xs">
                          <div className={`font-bold ${m.isLowStock ? 'text-rose-600' : 'text-emerald-700'}`}>
                            {m.availableStock} units
                          </div>
                          <div className="text-slate-500">Reorder at {m.reorderLevel}</div>
                        </td>
                        <td className="px-4 py-3.5 text-xs space-y-1">
                          {m.nearestExpiryDate && (
                            <div>Next expiry: {m.nearestExpiryDate.slice(0, 10)}</div>
                          )}
                          {m.hasNearExpiry && (
                            <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                              <AlertTriangle className="h-3.5 w-3.5" /> Near expiry batch
                            </span>
                          )}
                          {m.expiredStock > 0 && (
                            <span className="block text-rose-600 font-semibold">
                              {m.expiredStock} expired (blocked)
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => {
                                setBatchMed(m);
                                setBatchSell(String(m.unitPrice));
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <PackagePlus className="h-3.5 w-3.5" />
                              Add Batch
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {medicinesQuery.data?.meta && (
                <Pagination
                  page={medicinesQuery.data.meta.page}
                  totalPages={medicinesQuery.data.meta.totalPages}
                  total={medicinesQuery.data.meta.total}
                  onPageChange={setPage}
                />
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'prescriptions' && (
        <div className="space-y-3">
          {(rxQuery.data || []).map((rx) => (
            <div key={rx.id} className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-900">
                    {rx.patient.firstName} {rx.patient.lastName} ({rx.patient.uhid})
                  </span>
                  <StatusBadge status={rx.status} />
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  Prescribed by {rx.doctor.user.fullName} · {rx.createdAt.slice(0, 10)}
                </div>
                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                  {rx.items.map((it) => (
                    <span key={it.id} className="rounded-lg bg-slate-100 px-2.5 py-1 text-slate-700">
                      {it.medicineName}: {it.quantityDispensed}/{it.quantityPrescribed}
                    </span>
                  ))}
                </div>
              </div>
              {canManage && rx.status !== 'DISPENSED' && (
                <button
                  type="button"
                  onClick={() => dispensePrescription(rx)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Dispense (FEFO) & Bill
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === 'dispenses' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Dispense #</th>
                <th className="px-4 py-3 font-semibold">Patient</th>
                <th className="px-4 py-3 font-semibold">Invoice</th>
                <th className="px-4 py-3 font-semibold text-right">Amount (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(dispensesQuery.data?.data || []).map((d) => (
                <tr key={d.id}>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-sky-700">{d.dispenseNumber}</td>
                  <td className="px-4 py-3 text-sm">{d.patient.firstName} {d.patient.lastName} ({d.patient.uhid})</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{d.invoice?.invoiceNumber || '-'}</td>
                  <td className="px-4 py-3 text-right font-semibold">₹{Number(d.totalAmount).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={medOpen} title="Add Medicine" onClose={() => setMedOpen(false)}>
        <div className="grid sm:grid-cols-2 gap-3">
          <input value={medCode} onChange={(e) => setMedCode(e.target.value)} placeholder="Code (MED-XYZ)" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input value={medName} onChange={(e) => setMedName(e.target.value)} placeholder="Brand Name" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input value={medGeneric} onChange={(e) => setMedGeneric(e.target.value)} placeholder="Generic Name" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input value={medStrength} onChange={(e) => setMedStrength(e.target.value)} placeholder="Strength" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input type="number" value={medPrice} onChange={(e) => setMedPrice(e.target.value)} placeholder="Unit Price ₹" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => setMedOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
          <button type="button" onClick={() => createMedMutation.mutate()} className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white">Save</button>
        </div>
      </Modal>

      <Modal open={Boolean(batchMed)} title={`Receive Batch — ${batchMed?.name || ''}`} onClose={() => setBatchMed(null)}>
        <div className="grid sm:grid-cols-2 gap-3">
          <input value={batchNo} onChange={(e) => setBatchNo(e.target.value)} placeholder="Batch Number" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input type="date" value={batchExpiry} onChange={(e) => setBatchExpiry(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input type="number" value={batchQty} onChange={(e) => setBatchQty(e.target.value)} placeholder="Quantity" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input type="number" step="0.01" value={batchCost} onChange={(e) => setBatchCost(e.target.value)} placeholder="Purchase Price ₹" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input type="number" step="0.01" value={batchSell} onChange={(e) => setBatchSell(e.target.value)} placeholder="Selling Price ₹" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => setBatchMed(null)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
          <button type="button" onClick={() => addBatchMutation.mutate()} className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white">Receive Batch</button>
        </div>
      </Modal>

      <Modal open={dispenseOpen} title="Quick Dispense (FEFO)" onClose={() => setDispenseOpen(false)}>
        <div className="space-y-4">
          <select value={dispPatientId} onChange={(e) => setDispPatientId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
            <option value="">Select patient</option>
            {(patientsQuery.data || []).map((p) => (
              <option key={p.id} value={p.id}>{p.uhid} — {p.firstName} {p.lastName}</option>
            ))}
          </select>
          <select value={dispMedId} onChange={(e) => setDispMedId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
            <option value="">Select medicine</option>
            {(medicinesQuery.data?.data || []).map((m) => (
              <option key={m.id} value={m.id}>{m.name} (Valid stock: {m.availableStock})</option>
            ))}
          </select>
          <input type="number" value={dispQty} onChange={(e) => setDispQty(e.target.value)} placeholder="Quantity" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDispenseOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button
              type="button"
              disabled={!dispPatientId || !dispMedId}
              onClick={() =>
                dispenseMutation.mutate({
                  patientId: dispPatientId,
                  items: [{ medicineId: dispMedId, quantity: Number(dispQty) }]
                })
              }
              className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
            >
              Dispense & Auto-Bill
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
