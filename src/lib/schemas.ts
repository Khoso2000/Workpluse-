export const ROOT_COLLECTIONS = {
  platformAdmins: 'platformAdmins',
  tenants: 'tenants',
  phoneIdentities: 'phoneIdentities',
  otpChallenges: 'otpChallenges',
  platformSubscriptions: 'platformSubscriptions',
  platformAuditLogs: 'platformAuditLogs',
} as const;

export const TENANT_SUBCOLLECTIONS = {
  members: 'members',
  departments: 'departments',
  designations: 'designations',
  employees: 'employees',
  shifts: 'shifts',
  attendance: 'attendance',
  leavePolicies: 'leavePolicies',
  leaveRequests: 'leaveRequests',
  pfPolicies: 'pfPolicies',
  pfAccounts: 'pfAccounts',
  pfLedger: 'pfLedger',
  pfRequests: 'pfRequests',
  payrollRuns: 'payrollRuns',
  payslips: 'payslips',
  travelRequests: 'travelRequests',
  travelSettlements: 'travelSettlements',
  trainings: 'trainings',
  trainingAttendance: 'trainingAttendance',
  expenses: 'expenses',
  assets: 'assets',
  approvalWorkflows: 'approvalWorkflows',
  approvalRequests: 'approvalRequests',
  notifications: 'notifications',
  files: 'files',
  auditLogs: 'auditLogs',
  settings: 'settings',
} as const;

export type TenantSubcollectionName =
  (typeof TENANT_SUBCOLLECTIONS)[keyof typeof TENANT_SUBCOLLECTIONS];

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function assertValidFirestoreId(id: string, label = 'id'): string {
  if (!VALID_ID_REGEX.test(id)) {
    throw new Error(`Invalid Firestore ${label}: must match ^[a-zA-Z0-9_-]{1,128}$`);
  }
  return id;
}

export function tenantCollectionPath(
  tenantId: string,
  subcollection: TenantSubcollectionName
): string {
  const safeTenantId = assertValidFirestoreId(tenantId, 'tenantId');
  return `tenants/${safeTenantId}/${subcollection}`;
}

export function tenantDocPath(
  tenantId: string,
  subcollection: TenantSubcollectionName,
  docId: string
): string {
  const safeTenantId = assertValidFirestoreId(tenantId, 'tenantId');
  const safeDocId = assertValidFirestoreId(docId, 'docId');
  return `tenants/${safeTenantId}/${subcollection}/${safeDocId}`;
}

export interface TenantBaseDocument {
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  status: string;
}

export interface TenantRecord extends TenantBaseDocument {
  companyName: string;
  slug: string;
  planCode: 'free_trial' | 'starter' | 'professional' | 'enterprise';
  timezone: 'Asia/Karachi';
  currency: 'PKR';
  defaultLanguage: 'en' | 'ur';
  employeeLimit: number;
  storageLimitMb: number;
}

export interface EmployeeRecord extends TenantBaseDocument {
  uid: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  departmentId: string;
  designationId: string;
  basicSalaryPkr: number;
  shiftType: 'fixed' | 'flexi';
  pfEnrolled: boolean;
}
