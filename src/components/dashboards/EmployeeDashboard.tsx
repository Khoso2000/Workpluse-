import React, { useEffect, useState } from 'react';
import {
  Bell,
  CalendarDays,
  Clock,
  FileText,
  GraduationCap,
  Landmark,
  Plane,
  Receipt,
  ShieldCheck,
} from 'lucide-react';
import { useTenantContext } from '../../context/TenantContext';
import { apiFetch } from '../../lib/firebase';
import { formatKarachiDate, formatKarachiTime, formatPkr } from '../../lib/i18n';
import { NotificationsModule } from '../modules/ApprovalsReportsSettingsModule';
import { AttendanceModule } from '../modules/AttendanceModule';
import { LeaveModule } from '../modules/LeaveModule';
import { PayrollModule } from '../modules/PayrollModule';
import { ProvidentFundModule } from '../modules/ProvidentFundModule';
import {
  ExpensesAssetsModule,
  TrainingModule,
  TravelModule,
} from '../modules/TravelTrainingExpenseModule';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { ExecutiveHeroBanner } from '../ui/ExecutiveHeroBanner';
import { StatCard } from '../ui/StatCard';

export type EmployeeSection =
  | 'home'
  | 'attendance'
  | 'leaves'
  | 'pf'
  | 'payslips'
  | 'travel'
  | 'training'
  | 'notifications';

interface EmployeeDashboardProps {
  section: EmployeeSection;
  onNavigate: (section: EmployeeSection) => void;
  onOpenLoginScreen: () => void;
}

interface NotificationRow {
  id: string;
  category: string;
  title: string;
  body: string;
  read: boolean;
}

