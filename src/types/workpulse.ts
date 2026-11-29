export type PlatformRole = 'platform_owner';

export type CompanyRole =
  | 'super_admin'
  | 'hr_admin'
  | 'finance_approver'
  | 'department_manager'
  | 'employee';

export type UserRole = PlatformRole | CompanyRole;

export type CompanyAdminRole =
  | 'super_admin'
  | 'hr_admin'
  | 'finance_approver'
  | 'department_manager';

export type WorkspaceType = 'platform' | 'company' | 'employee';

export type LanguageCode = 'en' | 'ur';

export type ThemeMode = 'light' | 'dark';

export interface VerifiedSession {
  authenticated: boolean;
  uid: string;
  tenantId: string | null;
  tenantName: string | null;
  tenantPlan: string | null;
  tenantStatus: string | null;
  role: UserRole;
  isPlatformOwner: boolean;
  departmentId: string | null;
  approvalLimitPkr: number;
  employeeId: string | null;
  displayName: string | null;
}

export interface HealthResponse {
  status: string;
  service: string;
  phase: number;
  timezone: string;
  serverTimeKarachi: string;
  serverIsoUtc: string;
  currency: string;
  integrations: {
    firebaseProjectConfigured: boolean;
    firestoreDatabaseId: string;
    whatsappCloudApiConfigured: boolean;
    whatsappBusinessAccountConfigured?: boolean;
    whatsappWebhookConfigured?: boolean;
    otpPepperConfigured: boolean;
    storageBucketConfigured: boolean;
    emulatorMode?: boolean;
    missingProductionSecrets?: string[];
    adminSdkBoundary: {
      initialized?: boolean;
      emulatorMode?: boolean;
      projectIdConfigured: boolean;
      databaseIdConfigured: boolean;
      firestoreDatabaseId?: string;
      phase2AdminActivationRequired?: boolean;
      note: string;
    };
  };
}

export interface BlueprintCollectionInfo {
  path: string;
  scope: 'platform' | 'tenant';
  entity: string;
  description: string;
}

export interface SubscriptionTierInfo {
  code: 'free_trial' | 'starter' | 'professional' | 'enterprise';
  name: string;
  audience: string;
  monthlyPricePkr: number;
  annualPricePkr: number;
  trialDays: number;
  employeeLimit: number;
  storageLimitMb: number;
  modules: string[];
}

export interface RbacMatrixRow {
  capability: string;
  platform_owner: boolean;
  super_admin: boolean;
  hr_admin: boolean;
  finance_approver: boolean;
  department_manager: boolean;
  employee: boolean;
  enforcementLayer: string;
}

export interface RoadmapItem {
  phase: number;
  title: string;
  status: 'completed_foundation' | 'in_progress' | 'scheduled';
  scope: string;
  collections: string[];
}

export interface ArchitectureOverviewResponse {
  phase: number;
  timezone: string;
  currency: string;
  totalCollections: number;
  platformCollectionsCount: number;
  tenantCollectionsCount: number;
  collections: BlueprintCollectionInfo[];
  subscriptionTiers: SubscriptionTierInfo[];
  rbacMatrix: RbacMatrixRow[];
  roadmap: RoadmapItem[];
}
