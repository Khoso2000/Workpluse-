import React, { useEffect, useState } from 'react';
import { CalendarDays, Clock, GraduationCap, Plane, Users } from 'lucide-react';
import { useTenantContext } from '../../context/TenantContext';
import { apiFetch } from '../../lib/firebase';
import { formatKarachiDate } from '../../lib/i18n';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { ExecutiveHeroBanner } from '../ui/ExecutiveHeroBanner';
import { StatCard } from '../ui/StatCard';
import type { CompanySection } from './CompanySuperAdminDashboard';

interface TeamRequestRow {
  id: string;
  employeeName?: string;
  uid: string;
  category: string;
  startDate: string;
  endDate: string;
  status: string;
}

interface DepartmentManagerDashboardProps {
  onNavigate: (section: CompanySection) => void;
}

export const DepartmentManagerDashboard: React.FC<DepartmentManagerDashboardProps> = ({ onNavigate }) => {
  const { isAuthenticated, session } = useTenantContext();
  const [teamCount, setTeamCount] = useState(0);
  const [todayCheckIns, setTodayCheckIns] = useState(0);
  const [leaves, setLeaves] = useState<TeamRequestRow[]>([]);

  useEffect(() => {
    if (!isAuthenticated) return;
    void apiFetch<{ employees: Array<unknown> }>('/api/v1/org/employees')
      .then((res) => setTeamCount(res.employees.length))
      .catch(() => {});
    void apiFetch<{ records: Array<{ date: string }> }>('/api/v1/attendance/records')
      .then((res) => {
        const today = new Date().toISOString().slice(0, 10);
        setTodayCheckIns(res.records.filter((r) => r.date === today).length);
      })
      .catch(() => {});
    void apiFetch<{ requests: TeamRequestRow[] }>('/api/v1/leave/requests')
      .then((res) => setLeaves(res.requests))
      .catch(() => {});
  }, [isAuthenticated]);

  const columns: DataTableColumn<TeamRequestRow>[] = [
    { key: 'employeeName', header: 'Team Member', render: (r) => r.employeeName || r.uid },
    { key: 'category', header: 'Request Type', render: (r) => r.category },
    { key: 'startDate', header: 'Dates', render: (r) => `${r.startDate} → ${r.endDate}` },
    { key: 'status', header: 'Status', render: (r) => <span className="capitalize">{r.status}</span> },
  ];

  const pendingLeaves = leaves.filter((l) => l.status === 'pending').length;
  const checkInPct = teamCount > 0 ? Math.round((todayCheckIns / teamCount) * 100) : 0;

  return (
    <div className="space-y-6">
      <ExecutiveHeroBanner
        title="Department Manager Dashboard"
        subtitle={`${session?.tenantName || 'Company Workspace'} · Team Attendance, Direct-Duty Exceptions & First-Tier Leave Approvals`}
        dateLabel={formatKarachiDate(new Date())}
        actions={
          <button
            type="button"
            onClick={() => onNavigate('approvals')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white text-[#0B2E63] px-3.5 py-2 text-xs font-semibold hover:bg-blue-50 transition-colors shrink-0"
          >
            Open Approval Queue
          </button>
        }
        tiles={[
          { label: 'Department Headcount', value: teamCount, subtext: 'Scoped to assigned departmentId', icon: Users },
          { label: 'Team Check-Ins Today', value: `${todayCheckIns} / ${teamCount}`, subtext: 'Fixed & Flexi shift windows', icon: Clock },
          { label: 'Pending Team Leaves', value: pendingLeaves, subtext: 'First-tier manager review', icon: CalendarDays },
          { label: 'Department Leave Logs', value: leaves.length, subtext: 'Historical & active requests', icon: Plane },
        ]}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Department Headcount" value={teamCount} subtext="Scoped to assigned departmentId" icon={Users} accent="blue" />
        <StatCard label="Team Check-Ins Today" value={`${todayCheckIns} / ${teamCount}`} subtext="Fixed & Flexi shift windows" icon={Clock} accent="teal" progressPct={checkInPct} />
        <StatCard label="Pending Team Leaves" value={pendingLeaves} subtext="First-tier manager review" icon={CalendarDays} accent="amber" />
        <StatCard label="Department Leave Records" value={leaves.length} subtext="Outdoor duty & leave logs" icon={Plane} accent="violet" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <DataTable
            title="Team Leave Queue"
            subtitle="Department-scoped requests awaiting manager decision"
            columns={columns}
            rows={leaves}
            rowKey={(r) => r.id}
            emptyTitle="No Pending Team Approvals"
            emptyDescription="Department attendance correction requests and leave approvals appear here."
          />
        </div>

        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Quick Actions</h2>
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('leave')}
                className="rounded-xl bg-gradient-to-br from-blue-600 to-blue-700 p-3 text-left text-white hover:from-blue-700 hover:to-blue-800"
              >
                <CalendarDays className="h-4 w-4 text-blue-100" />
                <div className="mt-2 text-xs font-semibold">Team Leaves</div>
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
                onClick={() => onNavigate('travel')}
                className="rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 p-3 text-left text-white hover:from-amber-600 hover:to-orange-700"
              >
                <Plane className="h-4 w-4 text-amber-100" />
                <div className="mt-2 text-xs font-semibold">Travel Duty</div>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('approvals')}
                className="rounded-xl bg-gradient-to-br from-violet-600 to-purple-700 p-3 text-left text-white hover:from-violet-700 hover:to-purple-800"
              >
                <GraduationCap className="h-4 w-4 text-violet-100" />
                <div className="mt-2 text-xs font-semibold">Approvals</div>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Role Scope Boundaries
              </h2>
              <GraduationCap className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            </div>
            <ul className="mt-3 space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
              <li className="rounded-lg border border-slate-100 dark:border-slate-800 p-2.5">
                <div className="font-medium text-slate-900 dark:text-white">Salary &amp; PF Restricted</div>
                <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                  Department Managers cannot view team basic salaries, CNICs, payslips, or Provident Fund balances.
                </p>
              </li>
              <li className="rounded-lg border border-slate-100 dark:border-slate-800 p-2.5">
                <div className="font-medium text-slate-900 dark:text-white">Direct-Duty Verification</div>
                <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                  Outdoor client visits and geofence exceptions route to the reporting supervisor.
                </p>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
