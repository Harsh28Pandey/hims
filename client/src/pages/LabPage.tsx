import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Beaker, CheckCircle2, FileDown, FlaskConical, Play, Plus, Search, TestTube2 } from 'lucide-react';
import { apiRequest, apiRequestWithMeta, downloadAuthorizedFile } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { EmptyState, ErrorState, LoadingState, Modal, Pagination, StatusBadge } from '../components/ui';

interface LabTest {
  id: string;
  code: string;
  name: string;
  category: string;
  sampleType: string;
  unit: string;
  normalRangeMin: string | null;
  normalRangeMax: string | null;
  referenceText: string | null;
  price: string;
  turnaroundHours: number;
  isActive: boolean;
}

interface LabOrderItemRow {
  id: string;
  testName: string;
  price: string;
  resultValue: string | null;
  unit: string;
  referenceRange: string;
  isAbnormal: boolean;
  abnormalFlag: string;
}

interface LabOrderRow {
  id: string;
  orderNumber: string;
  status: string;
  priority: string;
  orderedAt: string;
  patient: { id: string; uhid: string; firstName: string; lastName: string; phone: string };
  doctor: { user: { fullName: string } };
  items: LabOrderItemRow[];
}

export default function LabPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [tab, setTab] = useState<'orders' | 'catalog'>('orders');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const [orderOpen, setOrderOpen] = useState(false);
  const [orderPatientId, setOrderPatientId] = useState('');
  const [orderPriority, setOrderPriority] = useState('ROUTINE');
  const [selectedTests, setSelectedTests] = useState<string[]>([]);

  const [resultsOrder, setResultsOrder] = useState<LabOrderRow | null>(null);
  const [resultDrafts, setResultDrafts] = useState<Record<string, { value: string; remarks: string }>>({});

  const [testOpen, setTestOpen] = useState(false);
  const [testCode, setTestCode] = useState('');
  const [testName, setTestName] = useState('');
  const [testCat, setTestCat] = useState('Biochemistry');
  const [testSample, setTestSample] = useState('Serum');
  const [testUnit, setTestUnit] = useState('mg/dL');
  const [testMin, setTestMin] = useState('');
  const [testMax, setTestMax] = useState('');
  const [testPrice, setTestPrice] = useState('500');

  const canWorkLab = ['HOSPITAL_ADMIN', 'LAB_TECH'].includes(user?.role || '');
  const canCreateOrder = ['HOSPITAL_ADMIN', 'DOCTOR', 'RECEPTIONIST', 'LAB_TECH'].includes(user?.role || '');

  const ordersQuery = useQuery({
    queryKey: ['lab-orders', search, statusFilter, page],
    queryFn: () =>
      apiRequestWithMeta<LabOrderRow[]>(
        `/lab/orders?q=${encodeURIComponent(search)}&status=${statusFilter}&page=${page}&limit=15`
      )
  });

  const catalogQuery = useQuery({
    queryKey: ['lab-catalog'],
    queryFn: () => apiRequest<LabTest[]>('/lab/catalog')
  });

  const patientsQuery = useQuery({
    queryKey: ['patients-options-lab'],
    enabled: orderOpen,
    queryFn: () => apiRequest<{ id: string; uhid: string; firstName: string; lastName: string }[]>('/patients?status=ACTIVE&limit=100')
  });

  const createOrderMutation = useMutation({
    mutationFn: () =>
      apiRequest('/lab/orders', {
        method: 'POST',
        body: { patientId: orderPatientId, priority: orderPriority, testCatalogIds: selectedTests }
      }),
    onSuccess: () => {
      showToast('Lab Order created', 'Diagnostic order sent to lab queue', 'success');
      setOrderOpen(false);
      setSelectedTests([]);
      qc.invalidateQueries({ queryKey: ['lab-orders'] });
    },
    onError: (err) => showToast('Failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const collectMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/lab/orders/${id}/collect-sample`, { method: 'PATCH' }),
    onSuccess: () => {
      showToast('Sample collected', 'Order moved to Sample Collected', 'success');
      qc.invalidateQueries({ queryKey: ['lab-orders'] });
    }
  });

  const processMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/lab/orders/${id}/process`, { method: 'PATCH' }),
    onSuccess: () => {
      showToast('Processing started', 'Sample is now processing', 'success');
      qc.invalidateQueries({ queryKey: ['lab-orders'] });
    }
  });

  const submitResultsMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/lab/orders/${resultsOrder!.id}/results`, {
        method: 'POST',
        body: {
          items: resultsOrder!.items.map((it) => ({
            itemId: it.id,
            resultValue: resultDrafts[it.id]?.value || '0',
            remarks: resultDrafts[it.id]?.remarks || ''
          }))
        }
      }),
    onSuccess: () => {
      showToast('Results verified', 'Abnormal flags computed and report published', 'success');
      setResultsOrder(null);
      qc.invalidateQueries({ queryKey: ['lab-orders'] });
    },
    onError: (err) => showToast('Failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const createTestMutation = useMutation({
    mutationFn: () =>
      apiRequest('/lab/catalog', {
        method: 'POST',
        body: {
          code: testCode,
          name: testName,
          category: testCat,
          sampleType: testSample,
          unit: testUnit,
          normalRangeMin: testMin ? Number(testMin) : null,
          normalRangeMax: testMax ? Number(testMax) : null,
          referenceText: testMin && testMax ? `${testMin} - ${testMax} ${testUnit}` : undefined,
          price: Number(testPrice)
        }
      }),
    onSuccess: () => {
      showToast('Lab test added', `${testName} added to catalog`, 'success');
      setTestOpen(false);
      setTestCode('');
      setTestName('');
      qc.invalidateQueries({ queryKey: ['lab-catalog'] });
    },
    onError: (err) => showToast('Error', err instanceof Error ? err.message : 'Error', 'error')
  });

  function openResultsModal(order: LabOrderRow) {
    setResultsOrder(order);
    const initial: Record<string, { value: string; remarks: string }> = {};
    order.items.forEach((it) => {
      initial[it.id] = { value: it.resultValue || '', remarks: '' };
    });
    setResultDrafts(initial);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Diagnostic Laboratory</h1>
          <p className="text-sm text-slate-500">Sample tracking, automated abnormal reference flagging, and authorized PDF reports.</p>
        </div>
        <div className="flex gap-2">
          {canWorkLab && (
            <button
              type="button"
              onClick={() => setTestOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Beaker className="h-4 w-4" />
              Add Catalog Test
            </button>
          )}
          {canCreateOrder && (
            <button
              type="button"
              onClick={() => setOrderOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700"
            >
              <Plus className="h-4 w-4" />
              New Lab Order
            </button>
          )}
        </div>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTab('orders')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold border ${
            tab === 'orders' ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-slate-700 border-slate-200'
          }`}
        >
          <FlaskConical className="h-4 w-4" />
          Lab Orders Queue
        </button>
        <button
          type="button"
          onClick={() => setTab('catalog')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold border ${
            tab === 'catalog' ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-slate-700 border-slate-200'
          }`}
        >
          <TestTube2 className="h-4 w-4" />
          Test Catalogue ({catalogQuery.data?.length || 0})
        </button>
      </div>

      {tab === 'orders' && (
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
                placeholder="Search order #, patient, UHID..."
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
              <option value="ORDERED">Ordered</option>
              <option value="SAMPLE_COLLECTED">Sample Collected</option>
              <option value="PROCESSING">Processing</option>
              <option value="COMPLETED">Completed</option>
            </select>
          </div>

          {ordersQuery.isLoading ? (
            <LoadingState label="Loading lab orders..." />
          ) : ordersQuery.isError ? (
            <ErrorState message="Failed to load lab orders" onRetry={() => ordersQuery.refetch()} />
          ) : (ordersQuery.data?.data || []).length === 0 ? (
            <EmptyState title="No lab orders found" description="Create a lab order or adjust your filter." />
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Order</th>
                      <th className="px-4 py-3 font-semibold">Patient</th>
                      <th className="px-4 py-3 font-semibold">Tests & Flags</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {ordersQuery.data!.data.map((o) => (
                      <tr key={o.id}>
                        <td className="px-4 py-3.5 text-xs">
                          <div className="font-mono font-semibold text-sky-700">{o.orderNumber}</div>
                          <div className="text-slate-500">{o.priority} · {o.orderedAt.slice(0, 10)}</div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-semibold text-slate-900">{o.patient.firstName} {o.patient.lastName}</div>
                          <div className="text-xs text-slate-500">{o.patient.uhid}</div>
                        </td>
                        <td className="px-4 py-3.5 text-xs space-y-1">
                          {o.items.map((it) => (
                            <div key={it.id} className="flex items-center gap-2">
                              <span className="font-medium text-slate-800">{it.testName}</span>
                              {it.resultValue && (
                                <span className={it.isAbnormal ? 'font-bold text-rose-600' : 'text-emerald-700'}>
                                  {it.resultValue} {it.unit} ({it.abnormalFlag})
                                </span>
                              )}
                            </div>
                          ))}
                        </td>
                        <td className="px-4 py-3.5"><StatusBadge status={o.status} /></td>
                        <td className="px-4 py-3.5">
                          <div className="flex justify-end gap-2">
                            {canWorkLab && o.status === 'ORDERED' && (
                              <button
                                type="button"
                                onClick={() => collectMutation.mutate(o.id)}
                                className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white"
                              >
                                Collect Sample
                              </button>
                            )}
                            {canWorkLab && o.status === 'SAMPLE_COLLECTED' && (
                              <button
                                type="button"
                                onClick={() => processMutation.mutate(o.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-xs font-semibold text-white"
                              >
                                <Play className="h-3 w-3" />
                                Process
                              </button>
                            )}
                            {canWorkLab && o.status !== 'COMPLETED' && o.status !== 'CANCELLED' && (
                              <button
                                type="button"
                                onClick={() => openResultsModal(o)}
                                className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1.5 text-xs font-semibold text-white"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Enter Results
                              </button>
                            )}
                            {o.status === 'COMPLETED' && (
                              <button
                                type="button"
                                onClick={() => downloadAuthorizedFile(`/lab/orders/${o.id}/report-pdf`, `lab-report-${o.orderNumber}.pdf`)}
                                className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-700"
                              >
                                <FileDown className="h-3.5 w-3.5" />
                                Report PDF
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {ordersQuery.data?.meta && (
                <Pagination
                  page={ordersQuery.data.meta.page}
                  totalPages={ordersQuery.data.meta.totalPages}
                  total={ordersQuery.data.meta.total}
                  onPageChange={setPage}
                />
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'catalog' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Code</th>
                <th className="px-4 py-3 font-semibold">Test Name</th>
                <th className="px-4 py-3 font-semibold">Sample</th>
                <th className="px-4 py-3 font-semibold">Reference Range</th>
                <th className="px-4 py-3 font-semibold text-right">Fee (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(catalogQuery.data || []).map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-3 font-mono text-xs font-bold text-sky-700">{t.code}</td>
                  <td className="px-4 py-3 font-medium text-slate-900">{t.name}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{t.sampleType}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{t.referenceText || `${t.normalRangeMin}-${t.normalRangeMax} ${t.unit}`}</td>
                  <td className="px-4 py-3 text-right font-semibold text-slate-900">₹{Number(t.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={orderOpen} title="Create Laboratory Order" onClose={() => setOrderOpen(false)} maxWidth="max-w-xl">
        <div className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Patient</label>
              <select value={orderPatientId} onChange={(e) => setOrderPatientId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
                <option value="">Select patient</option>
                {(patientsQuery.data || []).map((p) => (
                  <option key={p.id} value={p.id}>{p.uhid} — {p.firstName} {p.lastName}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
              <select value={orderPriority} onChange={(e) => setOrderPriority(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
                <option value="ROUTINE">Routine</option>
                <option value="URGENT">Urgent</option>
                <option value="STAT">STAT</option>
              </select>
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto">
            {(catalogQuery.data || []).map((t) => (
              <label key={t.id} className="flex items-center gap-2 rounded-xl border border-slate-200 p-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedTests.includes(t.id)}
                  onChange={(e) =>
                    setSelectedTests((prev) =>
                      e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)
                    )
                  }
                />
                <span className="flex-1 font-medium text-slate-800">{t.name}</span>
                <span className="text-slate-500">₹{Number(t.price)}</span>
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOrderOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button
              type="button"
              disabled={!orderPatientId || selectedTests.length === 0}
              onClick={() => createOrderMutation.mutate()}
              className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
            >
              Submit Order
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={Boolean(resultsOrder)} title={`Enter Results — ${resultsOrder?.orderNumber || ''}`} onClose={() => setResultsOrder(null)} maxWidth="max-w-2xl">
        <div className="space-y-4">
          {resultsOrder?.items.map((it) => (
            <div key={it.id} className="rounded-xl border border-slate-200 p-4 space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold text-slate-900">{it.testName}</span>
                <span className="text-xs text-slate-500">Ref: {it.referenceRange} ({it.unit})</span>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  value={resultDrafts[it.id]?.value || ''}
                  onChange={(e) =>
                    setResultDrafts((prev) => ({ ...prev, [it.id]: { ...prev[it.id], value: e.target.value } }))
                  }
                  placeholder={`Numeric or text result (${it.unit})`}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  value={resultDrafts[it.id]?.remarks || ''}
                  onChange={(e) =>
                    setResultDrafts((prev) => ({ ...prev, [it.id]: { ...prev[it.id], remarks: e.target.value } }))
                  }
                  placeholder="Optional remarks"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
          ))}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setResultsOrder(null)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="button" onClick={() => submitResultsMutation.mutate()} className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white">Verify & Publish Report</button>
          </div>
        </div>
      </Modal>

      <Modal open={testOpen} title="Add Diagnostic Test" onClose={() => setTestOpen(false)}>
        <div className="grid sm:grid-cols-2 gap-3">
          <input value={testCode} onChange={(e) => setTestCode(e.target.value)} placeholder="Code (e.g. CRP)" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input value={testName} onChange={(e) => setTestName(e.target.value)} placeholder="Test Name" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input value={testCat} onChange={(e) => setTestCat(e.target.value)} placeholder="Category" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input value={testSample} onChange={(e) => setTestSample(e.target.value)} placeholder="Sample Type" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input value={testUnit} onChange={(e) => setTestUnit(e.target.value)} placeholder="Unit" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input type="number" value={testPrice} onChange={(e) => setTestPrice(e.target.value)} placeholder="Price ₹" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input type="number" step="0.01" value={testMin} onChange={(e) => setTestMin(e.target.value)} placeholder="Min Range" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input type="number" step="0.01" value={testMax} onChange={(e) => setTestMax(e.target.value)} placeholder="Max Range" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => setTestOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
          <button type="button" onClick={() => createTestMutation.mutate()} className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white">Save Test</button>
        </div>
      </Modal>
    </div>
  );
}
