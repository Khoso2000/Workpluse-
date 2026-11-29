import React, { useEffect, useState } from 'react';
import { Banknote, GitBranch, Landmark, Receipt, ShieldAlert } from 'lucide-react';
import { useTenantContext } from '../../context/TenantContext';
import { apiFetch } from '../../lib/firebase';
import { formatKarachiDate, formatPkr } from '../../lib/i18n';
import { ChartCard } from '../ui/ChartCard';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { ExecutiveHeroBanner } from '../ui/ExecutiveHeroBanner';
import { StatCard } from '../ui/StatCard';
import type { CompanySection } from './CompanySuperAdminDashboard';

interface FinancialQueueRow {
  id: string;
  module: string;
  requesterName: string;
  amountPkr: number;
  status: string;
}

interface FinanceApproverDashboardProps {
  onNavigate: (section: CompanySection) => void;
}

export const FinanceApproverDashboard: React.FC<FinanceApproverDashboardProps> = ({ onNavigate }) => {
  const { isAuthenticated, session } = useTenantContext();
  const [queue, setQueue] = useState<FinancialQueueRow[]>([]);
  const [payrollNetPkr, setPayrollNetPkr] = useState(0);
  const [pfPendingPkr, setPfPendingPkr] = useState(0);
  const [expensesPendingPkr, setExpensesPendingPkr] = useState(0);

  useEffect(() => {
    if (!isAuthenticated) return;
    void apiFetch<{ approvals: FinancialQueueRow[] }>('/api/v1/ops/approvals')
      .then((res) => setQueue(res.approvals.filter((a) => a.amountPkr > 0)))
      .catch(() => {});
    void apiFetch<{ runs: Array<{ totalNetPayablePkr: number }> }>('/api/v1/payroll/runs')
      .then((res) => setPayrollNetPkr(res.runs[0]?.totalNetPayablePkr || 0))
      .catch(() => {});
    void apiFetch<{ requests: Array<{ status: string; amountPkr: number }> }>('/api/v1/pf/requests')
      .then((res) =>
        setPfPendingPkr(
          res.requests.filter((r) => r.status === 'pending').reduce((s, r) => s + Number(r.amountPkr || 0), 0)
        )
      )
      .catch(() => {});
    void apiFetch<{ expenses: Array<{ status: string; amountPkr: number }> }>('/api/v1/ops/expenses')
      .then((res) =>
        setExpensesPendingPkr(
          res.expenses.filter((r) => r.status === 'pending').reduce((s, r) => s + Number(r.amountPkr || 0), 0)
        )
      )
      .catch(() => {});
  }, [isAuthenticated]);

  const columns: DataTableColumn<FinancialQueueRow>[] = [
    { key: 'id', header: 'Request ID', render: (r) => <span className="font-mono text-xs">{r.id}</span> },
    { key: 'module', header: 'Module', render: (r) => r.module },
    { key: 'requesterName', header: 'Requester', render: (r) => r.requesterName },
    { key: 'amountPkr', header: 'Amount (PKR)', align: 'right', render: (r) => <span className="font-mono">{formatPkr(r.amountPkr)}</span> },
    { key: 'status', header: 'Status', render: (r) => <span className="capitalize">{r.status}</span> },
  ];

  const pendingApprovals = queue.filter((q) => q.status === 'pending').length;

  return (
    <div className="space-y-6">
      <ExecutiveHeroBanner
        title="Finance Approver Command Center"
        subtitle={`${session?.tenantName || 'Company Workspace'} · Monthly PKR Payroll, Provident Fund Ledger & Expense Controls`}
        dateLabel={formatKarachiDate(new Date())}
        actions={
          <button
            type="button"
            onClick={() => onNavigate('payroll')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white text-[#0B2E63] px-3.5 py-2 text-xs font-semibold hover:bg-blue-50 transition-colors shrink-0"
          >
            Open Monthly Payroll
          </button>
        }
        tiles={[
          { label: 'Pending Financial Items', value: pendingApprovals, subtext: 'PKR authority routing', icon: GitBranch },
          { label: 'Latest Payroll Net', value: formatPkr(payrollNetPkr), subtext: 'Duplicate-run locked', icon: Banknote },
          { label: 'PF Disbursement Queue', value: formatPkr(pfPendingPkr), subtext: 'Atomic ledger postings', icon: Landmark },
          { label: 'Pending Expense Claims', value: formatPkr(expensesPendingPkr), subtext: 'Receipt verification required', icon: Receipt },
        ]}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Pending Financial Approvals" value={pendingApprovals} subtext="PKR authority routing enforced" icon={GitBranch} accent="blue" />
        <StatCard label="Latest Payroll Net" value={formatPkr(payrollNetPkr)} subtext="Duplicate-run locked" icon={Banknote} accent="teal" />
        <StatCard label="PF Loan & Withdrawal Queue" value={formatPkr(pfPendingPkr)} subtext="Atomic ledger postings" icon={Landmark} accent="violet" />
        <StatCard label="Pending Expense Claims" value={formatPkr(expensesPendingPkr)} subtext="Receipt verification required" icon={Receipt} accent="amber" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <ChartCard
            variant="horizontal"
            title="PKR Financial Commitments"
            subtitle="Latest payroll run vs pending PF & expense disbursements"
            data={[
              { label: 'Payroll Net', detail: 'Processed cycle', value: payrollNetPkr, valueFormatted: formatPkr(payrollNetPkr) },
              { label: 'PF Queue', detail: 'Pending loans/withdrawals', value: pfPendingPkr, valueFormatted: formatPkr(pfPendingPkr) },
              { label: 'Expenses', detail: 'Pending claims', value: expensesPendingPkr, valueFormatted: formatPkr(expensesPendingPkr) },
            ]}
            primaryLabel="PKR Amount"
            emptyMessage="Financial charts populate from verified payroll runs and pending disbursement requests."
          />
        </div>

        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Quick Actions</h2>
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('payroll')}
                className="rounded-xl bg-gradient-to-br from-blue-600 to-blue-700 p-3 text-left text-white hover:from-blue-700 hover:to-blue-800"
              >
                <Banknote className="h-4 w-4 text-blue-100" />
                <div className="mt-2 text-xs font-semibold">Payroll Runs</div>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('pf')}
                className="rounded-xl bg-gradient-to-br from-teal-600 to-emerald-700 p-3 text-left text-white hover:from-teal-700 hover:to-emerald-800"
              >
                <Landmark className="h-4 w-4 text-teal-100" />
                <div className="mt-2 text-xs font-semibold">PF Ledger</div>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('expenses')}
                className="rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 p-3 text-left text-white hover:from-amber-600 hover:to-orange-700"
              >
                <Receipt className="h-4 w-4 text-amber-100" />
                <div className="mt-2 text-xs font-semibold">Expenses</div>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('approvals')}
                className="rounded-xl bg-gradient-to-br from-violet-600 to-purple-700 p-3 text-left text-white hover:from-violet-700 hover:to-purple-800"
              >
                <GitBranch className="h-4 w-4 text-violet-100" />
                <div className="mt-2 text-xs font-semibold">Approvals</div>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Financial Integrity Safeguards
              </h2>
              <ShieldAlert className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            </div>
            <ul className="mt-3 space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
              <li className="rounded-lg border border-slate-100 dark:border-slate-800 p-2.5">
                <div className="font-medium text-slate-900 dark:text-white">Self-Approval Blocked</div>
                <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                  Requests where <code className="font-mono">requesterUid == approverUid</code> are rejected server-side.
                </p>
              </li>
              <li className="rounded-lg border border-slate-100 dark:border-slate-800 p-2.5">
                <div className="font-medium text-slate-900 dark:text-white">Immutable PF &amp; Payslips</div>
                <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                  Client SDK writes to <code className="font-mono">pfLedger</code> and <code className="font-mono">payslips</code> are strictly denied.
                </p>
              </li>
            </ul>
          </div>
        </div>
      </div>

      <DataTable
        title="Financial Approval Queue"
        subtitle="PF loans, Route B travel advances, and expense claims (/tenants/{tenantId}/approvalRequests)"
        columns={columns}
        rows={queue}
        rowKey={(r) => r.id}
        emptyTitle="No Financial Requests Pending"
        emptyDescription="Financial disbursement requests appear here for verification."
      />
    </div>
  );
};
