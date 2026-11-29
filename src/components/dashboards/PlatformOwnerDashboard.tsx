import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  CheckCircle2,
  CreditCard,
  Database,
  FileSearch,
  Lock,
  Plus,
  RefreshCw,
  Shield,
  Sliders,
  Users,
  XCircle,
} from 'lucide-react';
import { useTenantContext } from '../../context/TenantContext';
import { apiFetch } from '../../lib/firebase';
import type { FirestoreProbeResult } from '../../lib/firestoreRepo';
import { formatPkr } from '../../lib/i18n';
import type {
  ArchitectureOverviewResponse,
  BlueprintCollectionInfo,
  HealthResponse,
} from '../../types/workpulse';
import { ChartCard } from '../ui/ChartCard';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { ExecutiveHeroBanner } from '../ui/ExecutiveHeroBanner';
import { FormField, StatusBanner } from '../ui/FormControls';
import { ModalDialog } from '../ui/ModalDialog';
import { StatCard } from '../ui/StatCard';

export type PlatformSection =
  | 'overview'
  | 'companies'
  | 'subscriptions'
  | 'settings'
  | 'support'
  | 'audit'
  | 'architecture';

interface PlatformOwnerDashboardProps {
  section: PlatformSection;
  onNavigate: (section: PlatformSection) => void;
  health: HealthResponse | null;
  architecture: ArchitectureOverviewResponse | null;
  probe: FirestoreProbeResult | null;
  probing: boolean;
  probeError: string | null;
  onRefreshDiagnostics: () => void;
}

interface TenantRecordRow {
  tenantId: string;
  name: string;
  slug: string;
  ntnNumber: string;
  plan: string;
  status: string;
  employeeLimit: number;
  activeMemberCount: number;
  superAdminName: string;
  superAdminPhoneMasked: string;
  subscriptionExpiresAt: string;
}

interface SubscriptionRecordRow {
  subscriptionId: string;
  tenantId: string;
  companyName: string;
  planCode: string;
  durationMonths: number;
  amountPaidPkr: number;
  paymentMethod: string;
  paymentReference: string;
  paymentStatus: string;
  status: string;
  expiresAt: string;
}

interface AuditLogRow {
  logId: string;
  actorUid: string;
  action: string;
  targetType: string;
  targetId: string;
  createdAt: string;
}

interface PlatformOverviewStats {
  totalCompanies: number;
  activeCompanies: number;
  suspendedCompanies: number;
  inactiveCompanies: number;
  activeSubscriptions: number;
  totalPlatformUsers: number;
  verifiedRevenuePkr: number;
}

