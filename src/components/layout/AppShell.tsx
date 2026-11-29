import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  Bell,
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Database,
  FileSpreadsheet,
  FileText,
  GitBranch,
  GraduationCap,
  HelpCircle,
  Home,
  Landmark,
  Languages,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Plane,
  Receipt,
  ScrollText,
  Search,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useTenantContext } from '../../context/TenantContext';
import { apiFetch } from '../../lib/firebase';
import { getStrings } from '../../lib/i18n';
import type { LanguageCode, ThemeMode, UserRole } from '../../types/workpulse';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { WorkPulseLogo } from '../common/WorkPulseLogo';
import type { CompanySection } from '../dashboards/CompanySuperAdminDashboard';
import type { EmployeeSection } from '../dashboards/EmployeeDashboard';
import type { PlatformSection } from '../dashboards/PlatformOwnerDashboard';

interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface AppShellProps {
  activeRole: UserRole;
  onRoleChange: (role: UserRole) => void;
  platformSection: PlatformSection;
  onPlatformNavigate: (sec: PlatformSection) => void;
  companySection: CompanySection;
  onCompanyNavigate: (sec: CompanySection) => void;
  employeeSection: EmployeeSection;
  onEmployeeNavigate: (sec: EmployeeSection) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  language: LanguageCode;
  onToggleLanguage: () => void;
  onOpenLoginScreen: () => void;
  children: React.ReactNode;
}

const ROLE_SWITCH_OPTIONS: Array<{ id: UserRole; label: string }> = [
  { id: 'platform_owner', label: 'Platform Owner' },
  { id: 'super_admin', label: 'Super Admin' },
  { id: 'hr_admin', label: 'HR Admin' },
  { id: 'finance_approver', label: 'Finance Approver' },
  { id: 'department_manager', label: 'Dept Manager' },
  { id: 'employee', label: 'Employee' },
];

const PLATFORM_NAV: NavItem[] = [
  { id: 'overview', label: 'Platform Overview', icon: LayoutDashboard },
  { id: 'companies', label: 'Tenant Companies', icon: Building2 },
  { id: 'subscriptions', label: 'Subscriptions & PKR', icon: CreditCard },
  { id: 'architecture', label: 'Firestore & RBAC', icon: Database },
  { id: 'settings', label: 'Global Settings', icon: Settings },
  { id: 'support', label: 'Support Requests', icon: HelpCircle },
  { id: 'audit', label: 'Platform Audit Log', icon: ScrollText },
];

const COMPANY_NAV_ALL: Array<NavItem & { roles: UserRole[] }> = [
  {
    id: 'overview',
    label: 'Role Dashboard',
    icon: LayoutDashboard,
    roles: ['super_admin', 'hr_admin', 'finance_approver', 'department_manager'],
  },
  {
    id: 'employees',
    label: 'Employees',
    icon: Users,
    roles: ['super_admin', 'hr_admin', 'department_manager'],
  },
  {
    id: 'attendance',
    label: 'Attendance & Shifts',
    icon: Clock,
    roles: ['super_admin', 'hr_admin', 'department_manager'],
  },
  {
    id: 'leave',
    label: 'Leave Management',
    icon: CalendarDays,
    roles: ['super_admin', 'hr_admin', 'department_manager'],
  },
  {
    id: 'pf',
    label: 'Provident Fund',
    icon: Landmark,
    roles: ['super_admin', 'finance_approver'],
  },
  {
    id: 'payroll',
    label: 'Monthly Payroll',
    icon: Banknote,
    roles: ['super_admin', 'finance_approver'],
  },
  {
    id: 'travel',
    label: 'Travel & Duty',
    icon: Plane,
    roles: ['super_admin', 'hr_admin', 'finance_approver', 'department_manager'],
  },
  {
    id: 'training',
    label: 'Training & Seminars',
    icon: GraduationCap,
    roles: ['super_admin', 'hr_admin', 'department_manager'],
  },
  {
    id: 'expenses',
    label: 'Expenses & Assets',
    icon: Receipt,
    roles: ['super_admin', 'finance_approver', 'hr_admin'],
  },
  {
    id: 'approvals',
    label: 'Approval Engine',
    icon: GitBranch,
    roles: ['super_admin', 'finance_approver', 'department_manager'],
  },
  {
    id: 'reports',
    label: 'Reports & Exports',
    icon: FileSpreadsheet,
    roles: ['super_admin', 'hr_admin', 'finance_approver'],
  },
  {
    id: 'notifications',
    label: 'Notifications',
    icon: Bell,
    roles: ['super_admin', 'hr_admin', 'finance_approver', 'department_manager'],
  },
  {
    id: 'settings',
    label: 'Company Policies',
    icon: Settings,
    roles: ['super_admin'],
  },
];

