import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, FileDown, IndianRupee, Plus, Receipt, Search, Trash2, XCircle } from 'lucide-react';
import { apiRequest, apiRequestWithMeta, downloadAuthorizedFile } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { EmptyState, ErrorState, LoadingState, Modal, Pagination, StatusBadge } from '../components/ui';

interface InvoiceItemRow {
  id: string;
  category: string;
  description: string;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
}

interface PaymentRow {
  id: string;
  receiptNumber: string;
  amount: string;
  method: 'CASH' | 'UPI_DEMO' | 'CARD_DEMO';
  referenceNumber: string | null;
  paidAt: string;
}

interface InvoiceRow {
  id: string;
  invoiceNumber: string;
  status: 'DRAFT' | 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';
  subtotal: string;
  discountAmount: string;
  taxPercent: string;
  taxAmount: string;
  totalAmount: string;
  paidAmount: string;
  balanceAmount: string;
  createdAt: string;
  patient: { id: string; uhid: string; firstName: string; lastName: string; phone: string };
  items: InvoiceItemRow[];
  payments: PaymentRow[];
}

interface DraftLine {
  category: 'CONSULTATION' | 'BED' | 'LAB' | 'PHARMACY' | 'PROCEDURE' | 'OTHER';
  description: string;
  quantity: number;
  unitPrice: number;
}

