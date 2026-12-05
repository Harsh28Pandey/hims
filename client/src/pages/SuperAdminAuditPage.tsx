import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequestWithMeta } from '../lib/api';
import { ErrorState, LoadingState, Pagination } from '../components/ui';

interface AuditRow {
  id: string;
  userEmail: string | null;
  role: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  ipAddress: string | null;
  createdAt: string;
  hospital: { code: string; name: string } | null;
}

export default function SuperAdminAuditPage() {
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['super-admin-audit', page],
    queryFn: () => apiRequestWithMeta<AuditRow[]>(`/super-admin/audit-logs?page=${page}&limit=20`)
  });

  if (isLoading) return <LoadingState label="Loading platform audit logs..." />;
  if (isError || !data) {
    return <ErrorState message={error instanceof Error ? error.message : 'Failed to load logs'} onRetry={() => refetch()} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Platform Audit Logs</h1>
        <p className="text-sm text-slate-500">Immutable record of authentication and hospital administration actions.</p>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">Timestamp</th>
                <th className="px-4 py-3 font-semibold">Actor</th>
                <th className="px-4 py-3 font-semibold">Hospital</th>
                <th className="px-4 py-3 font-semibold">Action</th>
                <th className="px-4 py-3 font-semibold">Entity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {data.data.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/50">
                  <td className="px-4 py-3 text-xs text-slate-600">{new Date(row.createdAt).toLocaleString()}</td>
                  <td className="px-4 py-3 text-xs">
                    <div className="font-medium text-slate-900">{row.userEmail || 'System'}</div>
                    <div className="text-slate-500">{row.role || '-'}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700">{row.hospital ? row.hospital.code : 'PLATFORM'}</td>
                  <td className="px-4 py-3 text-xs font-semibold text-sky-700">{row.action}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {row.entityType} {row.entityId ? `(${row.entityId.slice(0, 8)})` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data.meta && (
          <Pagination
            page={data.meta.page}
            totalPages={data.meta.totalPages}
            total={data.meta.total}
            onPageChange={setPage}
          />
        )}
      </div>
    </div>
  );
}