const EMPLOYEE_NAV: NavItem[] = [
  { id: 'home', label: 'My Home', icon: Home },
  { id: 'attendance', label: 'My Attendance', icon: Clock },
  { id: 'leaves', label: 'My Leaves', icon: CalendarDays },
  { id: 'pf', label: 'My Provident Fund', icon: Landmark },
  { id: 'payslips', label: 'My Payslips', icon: FileText },
  { id: 'travel', label: 'Travel & Expenses', icon: Plane },
  { id: 'training', label: 'Training & Seminars', icon: GraduationCap },
  { id: 'notifications', label: 'Notifications', icon: Bell },
];

export const AppShell: React.FC<AppShellProps> = ({
  activeRole,
  onRoleChange,
  platformSection,
  onPlatformNavigate,
  companySection,
  onCompanyNavigate,
  employeeSection,
  onEmployeeNavigate,
  theme,
  onToggleTheme,
  language,
  onToggleLanguage,
  onOpenLoginScreen,
  children,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [jumpQuery, setJumpQuery] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const { activeTenantLabel, isAuthenticated, session, signOutSession } = useTenantContext();
  const strings = getStrings(language);

  const navItems: NavItem[] = useMemo(
    () =>
      activeRole === 'platform_owner'
        ? PLATFORM_NAV
        : activeRole === 'employee'
        ? EMPLOYEE_NAV
        : COMPANY_NAV_ALL.filter((item) => item.roles.includes(activeRole)),
    [activeRole]
  );

  useEffect(() => {
    if (!isAuthenticated || !session || session.isPlatformOwner) {
      setUnreadCount(0);
      return;
    }
    void apiFetch<{ notifications: Array<{ read: boolean }> }>('/api/v1/ops/notifications')
      .then((res) => setUnreadCount(res.notifications.filter((n) => !n.read).length))
      .catch(() => {});
  }, [isAuthenticated, session, companySection, employeeSection]);

  const activeSectionId =
    activeRole === 'platform_owner'
      ? platformSection
      : activeRole === 'employee'
      ? employeeSection
      : companySection;

  const activeNavLabel = navItems.find((item) => item.id === activeSectionId)?.label || 'Overview';
  const activeRoleLabel = ROLE_SWITCH_OPTIONS.find((r) => r.id === activeRole)?.label || activeRole;

  const matchingNavItems = useMemo(() => {
    const q = jumpQuery.trim().toLowerCase();
    if (!q) return [];
    return navItems.filter((item) => item.label.toLowerCase().includes(q) || item.id.toLowerCase().includes(q));
  }, [jumpQuery, navItems]);

  const handleSelectNav = (id: string) => {
    if (activeRole === 'platform_owner') onPlatformNavigate(id as PlatformSection);
    else if (activeRole === 'employee') onEmployeeNavigate(id as EmployeeSection);
    else onCompanyNavigate(id as CompanySection);
    setMobileOpen(false);
    setJumpQuery('');
  };

  const handleBellClick = () => {
    if (activeRole === 'employee') {
      onEmployeeNavigate('notifications');
    } else if (activeRole !== 'platform_owner') {
      onCompanyNavigate('notifications');
    } else {
      onPlatformNavigate('audit');
    }
  };

  return (
    <div
      dir={language === 'ur' ? 'rtl' : 'ltr'}
      className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
    >
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Royal Navy Gradient Sidebar */}
      <aside
        className={`fixed inset-y-0 z-50 flex flex-col bg-gradient-to-b from-[#0B192C] via-[#0E2442] to-[#123159] text-slate-200 border-slate-800 transition-transform duration-200 lg:static lg:translate-x-0 ${
          language === 'ur' ? 'right-0 border-l' : 'left-0 border-r'
        } ${collapsed ? 'w-[72px]' : 'w-[256px]'} ${
          mobileOpen
            ? 'translate-x-0'
            : language === 'ur'
            ? 'translate-x-full lg:translate-x-0'
            : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
          <WorkPulseLogo compact={collapsed} tone="light" />

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="hidden lg:inline-flex rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white transition-colors"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Primary Navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = item.id === activeSectionId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectNav(item.id)}
                title={collapsed ? item.label : undefined}
                className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-400'}`} />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {!collapsed && (
          <div className="border-t border-white/10 p-4 text-[11px] text-slate-300 space-y-1">
            <div className="font-medium text-white truncate">{activeTenantLabel}</div>
            <div className="text-slate-400">{strings.karachiTimezoneLabel} · PKR</div>
          </div>
        )}
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean 3-Zone Top Header */}
        <header className="h-16 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 truncate">
              <span className="font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                {strings.brandName}
              </span>
              <span aria-hidden="true">/</span>
              <span className="whitespace-nowrap">{activeRoleLabel}</span>
              <span aria-hidden="true">/</span>
              <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                {activeNavLabel}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Wired Quick-Jump Module Search */}
            <div className="relative hidden md:block">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="search"
                value={jumpQuery}
                onChange={(e) => setJumpQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && matchingNavItems.length > 0) {
                    handleSelectNav(matchingNavItems[0].id);
                  } else if (e.key === 'Escape') {
                    setJumpQuery('');
                  }
                }}
                placeholder="Jump to module..."
                aria-label="Jump to module"
                className="w-48 lg:w-56 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {matchingNavItems.length > 0 && (
                <div className="absolute right-0 mt-1.5 w-60 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1 z-40">
                  {matchingNavItems.slice(0, 6).map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectNav(item.id)}
                        className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Icon className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Wired Notification Center Bell */}
            <button
              type="button"
              onClick={handleBellClick}
              aria-label="Open notifications"
              title={activeRole === 'platform_owner' ? 'Platform Audit Log' : 'Notification Center'}
              className="relative inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 rounded-md bg-rose-600 px-1 text-[10px] font-mono font-semibold text-white flex items-center justify-center tabular-nums">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {isAuthenticated && session ? (
              <div className="flex items-center gap-2">
                <span className="hidden sm:inline text-xs text-slate-600 dark:text-slate-300 font-medium">
                  {session.displayName || session.uid}
                </span>
                <button
                  type="button"
                  onClick={() => void signOutSession()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenLoginScreen}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>WhatsApp Login</span>
              </button>
            )}
          </div>
        </header>

        {/* Role-Aware Toolbar (Preview switcher shown ONLY when unauthenticated) */}
        <div className="border-b border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          {!isAuthenticated ? (
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 overflow-x-auto max-w-full">
              {ROLE_SWITCH_OPTIONS.map((roleOpt) => (
                <button
                  key={roleOpt.id}
                  type="button"
                  onClick={() => onRoleChange(roleOpt.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeRole === roleOpt.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {roleOpt.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Verified Session · <span className="font-semibold text-slate-900 dark:text-white">{activeRoleLabel}</span>
              {session?.tenantName ? ` · ${session.tenantName}` : ''}
            </div>
          )}

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton label={strings.installApp} />

            <button
              type="button"
              onClick={onToggleLanguage}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              title="Toggle EN / UR localization preview"
            >
              <Languages className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              <span>{language === 'en' ? 'EN' : 'UR'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              aria-label="Toggle dark or light theme"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span>Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-slate-600" />
                  <span>Dark</span>
                </>
              )}
            </button>
          </div>
        </div>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">{children}</main>

        {/* Mobile Bottom Navigation for Employee Role */}
        {activeRole === 'employee' && (
          <nav
            aria-label="Mobile Employee Navigation"
            className="fixed bottom-0 inset-x-0 z-30 h-14 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-around px-2 md:hidden"
          >
            {(
              [
                { id: 'home', label: 'Home', icon: Home },
                { id: 'attendance', label: 'Clock', icon: Clock },
                { id: 'leaves', label: 'Leaves', icon: CalendarDays },
                { id: 'pf', label: 'PF', icon: Landmark },
                { id: 'notifications', label: 'Alerts', icon: Bell },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = employeeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onEmployeeNavigate(item.id)}
                  className={`flex flex-col items-center justify-center gap-0.5 px-2 py-1 text-[11px] font-medium ${
                    active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
};
