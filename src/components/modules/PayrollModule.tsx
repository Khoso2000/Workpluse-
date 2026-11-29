import React, { useCallback, useEffect, useState } from 'react';
import { Banknote, Download, Lock, Play } from 'lucide-react';
import { useTenantContext } from '../../context/TenantContext';
import { downloadPayslipPdf } from '../../lib/exportUtils';
import { apiFetch } from '../../lib/firebase';
import { formatPkr } from '../../lib/i18n';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { FormField, StatusBanner } from '../ui/FormControls';
import { ModalDialog } from '../ui/ModalDialog';

interface PayrollRunRow {
  id: string;
  month: string;
  employeeCount: number;
  totalGrossPkr: number;
  totalNetPayablePkr: number;
  totalPfContributionPkr: number;
  status: string;
}

interface PayslipRow {
  id: string;
  payslipId: string;
  month: string;
  employeeCode: string;
  employeeName: string;
  basicSalaryPkr: number;
  houseAllowancePkr: number;
  medicalAllowancePkr: number;
  overtimePkr: number;
  grossSalaryPkr: number;
  pfEmployeeDeductionPkr: number;
  pfEmployerContributionPkr: number;
  taxDeductionPkr: number;
  pfLoanDeductionPkr: number;
  totalDeductionsPkr: number;
  netPayablePkr: number;
}

