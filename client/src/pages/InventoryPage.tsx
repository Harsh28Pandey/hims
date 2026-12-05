import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowDownUp, Boxes, Plus, Search, Truck } from 'lucide-react';
import { apiRequest, apiRequestWithMeta } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { EmptyState, ErrorState, LoadingState, Modal, Pagination, StatusBadge } from '../components/ui';

interface InventoryItemRow {
  id: string;
  code: string;
  name: string;
  category: string;
  unit: string;
  currentStock: number;
  reorderLevel: number;
  unitCost: string;
  supplier: { id: string; name: string } | null;
}

interface SupplierRow {
  id: string;
  code: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string | null;
  address: string;
}

interface LedgerRow {
  id: string;
  type: string;
  quantity: number;
  totalCost: string;
  referenceNo: string | null;
  createdAt: string;
  item: { code: string; name: string; unit: string };
  supplier: { name: string } | null;
  department: { name: string } | null;
  performedBy: { fullName: string };
}

export default function InventoryPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const [tab, setTab] = useState<'items' | 'ledger' | 'suppliers'>('items');
  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [txnOpen, setTxnOpen] = useState(false);
  const [txnItemId, setTxnItemId] = useState('');
  const [txnType, setTxnType] = useState<'PURCHASE' | 'ISSUE'>('PURCHASE');
  const [txnQty, setTxnQty] = useState('10');
  const [txnDeptId, setTxnDeptId] = useState('');
  const [txnSupId, setTxnSupId] = useState('');
  const [txnRef, setTxnRef] = useState('');

  const [itemOpen, setItemOpen] = useState(false);
  const [itemCode, setItemCode] = useState('');
  const [itemName, setItemName] = useState('');
  const [itemCat, setItemCat] = useState('CONSUMABLE');
  const [itemUnit, setItemUnit] = useState('Box');
  const [itemCost, setItemCost] = useState('250');

  const canManage = ['HOSPITAL_ADMIN', 'INVENTORY_MANAGER'].includes(user?.role || '');

  const itemsQuery = useQuery({
    queryKey: ['inventory-items', search, lowStockOnly, page],
    queryFn: () =>
      apiRequestWithMeta<InventoryItemRow[]>(
        `/inventory/items?q=${encodeURIComponent(search)}&lowStock=${lowStockOnly}&page=${page}&limit=15`
      )
  });

  const suppliersQuery = useQuery({
    queryKey: ['inventory-suppliers'],
    queryFn: () => apiRequest<SupplierRow[]>('/inventory/suppliers')
  });

  const deptsQuery = useQuery({
    queryKey: ['departments'],
    enabled: txnOpen,
    queryFn: () => apiRequest<{ id: string; name: string }[]>('/hospital/departments?activeOnly=true')
  });

  const ledgerQuery = useQuery({
    queryKey: ['inventory-ledger'],
    enabled: tab === 'ledger',
    queryFn: () => apiRequestWithMeta<LedgerRow[]>('/inventory/ledger')
  });

  const txnMutation = useMutation({
    mutationFn: () =>
      apiRequest('/inventory/transactions', {
        method: 'POST',
        body: {
          itemId: txnItemId,
          type: txnType,
          quantity: Number(txnQty),
          supplierId: txnType === 'PURCHASE' && txnSupId ? txnSupId : null,
          departmentId: txnType === 'ISSUE' && txnDeptId ? txnDeptId : null,
          referenceNo: txnRef || undefined
        }
      }),
    onSuccess: () => {
      showToast('Stock updated', `${txnType} recorded in ledger`, 'success');
      setTxnOpen(false);
      qc.invalidateQueries({ queryKey: ['inventory-items'] });
      qc.invalidateQueries({ queryKey: ['inventory-ledger'] });
    },
    onError: (err) => showToast('Transaction failed', err instanceof Error ? err.message : 'Error', 'error')
  });

  const createItemMutation = useMutation({
    mutationFn: () =>
      apiRequest('/inventory/items', {
        method: 'POST',
        body: {
          code: itemCode,
          name: itemName,
          category: itemCat,
          unit: itemUnit,
          unitCost: Number(itemCost),
          currentStock: 0,
          reorderLevel: 15
        }
      }),
    onSuccess: () => {
      showToast('Item created', `${itemName} added to inventory`, 'success');
      setItemOpen(false);
      qc.invalidateQueries({ queryKey: ['inventory-items'] });
    },
    onError: (err) => showToast('Error', err instanceof Error ? err.message : 'Error', 'error')
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Hospital Inventory & Store</h1>
          <p className="text-sm text-slate-500">Consumables, surgical supplies, supplier purchases, department issues, and reorder alerts.</p>
        </div>
        {canManage && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setItemOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700"
            >
              <Plus className="h-4 w-4" />
              New Item
            </button>
            <button
              type="button"
              onClick={() => setTxnOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700"
            >
              <ArrowDownUp className="h-4 w-4" />
              Purchase / Issue Stock
            </button>
          </div>
        )}
      </div>

      <div className="flex gap-2">
        {[
          { key: 'items', label: 'Stock Items', icon: <Boxes className="h-4 w-4" /> },
          { key: 'ledger', label: 'Stock Ledger', icon: <ArrowDownUp className="h-4 w-4" /> },
          { key: 'suppliers', label: 'Suppliers', icon: <Truck className="h-4 w-4" /> }
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key as typeof tab)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold border ${
              tab === t.key ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-slate-700 border-slate-200'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'items' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search item code or name..."
                className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2 text-sm"
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={lowStockOnly}
                onChange={(e) => {
                  setLowStockOnly(e.target.checked);
                  setPage(1);
                }}
              />
              Reorder Alerts Only
            </label>
          </div>

          {itemsQuery.isLoading ? (
            <LoadingState label="Loading inventory items..." />
          ) : itemsQuery.isError ? (
            <ErrorState message="Failed to load inventory" onRetry={() => itemsQuery.refetch()} />
          ) : (itemsQuery.data?.data || []).length === 0 ? (
            <EmptyState title="No items found" description="Adjust filters or create a new store item." />
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Item</th>
                    <th className="px-4 py-3 font-semibold">Category</th>
                    <th className="px-4 py-3 font-semibold">Stock Level</th>
                    <th className="px-4 py-3 font-semibold">Unit Cost</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {itemsQuery.data!.data.map((it) => {
                    const low = it.currentStock <= it.reorderLevel;
                    return (
                      <tr key={it.id}>
                        <td className="px-4 py-3.5">
                          <div className="font-semibold text-slate-900">{it.name}</div>
                          <div className="text-xs text-slate-500">{it.code} · {it.unit}</div>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600">{it.category}</td>
                        <td className="px-4 py-3.5 text-xs">
                          <span className={`font-bold ${low ? 'text-rose-600' : 'text-slate-900'}`}>
                            {it.currentStock}
                          </span>{' '}
                          <span className="text-slate-500">(Min {it.reorderLevel})</span>
                        </td>
                        <td className="px-4 py-3.5 text-xs font-semibold">₹{Number(it.unitCost)}</td>
                        <td className="px-4 py-3.5">
                          {low ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
                              <AlertTriangle className="h-3 w-3" /> Low Stock
                            </span>
                          ) : (
                            <StatusBadge status="ACTIVE" />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {itemsQuery.data?.meta && (
                <Pagination
                  page={itemsQuery.data.meta.page}
                  totalPages={itemsQuery.data.meta.totalPages}
                  total={itemsQuery.data.meta.total}
                  onPageChange={setPage}
                />
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'ledger' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Date</th>
                <th className="px-4 py-3 font-semibold">Item</th>
                <th className="px-4 py-3 font-semibold">Type</th>
                <th className="px-4 py-3 font-semibold">Qty</th>
                <th className="px-4 py-3 font-semibold">Party / Dept</th>
                <th className="px-4 py-3 font-semibold text-right">Value (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(ledgerQuery.data?.data || []).map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-3 text-xs text-slate-600">{row.createdAt.slice(0, 10)}</td>
                  <td className="px-4 py-3 text-xs font-semibold text-slate-900">{row.item.name}</td>
                  <td className="px-4 py-3"><StatusBadge status={row.type} /></td>
                  <td className="px-4 py-3 text-xs font-semibold">{row.quantity} {row.item.unit}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{row.supplier?.name || row.department?.name || '-'}</td>
                  <td className="px-4 py-3 text-right text-xs font-semibold">₹{Number(row.totalCost).toLocaleString('en-IN')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'suppliers' && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {(suppliersQuery.data || []).map((s) => (
            <div key={s.id} className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="text-xs font-bold text-sky-700">{s.code}</div>
              <h3 className="font-semibold text-slate-900 mt-1">{s.name}</h3>
              <p className="text-xs text-slate-600 mt-1">{s.contactPerson} · {s.phone}</p>
              <p className="text-xs text-slate-500 mt-1">{s.address}</p>
            </div>
          ))}
        </div>
      )}

      <Modal open={txnOpen} title="Record Stock Movement" onClose={() => setTxnOpen(false)}>
        <div className="space-y-4">
          <select value={txnType} onChange={(e) => setTxnType(e.target.value as 'PURCHASE' | 'ISSUE')} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
            <option value="PURCHASE">Purchase Entry (Inward)</option>
            <option value="ISSUE">Issue to Department (Outward)</option>
          </select>
          <select value={txnItemId} onChange={(e) => setTxnItemId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
            <option value="">Select item</option>
            {(itemsQuery.data?.data || []).map((it) => (
              <option key={it.id} value={it.id}>{it.name} (Stock: {it.currentStock})</option>
            ))}
          </select>
          {txnType === 'PURCHASE' ? (
            <select value={txnSupId} onChange={(e) => setTxnSupId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value="">Select supplier (optional)</option>
              {(suppliersQuery.data || []).map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          ) : (
            <select value={txnDeptId} onChange={(e) => setTxnDeptId(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
              <option value="">Select department</option>
              {(deptsQuery.data || []).map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          )}
          <input type="number" value={txnQty} onChange={(e) => setTxnQty(e.target.value)} placeholder="Quantity" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input value={txnRef} onChange={(e) => setTxnRef(e.target.value)} placeholder="PO / Requisition Ref #" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setTxnOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
            <button type="button" disabled={!txnItemId} onClick={() => txnMutation.mutate()} className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white">Submit</button>
          </div>
        </div>
      </Modal>

      <Modal open={itemOpen} title="Add Non-Medicine Item" onClose={() => setItemOpen(false)}>
        <div className="grid sm:grid-cols-2 gap-3">
          <input value={itemCode} onChange={(e) => setItemCode(e.target.value)} placeholder="Code (INV-001)" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="Item Name" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <select value={itemCat} onChange={(e) => setItemCat(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
            <option value="SURGICAL">Surgical</option>
            <option value="CONSUMABLE">Consumable</option>
            <option value="EQUIPMENT">Equipment</option>
            <option value="LINEN">Linen</option>
          </select>
          <input value={itemUnit} onChange={(e) => setItemUnit(e.target.value)} placeholder="Unit (Box/Pc)" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          <input type="number" value={itemCost} onChange={(e) => setItemCost(e.target.value)} placeholder="Unit Cost ₹" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => setItemOpen(false)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm">Cancel</button>
          <button type="button" onClick={() => createItemMutation.mutate()} className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white">Create Item</button>
        </div>
      </Modal>
    </div>
  );
}
