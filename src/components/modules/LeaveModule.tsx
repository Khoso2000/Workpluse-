import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Plus } from 'lucide-react';
import { useTenantContext } from '../../context/TenantContext';
import { apiFetch } from '../../lib/firebase';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { FormField, StatusBanner } from '../ui/FormControls';
import { ModalDialog } from '../ui/ModalDialog';
import { StatCard } from '../ui/StatCard';

interface LeaveRequestRow {
  id: string;
  uid: string;
  employeeName?: string;
  category: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  reason: string;
  status: string;
}

export const LeaveModule: React.FC = () => {
  const { isAuthenticated, session } = useTenantContext();
  const isApprover =
    session?.role === 'super_admin' ||
    session?.role === 'hr_admin' ||
    session?.role === 'department_manager';

  const [balances, setBalances] = useState<{ annual: number; sick: number; casual: number }>({
    annual: 0,
    sick: 0,
    casual: 0,
  });
  const [requests, setRequests] = useState<LeaveRequestRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [category, setCategory] = useState<'annual' | 'sick' | 'casual' | 'unpaid' | 'half_day'>('annual');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ variant: 'success' | 'error' | 'info'; title: string; message: string } | null>(null);

  const loadLeaves = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    try {
      const [balRes, reqRes] = await Promise.all([
        apiFetch<{ balances: { annual: number; sick: number; casual: number } }>('/api/v1/leave/balances'),
        apiFetch<{ requests: LeaveRequestRow[] }>('/api/v1/leave/requests'),
      ]);
      setBalances(balRes.balances);
      setRequests(reqRes.requests);
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Leave Load Failed', message: err instanceof Error ? err.message : 'Error' });
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void loadLeaves();
  }, [loadLeaves]);

  const handleApplyLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      await apiFetch('/api/v1/leave/requests', {
        method: 'POST',
        body: JSON.stringify({ category, startDate, endDate, reason }),
      });
      setModalOpen(false);
      setReason('');
      setFeedback({ variant: 'success', title: 'Leave Submitted', message: 'Leave request validated and routed for approval.' });
      await loadLeaves();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Leave Rejected', message: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async (requestId: string, decision: 'approved' | 'rejected') => {
    try {
      await apiFetch(`/api/v1/leave/requests/${requestId}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      setFeedback({
        variant: 'success',
        title: `Leave ${decision}`,
        message: `Leave balance updated atomically where applicable.`,
      });
      await loadLeaves();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Decision Blocked', message: err instanceof Error ? err.message : 'Error' });
    }
  };

  const columns: DataTableColumn<LeaveRequestRow>[] = [
    { key: 'employeeName', header: 'Employee', render: (r) => r.employeeName || r.uid },
    { key: 'category', header: 'Type', render: (r) => <span className="capitalize">{r.category.replace('_', ' ')}</span> },
    { key: 'startDate', header: 'Dates', render: (r) => <span className="font-mono text-xs">{r.startDate} → {r.endDate}</span> },
    { key: 'totalDays', header: 'Days', align: 'right', render: (r) => <span className="font-mono tabular-nums">{r.totalDays}</span> },
    { key: 'reason', header: 'Reason', render: (r) => r.reason },
    { key: 'status', header: 'Status', render: (r) => <span className="capitalize font-medium">{r.status}</span> },
    {
      key: 'actions',
      header: 'Review',
      align: 'right',
      render: (r) =>
        isApprover && r.status === 'pending' && r.uid !== session?.uid ? (
          <div className="inline-flex gap-1.5">
            <button
              type="button"
              onClick={() => void handleDecision(r.id, 'approved')}
              className="rounded border border-teal-200 px-2 py-1 text-[11px] font-medium text-teal-700"
            >
              Approve
            </button>
            <button
              type="button"
              onClick={() => void handleDecision(r.id, 'rejected')}
              className="rounded border border-rose-200 px-2 py-1 text-[11px] font-medium text-rose-700"
            >
              Reject
            </button>
          </div>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
            Leave Management & Quotas
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Annual, Sick, Casual, Unpaid & Half-Day leave with overlap protection and transactional balances.
          </p>
        </div>
        {isAuthenticated && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Apply Leave
          </button>
        )}
      </div>

      {feedback && <StatusBanner variant={feedback.variant} title={feedback.title} message={feedback.message} />}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Annual Quota Remaining" value={`${balances.annual} days`} subtext="Server-enforced balance" icon={CalendarDays} accent="blue" />
        <StatCard label="Sick Quota Remaining" value={`${balances.sick} days`} subtext="Medical & recovery" icon={CalendarDays} accent="teal" />
        <StatCard label="Casual Quota Remaining" value={`${balances.casual} days`} subtext="Short personal leave" icon={CalendarDays} accent="slate" />
      </div>

      <DataTable
        title="Leave Applications"
        subtitle="/tenants/{tenantId}/leaveRequests"
        columns={columns}
        rows={requests}
        rowKey={(r) => r.id}
        loading={loading}
        emptyTitle="No Leave Applications"
        emptyDescription="Submitted leave applications and supervisor approvals appear here."
      />

      <ModalDialog open={modalOpen} onClose={() => setModalOpen(false)} title="Apply for Leave">
        <form onSubmit={handleApplyLeave} className="space-y-3">
          <FormField id="lv-cat" label="Leave Category">
            <select
              id="lv-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as typeof category)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            >
              <option value="annual">Annual Leave</option>
              <option value="sick">Sick Leave</option>
              <option value="casual">Casual Leave</option>
              <option value="half_day">Half-Day Leave</option>
              <option value="unpaid">Unpaid Leave</option>
            </select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="lv-start" label="Start Date">
              <input
                id="lv-start"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </FormField>
            <FormField id="lv-end" label="End Date">
              <input
                id="lv-end"
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </FormField>
          </div>
          <FormField id="lv-reason" label="Reason">
            <textarea
              id="lv-reason"
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </FormField>
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white"
          >
            {submitting ? 'Submitting...' : 'Submit Leave Request'}
          </button>
        </form>
      </ModalDialog>
    </div>
  );
};
