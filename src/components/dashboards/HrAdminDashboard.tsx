import React, { useEffect, useState } from 'react';
import { CalendarDays, Clock, FileCheck2, GraduationCap, Users } from 'lucide-react';
import { useTenantContext } from '../../context/TenantContext';
import { apiFetch } from '../../lib/firebase';
import { formatKarachiDate } from '../../lib/i18n';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { ExecutiveHeroBanner } from '../ui/ExecutiveHeroBanner';
import { StatCard } from '../ui/StatCard';
import type { CompanySection } from './CompanySuperAdminDashboard';

interface EmployeeDirectoryRow {
  id: string;
  employeeCode: string;
  fullName: string;
  departmentId?: string;
  shiftType: string;
  status: string;
}

interface HrAdminDashboardProps {
  onNavigate: (section: CompanySection) => void;
}

export const HrAdminDashboard: React.FC<HrAdminDashboardProps> = ({ onNavigate }) => {
  const { isAuthenticated, session } = useTenantContext();
  const [employees, setEmployees] = useState<EmployeeDirectoryRow[]>([]);
  const [pendingLeaves, setPendingLeaves] = useState(0);
  const [pendingCorrections, setPendingCorrections] = useState(0);
  const [fileCount, setFileCount] = useState(0);

  useEffect(() => {
    if (!isAuthenticated) return;
    void apiFetch<{ employees: EmployeeDirectoryRow[] }>('/api/v1/org/employees')
      .then((res) => setEmployees(res.employees))
      .catch(() => {});
    void apiFetch<{ requests: Array<{ status: string }> }>('/api/v1/leave/requests')
      .then((res) => setPendingLeaves(res.requests.filter((r) => r.status === 'pending').length))
      .catch(() => {});
    void apiFetch<{ records: Array<{ correctionStatus?: string; status: string }> }>('/api/v1/attendance/records')
      .then((res) =>
        setPendingCorrections(
          res.records.filter((r) => r.correctionStatus === 'pending' || r.status === 'direct_duty_pending').length
        )
      )
      .catch(() => {});
    void apiFetch<{ files: Array<unknown> }>('/api/v1/org/files')
      .then((res) => setFileCount(res.files.length))
      .catch(() => {});
  }, [isAuthenticated]);

  const columns: DataTableColumn<EmployeeDirectoryRow>[] = [
    { key: 'employeeCode', header: 'Employee ID', render: (r) => <span className="font-mono text-xs">{r.employeeCode}</span> },
    { key: 'fullName', header: 'Name', render: (r) => r.fullName },
    { key: 'departmentId', header: 'Department', render: (r) => r.departmentId || '—' },
    { key: 'shiftType', header: 'Shift', render: (r) => r.shiftType },
    { key: 'status', header: 'Status', render: (r) => <span className="capitalize">{r.status}</span> },
  ];

  const activeHeadcount = employees.filter((e) => e.status === 'active').length;
  const activePct = employees.length > 0 ? Math.round((activeHeadcount / employees.length) * 100) : 0;

  return (
    <div className="space-y-6">
      <ExecutiveHeroBanner
        title="HR Admin Operations Center"
        subtitle={`${session?.tenantName || 'Company Workspace'} · Onboarding, CNIC Document Vault, Attendance & Leave Quotas`}
        dateLabel={formatKarachiDate(new Date())}
        actions={
          <button
            type="button"
            onClick={() => onNavigate('employees')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white text-[#0B2E63] px-3.5 py-2 text-xs font-semibold hover:bg-blue-50 transition-colors shrink-0"
          >
            Onboard Employee
          </button>
        }
        tiles={[
          { label: 'Active Headcount', value: activeHeadcount, subtext: `${employees.length} total staff profiles`, icon: Users },
          { label: 'Pending Leave Requests', value: pendingLeaves, subtext: 'Overlap protection enabled', icon: CalendarDays },
          { label: 'Attendance Corrections', value: pendingCorrections, subtext: 'Supervisor / HR review', icon: Clock },
          { label: 'Vaulted Documents', value: fileCount, subtext: 'CNIC Front/Back · Resume · Contract', icon: FileCheck2 },
        ]}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active Headcount" value={activeHeadcount} subtext={`${employees.length} total profiles`} icon={Users} accent="blue" progressPct={activePct} />
        <StatCard label="Pending Leave Requests" value={pendingLeaves} subtext="Overlap prevention enabled" icon={CalendarDays} accent="teal" />
        <StatCard label="Attendance Corrections" value={pendingCorrections} subtext="Supervisor approval required" icon={Clock} accent="amber" />
        <StatCard label="Vaulted HR Documents" value={fileCount} subtext="CNIC Front/Back · Resume · Contract" icon={FileCheck2} accent="violet" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <DataTable
            title="Employee Onboarding & Directory"
            subtitle="Firestore path: /tenants/{tenantId}/employees"
            columns={columns}
            rows={employees}
            rowKey={(r) => r.id}
            searchPlaceholder="Search employee ID or name..."
            searchFilter={(r, q) =>
              r.fullName.toLowerCase().includes(q) || r.employeeCode.toLowerCase().includes(q)
            }
            emptyTitle="No Employees Registered Yet"
            emptyDescription="Onboard staff and upload CNIC documents in the Employees module."
            emptyActionLabel="Open Employees Module"
            onEmptyAction={() => onNavigate('employees')}
          />
        </div>

        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Quick Actions</h2>
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('employees')}
                className="rounded-xl bg-gradient-to-br from-blue-600 to-blue-700 p-3 text-left text-white hover:from-blue-700 hover:to-blue-800"
              >
                <Users className="h-4 w-4 text-blue-100" />
                <div className="mt-2 text-xs font-semibold">Directory</div>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('attendance')}
                className="rounded-xl bg-gradient-to-br from-teal-600 to-emerald-700 p-3 text-left text-white hover:from-teal-700 hover:to-emerald-800"
              >
                <Clock className="h-4 w-4 text-teal-100" />
                <div className="mt-2 text-xs font-semibold">Attendance</div>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('leave')}
                className="rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 p-3 text-left text-white hover:from-amber-600 hover:to-orange-700"
              >
                <CalendarDays className="h-4 w-4 text-amber-100" />
                <div className="mt-2 text-xs font-semibold">Leave Queue</div>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('training')}
                className="rounded-xl bg-gradient-to-br from-violet-600 to-purple-700 p-3 text-left text-white hover:from-violet-700 hover:to-purple-800"
              >
                <GraduationCap className="h-4 w-4 text-violet-100" />
                <div className="mt-2 text-xs font-semibold">Trainings</div>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                HR Compliance Checklist
              </h2>
              <GraduationCap className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            </div>
            <ul className="mt-3 space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
              <li className="rounded-lg border border-slate-100 dark:border-slate-800 p-2.5">
                <div className="font-medium text-slate-900 dark:text-white">Document Vault Rules</div>
                <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                  CNIC Front/Back, Resume &amp; Contract isolated per tenant.
                </p>
              </li>
              <li className="rounded-lg border border-slate-100 dark:border-slate-800 p-2.5">
                <div className="font-medium text-slate-900 dark:text-white">Training Compliance</div>
                <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                  Mandatory absence reasons &amp; learning summaries enforced.
                </p>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
