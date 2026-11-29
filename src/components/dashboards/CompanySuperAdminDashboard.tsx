import React, { useEffect, useState } from 'react';
import {
  Banknote,
  Building,
  CalendarDays,
  Clock,
  GitBranch,
  Landmark,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useTenantContext } from '../../context/TenantContext';
import { apiFetch } from '../../lib/firebase';
import { formatKarachiDate, formatPkr } from '../../lib/i18n';
import {
  ApprovalsModule,
  CompanySettingsModule,
  NotificationsModule,
  ReportsModule,
} from '../modules/ApprovalsReportsSettingsModule';
import { AttendanceModule } from '../modules/AttendanceModule';
import { EmployeesModule } from '../modules/EmployeesModule';
import { LeaveModule } from '../modules/LeaveModule';
import { PayrollModule } from '../modules/PayrollModule';
import { ProvidentFundModule } from '../modules/ProvidentFundModule';
import {
  ExpensesAssetsModule,
  TrainingModule,
  TravelModule,
} from '../modules/TravelTrainingExpenseModule';
import { ChartCard } from '../ui/ChartCard';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { ExecutiveHeroBanner } from '../ui/ExecutiveHeroBanner';
import { ModalDialog } from '../ui/ModalDialog';
import { StatCard } from '../ui/StatCard';

export type CompanySection =
  | 'overview'
  | 'employees'
  | 'attendance'
  | 'leave'
  | 'pf'
  | 'payroll'
  | 'travel'
  | 'training'
  | 'expenses'
  | 'approvals'
  | 'reports'
  | 'notifications'
  | 'settings';

interface CompanySuperAdminDashboardProps {
  section: CompanySection;
  onNavigate: (section: CompanySection) => void;
}

interface DepartmentRow {
  id: string;
  name: string;
  code: string;
  status: string;
}

interface SummaryMetrics {
  headcountActive: number;
  headcountTotal: number;
  attendanceRecords: number;
  pendingLeaves: number;
  approvedLeaves: number;
  pfTotalPoolPkr: number;
  latestPayrollNetPkr: number;
  approvedExpensesPkr: number;
  assignedAssetsCount: number;
}