export const EmployeeDashboard: React.FC<EmployeeDashboardProps> = ({
  section,
  onNavigate,
  onOpenLoginScreen,
}) => {
  const { isAuthenticated, session } = useTenantContext();
  const [now, setNow] = useState(() => new Date());
  const [shiftMode, setShiftMode] = useState<'fixed' | 'flexi'>('fixed');
  const [annualBalance, setAnnualBalance] = useState<number>(0);
  const [pfBalance, setPfBalance] = useState<number>(0);
  const [latestPayslipPkr, setLatestPayslipPkr] = useState<number>(0);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isAuthenticated) return;
    void apiFetch<{ balances: { annual: number } }>('/api/v1/leave/balances')
      .then((res) => setAnnualBalance(res.balances.annual))
      .catch(() => {});
    void apiFetch<{ accounts: Array<{ closingBalancePkr: number }> }>('/api/v1/pf/accounts')
      .then((res) => setPfBalance(res.accounts[0]?.closingBalancePkr || 0))
      .catch(() => {});
    void apiFetch<{ payslips: Array<{ netPayablePkr: number }> }>('/api/v1/payroll/payslips')
      .then((res) => setLatestPayslipPkr(res.payslips[0]?.netPayablePkr || 0))
      .catch(() => {});
    void apiFetch<{ notifications: NotificationRow[] }>('/api/v1/ops/notifications')
      .then((res) => setNotifications(res.notifications))
      .catch(() => {});
  }, [isAuthenticated]);

  if (section === 'attendance') return <AttendanceModule />;
  if (section === 'leaves') return <LeaveModule />;
  if (section === 'pf') return <ProvidentFundModule />;
  if (section === 'payslips') return <PayrollModule />;
  if (section === 'travel') {
    return (
      <div className="space-y-10 pb-16 md:pb-0">
        <TravelModule />
        <ExpensesAssetsModule />
      </div>
    );
  }
  if (section === 'training') return <TrainingModule />;
  if (section === 'notifications') return <NotificationsModule />;

  const notificationColumns: DataTableColumn<NotificationRow>[] = [
    { key: 'category', header: 'Category', render: (r) => <span className="capitalize">{r.category}</span> },
    { key: 'title', header: 'Notification', render: (r) => r.title },
    { key: 'body', header: 'Details', render: (r) => r.body },
    { key: 'read', header: 'Status', render: (r) => (r.read ? 'Read' : 'Unread') },
  ];

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div className="space-y-6 pb-16 md:pb-0">
      <ExecutiveHeroBanner
        title={`Welcome${session?.displayName ? `, ${session.displayName}` : ''}`}
        subtitle={`${session?.tenantName || 'Personal Employee Workspace'} · Self-Service Attendance, Leave, Provident Fund & PKR Payslips`}
        dateLabel={`${formatKarachiDate(now)} · Asia/Karachi`}
        actions={
          !isAuthenticated ? (
            <button
              type="button"
              onClick={onOpenLoginScreen}
              className="inline-flex items-center gap-2 rounded-lg bg-white text-[#0B2E63] px-4 py-2 text-xs font-semibold hover:bg-blue-50 transition-colors whitespace-nowrap shrink-0"
            >
              WhatsApp OTP Login
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white text-[#0B2E63] px-3.5 py-2 text-xs font-semibold hover:bg-blue-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Clock className="h-3.5 w-3.5" />
              Attendance Clock
            </button>
          )
        }
        tiles={[
          { label: 'Annual Leave Quota', value: `${annualBalance} days`, subtext: 'Live Firestore balance', icon: CalendarDays },
          { label: 'Total PF Balance', value: formatPkr(pfBalance), subtext: 'Contributions + accrued profit', icon: Landmark },
          { label: 'Latest Net Payslip', value: formatPkr(latestPayslipPkr), subtext: 'Monthly PKR slip', icon: FileText },
          { label: 'Unread Alerts', value: unreadCount, subtext: 'In-app, FCM & WhatsApp', icon: Bell },
        ]}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Annual Leave Quota" value={`${annualBalance} days`} subtext="Live Firestore balance" icon={CalendarDays} accent="blue" />
        <StatCard label="Total PF Balance" value={formatPkr(pfBalance)} subtext="Vested + Profit" icon={Landmark} accent="teal" />
        <StatCard label="Latest Net Payslip" value={formatPkr(latestPayslipPkr)} subtext="Monthly PKR slip" icon={FileText} accent="violet" />
        <StatCard label="Unread Alerts" value={unreadCount} subtext="In-app & WhatsApp hooks" icon={Bell} accent="amber" />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Karachi Clock (UTC+05:00)
            </span>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => setShiftMode('fixed')}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  shiftMode === 'fixed'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Fixed
              </button>
              <button
                type="button"
                onClick={() => setShiftMode('flexi')}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  shiftMode === 'flexi'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                Flexi
              </button>
            </div>
          </div>

          <div className="mt-4 font-mono text-3xl font-semibold text-slate-900 dark:text-white tabular-nums">
            {formatKarachiTime(now)}
          </div>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
            {shiftMode === 'fixed'
              ? 'Fixed Shift: 09:00 AM – 05:45 PM · Late arrival after 09:00 AM'
              : 'Flexi Shift: 09:00 AM – 10:30 AM arrival window · 9h required duration'}
          </p>

          <div className="mt-5 flex items-center gap-2 border-t border-slate-100 dark:border-slate-800 pt-4">
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg bg-teal-600 px-3 py-2 text-xs font-medium text-white hover:bg-teal-700 transition-colors"
            >
              <Clock className="h-3.5 w-3.5" />
              Open Attendance Clock
            </button>
            <button
              type="button"
              onClick={() => onNavigate('leaves')}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <CalendarDays className="h-3.5 w-3.5" />
              Apply Leave
            </button>
          </div>
        </div>

        <div className="lg:col-span-7 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {[
            {
              id: 'pf' as const,
              title: 'Provident Fund Statement',
              desc: 'Contributions, accrued profit & loan eligibility',
              icon: Landmark,
              gradient: 'from-blue-600 to-blue-700',
            },
            {
              id: 'payslips' as const,
              title: 'Monthly PKR Payslips',
              desc: 'Net salary, PF & tax deductions + PDF',
              icon: FileText,
              gradient: 'from-teal-600 to-emerald-700',
            },
            {
              id: 'travel' as const,
              title: 'Travel & Expenses',
              desc: 'Outdoor duty & receipt claims',
              icon: Plane,
              gradient: 'from-amber-500 to-orange-600',
            },
            {
              id: 'training' as const,
              title: 'Training & Seminars',
              desc: 'Assigned sessions & learning summaries',
              icon: GraduationCap,
              gradient: 'from-violet-600 to-purple-700',
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => onNavigate(card.id)}
                className={`flex items-start justify-between rounded-xl bg-gradient-to-br ${card.gradient} p-4 text-left text-white hover:opacity-95 transition-opacity`}
              >
                <div>
                  <div className="text-sm font-semibold text-white">{card.title}</div>
                  <div className="mt-1 text-xs text-white/85">{card.desc}</div>
                </div>
                <Icon className="h-4 w-4 text-white/90 shrink-0 mt-0.5" />
              </button>
            );
          })}

          <div className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Receipt className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
              <div className="text-xs text-slate-600 dark:text-slate-300">
                All employee documents, leave requests, and payslips are strictly scoped to your authenticated UID and tenant.
              </div>
            </div>
            <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
          </div>
        </div>
      </div>

      <DataTable
        title="My Notification Feed"
        subtitle="Firestore path: /tenants/{tenantId}/notifications"
        columns={notificationColumns}
        rows={notifications}
        rowKey={(r) => r.id}
        emptyTitle="No Notifications Yet"
        emptyDescription="Approval decisions, attendance reminders, and payroll alerts appear here."
      />
    </div>
  );
};