export default function BillingPage() {
  const { user } = useAuth();
  const { showToast, confirm } = useToast();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [patientId, setPatientId] = useState('');
  const [discount, setDiscount] = useState('0');
  const [taxPercent, setTaxPercent] = useState('5');
  const [lines, setLines] = useState<DraftLine[]>([
    { category: 'CONSULTATION', description: 'Specialist Consultation', quantity: 1, unitPrice: 700 }
  ]);

  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceRow | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'CASH' | 'UPI_DEMO' | 'CARD_DEMO'>('CASH');
  const [payRef, setPayRef] = useState('');

  const canBill = ['HOSPITAL_ADMIN', 'ACCOUNTANT', 'RECEPTIONIST'].includes(user?.role || '');

  const invoicesQuery = useQuery({
    queryKey: ['invoices', search, statusFilter, page],
    queryFn: () =>
      apiRequestWithMeta<InvoiceRow[]>(
        `/billing/invoices?q=${encodeURIComponent(search)}&status=${statusFilter}&page=${page}&limit=15`
      )
  });

  const patientsQuery = useQuery({
    queryKey: ['patients-options-bill'],
    enabled: createOpen,
    queryFn: () =>
      apiRequest<{ id: string; uhid: string; firstName: string; lastName: string }[]>('/patients?status=ACTIVE&limit=100')
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest('/billing/invoices', {
        method: 'POST',
        body: {
          patientId,
          discountAmount: Number(discount || 0),
          taxPercent: Number(taxPercent || 0),
          items: lines
        }
      }),
    onSuccess: () => {
      showToast('Invoice issued', 'Tax invoice created successfully', 'success');
      setCreateOpen(false);
      qc.invalidateQueries({ queryKey: ['invoices'] });
    },
    onError: (err) => showToast('Failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const paymentMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ invoice: InvoiceRow; payment: PaymentRow }>(`/billing/invoices/${selectedInvoice!.id}/payments`, {
        method: 'POST',
        body: {
          amount: Number(payAmount),
          method: payMethod,
          referenceNumber: payRef || undefined
        }
      }),
    onSuccess: (res) => {
      showToast('Payment recorded', `Receipt ${res.payment.receiptNumber} issued`, 'success');
      setSelectedInvoice((prev) => (prev ? { ...res.invoice, patient: res.invoice.patient ?? prev.patient } : res.invoice));
      setPayAmount(String(Number(res.invoice.balanceAmount)));
      setPayRef('');
      qc.invalidateQueries({ queryKey: ['invoices'] });
    },
    onError: (err) => showToast('Payment error', err instanceof Error ? err.message : 'Error', 'error')
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/billing/invoices/${id}/cancel`, { method: 'PATCH' }),
    onSuccess: () => {
      showToast('Invoice cancelled', 'Invoice marked as cancelled', 'info');
      setSelectedInvoice(null);
      qc.invalidateQueries({ queryKey: ['invoices'] });
    },
    onError: (err) => showToast('Cancel failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  function openInvoice(inv: InvoiceRow) {
    setSelectedInvoice(inv);
    setPayAmount(String(Number(inv.balanceAmount)));
    setPayMethod('CASH');
    setPayRef('');
  }

  async function handleCancel(inv: InvoiceRow) {
    const ok = await confirm({
      title: `Cancel Invoice ${inv.invoiceNumber}?`,
      description: 'Only invoices with zero payments can be cancelled.',
      confirmLabel: 'Cancel Invoice',
      danger: true
    });
    if (ok) cancelMutation.mutate(inv.id);
  }

  const draftSubtotal = lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Billing & Payments (INR ₹)</h1>
          <p className="text-sm text-slate-500">
            Itemized hospital invoices, partial settlements, receipts, and simulated demo digital payments.
          </p>
        </div>
        {canBill && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-700"
          >
            <Plus className="h-4 w-4" />
            New Invoice
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search invoice #, patient UHID, name..."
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
          <option value="ISSUED">Issued</option>
          <option value="PARTIALLY_PAID">Partially Paid</option>
          <option value="PAID">Paid</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
      </div>

      {invoicesQuery.isLoading ? (
        <LoadingState label="Loading invoices..." />
      ) : invoicesQuery.isError ? (
        <ErrorState message="Failed to load invoices" onRetry={() => invoicesQuery.refetch()} />
      ) : (invoicesQuery.data?.data || []).length === 0 ? (
        <EmptyState title="No invoices found" description="Create an invoice or adjust your filter." />
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Invoice #</th>
                  <th className="px-4 py-3 font-semibold">Patient</th>
                  <th className="px-4 py-3 font-semibold">Total (₹)</th>
                  <th className="px-4 py-3 font-semibold">Paid / Balance</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {invoicesQuery.data!.data.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/50">
                    <td className="px-4 py-3.5 text-xs">
                      <div className="font-mono font-semibold text-sky-700">{inv.invoiceNumber}</div>
                      <div className="text-slate-500">{inv.createdAt.slice(0, 10)}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-900">
                        {inv.patient.firstName} {inv.patient.lastName}
                      </div>
                      <div className="text-xs text-slate-500">{inv.patient.uhid}</div>
                    </td>
                    <td className="px-4 py-3.5 font-semibold text-slate-900">
                      ₹{Number(inv.totalAmount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <div className="text-emerald-700 font-semibold">
                        Paid: ₹{Number(inv.paidAmount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </div>
                      <div className={Number(inv.balanceAmount) > 0 ? 'text-rose-600 font-semibold' : 'text-slate-500'}>
                        Due: ₹{Number(inv.balanceAmount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </div>
                    </td>
                    <td className="px-4 py-3.5"><StatusBadge status={inv.status} /></td>
                    <td className="px-4 py-3.5">
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openInvoice(inv)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Receipt className="h-3.5 w-3.5" />
                          {Number(inv.balanceAmount) > 0 && canBill ? 'Collect / View' : 'View'}
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadAuthorizedFile(`/billing/invoices/${inv.id}/pdf`, `invoice-${inv.invoiceNumber}.pdf`)}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-700"
                        >
                          <FileDown className="h-3.5 w-3.5" />
                          PDF
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {invoicesQuery.data?.meta && (
            <Pagination
              page={invoicesQuery.data.meta.page}
              totalPages={invoicesQuery.data.meta.totalPages}
              total={invoicesQuery.data.meta.total}
              onPageChange={setPage}
            />
          )}
        </div>
      )}

      <Modal open={createOpen} title="Create Itemized Invoice" onClose={() => setCreateOpen(false)} maxWidth="max-w-2xl">
        <div className="space-y-4">
          <select value={patientId} onChange={(e) => setPatientId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
            <option value="">Select patient</option>
            {(patientsQuery.data || []).map((p) => (
              <option key={p.id} value={p.id}>{p.uhid} — {p.firstName} {p.lastName}</option>
            ))}
          </select>

          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-xs font-bold uppercase text-slate-700">Line Items</span>
              <button
                type="button"
                onClick={() =>
                  setLines((prev) => [...prev, { category: 'PROCEDURE', description: '', quantity: 1, unitPrice: 500 }])
                }
                className="text-xs font-semibold text-sky-700 hover:underline"
              >
                + Add Charge Line
              </button>
            </div>
            {lines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <select
                  value={line.category}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((l, i) => (i === idx ? { ...l, category: e.target.value as DraftLine['category'] } : l))
                    )
                  }
                  className="col-span-3 rounded-lg border border-slate-300 px-2 py-1.5 text-xs bg-white"
                >
                  <option value="CONSULTATION">Consultation</option>
                  <option value="BED">Bed</option>
                  <option value="LAB">Lab</option>
                  <option value="PHARMACY">Pharmacy</option>
                  <option value="PROCEDURE">Procedure</option>
                  <option value="OTHER">Other</option>
                </select>
                <input
                  value={line.description}
                  onChange={(e) =>
                    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, description: e.target.value } : l)))
                  }
                  placeholder="Description"
                  className="col-span-4 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                />
                <input
                  type="number"
                  value={line.quantity}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((l, i) => (i === idx ? { ...l, quantity: Number(e.target.value) || 1 } : l))
                    )
                  }
                  className="col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                />
                <input
                  type="number"
                  value={line.unitPrice}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((l, i) => (i === idx ? { ...l, unitPrice: Number(e.target.value) || 0 } : l))
                    )
                  }
                  className="col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                  className="col-span-1 text-rose-600 flex justify-center"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Discount (₹)</label>
              <input type="number" value={discount} onChange={(e) => setDiscount(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tax (%)</label>
              <input type="number" value={taxPercent} onChange={(e) => setTaxPercent(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 flex justify-between">
            <span>Estimated Subtotal: ₹{draftSubtotal.toFixed(2)}</span>
            <span className="font-bold text-slate-900">
              Estimated Total: ₹
              {((draftSubtotal - Number(discount || 0)) * (1 + Number(taxPercent || 0) / 100)).toFixed(2)}
            </span>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button
              type="button"
              disabled={!patientId || lines.length === 0 || createMutation.isPending}
              onClick={() => createMutation.mutate()}
              className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
            >
              Issue Invoice
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(selectedInvoice)}
        title={`Invoice ${selectedInvoice?.invoiceNumber || ''}`}
        onClose={() => setSelectedInvoice(null)}
        maxWidth="max-w-2xl"
      >
        {selectedInvoice && (
          <div className="space-y-5">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 flex flex-wrap justify-between gap-3 text-sm">
              <div>
                <div className="font-bold text-slate-900">
                  {selectedInvoice.patient.firstName} {selectedInvoice.patient.lastName} ({selectedInvoice.patient.uhid})
                </div>
                <div className="text-xs text-slate-500">Phone: {selectedInvoice.patient.phone}</div>
              </div>
              <StatusBadge status={selectedInvoice.status} />
            </div>

            <div className="rounded-xl border border-slate-200 overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Category</th>
                    <th className="px-3 py-2">Description</th>
                    <th className="px-3 py-2">Qty</th>
                    <th className="px-3 py-2 text-right">Line Total (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {selectedInvoice.items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-3 py-2 font-semibold text-sky-700">{it.category}</td>
                      <td className="px-3 py-2">{it.description}</td>
                      <td className="px-3 py-2">{it.quantity}</td>
                      <td className="px-3 py-2 text-right font-semibold">₹{Number(it.lineTotal).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="text-xs space-y-1 text-right text-slate-700">
              <div>Subtotal: ₹{Number(selectedInvoice.subtotal).toFixed(2)}</div>
              <div>Discount: - ₹{Number(selectedInvoice.discountAmount).toFixed(2)}</div>
              <div>Tax ({Number(selectedInvoice.taxPercent)}%): ₹{Number(selectedInvoice.taxAmount).toFixed(2)}</div>
              <div className="text-sm font-bold text-slate-900">Total: ₹{Number(selectedInvoice.totalAmount).toFixed(2)}</div>
              <div className="text-emerald-700 font-semibold">Paid: ₹{Number(selectedInvoice.paidAmount).toFixed(2)}</div>
              <div className="text-rose-600 font-bold">Balance Due: ₹{Number(selectedInvoice.balanceAmount).toFixed(2)}</div>
            </div>

            {canBill && Number(selectedInvoice.balanceAmount) > 0 && selectedInvoice.status !== 'CANCELLED' && (
              <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-4 space-y-3">
                <div className="text-xs font-bold uppercase text-sky-900 flex items-center gap-1.5">
                  <CreditCard className="h-4 w-4" />
                  Record Payment (Supports Partial Settlement)
                </div>
                <div className="grid sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Amount (₹)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Method</label>
                    <select
                      value={payMethod}
                      onChange={(e) => setPayMethod(e.target.value as 'CASH' | 'UPI_DEMO' | 'CARD_DEMO')}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="CASH">Cash</option>
                      <option value="UPI_DEMO">UPI (Demo)</option>
                      <option value="CARD_DEMO">Card (Demo)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">Reference #</label>
                    <input
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                      placeholder={payMethod === 'CASH' ? 'Optional' : 'Demo Txn ID'}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1">
                  {Number(selectedInvoice.paidAmount) === 0 && (
                    <button
                      type="button"
                      onClick={() => handleCancel(selectedInvoice)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Cancel Invoice
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!payAmount || Number(payAmount) <= 0 || paymentMutation.isPending}
                    onClick={() => paymentMutation.mutate()}
                    className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <IndianRupee className="h-3.5 w-3.5" />
                    Record Payment
                  </button>
                </div>
              </div>
            )}

            {selectedInvoice.payments.length > 0 && (
              <div>
                <h3 className="text-xs font-bold uppercase text-slate-600 mb-2">Receipts</h3>
                <div className="space-y-1.5 text-xs">
                  {selectedInvoice.payments.map((p) => (
                    <div key={p.id} className="flex justify-between rounded-lg bg-slate-50 px-3 py-2 border border-slate-200">
                      <span className="font-mono font-semibold text-slate-900">{p.receiptNumber}</span>
                      <span>{p.method === 'CASH' ? 'Cash' : p.method === 'UPI_DEMO' ? 'UPI (Demo)' : 'Card (Demo)'}</span>
                      <span className="font-bold text-emerald-700">₹{Number(p.amount).toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
