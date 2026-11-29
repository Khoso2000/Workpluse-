import React, { useCallback, useEffect, useState } from 'react';
import { Landmark, Plus, TrendingUp } from 'lucide-react';
import { useTenantContext } from '../../context/TenantContext';
import { apiFetch } from '../../lib/firebase';
import { formatPkr } from '../../lib/i18n';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { FormField, StatusBanner } from '../ui/FormControls';
import { ModalDialog } from '../ui/ModalDialog';
import { StatCard } from '../ui/StatCard';

interface PfAccountRow {
  id: string;
  uid: string;
  employeeName?: string;
  employeeContributionTotalPkr: number;
  employerContributionTotalPkr: number;
  accruedProfitPkr: number;
  activeLoanBalancePkr: number;
  closingBalancePkr: number;
}

interface PfLedgerRow {
  id: string;
  type: string;
  periodLabel?: string;
  openingBalancePkr: number;
  amountPkr: number;
  closingBalancePkr: number;
}

interface PfRequestRow {
  id: string;
  uid: string;
  employeeName?: string;
  type: string;
  amountPkr: number;
  repaymentMonths: number;
  reason: string;
  status: string;
}

export const ProvidentFundModule: React.FC = () => {
  const { isAuthenticated, session } = useTenantContext();
  const isFinanceOrSuper = session?.role === 'super_admin' || session?.role === 'finance_approver';

  const [accounts, setAccounts] = useState<PfAccountRow[]>([]);
  const [ledger, setLedger] = useState<PfLedgerRow[]>([]);
  const [requests, setRequests] = useState<PfRequestRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [reqModalOpen, setReqModalOpen] = useState(false);
  const [profitModalOpen, setProfitModalOpen] = useState(false);
  const [reqType, setReqType] = useState<'refundable_loan' | 'final_withdrawal'>('refundable_loan');
  const [amountPkr, setAmountPkr] = useState('25000');
  const [repaymentMonths, setRepaymentMonths] = useState('12');
  const [reason, setReason] = useState('');
  const [profitRatePct, setProfitRatePct] = useState('8.5');
  const [periodLabel, setPeriodLabel] = useState('FY-2026');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ variant: 'success' | 'error' | 'info'; title: string; message: string } | null>(null);

  const loadPf = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    try {
      const [accRes, ledRes, reqRes] = await Promise.all([
        apiFetch<{ accounts: PfAccountRow[] }>('/api/v1/pf/accounts'),
        apiFetch<{ ledger: PfLedgerRow[] }>('/api/v1/pf/ledger'),
        apiFetch<{ requests: PfRequestRow[] }>('/api/v1/pf/requests'),
      ]);
      setAccounts(accRes.accounts);
      setLedger(ledRes.ledger);
      setRequests(reqRes.requests);
    } catch (err) {
      setFeedback({ variant: 'error', title: 'PF Load Failed', message: err instanceof Error ? err.message : 'Error' });
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void loadPf();
  }, [loadPf]);

  const totalPoolPkr = accounts.reduce((sum, a) => sum + Number(a.closingBalancePkr || 0), 0);
  const totalProfitPkr = accounts.reduce((sum, a) => sum + Number(a.accruedProfitPkr || 0), 0);
  const totalLoansPkr = accounts.reduce((sum, a) => sum + Number(a.activeLoanBalancePkr || 0), 0);

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/v1/pf/requests', {
        method: 'POST',
        body: JSON.stringify({
          type: reqType,
          amountPkr: Number(amountPkr),
          repaymentMonths: Number(repaymentMonths),
          reason,
        }),
      });
      setReqModalOpen(false);
      setReason('');
      setFeedback({ variant: 'success', title: 'PF Request Submitted', message: 'Request queued for Finance review.' });
      await loadPf();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'PF Request Rejected', message: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handlePostProfit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiFetch<{ creditedCount: number; totalPostedPkr: number }>('/api/v1/pf/profit-posting', {
        method: 'POST',
        body: JSON.stringify({ profitRatePct: Number(profitRatePct), periodLabel }),
      });
      setProfitModalOpen(false);
      setFeedback({
        variant: 'success',
        title: 'PF Profit Posted Atomically',
        message: `Credited ${formatPkr(res.totalPostedPkr)} across ${res.creditedCount} PF accounts.`,
      });
      await loadPf();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Profit Posting Failed', message: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async (requestId: string, decision: 'approved' | 'rejected') => {
    try {
      await apiFetch(`/api/v1/pf/requests/${requestId}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      setFeedback({ variant: 'success', title: `PF Request ${decision}`, message: 'PF ledger updated atomically.' });
      await loadPf();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Decision Blocked', message: err instanceof Error ? err.message : 'Error' });
    }
  };

  const reqColumns: DataTableColumn<PfRequestRow>[] = [
    { key: 'employeeName', header: 'Employee', render: (r) => r.employeeName || r.uid },
    { key: 'type', header: 'Type', render: (r) => r.type.replace('_', ' ') },
    { key: 'amountPkr', header: 'Amount (PKR)', align: 'right', render: (r) => <span className="font-mono">{formatPkr(r.amountPkr)}</span> },
    { key: 'status', header: 'Status', render: (r) => <span className="capitalize font-medium">{r.status}</span> },
    {
      key: 'actions',
      header: 'Review',
      align: 'right',
      render: (r) =>
        isFinanceOrSuper && r.status === 'pending' && r.uid !== session?.uid ? (
          <div className="inline-flex gap-1.5">
            <button type="button" onClick={() => void handleDecision(r.id, 'approved')} className="rounded border border-teal-200 px-2 py-1 text-[11px] text-teal-700">
              Approve
            </button>
            <button type="button" onClick={() => void handleDecision(r.id, 'rejected')} className="rounded border border-rose-200 px-2 py-1 text-[11px] text-rose-700">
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
            Provident Fund & Immutable Ledger
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Atomic PF contributions, profit markup, refundable loans, and final withdrawals in PKR.
          </p>
        </div>
        {isAuthenticated && (
          <div className="flex items-center gap-2">
            {isFinanceOrSuper && (
              <button
                type="button"
                onClick={() => setProfitModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium"
              >
                <TrendingUp className="h-3.5 w-3.5 text-teal-600" />
                Post Profit Markup
              </button>
            )}
            <button
              type="button"
              onClick={() => setReqModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Request PF Loan / Withdrawal
            </button>
          </div>
        )}
      </div>

      {feedback && <StatusBanner variant={feedback.variant} title={feedback.title} message={feedback.message} />}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="PF Pool / Closing Balance" value={formatPkr(totalPoolPkr)} subtext="Employee + Employer + Profit" icon={Landmark} accent="blue" />
        <StatCard label="Accrued Markup / Profit" value={formatPkr(totalProfitPkr)} subtext="Atomic profit postings" icon={TrendingUp} accent="teal" />
        <StatCard label="Active PF Loans" value={formatPkr(totalLoansPkr)} subtext="Deducted via monthly payroll" icon={Landmark} accent="amber" />
      </div>

      <DataTable
        title="PF Loan & Withdrawal Requests"
        subtitle="/tenants/{tenantId}/pfRequests"
        columns={reqColumns}
        rows={requests}
        rowKey={(r) => r.id}
        loading={loading}
        emptyTitle="No PF Requests"
        emptyDescription="Refundable PF loans and withdrawals require Finance verification."
      />

      <DataTable
        title="Immutable PF Ledger"
        subtitle="Server-only transactional entries (/tenants/{tenantId}/pfLedger)"
        columns={[
          { key: 'type', header: 'Entry Type', render: (r) => r.type.replace(/_/g, ' ') },
          { key: 'periodLabel', header: 'Period', render: (r) => r.periodLabel || '—' },
          { key: 'openingBalancePkr', header: 'Opening', align: 'right', render: (r) => <span className="font-mono">{formatPkr(r.openingBalancePkr)}</span> },
          { key: 'amountPkr', header: 'Delta (PKR)', align: 'right', render: (r) => <span className="font-mono">{formatPkr(r.amountPkr)}</span> },
          { key: 'closingBalancePkr', header: 'Closing', align: 'right', render: (r) => <span className="font-mono font-semibold">{formatPkr(r.closingBalancePkr)}</span> },
        ]}
        rows={ledger}
        rowKey={(r) => r.id}
        loading={loading}
        emptyTitle="No PF Ledger Postings"
        emptyDescription="Payroll contributions, profit credits, and disbursements post atomically here."
      />

      <ModalDialog open={reqModalOpen} onClose={() => setReqModalOpen(false)} title="Submit PF Loan / Withdrawal">
        <form onSubmit={handleSubmitRequest} className="space-y-3">
          <FormField id="pf-type" label="Request Type">
            <select
              id="pf-type"
              value={reqType}
              onChange={(e) => setReqType(e.target.value as typeof reqType)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            >
              <option value="refundable_loan">Refundable PF Loan</option>
              <option value="final_withdrawal">Final PF Withdrawal</option>
            </select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="pf-amt" label="Amount (PKR)">
              <input
                id="pf-amt"
                type="number"
                min={1}
                required
                value={amountPkr}
                onChange={(e) => setAmountPkr(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </FormField>
            {reqType === 'refundable_loan' && (
              <FormField id="pf-months" label="Installments (Months)">
                <input
                  id="pf-months"
                  type="number"
                  min={1}
                  max={36}
                  value={repaymentMonths}
                  onChange={(e) => setRepaymentMonths(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
                />
              </FormField>
            )}
          </div>
          <FormField id="pf-reason" label="Reason">
            <textarea
              id="pf-reason"
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            />
          </FormField>
          <button type="submit" disabled={submitting} className="w-full rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white">
            {submitting ? 'Submitting...' : 'Submit PF Request'}
          </button>
        </form>
      </ModalDialog>

      <ModalDialog open={profitModalOpen} onClose={() => setProfitModalOpen(false)} title="Post Annual / Periodic PF Profit">
        <form onSubmit={handlePostProfit} className="space-y-3">
          <FormField id="pf-rate" label="Markup Rate (%)">
            <input
              id="pf-rate"
              type="number"
              step="0.1"
              min="0.1"
              max="30"
              required
              value={profitRatePct}
              onChange={(e) => setProfitRatePct(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
            />
          </FormField>
          <FormField id="pf-period" label="Period Label">
            <input
              id="pf-period"
              required
              value={periodLabel}
              onChange={(e) => setPeriodLabel(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
            />
          </FormField>
          <button type="submit" disabled={submitting} className="w-full rounded-lg bg-teal-600 px-4 py-2 text-xs font-medium text-white">
            {submitting ? 'Posting...' : 'Post Profit to All Active PF Accounts'}
          </button>
        </form>
      </ModalDialog>
    </div>
  );
};
