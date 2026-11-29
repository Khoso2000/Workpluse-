export const SERVER_ROOT_COLLECTIONS = [
  'platformAdmins',
  'tenants',
  'phoneIdentities',
  'otpChallenges',
  'platformSubscriptions',
  'platformAuditLogs',
] as const;

export const SERVER_TENANT_SUBCOLLECTIONS = [
  'members',
  'departments',
  'designations',
  'employees',
  'shifts',
  'attendance',
  'leavePolicies',
  'leaveRequests',
  'pfPolicies',
  'pfAccounts',
  'pfLedger',
  'pfRequests',
  'payrollRuns',
  'payslips',
  'travelRequests',
  'travelSettlements',
  'trainings',
  'trainingAttendance',
  'expenses',
  'assets',
  'approvalWorkflows',
  'approvalRequests',
  'notifications',
  'files',
  'auditLogs',
  'settings',
] as const;

export type ServerTenantSubcollection = (typeof SERVER_TENANT_SUBCOLLECTIONS)[number];

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidFirestoreId(id: string): boolean {
  return ID_PATTERN.test(id);
}

export function buildTenantSubcollectionPath(
  tenantId: string,
  subcollection: ServerTenantSubcollection
): string {
  if (!isValidFirestoreId(tenantId)) {
    throw new Error('Invalid tenantId format for Firestore path.');
  }
  return `tenants/${tenantId}/${subcollection}`;
}
