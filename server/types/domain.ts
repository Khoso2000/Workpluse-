export type PlatformRole = 'platform_owner';

export type CompanyRole =
  | 'super_admin'
  | 'hr_admin'
  | 'finance_approver'
  | 'department_manager'
  | 'employee';

export type AnyRole = PlatformRole | CompanyRole;

export type SubscriptionPlanCode = 'free_trial' | 'starter' | 'professional' | 'enterprise';

export interface SubscriptionTierSpec {
  code: SubscriptionPlanCode;
  name: string;
  audience: string;
  monthlyPricePkr: number;
  annualPricePkr: number;
  trialDays: number;
  employeeLimit: number;
  storageLimitMb: number;
  modules: string[];
}

export interface RbacCapabilityRow {
  capability: string;
  platform_owner: boolean;
  super_admin: boolean;
  hr_admin: boolean;
  finance_approver: boolean;
  department_manager: boolean;
  employee: boolean;
  enforcementLayer: string;
}

export interface PhaseRoadmapItem {
  phase: number;
  title: string;
  status: 'completed_foundation' | 'in_progress' | 'scheduled';
  scope: string;
  collections: string[];
}

export const SUBSCRIPTION_TIERS: SubscriptionTierSpec[] = [
  {
    code: 'free_trial',
    name: 'Free Trial',
    audience: 'Evaluation workspaces',
    monthlyPricePkr: 0,
    annualPricePkr: 0,
    trialDays: 14,
    employeeLimit: 15,
    storageLimitMb: 512,
    modules: ['Employees', 'Attendance & Shifts', 'Leave Management'],
  },
  {
    code: 'starter',
    name: 'Starter',
    audience: 'Growing teams up to 50 staff',
    monthlyPricePkr: 15000,
    annualPricePkr: 150000,
    trialDays: 14,
    employeeLimit: 50,
    storageLimitMb: 5120,
    modules: ['Employees', 'Attendance & Shifts', 'Leave Management', 'Notifications'],
  },
  {
    code: 'professional',
    name: 'Professional',
    audience: 'Mid-market companies with payroll & PF',
    monthlyPricePkr: 42000,
    annualPricePkr: 420000,
    trialDays: 14,
    employeeLimit: 250,
    storageLimitMb: 25600,
    modules: [
      'Employees',
      'Attendance & Shifts',
      'Leave Management',
      'Provident Fund',
      'Monthly Payroll (PKR)',
      'Travel & Expenses',
      'Dynamic Approvals',
    ],
  },
  {
    code: 'enterprise',
    name: 'Enterprise',
    audience: 'Multi-department organizations & custom limits',
    monthlyPricePkr: 95000,
    annualPricePkr: 950000,
    trialDays: 30,
    employeeLimit: 2000,
    storageLimitMb: 102400,
    modules: [
      'All Core HRMS Modules',
      'Provident Fund Ledger & Loans',
      'Multi-Tier Financial Approvals',
      'Training & Asset Register',
      'WhatsApp & FCM Push Alerts',
      'PDF / CSV Executive Exports',
    ],
  },
];

export const RBAC_MATRIX: RbacCapabilityRow[] = [
  {
    capability: 'Provision & suspend company tenants',
    platform_owner: true,
    super_admin: false,
    hr_admin: false,
    finance_approver: false,
    department_manager: false,
    employee: false,
    enforcementLayer: 'Server API + /platformAdmins',
  },
  {
    capability: 'Configure subscription plans & manual PKR payments',
    platform_owner: true,
    super_admin: false,
    hr_admin: false,
    finance_approver: false,
    department_manager: false,
    employee: false,
    enforcementLayer: 'Server API + /platformSubscriptions',
  },
  {
    capability: 'Configure HR, PF, Payroll & Approval policies',
    platform_owner: false,
    super_admin: true,
    hr_admin: false,
    finance_approver: false,
    department_manager: false,
    employee: false,
    enforcementLayer: 'Server API + /tenants/{tenantId}/members',
  },
  {
    capability: 'Manage employee onboarding, shifts & CNIC docs',
    platform_owner: false,
    super_admin: true,
    hr_admin: true,
    finance_approver: false,
    department_manager: false,
    employee: false,
    enforcementLayer: 'Server API + Storage/Firestore rules',
  },
  {
    capability: 'Verify PF disbursements, payroll & expense settlements',
    platform_owner: false,
    super_admin: true,
    hr_admin: false,
    finance_approver: true,
    department_manager: false,
    employee: false,
    enforcementLayer: 'Atomic Firestore Tx + PKR Authority Limit',
  },
  {
    capability: 'Approve team attendance corrections & leave requests',
    platform_owner: false,
    super_admin: true,
    hr_admin: true,
    finance_approver: false,
    department_manager: true,
    employee: false,
    enforcementLayer: 'Server API + Self-Approval Block',
  },
  {
    capability: 'Mark attendance, apply leave, view own payslips & PF',
    platform_owner: false,
    super_admin: true,
    hr_admin: true,
    finance_approver: true,
    department_manager: true,
    employee: true,
    enforcementLayer: 'Firestore Owneruid Gate + Tenant Isolation',
  },
];

