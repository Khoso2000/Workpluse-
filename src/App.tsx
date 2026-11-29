import { useCallback, useEffect, useState } from 'react';
import { WhatsAppLoginScreen } from './components/auth/WhatsAppLoginScreen';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { OfflineIndicator } from './components/common/OfflineIndicator';
import {
  CompanySuperAdminDashboard,
  type CompanySection,
} from './components/dashboards/CompanySuperAdminDashboard';
import { DepartmentManagerDashboard } from './components/dashboards/DepartmentManagerDashboard';
import {
  EmployeeDashboard,
  type EmployeeSection,
} from './components/dashboards/EmployeeDashboard';
import { FinanceApproverDashboard } from './components/dashboards/FinanceApproverDashboard';
import { HrAdminDashboard } from './components/dashboards/HrAdminDashboard';
import {
  PlatformOwnerDashboard,
  type PlatformSection,
} from './components/dashboards/PlatformOwnerDashboard';
import { AppShell } from './components/layout/AppShell';
import { StatusBanner } from './components/ui/FormControls';
import { TenantProvider, useTenantContext } from './context/TenantContext';
import { probeFirestoreArchitecture, type FirestoreProbeResult } from './lib/firestoreRepo';
import type {
  ArchitectureOverviewResponse,
  HealthResponse,
  LanguageCode,
  ThemeMode,
  UserRole,
} from './types/workpulse';

function WorkPulseWorkspace() {
  const {
    effectiveRole,
    setActivePreviewRole,
    firebaseUser,
    isAuthenticated,
    sessionError,
    signOutSession,
  } = useTenantContext();

  const [showLoginScreen, setShowLoginScreen] = useState(false);
  const [platformSection, setPlatformSection] = useState<PlatformSection>('overview');
  const [companySection, setCompanySection] = useState<CompanySection>('overview');
  const [employeeSection, setEmployeeSection] = useState<EmployeeSection>('home');

  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window !== 'undefined') {
      return window.localStorage.getItem('wp_theme') === 'dark' ? 'dark' : 'light';
    }
    return 'light';
  });

  const [language, setLanguage] = useState<LanguageCode>('en');

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [architecture, setArchitecture] = useState<ArchitectureOverviewResponse | null>(null);
  const [probe, setProbe] = useState<FirestoreProbeResult | null>(null);
  const [probing, setProbing] = useState(true);
  const [probeError, setProbeError] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    window.localStorage.setItem('wp_theme', theme);
  }, [theme]);

  const loadDiagnostics = useCallback(async () => {
    setProbing(true);
    setProbeError(null);

    const [probeRes, healthRes, archRes] = await Promise.allSettled([
      probeFirestoreArchitecture(),
      fetch('/api/v1/health').then((r) => (r.ok ? (r.json() as Promise<HealthResponse>) : null)),
      fetch('/api/v1/architecture/overview').then((r) =>
        r.ok ? (r.json() as Promise<ArchitectureOverviewResponse>) : null
      ),
    ]);

    if (probeRes.status === 'fulfilled') {
      setProbe(probeRes.value);
    } else {
      setProbeError('Unable to complete Firestore connectivity probe.');
    }

    if (healthRes.status === 'fulfilled' && healthRes.value) {
      setHealth(healthRes.value);
    }
    if (archRes.status === 'fulfilled' && archRes.value) {
      setArchitecture(archRes.value);
    }
    setProbing(false);
  }, []);

  useEffect(() => {
    void loadDiagnostics();
  }, [loadDiagnostics]);

  const handleRoleChange = (role: UserRole) => {
    if (isAuthenticated) return;
    setActivePreviewRole(role);
    setPlatformSection('overview');
    setCompanySection('overview');
    setEmployeeSection('home');
  };

  if (showLoginScreen) {
    return (
      <>
        <WhatsAppLoginScreen onBackToWorkspace={() => setShowLoginScreen(false)} />
        <OfflineIndicator />
      </>
    );
  }

  if (firebaseUser && sessionError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="max-w-md w-full space-y-4">
          <StatusBanner
            variant="error"
            title="Access Denied — Membership Verification Failed"
            message={sessionError}
          />
          <button
            type="button"
            onClick={() => void signOutSession()}
            className="w-full rounded-lg bg-slate-900 dark:bg-slate-100 px-4 py-2.5 text-xs font-medium text-white dark:text-slate-900"
          >
            Sign Out & Return
          </button>
        </div>
      </div>
    );
  }

  const renderRoleDashboard = () => {
    if (effectiveRole === 'platform_owner') {
      return (
        <PlatformOwnerDashboard
          section={platformSection}
          onNavigate={setPlatformSection}
          health={health}
          architecture={architecture}
          probe={probe}
          probing={probing}
          probeError={probeError}
          onRefreshDiagnostics={() => void loadDiagnostics()}
        />
      );
    }

    if (effectiveRole === 'employee') {
      return (
        <EmployeeDashboard
          section={employeeSection}
          onNavigate={setEmployeeSection}
          onOpenLoginScreen={() => setShowLoginScreen(true)}
        />
      );
    }

    if (companySection !== 'overview') {
      return (
        <CompanySuperAdminDashboard
          section={companySection}
          onNavigate={setCompanySection}
        />
      );
    }

    if (effectiveRole === 'hr_admin') {
      return <HrAdminDashboard onNavigate={setCompanySection} />;
    }

    if (effectiveRole === 'finance_approver') {
      return <FinanceApproverDashboard onNavigate={setCompanySection} />;
    }

    if (effectiveRole === 'department_manager') {
      return <DepartmentManagerDashboard onNavigate={setCompanySection} />;
    }

    return (
      <CompanySuperAdminDashboard
        section={companySection}
        onNavigate={setCompanySection}
      />
    );
  };

  return (
    <AppShell
      activeRole={effectiveRole}
      onRoleChange={handleRoleChange}
      platformSection={platformSection}
      onPlatformNavigate={setPlatformSection}
      companySection={companySection}
      onCompanyNavigate={setCompanySection}
      employeeSection={employeeSection}
      onEmployeeNavigate={setEmployeeSection}
      theme={theme}
      onToggleTheme={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
      language={language}
      onToggleLanguage={() => setLanguage((prev) => (prev === 'en' ? 'ur' : 'en'))}
      onOpenLoginScreen={() => setShowLoginScreen(true)}
    >
      {renderRoleDashboard()}
      <OfflineIndicator />
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <TenantProvider>
        <WorkPulseWorkspace />
      </TenantProvider>
    </ErrorBoundary>
  );
}