export const CompanySuperAdminDashboard: React.FC<CompanySuperAdminDashboardProps> = ({
  section,
  onNavigate,
}) => {
  const { isAuthenticated, session } = useTenantContext();
  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [summary, setSummary] = useState<SummaryMetrics | null>(null);
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);

  useEffect(() => {
    if (!isAuthenticated || !session || session.isPlatformOwner) return;
    void apiFetch<SummaryMetrics>('/api/v1/ops/reports/summary').then(setSummary).catch(() => {});
    void apiFetch<{ departments: DepartmentRow[] }>('/api/v1/org/departments')
      .then((res) => setDepartments(res.departments))
      .catch(() => {});
  }, [isAuthenticated, session]);

  if (section === 'employees') return <EmployeesModule />;
  if (section === 'attendance') return <AttendanceModule />;
  if (section === 'leave') return <LeaveModule />;
  if (section === 'pf') return <ProvidentFundModule />;
  if (section === 'payroll') return <PayrollModule />;
  if (section === 'travel') return <TravelModule />;
  if (section === 'training') return <TrainingModule />;
  if (section === 'expenses') return <ExpensesAssetsModule />;
  if (section === 'approvals') return <ApprovalsModule />;
  if (section === 'reports') return <ReportsModule />;
  if (section === 'notifications') return <NotificationsModule />;
  if (section === 'settings') return <CompanySettingsModule />;

  const deptColumns: DataTableColumn<DepartmentRow>[] = [
    { key: 'code', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { key: 'name', header: 'Department Name', render: (r) => r.name },
    { key: 'status', header: 'Status', render: (r) => <span className="capitalize">{r.status}</span> },
  ];

  const activeHeadcountPct =
    summary && summary.headcountTotal > 0
      ? Math.round((summary.headcountActive / summary.headcountTotal) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <ExecutiveHeroBanner
        title="Company Super Admin Dashboard"
        subtitle={`${session?.tenantName || 'Company Workspace'} · Workforce, Payroll (PKR), Provident Fund & Multi-Tier Approvals`}
        dateLabel={formatKarachiDate(new Date())}
        actions={
          <>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white text-[#0B2E63] px-3.5 py-2 text-xs font-semibold hover:bg-blue-50 transition-colors whitespace-nowrap shrink-0"
            >
              Export Reports
            </button>
            <button
              type="button"
              onClick={() => setPolicyModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Tenant Isolation
            </button>
          </>
        }
        tiles={[
          {
            label: 'Active Workforce',
            value: summary?.headcountActive ?? 0,
            subtext: `${summary?.headcountTotal ?? 0} total profiles`,
            icon: Users,
          },
          {
            label: 'Latest Payroll Net',
            value: formatPkr(summary?.latestPayrollNetPkr ?? 0),
            subtext: 'PKR · Duplicate-run protected',
            icon: Banknote,
          },
          {
            label: 'Provident Fund Pool',
            value: formatPkr(summary?.pfTotalPoolPkr ?? 0),
            subtext: 'Immutable PF ledger',
            icon: Landmark,
          },
          {
            label: 'Pending Leave Queue',
            value: summary?.pendingLeaves ?? 0,
            subtext: `${summary?.approvedLeaves ?? 0} approved this cycle`,
            icon: CalendarDays,
          },
        ]}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total Employees"
          value={summary?.headcountTotal ?? 0}
          subtext={`${summary?.headcountActive ?? 0} active workforce`}
          icon={Users}
          accent="blue"
          progressPct={activeHeadcountPct}
        />
        <StatCard
          label="Latest Payroll Pool"
          value={formatPkr(summary?.latestPayrollNetPkr ?? 0)}
          subtext="PKR · Duplicate-run protected"
          icon={Banknote}
          accent="teal"
          progressPct={summary && summary.latestPayrollNetPkr > 0 ? 100 : 0}
        />
        <StatCard
          label="Provident Fund Pool"
          value={formatPkr(summary?.pfTotalPoolPkr ?? 0)}
          subtext="Immutable ledger transactions"
          icon={Landmark}
          accent="violet"
          progressPct={summary && summary.pfTotalPoolPkr > 0 ? 100 : 0}
        />
        <StatCard
          label="Approved Expenses"
          value={formatPkr(summary?.approvedExpensesPkr ?? 0)}
          subtext={`${summary?.assignedAssetsCount ?? 0} assigned company assets`}
          icon={GitBranch}
          accent="amber"
          progressPct={summary && summary.approvedExpensesPkr > 0 ? 100 : 0}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <ChartCard
            variant="horizontal"
            title="Workforce & Financial Operations Analytics"
            subtitle="Live tenant activity across payroll, PF reserves, attendance & leave queues"
            data={[
              {
                label: 'Active Staff',
                detail: `${departments.length} departments`,
                value: summary?.headcountActive ?? 0,
                valueFormatted: `${summary?.headcountActive ?? 0} active`,
              },
              {
                label: 'Attendance Logs',
                detail: 'Fixed & Flexi shifts',
                value: summary?.attendanceRecords ?? 0,
                valueFormatted: `${summary?.attendanceRecords ?? 0} records`,
              },
              {
                label: 'Leave Requests',
                detail: `${summary?.pendingLeaves ?? 0} pending review`,
                value: (summary?.pendingLeaves ?? 0) + (summary?.approvedLeaves ?? 0),
                valueFormatted: `${(summary?.pendingLeaves ?? 0) + (summary?.approvedLeaves ?? 0)} total`,
              },
            ]}
            primaryLabel="Records"
            emptyMessage="Onboard employees and record attendance to view live workspace analytics."
            metricsStrip={[
              { label: 'Payroll Net', value: formatPkr(summary?.latestPayrollNetPkr ?? 0), tone: 'blue' },
              { label: 'PF Pool', value: formatPkr(summary?.pfTotalPoolPkr ?? 0), tone: 'teal' },
              { label: 'Assets Out', value: String(summary?.assignedAssetsCount ?? 0), tone: 'violet' },
              { label: 'Active Plan', value: (session?.tenantPlan || 'Preview').toUpperCase(), tone: 'amber' },
            ]}
          />
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Quick Actions</h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Direct module navigation</p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onNavigate('employees')}
              className="rounded-xl bg-gradient-to-br from-blue-600 to-blue-700 p-3.5 text-left text-white hover:from-blue-700 hover:to-blue-800 transition-colors"
            >
              <Users className="h-4 w-4 text-blue-100" />
              <div className="mt-2.5 text-xs font-semibold">Manage Staff</div>
              <div className="text-[11px] text-blue-100/85">Onboarding &amp; docs</div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('payroll')}
              className="rounded-xl bg-gradient-to-br from-teal-600 to-emerald-700 p-3.5 text-left text-white hover:from-teal-700 hover:to-emerald-800 transition-colors"
            >
              <Banknote className="h-4 w-4 text-teal-100" />
              <div className="mt-2.5 text-xs font-semibold">Monthly Payroll</div>
              <div className="text-[11px] text-teal-100/85">Run PKR payslips</div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('pf')}
              className="rounded-xl bg-gradient-to-br from-violet-600 to-purple-700 p-3.5 text-left text-white hover:from-violet-700 hover:to-purple-800 transition-colors"
            >
              <Landmark className="h-4 w-4 text-violet-100" />
              <div className="mt-2.5 text-xs font-semibold">Provident Fund</div>
              <div className="text-[11px] text-violet-100/85">Ledger &amp; loans</div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('approvals')}
              className="rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 p-3.5 text-left text-white hover:from-amber-600 hover:to-orange-700 transition-colors"
            >
              <GitBranch className="h-4 w-4 text-amber-100" />
              <div className="mt-2.5 text-xs font-semibold">Approval Engine</div>
              <div className="text-[11px] text-amber-100/90">Multi-tier queue</div>
            </button>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-teal-600" />
              Fixed 09:00–17:45 · Flexi 09:00–10:30 (9h)
            </span>
          </div>
        </div>
      </div>

      {/* Pending Actions 3-Card Strip */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">Pending Leave Requests</span>
              <span className="font-mono text-xs font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
                {summary?.pendingLeaves ?? 0}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Leave requests awaiting manager or HR review.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('leave')}
            className="mt-3 w-full rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700 transition-colors"
          >
            Review Leave Queue
          </button>
        </div>

        <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/20 p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">Multi-Tier Approvals</span>
              <span className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400 tabular-nums">
                Workflows
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              PF loans, Route B travel advances, and expense claims.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('approvals')}
            className="mt-3 w-full rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 transition-colors"
          >
            Open Approval Engine
          </button>
        </div>

        <div className="rounded-xl border border-teal-200 dark:border-teal-900/60 bg-teal-50/50 dark:bg-teal-950/20 p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">Geofence &amp; Tax Policy</span>
              <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">
                PKT
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Configure GPS office boundaries, selfies, and payroll tax rate.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="mt-3 w-full rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700 transition-colors"
          >
            Company Settings
          </button>
        </div>
      </div>

      <DataTable
        title="Departments & Organizational Units"
        subtitle="Scoped strictly to /tenants/{tenantId}/departments"
        columns={deptColumns}
        rows={departments}
        rowKey={(r) => r.id}
        emptyTitle="No Departments Created Yet"
        emptyDescription="Add departments in Employees & Organization to structure team approvals."
        emptyActionLabel="Manage Departments & Staff"
        onEmptyAction={() => onNavigate('employees')}
        toolbarRight={
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Building className="h-3.5 w-3.5" />
            Tenant-Scoped
          </span>
        }
      />

      <ModalDialog
        open={policyModalOpen}
        onClose={() => setPolicyModalOpen(false)}
        title="Company Tenant Isolation Contract"
        subtitle="Enforced across Firestore rules and backend API middleware"
        footer={
          <button
            type="button"
            onClick={() => setPolicyModalOpen(false)}
            className="rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-medium text-white dark:text-slate-900"
          >
            Acknowledge
          </button>
        }
      >
        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          Every company record is isolated under <code className="font-mono">/tenants/&#123;tenantId&#125;/...</code>. Verified server-side claims and Firestore membership checks prevent any company from reading or mutating another tenant&apos;s data.
        </p>
      </ModalDialog>
    </div>
  );
};