export const PayrollModule: React.FC = () => {
  const { isAuthenticated, session } = useTenantContext();
  const isFinanceOrSuper = session?.role === 'super_admin' || session?.role === 'finance_approver';

  const [runs, setRuns] = useState<PayrollRunRow[]>([]);
  const [payslips, setPayslips] = useState<PayslipRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [runModalOpen, setRunModalOpen] = useState(false);
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [overtimeRate, setOvertimeRate] = useState('600');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ variant: 'success' | 'error' | 'info'; title: string; message: string } | null>(null);

  const loadPayroll = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    try {
      const [slipsRes, runsRes] = await Promise.all([
        apiFetch<{ payslips: PayslipRow[] }>('/api/v1/payroll/payslips'),
        isFinanceOrSuper ? apiFetch<{ runs: PayrollRunRow[] }>('/api/v1/payroll/runs') : Promise.resolve({ runs: [] }),
      ]);
      setPayslips(slipsRes.payslips);
      setRuns(runsRes.runs);
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Payroll Load Failed', message: err instanceof Error ? err.message : 'Error' });
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, isFinanceOrSuper]);

  useEffect(() => {
    void loadPayroll();
  }, [loadPayroll]);

  const handleRunPayroll = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ runId: string; employeeCount: number; totalNetPkr: number }>('/api/v1/payroll/runs', {
        method: 'POST',
        body: JSON.stringify({ month, overtimeHourlyRatePkr: Number(overtimeRate) || 0 }),
      });
      setRunModalOpen(false);
      setFeedback({
        variant: 'success',
        title: `Payroll Processed (${month})`,
        message: `Generated ${res.employeeCount} PKR payslips · Total Net: ${formatPkr(res.totalNetPkr)}.`,
      });
      await loadPayroll();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Payroll Run Blocked', message: err instanceof Error ? err.message : 'Error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseRun = async (runId: string) => {
    try {
      await apiFetch(`/api/v1/payroll/runs/${runId}/close`, { method: 'POST' });
      setFeedback({ variant: 'success', title: 'Payroll Locked', message: `Payroll run ${runId} permanently closed.` });
      await loadPayroll();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Close Failed', message: err instanceof Error ? err.message : 'Error' });
    }
  };

  const slipColumns: DataTableColumn<PayslipRow>[] = [
    { key: 'month', header: 'Month', render: (r) => <span className="font-mono text-xs">{r.month}</span> },
    { key: 'employeeName', header: 'Employee', render: (r) => `${r.employeeName} (${r.employeeCode || '—'})` },
    { key: 'grossSalaryPkr', header: 'Gross (PKR)', align: 'right', render: (r) => <span className="font-mono">{formatPkr(r.grossSalaryPkr)}</span> },
    { key: 'totalDeductionsPkr', header: 'Deductions', align: 'right', render: (r) => <span className="font-mono">{formatPkr(r.totalDeductionsPkr)}</span> },
    { key: 'netPayablePkr', header: 'Net Payable', align: 'right', render: (r) => <span className="font-mono font-semibold">{formatPkr(r.netPayablePkr)}</span> },
    {
      key: 'pdf',
      header: 'PDF',
      align: 'right',
      render: (r) => (
        <button
          type="button"
          onClick={() =>
            downloadPayslipPdf({
              ...r,
              companyName: session?.tenantName || 'WorkPulse Company',
            })
          }
          className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <Download className="h-3 w-3" />
          PDF
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
            Monthly Payroll & PKR Payslips
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Automated allowances, overtime, PF/loan deductions, configurable tax, duplicate-run locks, and PDF payslips.
          </p>
        </div>
        {isFinanceOrSuper && isAuthenticated && (
          <button
            type="button"
            onClick={() => setRunModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700"
          >
            <Play className="h-3.5 w-3.5" />
            Process Monthly Payroll
          </button>
        )}
      </div>

      {feedback && <StatusBanner variant={feedback.variant} title={feedback.title} message={feedback.message} />}

      {isFinanceOrSuper && (
        <DataTable
          title="Payroll Runs"
          subtitle="/tenants/{tenantId}/payrollRuns"
          columns={[
            { key: 'month', header: 'Month', render: (r) => <span className="font-mono text-xs">{r.month}</span> },
            { key: 'employeeCount', header: 'Headcount', align: 'right', render: (r) => r.employeeCount },
            { key: 'totalGrossPkr', header: 'Total Gross', align: 'right', render: (r) => <span className="font-mono">{formatPkr(r.totalGrossPkr)}</span> },
            { key: 'totalNetPayablePkr', header: 'Total Net', align: 'right', render: (r) => <span className="font-mono font-semibold">{formatPkr(r.totalNetPayablePkr)}</span> },
            { key: 'status', header: 'Status', render: (r) => <span className="capitalize font-medium">{r.status}</span> },
            {
              key: 'close',
              header: 'Lock',
              align: 'right',
              render: (r) =>
                r.status !== 'closed' ? (
                  <button
                    type="button"
                    onClick={() => void handleCloseRun(r.id)}
                    className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px]"
                  >
                    <Lock className="h-3 w-3" /> Close
                  </button>
                ) : (
                  'Locked'
                ),
            },
          ]}
          rows={runs}
          rowKey={(r) => r.id}
          loading={loading}
          emptyTitle="No Payroll Runs Processed"
          emptyDescription="Process a monthly payroll run to generate PKR payslips and post PF contributions."
        />
      )}

      <DataTable
        title="PKR Payslips"
        subtitle="/tenants/{tenantId}/payslips"
        columns={slipColumns}
        rows={payslips}
        rowKey={(r) => r.id}
        loading={loading}
        emptyTitle="No Payslips Issued Yet"
        emptyDescription="Generated monthly salary slips with downloadable PDF receipts appear here."
      />

      <ModalDialog open={runModalOpen} onClose={() => setRunModalOpen(false)} title="Run Monthly PKR Payroll">
        <form onSubmit={handleRunPayroll} className="space-y-3">
          <FormField id="pay-month" label="Payroll Month (YYYY-MM)">
            <input
              id="pay-month"
              type="month"
              required
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
            />
          </FormField>
          <FormField id="pay-ot" label="Overtime Hourly Rate (PKR)">
            <input
              id="pay-ot"
              type="number"
              min={0}
              value={overtimeRate}
              onChange={(e) => setOvertimeRate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
            />
          </FormField>
          <button type="submit" disabled={submitting} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white">
            <Banknote className="h-3.5 w-3.5" />
            <span>{submitting ? 'Processing...' : 'Execute Payroll & Post PF'}</span>
          </button>
        </form>
      </ModalDialog>
    </div>
  );
};
