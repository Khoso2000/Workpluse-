import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCircle2, Download, FileSpreadsheet, GitBranch, Settings } from 'lucide-react';
import { useTenantContext } from '../../context/TenantContext';
import { downloadCsv, downloadSummaryReportPdf } from '../../lib/exportUtils';
import { apiFetch } from '../../lib/firebase';
import { formatPkr } from '../../lib/i18n';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { FormField, StatusBanner } from '../ui/FormControls';
import { StatCard } from '../ui/StatCard';

interface ApprovalRequestRow {
  id: string;
  module: string;
  requesterUid: string;
  requesterName: string;
  summary: string;
  amountPkr: number;
  currentRequiredRole: string;
  status: string;
}

interface NotificationItem {
  id: string;
  category: string;
  title: string;
  body: string;
  read: boolean;
  whatsappDispatchStatus?: string;
  whatsappError?: string | null;
  fcmPushStatus?: string;
  fcmError?: string | null;
}

interface NotificationPreferences {
  inAppEnabled: boolean;
  pushEnabled: boolean;
  whatsappEnabled: boolean;
  fcmTokenCount: number;
}

interface ReportSummary {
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

export const ApprovalsModule: React.FC = () => {
  const { isAuthenticated, session } = useTenantContext();
  const [approvals, setApprovals] = useState<ApprovalRequestRow[]>([]);
  const [feedback, setFeedback] = useState<{ variant: 'success' | 'error'; title: string; message: string } | null>(null);

  const load = useCallback(async () => {
    if (!isAuthenticated) return;
    const res = await apiFetch<{ approvals: ApprovalRequestRow[] }>('/api/v1/ops/approvals');
    setApprovals(res.approvals);
  }, [isAuthenticated]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleStepDecision = async (id: string, decision: 'approved' | 'rejected') => {
    try {
      await apiFetch(`/api/v1/ops/approvals/${id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      setFeedback({ variant: 'success', title: 'Workflow Updated', message: `Approval step ${decision}.` });
      await load();
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Step Blocked', message: err instanceof Error ? err.message : 'Error' });
    }
  };

  const cols: DataTableColumn<ApprovalRequestRow>[] = [
    { key: 'module', header: 'Module', render: (r) => <span className="font-mono text-xs">{r.module}</span> },
    { key: 'summary', header: 'Summary', render: (r) => r.summary },
    { key: 'amountPkr', header: 'PKR Value', align: 'right', render: (r) => <span className="font-mono">{formatPkr(r.amountPkr)}</span> },
    { key: 'currentRequiredRole', header: 'Current Tier', render: (r) => r.currentRequiredRole },
    { key: 'status', header: 'Status', render: (r) => <span className="capitalize font-medium">{r.status}</span> },
    {
      key: 'act',
      header: 'Action',
      align: 'right',
      render: (r) =>
        r.status === 'pending' && r.requesterUid !== session?.uid ? (
          <div className="inline-flex gap-1.5">
            <button type="button" onClick={() => void handleStepDecision(r.id, 'approved')} className="rounded border border-teal-200 px-2 py-1 text-[11px] text-teal-700">Approve</button>
            <button type="button" onClick={() => void handleStepDecision(r.id, 'rejected')} className="rounded border border-rose-200 px-2 py-1 text-[11px] text-rose-700">Reject</button>
          </div>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Dynamic Approval Engine</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Multi-tier PKR authority limits, immutable workflow snapshots, and strict self-approval prevention.
        </p>
      </div>
      {feedback && <StatusBanner variant={feedback.variant} title={feedback.title} message={feedback.message} />}
      <DataTable
        title="Active Approval Queue"
        subtitle="/tenants/{tenantId}/approvalRequests"
        columns={cols}
        rows={approvals}
        rowKey={(r) => r.id}
        emptyTitle="No Approval Items"
        emptyDescription="Leave, PF, Travel, Attendance, and Expense requests generate immutable workflow steps here."
      />
    </div>
  );
};

export const NotificationsModule: React.FC = () => {
  const { isAuthenticated } = useTenantContext();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [filterMode, setFilterMode] = useState<'all' | 'unread'>('all');
  const [prefs, setPrefs] = useState<NotificationPreferences>({
    inAppEnabled: true,
    pushEnabled: true,
    whatsappEnabled: true,
    fcmTokenCount: 0,
  });
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [feedback, setFeedback] = useState<{ variant: 'success' | 'error' | 'info'; title: string; message: string } | null>(null);

  const load = useCallback(async () => {
    if (!isAuthenticated) return;
    const [notifRes, prefRes] = await Promise.all([
      apiFetch<{ notifications: NotificationItem[] }>('/api/v1/ops/notifications'),
      apiFetch<{ preferences: NotificationPreferences }>('/api/v1/ops/notifications/preferences').catch(() => null),
    ]);
    setItems(notifRes.notifications);
    if (prefRes?.preferences) {
      setPrefs(prefRes.preferences);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void load();
  }, [load]);

  const markRead = async (id: string) => {
    await apiFetch(`/api/v1/ops/notifications/${id}/read`, { method: 'PATCH' });
    await load();
  };

  const markAllRead = async () => {
    const res = await apiFetch<{ markedCount: number }>('/api/v1/ops/notifications/mark-all-read', { method: 'POST' });
    setFeedback({
      variant: 'success',
      title: 'Notifications Updated',
      message: `${res.markedCount} unread alerts marked as read.`,
    });
    await load();
  };

  const savePreferences = async () => {
    setSavingPrefs(true);
    try {
      await apiFetch('/api/v1/ops/notifications/preferences', {
        method: 'PUT',
        body: JSON.stringify({
          inAppEnabled: prefs.inAppEnabled,
          pushEnabled: prefs.pushEnabled,
          whatsappEnabled: prefs.whatsappEnabled,
        }),
      });
      setFeedback({
        variant: 'success',
        title: 'Channel Preferences Saved',
        message: 'In-app, FCM push, and WhatsApp notification preferences updated.',
      });
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'Save Failed',
        message: err instanceof Error ? err.message : 'Unable to save preferences.',
      });
    } finally {
      setSavingPrefs(false);
    }
  };

  const enableBrowserPush = async () => {
    const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY;
    if (!vapidKey) {
      setFeedback({
        variant: 'info',
        title: 'FCM Web Push VAPID Key Pending',
        message: 'Set VITE_FIREBASE_VAPID_KEY in environment configuration to register browser push tokens with Firebase Cloud Messaging.',
      });
      return;
    }
    if (typeof Notification === 'undefined') {
      setFeedback({
        variant: 'info',
        title: 'Push Not Supported',
        message: 'This browser context does not expose the Web Notifications API.',
      });
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setFeedback({
          variant: 'info',
          title: 'Browser Permission Declined',
          message: 'Allow browser notifications in site settings to receive FCM push alerts.',
        });
        return;
      }
      const { getMessaging, getToken } = await import('firebase/messaging');
      const { getApps } = await import('firebase/app');
      const app = getApps()[0];
      if (!app) return;
      const messaging = getMessaging(app);
      const token = await getToken(messaging, { vapidKey });
      if (token) {
        await apiFetch('/api/v1/ops/notifications/fcm-token', {
          method: 'POST',
          body: JSON.stringify({ token }),
        });
        setFeedback({
          variant: 'success',
          title: 'FCM Push Registered',
          message: 'Device token registered securely in /notificationPreferences.',
        });
        await load();
      }
    } catch (err) {
      setFeedback({
        variant: 'error',
        title: 'FCM Registration Error',
        message: err instanceof Error ? err.message : 'Unable to register FCM device token.',
      });
    }
  };

  const filteredItems = filterMode === 'unread' ? items.filter((i) => !i.read) : items;
  const unreadCount = items.filter((i) => !i.read).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Notification Center</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            In-app feed, Firebase Cloud Messaging push, and Meta WhatsApp Cloud API delivery tracking.
          </p>
        </div>
        {isAuthenticated && unreadCount > 0 && (
          <button
            type="button"
            onClick={() => void markAllRead()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 transition-colors shrink-0"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Mark All Read ({unreadCount})
          </button>
        )}
      </div>

      {feedback && <StatusBanner variant={feedback.variant} title={feedback.title} message={feedback.message} />}

      {/* Notification Channel Preferences */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Delivery Channel Preferences</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Registered FCM devices: <span className="font-mono">{prefs.fcmTokenCount}</span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void enableBrowserPush()}
              disabled={!isAuthenticated}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              Enable Browser Push (FCM)
            </button>
            <button
              type="button"
              onClick={() => void savePreferences()}
              disabled={!isAuthenticated || savingPrefs}
              className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {savingPrefs ? 'Saving...' : 'Save Preferences'}
            </button>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <label className="flex items-center gap-2.5 rounded-lg border border-slate-100 dark:border-slate-800 p-3">
            <input
              type="checkbox"
              checked={prefs.inAppEnabled}
              onChange={(e) => setPrefs((p) => ({ ...p, inAppEnabled: e.target.checked }))}
            />
            <span>In-App Notification Feed</span>
          </label>
          <label className="flex items-center gap-2.5 rounded-lg border border-slate-100 dark:border-slate-800 p-3">
            <input
              type="checkbox"
              checked={prefs.pushEnabled}
              onChange={(e) => setPrefs((p) => ({ ...p, pushEnabled: e.target.checked }))}
            />
            <span>FCM Browser Push Alerts</span>
          </label>
          <label className="flex items-center gap-2.5 rounded-lg border border-slate-100 dark:border-slate-800 p-3">
            <input
              type="checkbox"
              checked={prefs.whatsappEnabled}
              onChange={(e) => setPrefs((p) => ({ ...p, whatsappEnabled: e.target.checked }))}
            />
            <span>WhatsApp Template Alerts</span>
          </label>
        </div>
      </div>

      <DataTable
        title="Notification History"
        subtitle="/tenants/{tenantId}/notifications"
        toolbarRight={
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            {(['all', 'unread'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilterMode(tab)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                  filterMode === tab
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        }
        columns={[
          { key: 'category', header: 'Category', render: (r) => <span className="capitalize">{r.category}</span> },
          { key: 'title', header: 'Title', render: (r) => <span className="font-medium">{r.title}</span> },
          { key: 'body', header: 'Details', render: (r) => r.body },
          {
            key: 'channels',
            header: 'WhatsApp / FCM Status',
            render: (r) => (
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                WA: {r.whatsappDispatchStatus || 'pending'} · FCM: {r.fcmPushStatus || 'none'}
              </span>
            ),
          },
          { key: 'read', header: 'State', render: (r) => (r.read ? 'Read' : 'Unread') },
          {
            key: 'mark',
            header: 'Action',
            align: 'right',
            render: (r) =>
              !r.read ? (
                <button type="button" onClick={() => void markRead(r.id)} className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px]">
                  <CheckCircle2 className="h-3 w-3 text-teal-600" /> Mark Read
                </button>
              ) : (
                '—'
              ),
          },
        ]}
        rows={filteredItems}
        rowKey={(r) => r.id}
        emptyTitle="No Notifications"
        emptyDescription="Payroll credits, leave approvals, and travel alerts appear here."
      />
    </div>
  );
};

export const ReportsModule: React.FC = () => {
  const { isAuthenticated, session } = useTenantContext();
  const [summary, setSummary] = useState<ReportSummary | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;
    void apiFetch<ReportSummary>('/api/v1/ops/reports/summary').then(setSummary).catch(() => {});
  }, [isAuthenticated]);

  const exportCsv = () => {
    if (!summary) return;
    downloadCsv(
      `WorkPulse_Report_${session?.tenantId || 'tenant'}.csv`,
      ['Metric', 'Value'],
      [
        ['Active Employees', summary.headcountActive],
        ['Total Employees', summary.headcountTotal],
        ['Attendance Records', summary.attendanceRecords],
        ['Pending Leaves', summary.pendingLeaves],
        ['Approved Leaves', summary.approvedLeaves],
        ['PF Pool (PKR)', summary.pfTotalPoolPkr],
        ['Latest Payroll Net (PKR)', summary.latestPayrollNetPkr],
        ['Approved Expenses (PKR)', summary.approvedExpensesPkr],
        ['Assigned Assets', summary.assignedAssetsCount],
      ]
    );
  };

  const exportPdf = () => {
    if (!summary) return;
    downloadSummaryReportPdf(`${session?.tenantName || 'Company'} HRMS Executive Summary`, [
      { label: 'Active Headcount', value: `${summary.headcountActive} / ${summary.headcountTotal}` },
      { label: 'Attendance Logs', value: String(summary.attendanceRecords) },
      { label: 'Pending / Approved Leaves', value: `${summary.pendingLeaves} / ${summary.approvedLeaves}` },
      { label: 'Provident Fund Pool (PKR)', value: formatPkr(summary.pfTotalPoolPkr) },
      { label: 'Latest Payroll Net (PKR)', value: formatPkr(summary.latestPayrollNetPkr) },
      { label: 'Approved Expenses (PKR)', value: formatPkr(summary.approvedExpensesPkr) },
      { label: 'Assigned Assets', value: String(summary.assignedAssetsCount) },
    ]);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Reports & Analytics (PDF & CSV)</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Tenant-scoped workforce, attendance, payroll PKR, and Provident Fund analytics.
          </p>
        </div>
        {summary && (
          <div className="flex gap-2">
            <button type="button" onClick={exportCsv} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium">
              <FileSpreadsheet className="h-3.5 w-3.5 text-teal-600" />
              Export CSV
            </button>
            <button type="button" onClick={exportPdf} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white">
              <Download className="h-3.5 w-3.5" />
              Export PDF
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active Workforce" value={summary?.headcountActive ?? 0} subtext={`${summary?.headcountTotal ?? 0} total profiles`} icon={GitBranch} accent="blue" />
        <StatCard label="Provident Fund Pool" value={formatPkr(summary?.pfTotalPoolPkr ?? 0)} subtext="Total closing PF balance" icon={Bell} accent="teal" />
        <StatCard label="Latest Payroll Net" value={formatPkr(summary?.latestPayrollNetPkr ?? 0)} subtext="Processed PKR payout" icon={FileSpreadsheet} accent="blue" />
        <StatCard label="Approved Expenses" value={formatPkr(summary?.approvedExpensesPkr ?? 0)} subtext="Finance verified claims" icon={Download} accent="amber" />
      </div>
    </div>
  );
};

export const CompanySettingsModule: React.FC = () => {
  const { isAuthenticated } = useTenantContext();
  const [geofenceEnabled, setGeofenceEnabled] = useState(false);
  const [geofenceRadiusMeters, setGeofenceRadiusMeters] = useState('250');
  const [officeLat, setOfficeLat] = useState('24.8607');
  const [officeLng, setOfficeLng] = useState('67.0011');
  const [selfieRequired, setSelfieRequired] = useState(false);
  const [taxRatePct, setTaxRatePct] = useState('5');
  const [feedback, setFeedback] = useState<{ variant: 'success' | 'error'; title: string; message: string } | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;
    void apiFetch<{ settings: Record<string, unknown> }>('/api/v1/org/settings').then((res) => {
      const s = res.settings;
      if (typeof s.geofenceEnabled === 'boolean') setGeofenceEnabled(s.geofenceEnabled);
      if (typeof s.geofenceRadiusMeters === 'number') setGeofenceRadiusMeters(String(s.geofenceRadiusMeters));
      if (typeof s.officeLat === 'number') setOfficeLat(String(s.officeLat));
      if (typeof s.officeLng === 'number') setOfficeLng(String(s.officeLng));
      if (typeof s.selfieRequired === 'boolean') setSelfieRequired(s.selfieRequired);
      if (typeof s.taxRatePct === 'number') setTaxRatePct(String(s.taxRatePct));
    }).catch(() => {});
  }, [isAuthenticated]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/org/settings', {
        method: 'PUT',
        body: JSON.stringify({
          geofenceEnabled,
          geofenceRadiusMeters: Number(geofenceRadiusMeters),
          officeLat: Number(officeLat),
          officeLng: Number(officeLng),
          selfieRequired,
          taxRatePct: Number(taxRatePct),
        }),
      });
      setFeedback({ variant: 'success', title: 'Policies Saved', message: 'Company geofence and payroll tax rules updated.' });
    } catch (err) {
      setFeedback({ variant: 'error', title: 'Save Failed', message: err instanceof Error ? err.message : 'Error' });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900 dark:text-white flex items-center gap-2">
          <Settings className="h-5 w-5 text-teal-600" />
          Company Policies & Attendance Geofence
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Configure office GPS geofence, selfie verification, and configurable monthly payroll tax percentage.
        </p>
      </div>

      {feedback && <StatusBanner variant={feedback.variant} title={feedback.title} message={feedback.message} />}

      <form onSubmit={handleSave} className="max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <label className="flex items-center gap-2 text-xs font-medium">
          <input type="checkbox" checked={geofenceEnabled} onChange={(e) => setGeofenceEnabled(e.target.checked)} />
          Enforce GPS Office Geofencing on Attendance Check-In
        </label>
        <div className="grid grid-cols-3 gap-3">
          <FormField id="cfg-lat" label="Office Lat">
            <input id="cfg-lat" value={officeLat} onChange={(e) => setOfficeLat(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono" />
          </FormField>
          <FormField id="cfg-lng" label="Office Lng">
            <input id="cfg-lng" value={officeLng} onChange={(e) => setOfficeLng(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono" />
          </FormField>
          <FormField id="cfg-rad" label="Radius (m)">
            <input id="cfg-rad" type="number" value={geofenceRadiusMeters} onChange={(e) => setGeofenceRadiusMeters(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono" />
          </FormField>
        </div>
        <label className="flex items-center gap-2 text-xs font-medium">
          <input type="checkbox" checked={selfieRequired} onChange={(e) => setSelfieRequired(e.target.checked)} />
          Require Selfie Verification on Check-In
        </label>
        <FormField id="cfg-tax" label="Payroll Tax Deduction Rate (%)">
          <input id="cfg-tax" type="number" step="0.5" min={0} max={45} value={taxRatePct} onChange={(e) => setTaxRatePct(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono" />
        </FormField>
        <button type="submit" disabled={!isAuthenticated} className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white disabled:opacity-50">
          Save Company Policies
        </button>
      </form>
    </div>
  );
};
