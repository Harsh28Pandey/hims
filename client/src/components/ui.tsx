import { ReactNode } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, Inbox, Loader2, X } from 'lucide-react';

export function LoadingState({ label = 'Loading records...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-slate-500">
      <Loader2 className="h-7 w-7 animate-spin text-sky-600 mb-2" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white py-12 px-6 text-center">
      <div className="rounded-full bg-slate-100 p-3 text-slate-400 mb-3">
        <Inbox className="h-6 w-6" />
      </div>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 text-xs text-slate-500 max-w-sm">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 text-rose-800">
        <AlertCircle className="h-5 w-5 shrink-0" />
        <span className="text-sm font-medium">{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
        >
          Retry
        </button>
      )}
    </div>
  );
}

const BADGE_STYLES: Record<string, string> = {
  ACTIVE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  AVAILABLE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  PAID: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  DISPENSED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  NORMAL: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  SUSPENDED: 'bg-rose-50 text-rose-700 border-rose-200',
  CANCELLED: 'bg-rose-50 text-rose-700 border-rose-200',
  OCCUPIED: 'bg-rose-50 text-rose-700 border-rose-200',
  HIGH: 'bg-amber-50 text-amber-800 border-amber-200',
  CRITICAL: 'bg-rose-100 text-rose-800 border-rose-300',
  LOW: 'bg-amber-50 text-amber-800 border-amber-200',
  PARTIALLY_PAID: 'bg-amber-50 text-amber-800 border-amber-200',
  WAITING: 'bg-amber-50 text-amber-800 border-amber-200',
  ORDERED: 'bg-sky-50 text-sky-700 border-sky-200',
  SCHEDULED: 'bg-sky-50 text-sky-700 border-sky-200',
  CHECKED_IN: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  IN_CONSULTATION: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  ADMITTED: 'bg-sky-50 text-sky-700 border-sky-200',
  DISCHARGED: 'bg-slate-100 text-slate-700 border-slate-200',
  ISSUED: 'bg-sky-50 text-sky-700 border-sky-200',
  SAMPLE_COLLECTED: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  PROCESSING: 'bg-amber-50 text-amber-800 border-amber-200',
  MAINTENANCE: 'bg-slate-100 text-slate-700 border-slate-300',
  PENDING: 'bg-amber-50 text-amber-800 border-amber-200'
};

export function StatusBadge({ status }: { status: string }) {
  const style = BADGE_STYLES[status] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${style}`}>
      {status.replace(/_/g, ' ')}
    </span>
  );
}

export function StatCard({
  label,
  value,
  subtext,
  icon,
  tone = 'sky'
}: {
  label: string;
  value: string | number;
  subtext?: string;
  icon: ReactNode;
  tone?: 'sky' | 'emerald' | 'amber' | 'indigo' | 'rose' | 'teal';
}) {
  const toneClasses: Record<string, string> = {
    sky: 'bg-sky-50 text-sky-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
    indigo: 'bg-indigo-50 text-indigo-600',
    rose: 'bg-rose-50 text-rose-600',
    teal: 'bg-teal-50 text-teal-600'
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
          <p className="mt-2 text-2xl font-bold text-slate-900">{value}</p>
          {subtext && <p className="mt-1 text-xs text-slate-500">{subtext}</p>}
        </div>
        <div className={`rounded-xl p-2.5 ${toneClasses[tone]}`}>{icon}</div>
      </div>
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidth = 'max-w-xl'
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className={`w-full ${maxWidth} rounded-2xl bg-white shadow-xl border border-slate-200 my-8`}>
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-6 max-h-[80vh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function Pagination({
  page,
  totalPages,
  total,
  onPageChange
}: {
  page: number;
  totalPages: number;
  total: number;
  onPageChange: (next: number) => void;
}) {
  if (totalPages <= 1 && total <= 10) return null;

  return (
    <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
      <span>
        Page <strong className="text-slate-900">{page}</strong> of{' '}
        <strong className="text-slate-900">{totalPages}</strong> ({total} total)
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Prev
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