export const PHASE_ROADMAP: PhaseRoadmapItem[] = [
  {
    phase: 1,
    title: 'Foundation, Design System & Multi-Tenant Architecture',
    status: 'completed_foundation',
    scope: 'Themeable navy/white workspace, role shells, PWA setup, Firestore blueprint & security rules, Express server skeleton.',
    collections: ['/tenants/{tenantId}', '/platformAdmins', '/tenants/{tenantId}/members'],
  },
  {
    phase: 2,
    title: 'Multi-Tenant Provisioning & WhatsApp OTP Auth',
    status: 'scheduled',
    scope: 'Company onboarding, WhatsApp Cloud API 6-digit OTP, Firebase Custom Token issuance, session revocation.',
    collections: ['/phoneIdentities', '/otpChallenges', '/platformSubscriptions'],
  },
  {
    phase: 3,
    title: 'Employee Management & Configurable RBAC',
    status: 'scheduled',
    scope: 'Employee directory, CNIC/contract uploads, departments, designations, PKR salary & tier controls.',
    collections: ['/tenants/{tenantId}/employees', '/departments', '/designations', '/files'],
  },
  {
    phase: 4,
    title: 'Attendance & Fixed/Flexi Shift Engine',
    status: 'scheduled',
    scope: 'Fixed 09:00-17:45 & Flexi 09:00-10:30 (9h) rules, server timestamps, geofencing, corrections.',
    collections: ['/tenants/{tenantId}/shifts', '/tenants/{tenantId}/attendance'],
  },
  {
    phase: 5,
    title: 'Leave Management & Quota Ledger',
    status: 'scheduled',
    scope: 'Annual, Sick, Casual, Unpaid, Half-Day categories, overlap prevention, calendar & auto-balance sync.',
    collections: ['/tenants/{tenantId}/leavePolicies', '/tenants/{tenantId}/leaveRequests'],
  },
  {
    phase: 6,
    title: 'Provident Fund (PF) Ledger & Loan Engine',
    status: 'scheduled',
    scope: 'Immutable ledger postings, employer/employee contributions, profit markup, vesting & PF loans.',
    collections: ['/pfPolicies', '/pfAccounts', '/pfLedger', '/pfRequests'],
  },
  {
    phase: 7,
    title: 'Monthly Payroll & PKR Payslips',
    status: 'scheduled',
    scope: 'Configurable tax/deductions, overtime, PF/loan deductions, duplicate-run lock & PDF payslips.',
    collections: ['/tenants/{tenantId}/payrollRuns', '/tenants/{tenantId}/payslips'],
  },
  {
    phase: 8,
    title: 'Travel & Outdoor Duty Workflows',
    status: 'scheduled',
    scope: 'Route A (no cash) vs Route B (cash advance + financial escalation) and travel settlements.',
    collections: ['/tenants/{tenantId}/travelRequests', '/tenants/{tenantId}/travelSettlements'],
  },
  {
    phase: 9,
    title: 'Training & Seminars Compliance',
    status: 'scheduled',
    scope: 'Session scheduling, mandatory absence reasons & post-training learning summaries.',
    collections: ['/tenants/{tenantId}/trainings', '/tenants/{tenantId}/trainingAttendance'],
  },
  {
    phase: 10,
    title: 'Expenses & Asset Register',
    status: 'scheduled',
    scope: 'Hardware/software/operational claims, finance verification & assigned asset return tracking.',
    collections: ['/tenants/{tenantId}/expenses', '/tenants/{tenantId}/assets'],
  },
  {
    phase: 11,
    title: 'Dynamic Approval Engine & Notification Center',
    status: 'scheduled',
    scope: 'Configurable PKR authority routing, auto-escalation, immutable snapshots & WhatsApp/FCM alerts.',
    collections: ['/approvalWorkflows', '/approvalRequests', '/notifications'],
  },
  {
    phase: 12,
    title: 'Reports, Subscriptions & Platform Administration',
    status: 'scheduled',
    scope: 'Platform & company analytics, manual payment recording, PDF & CSV exports.',
    collections: ['/platformSubscriptions', '/platformAuditLogs', '/auditLogs'],
  },
  {
    phase: 13,
    title: 'Security Audit & Production Deployment',
    status: 'scheduled',
    scope: 'Penetration verification, Firestore & Storage rules validation, Cloud Run production rollout.',
    collections: ['All 32 tenant & platform collections'],
  },
];