export const PlatformOwnerDashboard: React.FC<PlatformOwnerDashboardProps> = ({
  section,
  onNavigate,
  health,
  architecture,
  probe,
  probing,
  probeError,
  onRefreshDiagnostics,
}) => {
  const { isAuthenticated, session } = useTenantContext();
  const canQueryPlatform = Boolean(isAuthenticated && session?.isPlatformOwner);

  const [scopeFilter, setScopeFilter] = useState<'all' | 'platform' | 'tenant'>('all');
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [subModalTenant, setSubModalTenant] = useState<TenantRecordRow | null>(null);

  const [overview, setOverview] = useState<PlatformOverviewStats | null>(null);
  const [tenants, setTenants] = useState<TenantRecordRow[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecordRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<{
    variant: 'success' | 'error' | 'info';
    title: string;
    message: string;
  } | null>(null);

  // Provision Company Form State
  const [companyName, setCompanyName] = useState('');
  const [slug, setSlug] = useState('');
  const [ntnNumber, setNtnNumber] = useState('');
  const [planCode, setPlanCode] = useState<'free_trial' | 'starter' | 'professional' | 'enterprise'>('professional');
  const [durationMonths, setDurationMonths] = useState('12');
  const [gracePeriodDays, setGracePeriodDays] = useState('7');
  const [superAdminName, setSuperAdminName] = useState('');
  const [superAdminMobile, setSuperAdminMobile] = useState('+923');
  const [manualPaymentRef, setManualPaymentRef] = useState('');
  const [amountPaidPkr, setAmountPaidPkr] = useState('0');
  const [submitting, setSubmitting] = useState(false);

  // Global Platform Settings State
  const [defaultGraceDays, setDefaultGraceDays] = useState('7');
  const [supportEmail, setSupportEmail] = useState('');
  const [supportWhatsApp, setSupportWhatsApp] = useState('');

  // Subscription update modal state
  const [editPlanCode, setEditPlanCode] = useState<'free_trial' | 'starter' | 'professional' | 'enterprise'>('professional');
  const [editDurationMonths, setEditDurationMonths] = useState('12');
  const [editAmountPkr, setEditAmountPkr] = useState('0');
  const [editPaymentRef, setEditPaymentRef] = useState('');

  const loadPlatformData = useCallback(async () => {
    if (!canQueryPlatform) return;
    setLoadingData(true);
    try {
      const [ov, ten, subs, logs, settingsRes] = await Promise.all([
        apiFetch<PlatformOverviewStats>('/api/v1/platform/overview'),
        apiFetch<{ tenants: TenantRecordRow[] }>('/api/v1/platform/tenants'),
        apiFetch<{ subscriptions: SubscriptionRecordRow[] }>('/api/v1/platform/subscriptions'),
        apiFetch<{ logs: AuditLogRow[] }>('/api/v1/platform/audit-logs'),
        apiFetch<{ settings: { defaultGracePeriodDays?: number; supportEmail?: string; supportWhatsApp?: string } }>(
          '/api/v1/platform/settings'
        ),
      ]);
      setOverview(ov);
      setTenants(ten.tenants);
      setSubscriptions(subs.subscriptions);
      setAuditLogs(logs.logs);
      if (settingsRes.settings) {
        setDefaultGraceDays(String(settingsRes.settings.defaultGracePeriodDays ?? 7));
        setSupportEmail(settingsRes.settings.supportEmail || '');
        setSupportWhatsApp(settingsRes.settings.supportWhatsApp || '');
      }
    } catch (err) {
      setActionFeedback({
        variant: 'error',
        title: 'Unable to Load Platform Records',
        message: err instanceof Error ? err.message : 'Platform API request failed.',
      });
    } finally {
      setLoadingData(false);
    }
  }, [canQueryPlatform]);

  useEffect(() => {
    void loadPlatformData();
  }, [loadPlatformData]);

  const handleProvisionCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setActionFeedback(null);
    try {
      const res = await apiFetch<{ ok: boolean; tenant: { tenantId: string; name: string } }>(
        '/api/v1/platform/tenants',
        {
          method: 'POST',
          body: JSON.stringify({
            companyName,
            slug,
            ntnNumber,
            planCode,
            durationMonths: Number(durationMonths),
            gracePeriodDays: Number(gracePeriodDays),
            superAdminName,
            superAdminMobile,
            manualPaymentRef,
            amountPaidPkr: Number(amountPaidPkr) || 0,
          }),
        }
      );
      setCreateModalOpen(false);
      setCompanyName('');
      setSlug('');
      setNtnNumber('');
      setSuperAdminName('');
      setSuperAdminMobile('+923');
      setManualPaymentRef('');
      setAmountPaidPkr('0');
      setActionFeedback({
        variant: 'success',
        title: 'Company Workspace Provisioned',
        message: `${res.tenant.name} (${res.tenant.tenantId}) created with Super Admin binding and default policies.`,
      });
      await loadPlatformData();
    } catch (err) {
      setActionFeedback({
        variant: 'error',
        title: 'Provisioning Failed',
        message: err instanceof Error ? err.message : 'Failed to provision tenant.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (tenantId: string, nextStatus: 'active' | 'suspended' | 'inactive') => {
    setActionFeedback(null);
    try {
      await apiFetch(`/api/v1/platform/tenants/${tenantId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setActionFeedback({
        variant: 'success',
        title: 'Tenant Status Updated',
        message: `Workspace ${tenantId} marked as ${nextStatus}.`,
      });
      await loadPlatformData();
    } catch (err) {
      setActionFeedback({
        variant: 'error',
        title: 'Status Update Failed',
        message: err instanceof Error ? err.message : 'Failed to change tenant status.',
      });
    }
  };

  const handleUpdateSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subModalTenant) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/platform/tenants/${subModalTenant.tenantId}/subscription`, {
        method: 'PATCH',
        body: JSON.stringify({
          planCode: editPlanCode,
          durationMonths: Number(editDurationMonths),
          amountPaidPkr: Number(editAmountPkr) || 0,
          manualPaymentRef: editPaymentRef,
        }),
      });
      setSubModalTenant(null);
      setActionFeedback({
        variant: 'success',
        title: 'Subscription Updated',
        message: `Updated subscription plan and manual payment ledger for ${subModalTenant.name}.`,
      });
      await loadPlatformData();
    } catch (err) {
      setActionFeedback({
        variant: 'error',
        title: 'Subscription Update Failed',
        message: err instanceof Error ? err.message : 'Failed to update subscription.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveGlobalSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/v1/platform/settings', {
        method: 'PUT',
        body: JSON.stringify({
          defaultGracePeriodDays: Number(defaultGraceDays) || 7,
          supportEmail,
          supportWhatsApp,
        }),
      });
      setActionFeedback({
        variant: 'success',
        title: 'Platform Settings Saved',
        message: 'Global WorkPulse defaults updated in /platformSettings/global.',
      });
    } catch (err) {
      setActionFeedback({
        variant: 'error',
        title: 'Settings Save Failed',
        message: err instanceof Error ? err.message : 'Unable to save platform settings.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const filteredCollections = useMemo(() => {
    const list = architecture?.collections || [];
    if (scopeFilter === 'all') return list;
    return list.filter((c) => c.scope === scopeFilter);
  }, [architecture, scopeFilter]);

  const collectionColumns: DataTableColumn<BlueprintCollectionInfo>[] = [
    {
      key: 'path',
      header: 'Firestore Path',
      sortValue: (r) => r.path,
      render: (r) => (
        <span className="font-mono text-xs text-slate-900 dark:text-slate-100 whitespace-nowrap">
          {r.path}
        </span>
      ),
    },
    {
      key: 'entity',
      header: 'Entity Model',
      sortValue: (r) => r.entity,
      render: (r) => (
        <span className="font-medium text-blue-600 dark:text-blue-400 whitespace-nowrap">
          {r.entity}
        </span>
      ),
    },
    {
      key: 'scope',
      header: 'Isolation Scope',
      sortValue: (r) => r.scope,
      render: (r) => (
        <span className="text-slate-600 dark:text-slate-300 whitespace-nowrap">
          {r.scope === 'tenant' ? 'Tenant Isolated' : 'Platform Root'}
        </span>
      ),
    },
    {
      key: 'description',
      header: 'Purpose',
      render: (r) => <span className="text-slate-600 dark:text-slate-400">{r.description}</span>,
    },
  ];

  const tenantColumns: DataTableColumn<TenantRecordRow>[] = [
    {
      key: 'name',
      header: 'Company',
      sortValue: (r) => r.name,
      render: (r) => (
        <div>
          <div className="font-medium text-slate-900 dark:text-white">{r.name}</div>
          <div className="text-[11px] font-mono text-slate-500">{r.tenantId}</div>
        </div>
      ),
    },
    {
      key: 'superAdminName',
      header: 'Super Admin',
      render: (r) => (
        <div>
          <div className="text-slate-800 dark:text-slate-200">{r.superAdminName || '—'}</div>
          <div className="text-[11px] font-mono text-slate-500">{r.superAdminPhoneMasked}</div>
        </div>
      ),
    },
    {
      key: 'plan',
      header: 'Plan',
      sortValue: (r) => r.plan,
      render: (r) => <span className="uppercase font-mono text-xs">{r.plan.replace('_', ' ')}</span>,
    },
    {
      key: 'activeMemberCount',
      header: 'Users / Cap',
      align: 'right',
      render: (r) => (
        <span className="font-mono tabular-nums">
          {r.activeMemberCount} / {r.employeeLimit}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <span
          className={`font-medium capitalize ${
            r.status === 'active'
              ? 'text-teal-700 dark:text-teal-400'
              : r.status === 'suspended'
              ? 'text-amber-700 dark:text-amber-400'
              : 'text-rose-700 dark:text-rose-400'
          }`}
        >
          {r.status}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Controls',
      align: 'right',
      render: (r) =>
        canQueryPlatform ? (
          <div className="inline-flex items-center gap-1.5">
            {r.status !== 'active' && (
              <button
                type="button"
                onClick={() => void handleStatusChange(r.tenantId, 'active')}
                className="rounded border border-teal-200 dark:border-teal-800 px-2 py-1 text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40"
              >
                Activate
              </button>
            )}
            {r.status === 'active' && (
              <button
                type="button"
                onClick={() => void handleStatusChange(r.tenantId, 'suspended')}
                className="rounded border border-amber-200 dark:border-amber-800 px-2 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
              >
                Suspend
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSubModalTenant(r);
                setEditPlanCode((r.plan as typeof editPlanCode) || 'professional');
                setEditDurationMonths('12');
                setEditAmountPkr('0');
                setEditPaymentRef('');
              }}
              className="rounded border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Plan
            </button>
          </div>
        ) : (
          '—'
        ),
    },
  ];

  const subscriptionColumns: DataTableColumn<SubscriptionRecordRow>[] = [
    { key: 'companyName', header: 'Company', render: (r) => r.companyName },
    { key: 'planCode', header: 'Plan', render: (r) => r.planCode.toUpperCase() },
    {
      key: 'amountPaidPkr',
      header: 'Verified PKR',
      align: 'right',
      render: (r) => <span className="font-mono tabular-nums">{formatPkr(r.amountPaidPkr)}</span>,
    },
    { key: 'paymentReference', header: 'Bank / Transfer Ref', render: (r) => r.paymentReference || '—' },
    { key: 'paymentStatus', header: 'Payment Status', render: (r) => r.paymentStatus },
    {
      key: 'expiresAt',
      header: 'Expires',
      render: (r) => (r.expiresAt ? r.expiresAt.slice(0, 10) : '—'),
    },
  ];

  const auditColumns: DataTableColumn<AuditLogRow>[] = [
    { key: 'action', header: 'Action', render: (r) => <span className="font-mono text-xs">{r.action}</span> },
    { key: 'targetType', header: 'Resource', render: (r) => r.targetType },
    { key: 'targetId', header: 'Target ID', render: (r) => <span className="font-mono text-xs">{r.targetId}</span> },
    { key: 'actorUid', header: 'Actor UID', render: (r) => <span className="font-mono text-xs">{r.actorUid}</span> },
    { key: 'createdAt', header: 'Timestamp', render: (r) => (r.createdAt ? r.createdAt.slice(0, 19).replace('T', ' ') : '—') },
  ];

  if (section === 'architecture') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
              Firestore & Backend Architecture Inspector
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Canonical 32-collection schema from <code className="text-xs">firebase-blueprint.json</code> and server RBAC enforcement.
            </p>
          </div>
          <div className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {architecture?.totalCollections ?? 32} Collections · {architecture?.platformCollectionsCount ?? 6} Root ·{' '}
            {architecture?.tenantCollectionsCount ?? 26} Tenant
          </div>
        </div>

        <DataTable
          title="Firestore Collection Registry"
          subtitle="All tenant collections reside strictly beneath /tenants/{tenantId}/..."
          columns={collectionColumns}
          rows={filteredCollections}
          rowKey={(r) => r.path}
          loading={!architecture}
          searchPlaceholder="Filter path or entity..."
          searchFilter={(r, q) =>
            r.path.toLowerCase().includes(q) ||
            r.entity.toLowerCase().includes(q) ||
            r.description.toLowerCase().includes(q)
          }
          toolbarRight={
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
              {(['all', 'platform', 'tenant'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setScopeFilter(tab)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    scopeFilter === tab
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab === 'all' ? 'All' : tab === 'platform' ? 'Platform' : 'Tenant'}
                </button>
              ))}
            </div>
          }
        />

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Server & Firestore RBAC Matrix
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Permissions enforced server-side and in Firestore security rules.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">Capability</th>
                  <th className="py-3 px-3 text-center font-medium">Platform</th>
                  <th className="py-3 px-3 text-center font-medium">Super Admin</th>
                  <th className="py-3 px-3 text-center font-medium">HR Admin</th>
                  <th className="py-3 px-3 text-center font-medium">Finance</th>
                  <th className="py-3 px-3 text-center font-medium">Manager</th>
                  <th className="py-3 px-3 text-center font-medium">Employee</th>
                  <th className="py-3 px-4 font-medium">Enforcement Layer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(architecture?.rbacMatrix || []).map((row) => {
                  const flag = (v: boolean) =>
                    v ? (
                      <Check className="mx-auto h-4 w-4 text-teal-600 dark:text-teal-400" />
                    ) : (
                      <span className="text-slate-300 dark:text-slate-700">—</span>
                    );
                  return (
                    <tr key={row.capability} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 font-medium text-slate-800 dark:text-slate-200">
                        {row.capability}
                      </td>
                      <td className="py-2.5 px-3 text-center">{flag(row.platform_owner)}</td>
                      <td className="py-2.5 px-3 text-center">{flag(row.super_admin)}</td>
                      <td className="py-2.5 px-3 text-center">{flag(row.hr_admin)}</td>
                      <td className="py-2.5 px-3 text-center">{flag(row.finance_approver)}</td>
                      <td className="py-2.5 px-3 text-center">{flag(row.department_manager)}</td>
                      <td className="py-2.5 px-3 text-center">{flag(row.employee)}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {row.enforcementLayer}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (section === 'subscriptions') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
              SaaS Subscription Plans & PKR Ledger
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Configurable plan limits, grace periods, and verified manual payment recording (no simulated payment processing).
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPlanModalOpen(true)}
            className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            Payment Architecture Note
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {(architecture?.subscriptionTiers || []).map((tier) => (
            <div
              key={tier.code}
              className="flex flex-col justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5"
            >
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">{tier.name}</h2>
                  <span className="text-xs font-mono text-teal-600 dark:text-teal-400 tabular-nums">
                    {tier.trialDays}d trial
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{tier.audience}</p>
                <div className="mt-4 border-t border-slate-100 dark:border-slate-800 pt-4">
                  <div className="text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
                    {formatPkr(tier.monthlyPricePkr)}
                    <span className="text-xs font-normal text-slate-500 dark:text-slate-400"> / mo</span>
                  </div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Annual: {formatPkr(tier.annualPricePkr)} / yr
                  </div>
                </div>
                <div className="mt-4 space-y-1.5 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                  <div className="flex justify-between">
                    <span>Employee cap</span>
                    <span className="font-mono font-medium">{tier.employeeLimit}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Storage cap</span>
                    <span className="font-mono font-medium">{tier.storageLimitMb} MB</span>
                  </div>
                </div>
                <ul className="mt-4 space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-3 text-xs text-slate-600 dark:text-slate-300">
                  {tier.modules.map((mod) => (
                    <li key={mod} className="flex items-start gap-2">
                      <Check className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                      <span>{mod}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>

        <DataTable
          title="Subscription & Verified Manual PKR Payments"
          subtitle="Firestore path: /platformSubscriptions"
          columns={subscriptionColumns}
          rows={subscriptions}
          rowKey={(r) => r.subscriptionId}
          loading={loadingData}
          emptyTitle={canQueryPlatform ? 'No Subscription Records Yet' : 'Sign In as Platform Owner'}
          emptyDescription={
            canQueryPlatform
              ? 'Provision a company workspace to create its subscription contract.'
              : 'Authenticate as Platform Owner via WhatsApp OTP to inspect live subscription ledgers.'
          }
        />

        <ModalDialog
          open={planModalOpen}
          onClose={() => setPlanModalOpen(false)}
          title="Subscription & Payment Architecture"
          subtitle="Verified manual payment ledger & future gateway contract"
          footer={
            <button
              type="button"
              onClick={() => setPlanModalOpen(false)}
              className="rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2 text-xs font-medium text-white dark:text-slate-900"
            >
              Close
            </button>
          }
        >
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            WorkPulse stores subscription contracts in <code className="font-mono">/platformSubscriptions</code> with explicit PKR pricing, employee/storage limits, expiry timestamps, and grace windows. No fake card checkout is implemented; only verified bank/manual transfers with reference numbers are recorded.
          </p>
        </ModalDialog>
      </div>
    );
  }

  if (section === 'companies') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
              Registered Tenant Companies
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Platform Owner company provisioning, subscription status controls, and Super Admin onboarding.
            </p>
          </div>
          {canQueryPlatform && (
            <button
              type="button"
              onClick={() => setCreateModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Provision New Company
            </button>
          )}
        </div>

        {actionFeedback && (
          <StatusBanner
            variant={actionFeedback.variant}
            title={actionFeedback.title}
            message={actionFeedback.message}
          />
        )}

        <DataTable
          title="Tenant Companies Directory"
          subtitle="Firestore path: /tenants/{tenantId}"
          columns={tenantColumns}
          rows={tenants}
          rowKey={(r) => r.tenantId}
          loading={loadingData}
          searchPlaceholder="Search company name or slug..."
          searchFilter={(r, q) =>
            r.name.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q)
          }
          emptyTitle={canQueryPlatform ? 'No Companies Provisioned Yet' : 'Platform Owner Authentication Required'}
          emptyDescription={
            canQueryPlatform
              ? 'Click "Provision New Company" to create an isolated tenant workspace and Super Admin account.'
              : 'Sign in as Platform Owner via WhatsApp OTP to manage registered companies.'
          }
          emptyActionLabel={canQueryPlatform ? 'Provision First Company' : undefined}
          onEmptyAction={canQueryPlatform ? () => setCreateModalOpen(true) : undefined}
        />

        {renderProvisionModal()}
        {renderSubscriptionModal()}
      </div>
    );
  }

  if (section === 'settings') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
            Platform Global Settings
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Asia/Karachi defaults, PKR formatting, grace window defaults, and support contacts.
          </p>
        </div>

        {actionFeedback && (
          <StatusBanner
            variant={actionFeedback.variant}
            title={actionFeedback.title}
            message={actionFeedback.message}
          />
        )}

        <form
          onSubmit={handleSaveGlobalSettings}
          className="max-w-xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
        >
          <FormField id="grace-days" label="Default Subscription Grace Period (Days)">
            <input
              id="grace-days"
              type="number"
              min={0}
              max={60}
              value={defaultGraceDays}
              onChange={(e) => setDefaultGraceDays(e.target.value)}
              disabled={!canQueryPlatform}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            />
          </FormField>

          <FormField id="support-email" label="Platform Support Email">
            <input
              id="support-email"
              type="email"
              value={supportEmail}
              onChange={(e) => setSupportEmail(e.target.value)}
              placeholder="support@workpulse.pk"
              disabled={!canQueryPlatform}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            />
          </FormField>

          <FormField id="support-wa" label="Platform Support WhatsApp">
            <input
              id="support-wa"
              type="tel"
              value={supportWhatsApp}
              onChange={(e) => setSupportWhatsApp(e.target.value)}
              placeholder="+923001234567"
              disabled={!canQueryPlatform}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
            />
          </FormField>

          <button
            type="submit"
            disabled={!canQueryPlatform || submitting}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting ? 'Saving...' : 'Save Global Settings'}
          </button>
        </form>
      </div>
    );
  }

  if (section === 'audit' || section === 'support') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
            {section === 'audit' ? 'Platform Audit Log' : 'Tenant Support & Escalations'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Immutable audit trail of company provisioning, plan changes, and suspensions.
          </p>
        </div>

        <DataTable
          title={section === 'audit' ? 'Immutable Platform Audit Trail' : 'Platform Support Queue'}
          subtitle="Firestore path: /platformAuditLogs/{logId}"
          columns={auditColumns}
          rows={auditLogs}
          rowKey={(r) => r.logId}
          loading={loadingData}
          emptyTitle={canQueryPlatform ? 'No Audit Events Recorded Yet' : 'Authentication Required'}
          emptyDescription="Provisioning or modifying tenant workspaces records immutable entries here."
        />
      </div>
    );
  }

  function renderProvisionModal() {
    return (
      <ModalDialog
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title="Provision New Company Tenant"
        subtitle="Creates /tenants/{tenantId}, Super Admin member, default shifts & policies"
      >
        <form onSubmit={handleProvisionCompany} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField id="prov-name" label="Company Name">
              <input
                id="prov-name"
                required
                value={companyName}
                onChange={(e) => {
                  setCompanyName(e.target.value);
                  if (!slug) {
                    setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
                  }
                }}
                placeholder="Karachi Precision Pvt Ltd"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </FormField>
            <FormField id="prov-slug" label="Workspace Slug">
              <input
                id="prov-slug"
                required
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="karachi-precision"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField id="prov-plan" label="Subscription Plan">
              <select
                id="prov-plan"
                value={planCode}
                onChange={(e) => setPlanCode(e.target.value as typeof planCode)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              >
                <option value="free_trial">Free Trial</option>
                <option value="starter">Starter</option>
                <option value="professional">Professional</option>
                <option value="enterprise">Enterprise</option>
              </select>
            </FormField>
            <FormField id="prov-dur" label="Duration (Months)">
              <input
                id="prov-dur"
                type="number"
                min={1}
                max={36}
                value={durationMonths}
                onChange={(e) => setDurationMonths(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </FormField>
            <FormField id="prov-grace" label="Grace (Days)">
              <input
                id="prov-grace"
                type="number"
                min={0}
                max={60}
                value={gracePeriodDays}
                onChange={(e) => setGracePeriodDays(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField id="prov-admin" label="Company Super Admin Name">
              <input
                id="prov-admin"
                required
                value={superAdminName}
                onChange={(e) => setSuperAdminName(e.target.value)}
                placeholder="Tariq Mahmood"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </FormField>
            <FormField id="prov-phone" label="Super Admin WhatsApp (+92...)">
              <input
                id="prov-phone"
                required
                value={superAdminMobile}
                onChange={(e) => setSuperAdminMobile(e.target.value)}
                placeholder="+923001234567"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <FormField id="prov-ntn" label="NTN / Registration (Optional)">
              <input
                id="prov-ntn"
                value={ntnNumber}
                onChange={(e) => setNtnNumber(e.target.value)}
                placeholder="1234567-8"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </FormField>
            <FormField id="prov-ref" label="Manual Bank Ref (Optional)">
              <input
                id="prov-ref"
                value={manualPaymentRef}
                onChange={(e) => setManualPaymentRef(e.target.value)}
                placeholder="IBFT-90411"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </FormField>
            <FormField id="prov-amt" label="Amount Paid (PKR)">
              <input
                id="prov-amt"
                type="number"
                min={0}
                value={amountPaidPkr}
                onChange={(e) => setAmountPaidPkr(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </FormField>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setCreateModalOpen(false)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? 'Provisioning...' : 'Provision Company'}
            </button>
          </div>
        </form>
      </ModalDialog>
    );
  }

  function renderSubscriptionModal() {
    return (
      <ModalDialog
        open={Boolean(subModalTenant)}
        onClose={() => setSubModalTenant(null)}
        title={`Update Plan · ${subModalTenant?.name || ''}`}
        subtitle="Record verified manual payment or extend workspace duration"
      >
        <form onSubmit={handleUpdateSubscription} className="space-y-3">
          <FormField id="sub-plan" label="Subscription Tier">
            <select
              id="sub-plan"
              value={editPlanCode}
              onChange={(e) => setEditPlanCode(e.target.value as typeof editPlanCode)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
            >
              <option value="free_trial">Free Trial</option>
              <option value="starter">Starter</option>
              <option value="professional">Professional</option>
              <option value="enterprise">Enterprise</option>
            </select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="sub-dur" label="Duration (Months)">
              <input
                id="sub-dur"
                type="number"
                min={1}
                max={36}
                value={editDurationMonths}
                onChange={(e) => setEditDurationMonths(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
              />
            </FormField>
            <FormField id="sub-amt" label="Amount Paid (PKR)">
              <input
                id="sub-amt"
                type="number"
                min={0}
                value={editAmountPkr}
                onChange={(e) => setEditAmountPkr(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </FormField>
          </div>
          <FormField id="sub-ref" label="Bank Transfer / IBFT Reference">
            <input
              id="sub-ref"
              value={editPaymentRef}
              onChange={(e) => setEditPaymentRef(e.target.value)}
              placeholder="IBFT-REF-001"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setSubModalTenant(null)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? 'Saving...' : 'Save Subscription'}
            </button>
          </div>
        </form>
      </ModalDialog>
    );
  }

  const activePct = overview && overview.totalCompanies > 0
    ? Math.round((overview.activeCompanies / overview.totalCompanies) * 100)
    : 0;
  const subscriptionPct = overview && overview.totalCompanies > 0
    ? Math.round((overview.activeSubscriptions / overview.totalCompanies) * 100)
    : 0;
  const topCompanies = [...tenants]
    .sort((a, b) => b.activeMemberCount - a.activeMemberCount)
    .slice(0, 3);

  return (
    <div className="space-y-6">
      <ExecutiveHeroBanner
        title="Platform Owner Control Center"
        subtitle="WorkPulse SaaS master control plane · Zero-trust tenant provisioning & PKR subscription ledger"
        dateLabel={health?.serverTimeKarachi || 'Asia/Karachi (PKT)'}
        actions={
          <>
            {canQueryPlatform && (
              <button
                type="button"
                onClick={() => setCreateModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white text-[#0B2E63] px-3.5 py-2 text-xs font-semibold hover:bg-blue-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Provision Company
              </button>
            )}
            <button
              type="button"
              onClick={onRefreshDiagnostics}
              disabled={probing}
              className="inline-flex items-center gap-2 rounded-lg border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/20 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${probing ? 'animate-spin' : ''}`} />
              <span>{probing ? 'Checking...' : 'Verify Firebase & API'}</span>
            </button>
          </>
        }
        tiles={[
          {
            label: 'Registered Companies',
            value: overview?.totalCompanies ?? 0,
            subtext: overview ? `${overview.activeCompanies} active workspaces` : 'Platform Owner login required',
            icon: Building2,
          },
          {
            label: 'Active Subscriptions',
            value: overview?.activeSubscriptions ?? 0,
            subtext: '4 PKR tiers · manual bank verification',
            icon: CreditCard,
          },
          {
            label: 'Verified SaaS Revenue',
            value: formatPkr(overview?.verifiedRevenuePkr ?? 0),
            subtext: 'PKR contract total',
            icon: Shield,
          },
          {
            label: 'Total Platform Users',
            value: overview?.totalPlatformUsers ?? 0,
            subtext: 'Strict invite-only onboarding',
            icon: Users,
          },
        ]}
      />

      {probeError && (
        <StatusBanner variant="error" title="Diagnostics Warning" message={probeError} />
      )}
      {actionFeedback && (
        <StatusBanner variant={actionFeedback.variant} title={actionFeedback.title} message={actionFeedback.message} />
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Active Companies"
          value={overview?.activeCompanies ?? 0}
          subtext={overview ? `${overview.suspendedCompanies} suspended · ${overview.inactiveCompanies} inactive` : 'Tenant workspaces'}
          icon={Building2}
          accent="blue"
          progressPct={activePct}
        />
        <StatCard
          label="Paid Subscriptions"
          value={overview?.activeSubscriptions ?? 0}
          subtext={overview ? `Verified: ${formatPkr(overview.verifiedRevenuePkr)}` : 'PKR ledger tracked'}
          icon={CreditCard}
          accent="teal"
          progressPct={subscriptionPct}
        />
        <StatCard
          label="Total Platform Users"
          value={overview?.totalPlatformUsers ?? 0}
          subtext="WhatsApp OTP custom auth"
          icon={Users}
          accent="violet"
          progressPct={overview && overview.totalPlatformUsers > 0 ? 100 : 0}
        />
        <StatCard
          label="Firestore Collections"
          value={architecture?.totalCollections ?? 32}
          subtext={`${architecture?.platformCollectionsCount ?? 6} root · ${architecture?.tenantCollectionsCount ?? 26} tenant`}
          icon={Database}
          accent="amber"
          progressPct={100}
        />
      </div>

      {/* 2-Column Analytics + Live Platform Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <ChartCard
            variant="horizontal"
            title="Tenant Lifecycle & Subscription Analytics"
            subtitle="Live breakdown across active, suspended, and inactive company workspaces"
            data={[
              {
                label: 'Active Workspaces',
                detail: 'Operational tenants',
                value: overview?.activeCompanies ?? 0,
                valueFormatted: `${overview?.activeCompanies ?? 0} companies`,
              },
              {
                label: 'Active Contracts',
                detail: 'Verified subscriptions',
                value: overview?.activeSubscriptions ?? 0,
                valueFormatted: `${overview?.activeSubscriptions ?? 0} contracts`,
              },
              {
                label: 'Suspended / Expired',
                detail: 'Access gated',
                value: (overview?.suspendedCompanies ?? 0) + (overview?.inactiveCompanies ?? 0),
                valueFormatted: `${(overview?.suspendedCompanies ?? 0) + (overview?.inactiveCompanies ?? 0)} companies`,
              },
            ]}
            primaryLabel="Companies"
            emptyMessage="Provision tenant companies as Platform Owner to populate live tenant analytics."
            metricsStrip={[
              { label: 'Verified PKR', value: formatPkr(overview?.verifiedRevenuePkr ?? 0), tone: 'blue' },
              { label: 'Active Users', value: String(overview?.totalPlatformUsers ?? 0), tone: 'teal' },
              { label: 'API Runtime', value: health ? `Phase ${health.phase}` : 'Checking', tone: 'violet' },
              { label: 'WhatsApp API', value: health?.integrations.whatsappCloudApiConfigured ? 'Ready' : 'Pending', tone: 'amber' },
            ]}
          />
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Live Platform Activity
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Recent entries from /platformAuditLogs
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('audit')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                View All
              </button>
            </div>

            {auditLogs.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                {canQueryPlatform
                  ? 'No platform audit events recorded yet.'
                  : 'Sign in as Platform Owner to inspect live platform audit activity.'}
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                {auditLogs.slice(0, 4).map((log) => (
                  <li key={log.logId} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-mono font-medium text-slate-900 dark:text-white truncate">
                        {log.action}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {log.targetType} · {log.targetId}
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                      {log.createdAt ? log.createdAt.slice(0, 10) : '—'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Cloud Firestore</span>
              <span className={`inline-flex items-center gap-1 font-medium ${probe?.reachable ? 'text-teal-600 dark:text-teal-400' : 'text-amber-600 dark:text-amber-400'}`}>
                {probe?.reachable ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                {probe?.reachable ? 'Connected' : probing ? 'Probing...' : 'Offline'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Meta WhatsApp Cloud API</span>
              <span className={`inline-flex items-center gap-1 font-medium ${health?.integrations.whatsappCloudApiConfigured ? 'text-teal-600 dark:text-teal-400' : 'text-amber-600 dark:text-amber-400'}`}>
                <Lock className="h-3.5 w-3.5" />
                {health?.integrations.whatsappCloudApiConfigured ? 'Configured' : 'Pending Credentials'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Quick Actions (2x2 Vibrant Tiles) + Top Tenants Card */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Quick Actions</h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Frequently used platform controls</p>
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => (canQueryPlatform ? setCreateModalOpen(true) : onNavigate('companies'))}
              className="rounded-xl bg-gradient-to-br from-blue-600 to-blue-700 p-4 text-left text-white hover:from-blue-700 hover:to-blue-800 transition-colors"
            >
              <Building2 className="h-5 w-5 text-blue-100" />
              <div className="mt-3 text-sm font-semibold">Provision Company</div>
              <div className="mt-0.5 text-[11px] text-blue-100/85">Onboard isolated tenant workspace</div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('subscriptions')}
              className="rounded-xl bg-gradient-to-br from-teal-600 to-emerald-700 p-4 text-left text-white hover:from-teal-700 hover:to-emerald-800 transition-colors"
            >
              <CreditCard className="h-5 w-5 text-teal-100" />
              <div className="mt-3 text-sm font-semibold">PKR Subscriptions</div>
              <div className="mt-0.5 text-[11px] text-teal-100/85">Tiers, grace windows &amp; bank refs</div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('architecture')}
              className="rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 p-4 text-left text-white hover:from-amber-600 hover:to-orange-700 transition-colors"
            >
              <FileSearch className="h-5 w-5 text-amber-100" />
              <div className="mt-3 text-sm font-semibold">Inspect 32 Collections</div>
              <div className="mt-0.5 text-[11px] text-amber-100/90">Firestore schema &amp; RBAC matrix</div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="rounded-xl bg-gradient-to-br from-violet-600 to-purple-700 p-4 text-left text-white hover:from-violet-700 hover:to-purple-800 transition-colors"
            >
              <Sliders className="h-5 w-5 text-violet-100" />
              <div className="mt-3 text-sm font-semibold">Global Settings</div>
              <div className="mt-0.5 text-[11px] text-violet-100/85">Default grace days &amp; support</div>
            </button>
          </div>
        </div>

        <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Top Tenant Workspaces
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Ranked by active seats</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('companies')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              View All
            </button>
          </div>
          {topCompanies.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No companies provisioned yet. Provisioned tenants rank here by active seats.
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              {topCompanies.map((c, idx) => (
                <div
                  key={c.tenantId}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-100 dark:bg-blue-950 text-xs font-mono font-semibold text-blue-700 dark:text-blue-300 shrink-0">
                      #{idx + 1}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{c.name}</div>
                      <div className="text-[11px] font-mono text-slate-500 truncate">
                        {c.plan.replace('_', ' ')} · {c.status}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                      {c.activeMemberCount} / {c.employeeLimit}
                    </div>
                    <div className="text-[10px] text-slate-500">seats</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <DataTable
        title="Tenant Companies Directory"
        subtitle="Strict tenant isolation at /tenants/{tenantId}"
        columns={tenantColumns}
        rows={tenants}
        rowKey={(r) => r.tenantId}
        loading={loadingData}
        emptyTitle={canQueryPlatform ? 'No Companies Provisioned Yet' : 'Sign In as Platform Owner'}
        emptyDescription={
          canQueryPlatform
            ? 'Use "Provision Company" to onboard a new company workspace and invite its Super Admin.'
            : 'Only the authenticated Platform Owner can list or provision tenant workspaces.'
        }
        emptyActionLabel={canQueryPlatform ? 'Provision Company' : 'Review Subscription Blueprints'}
        onEmptyAction={() => (canQueryPlatform ? setCreateModalOpen(true) : onNavigate('subscriptions'))}
      />

      {renderProvisionModal()}
      {renderSubscriptionModal()}
    </div>
  );
};
