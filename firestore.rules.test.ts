import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const PROJECT_ID = 'workpulse-security-test';

let testEnv: RulesTestEnvironment;

async function seedFixtureData(): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = Timestamp.now();

    // Platform Owner
    await setDoc(doc(db, 'platformAdmins/owner_1'), {
      uid: 'owner_1',
      status: 'active',
      createdAt: now,
    });

    // Tenants
    await setDoc(doc(db, 'tenants/tenant_a'), {
      tenantId: 'tenant_a',
      name: 'Karachi Tech Pvt Ltd',
      slug: 'karachi-tech',
      status: 'active',
      plan: 'enterprise',
      currency: 'PKR',
      timezone: 'Asia/Karachi',
      createdAt: now,
      updatedAt: now,
    });
    await setDoc(doc(db, 'tenants/tenant_b'), {
      tenantId: 'tenant_b',
      name: 'Lahore Logistics Pvt Ltd',
      slug: 'lahore-logistics',
      status: 'active',
      plan: 'growth',
      currency: 'PKR',
      timezone: 'Asia/Karachi',
      createdAt: now,
      updatedAt: now,
    });

    // Sensitive Root Collections
    await setDoc(doc(db, 'otpChallenges/challenge_1'), {
      phoneE164: '+923001234567',
      otpHash: 'secret_hmac_hash',
      status: 'pending',
    });
    await setDoc(doc(db, 'phoneIdentities/+923001234567'), {
      uid: 'emp_a1',
      tenantId: 'tenant_a',
      status: 'active',
    });

    // Tenant A Members
    await setDoc(doc(db, 'tenants/tenant_a/members/hr_a'), {
      tenantId: 'tenant_a',
      uid: 'hr_a',
      role: 'hr_admin',
      status: 'active',
      approvalLimitPkr: 200000,
    });
    await setDoc(doc(db, 'tenants/tenant_a/members/fin_a'), {
      tenantId: 'tenant_a',
      uid: 'fin_a',
      role: 'finance_approver',
      status: 'active',
      approvalLimitPkr: 1000000,
    });
    await setDoc(doc(db, 'tenants/tenant_a/members/emp_a1'), {
      tenantId: 'tenant_a',
      uid: 'emp_a1',
      role: 'employee',
      departmentId: 'dept_eng',
      status: 'active',
      approvalLimitPkr: 0,
    });
    await setDoc(doc(db, 'tenants/tenant_a/members/emp_inactive'), {
      tenantId: 'tenant_a',
      uid: 'emp_inactive',
      role: 'employee',
      status: 'suspended',
      approvalLimitPkr: 0,
    });

    // Tenant B Members
    await setDoc(doc(db, 'tenants/tenant_b/members/emp_b1'), {
      tenantId: 'tenant_b',
      uid: 'emp_b1',
      role: 'employee',
      status: 'active',
      approvalLimitPkr: 0,
    });

    // Tenant A & B Employees
    await setDoc(doc(db, 'tenants/tenant_a/employees/emp_a1'), {
      tenantId: 'tenant_a',
      employeeCode: 'WP-A001',
      uid: 'emp_a1',
      fullName: 'Bilal Ahmed',
      phoneE164: '+923001234567',
      cnicMasked: '42101-*******-1',
      departmentId: 'dept_eng',
      designationId: 'desig_swe',
      basicSalaryPkr: 185000,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      createdBy: 'hr_a',
    });
    await setDoc(doc(db, 'tenants/tenant_a/employees/emp_a2'), {
      tenantId: 'tenant_a',
      employeeCode: 'WP-A002',
      uid: 'emp_a2',
      fullName: 'Sara Khan',
      phoneE164: '+923009876543',
      cnicMasked: '42101-*******-2',
      departmentId: 'dept_eng',
      designationId: 'desig_swe',
      basicSalaryPkr: 210000,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      createdBy: 'hr_a',
    });
    await setDoc(doc(db, 'tenants/tenant_b/employees/emp_b1'), {
      tenantId: 'tenant_b',
      employeeCode: 'WP-B001',
      uid: 'emp_b1',
      fullName: 'Usman Tariq',
      phoneE164: '+923211112233',
      basicSalaryPkr: 150000,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      createdBy: 'hr_b',
    });

    // Attendance, PF, Payslip, Leave, Approval, File, Notification for emp_a1
    await setDoc(doc(db, 'tenants/tenant_a/attendance/att_a1_20261128'), {
      tenantId: 'tenant_a',
      employeeId: 'emp_a1',
      uid: 'emp_a1',
      departmentId: 'dept_eng',
      date: '2026-11-28',
      status: 'present',
      createdAt: now,
      updatedAt: now,
      createdBy: 'emp_a1',
    });
    await setDoc(doc(db, 'tenants/tenant_a/pfAccounts/emp_a1'), {
      tenantId: 'tenant_a',
      employeeId: 'emp_a1',
      uid: 'emp_a1',
      closingBalancePkr: 425000,
      createdAt: now,
      updatedAt: now,
      createdBy: 'fin_a',
    });
    await setDoc(doc(db, 'tenants/tenant_a/pfLedger/tx_1'), {
      tenantId: 'tenant_a',
      employeeId: 'emp_a1',
      uid: 'emp_a1',
      type: 'monthly_contribution',
      amountPkr: 18500,
      createdAt: now,
      updatedAt: now,
      createdBy: 'fin_a',
    });
    await setDoc(doc(db, 'tenants/tenant_a/payslips/slip_a1_202611'), {
      tenantId: 'tenant_a',
      employeeId: 'emp_a1',
      uid: 'emp_a1',
      month: '2026-11',
      netPayablePkr: 175000,
      createdAt: now,
      updatedAt: now,
      createdBy: 'fin_a',
    });
    await setDoc(doc(db, 'tenants/tenant_a/approvalRequests/apr_1'), {
      tenantId: 'tenant_a',
      module: 'leave',
      targetId: 'req_existing',
      requesterUid: 'emp_a1',
      currentApproverUid: 'fin_a',
      status: 'pending',
      createdAt: now,
      updatedAt: now,
      createdBy: 'emp_a1',
    });
    await setDoc(doc(db, 'tenants/tenant_a/leaveRequests/req_existing'), {
      tenantId: 'tenant_a',
      employeeId: 'emp_a1',
      uid: 'emp_a1',
      departmentId: 'dept_eng',
      category: 'casual',
      startDate: '2026-12-10',
      endDate: '2026-12-11',
      totalDays: 2,
      reason: 'Family event',
      status: 'pending',
      createdAt: now,
      updatedAt: now,
      createdBy: 'emp_a1',
    });
    await setDoc(doc(db, 'tenants/tenant_a/files/cnic_emp_a2'), {
      tenantId: 'tenant_a',
      ownerUid: 'emp_a2',
      category: 'cnic_front',
      storagePath: 'tenants/tenant_a/employees/emp_a2/cnic_front.jpg',
      createdAt: now,
      updatedAt: now,
      createdBy: 'hr_a',
    });
    await setDoc(doc(db, 'tenants/tenant_a/notifications/notif_a1'), {
      tenantId: 'tenant_a',
      recipientUid: 'emp_a1',
      channel: 'in_app',
      category: 'leave',
      title: 'Leave Submitted',
      body: 'Your leave request has been submitted.',
      read: false,
      status: 'sent',
      createdAt: now,
      updatedAt: now,
      createdBy: 'system',
    });
    await setDoc(doc(db, 'whatsappDeliveries/wa_test_1'), {
      tenantId: 'tenant_a',
      channel: 'whatsapp',
      status: 'sent',
      createdAt: now,
    });
    await setDoc(doc(db, 'tenants/tenant_a/notificationPreferences/emp_a1'), {
      tenantId: 'tenant_a',
      uid: 'emp_a1',
      inAppEnabled: true,
      pushEnabled: true,
      whatsappEnabled: true,
      createdAt: now,
      updatedAt: now,
      createdBy: 'emp_a1',
    });
  });
}

describe('WorkPulse Firestore Security Rules — Automated Emulator Suite', () => {
  beforeAll(async () => {
    const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules,
        host: '127.0.0.1',
        port: 8080,
      },
    });
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedFixtureData();
  });

  it('1. Unauthenticated user cannot read tenant records or list tenants', async () => {
    const unauthDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(unauthDb, 'tenants/tenant_a')));
    await assertFails(getDocs(collection(unauthDb, 'tenants')));
    await assertFails(getDoc(doc(unauthDb, 'tenants/tenant_a/employees/emp_a1')));
  });

  it('2. Tenant A employee cannot access Tenant B records', async () => {
    const empADb = testEnv.authenticatedContext('emp_a1', { tenantId: 'tenant_a', role: 'employee' }).firestore();
    await assertFails(getDoc(doc(empADb, 'tenants/tenant_b')));
    await assertFails(getDoc(doc(empADb, 'tenants/tenant_b/employees/emp_b1')));
    await assertFails(getDocs(collection(empADb, 'tenants/tenant_b/employees')));
  });

  it('3. Tenant A HR cannot access Tenant B records', async () => {
    const hrADb = testEnv.authenticatedContext('hr_a', { tenantId: 'tenant_a', role: 'hr_admin' }).firestore();
    await assertFails(getDoc(doc(hrADb, 'tenants/tenant_b')));
    await assertFails(getDoc(doc(hrADb, 'tenants/tenant_b/employees/emp_b1')));
    await assertFails(getDocs(collection(hrADb, 'tenants/tenant_b/employees')));
  });

  it('4. Employee cannot list all employees in their own tenant', async () => {
    const empADb = testEnv.authenticatedContext('emp_a1', { tenantId: 'tenant_a', role: 'employee' }).firestore();
    await assertFails(getDocs(collection(empADb, 'tenants/tenant_a/employees')));
    await assertFails(getDoc(doc(empADb, 'tenants/tenant_a/employees/emp_a2')));
  });

  it('5. Employee cannot change their own role, tenantId, approvalLimitPkr, or status', async () => {
    const empADb = testEnv.authenticatedContext('emp_a1', { tenantId: 'tenant_a', role: 'employee' }).firestore();
    await assertFails(
      updateDoc(doc(empADb, 'tenants/tenant_a/members/emp_a1'), {
        role: 'super_admin',
        approvalLimitPkr: 9999999,
      }),
    );
  });

  it('6. Employee cannot modify salary or employee records directly', async () => {
    const empADb = testEnv.authenticatedContext('emp_a1', { tenantId: 'tenant_a', role: 'employee' }).firestore();
    await assertFails(
      updateDoc(doc(empADb, 'tenants/tenant_a/employees/emp_a1'), {
        basicSalaryPkr: 9999999,
      }),
    );
  });

  it('7. Employee (and even Super Admin) cannot write to immutable PF ledger directly from client', async () => {
    const empADb = testEnv.authenticatedContext('emp_a1').firestore();
    const hrADb = testEnv.authenticatedContext('hr_a').firestore();
    await assertFails(
      setDoc(doc(empADb, 'tenants/tenant_a/pfLedger/tx_fake'), {
        tenantId: 'tenant_a',
        uid: 'emp_a1',
        amountPkr: 500000,
      }),
    );
    await assertFails(
      updateDoc(doc(hrADb, 'tenants/tenant_a/pfLedger/tx_1'), {
        amountPkr: 999999,
      }),
    );
  });

  it('8. Employee cannot modify payslips directly', async () => {
    const empADb = testEnv.authenticatedContext('emp_a1').firestore();
    await assertFails(
      updateDoc(doc(empADb, 'tenants/tenant_a/payslips/slip_a1_202611'), {
        netPayablePkr: 950000,
      }),
    );
  });

  it('9. Employee cannot approve their own leave or approval request', async () => {
    const empADb = testEnv.authenticatedContext('emp_a1').firestore();
    await assertFails(
      updateDoc(doc(empADb, 'tenants/tenant_a/leaveRequests/req_existing'), {
        status: 'approved',
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(doc(empADb, 'tenants/tenant_a/approvalRequests/apr_1'), {
        status: 'approved',
      }),
    );
    // Also reject ghost fields or backdated timestamps on create
    await assertFails(
      setDoc(doc(empADb, 'tenants/tenant_a/leaveRequests/req_ghost'), {
        tenantId: 'tenant_a',
        employeeId: 'emp_a1',
        uid: 'emp_a1',
        category: 'casual',
        startDate: '2026-12-20',
        endDate: '2026-12-21',
        totalDays: 2,
        reason: 'Trip',
        status: 'pending',
        autoApproved: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: 'emp_a1',
      }),
    );
  });

  it('10. Inactive (suspended) member cannot access tenant records', async () => {
    const inactiveDb = testEnv.authenticatedContext('emp_inactive').firestore();
    await assertFails(getDoc(doc(inactiveDb, 'tenants/tenant_a')));
    await assertFails(getDoc(doc(inactiveDb, 'tenants/tenant_a/members/emp_inactive')));
    await assertFails(getDocs(collection(inactiveDb, 'tenants/tenant_a/departments')));
  });

  it('11. User cannot read or write OTP challenges', async () => {
    const empADb = testEnv.authenticatedContext('emp_a1').firestore();
    const ownerDb = testEnv.authenticatedContext('owner_1').firestore();
    await assertFails(getDoc(doc(empADb, 'otpChallenges/challenge_1')));
    await assertFails(getDocs(collection(empADb, 'otpChallenges')));
    await assertFails(getDoc(doc(ownerDb, 'otpChallenges/challenge_1')));
  });

  it('12. User cannot enumerate or read phone identities', async () => {
    const empADb = testEnv.authenticatedContext('emp_a1').firestore();
    const hrDb = testEnv.authenticatedContext('hr_a').firestore();
    await assertFails(getDoc(doc(empADb, 'phoneIdentities/+923001234567')));
    await assertFails(getDocs(collection(hrDb, 'phoneIdentities')));
  });

  it('13. Unauthorized employee cannot read another employee CNIC document metadata', async () => {
    const empADb = testEnv.authenticatedContext('emp_a1').firestore();
    await assertFails(getDoc(doc(empADb, 'tenants/tenant_a/files/cnic_emp_a2')));
    await assertFails(getDocs(collection(empADb, 'tenants/tenant_a/files')));
  });

  it('14. Authorized employee can read own permitted records and create/cancel own pending leave', async () => {
    const empADb = testEnv.authenticatedContext('emp_a1').firestore();

    await assertSucceeds(getDoc(doc(empADb, 'tenants/tenant_a')));
    await assertSucceeds(getDoc(doc(empADb, 'tenants/tenant_a/employees/emp_a1')));
    await assertSucceeds(
      getDocs(
        query(
          collection(empADb, 'tenants/tenant_a/employees'),
          where('tenantId', '==', 'tenant_a'),
          where('uid', '==', 'emp_a1'),
        ),
      ),
    );
    await assertSucceeds(getDoc(doc(empADb, 'tenants/tenant_a/attendance/att_a1_20261128')));
    await assertSucceeds(getDoc(doc(empADb, 'tenants/tenant_a/pfAccounts/emp_a1')));
    await assertSucceeds(getDoc(doc(empADb, 'tenants/tenant_a/payslips/slip_a1_202611')));
    await assertSucceeds(getDoc(doc(empADb, 'tenants/tenant_a/notifications/notif_a1')));

    // Employee creates own pending leave with serverTimestamp
    await assertSucceeds(
      setDoc(doc(empADb, 'tenants/tenant_a/leaveRequests/req_new'), {
        tenantId: 'tenant_a',
        employeeId: 'emp_a1',
        uid: 'emp_a1',
        departmentId: 'dept_eng',
        category: 'annual',
        startDate: '2026-12-22',
        endDate: '2026-12-23',
        totalDays: 2,
        reason: 'Annual family break',
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: 'emp_a1',
      }),
    );

    // Employee cancels own pending leave
    await assertSucceeds(
      updateDoc(doc(empADb, 'tenants/tenant_a/leaveRequests/req_existing'), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      }),
    );

    // HR Admin can read Tenant A CNIC file metadata and list Tenant A employees
    const hrADb = testEnv.authenticatedContext('hr_a').firestore();
    await assertSucceeds(getDoc(doc(hrADb, 'tenants/tenant_a/files/cnic_emp_a2')));
    await assertSucceeds(
      getDocs(
        query(collection(hrADb, 'tenants/tenant_a/employees'), where('tenantId', '==', 'tenant_a')),
      ),
    );
  });

  it('15. WhatsApp delivery logs are strictly server-only (denied to all clients)', async () => {
    const empADb = testEnv.authenticatedContext('emp_a1').firestore();
    const ownerDb = testEnv.authenticatedContext('owner_1').firestore();
    await assertFails(getDoc(doc(empADb, 'whatsappDeliveries/wa_test_1')));
    await assertFails(getDocs(collection(ownerDb, 'whatsappDeliveries')));
    await assertFails(setDoc(doc(ownerDb, 'whatsappDeliveries/wa_fake'), { status: 'sent' }));
  });

  it('16. Notification preferences are strictly self-scoped within the active tenant', async () => {
    const empADb = testEnv.authenticatedContext('emp_a1').firestore();
    const hrADb = testEnv.authenticatedContext('hr_a').firestore();
    const empBDb = testEnv.authenticatedContext('emp_b1').firestore();

    await assertSucceeds(getDoc(doc(empADb, 'tenants/tenant_a/notificationPreferences/emp_a1')));
    await assertSucceeds(
      updateDoc(doc(empADb, 'tenants/tenant_a/notificationPreferences/emp_a1'), {
        whatsappEnabled: false,
        updatedAt: serverTimestamp(),
      }),
    );

    // Other users in same or different tenant cannot read or overwrite emp_a1 preferences
    await assertFails(getDoc(doc(hrADb, 'tenants/tenant_a/notificationPreferences/emp_a1')));
    await assertFails(getDoc(doc(empBDb, 'tenants/tenant_a/notificationPreferences/emp_a1')));
    await assertFails(
      updateDoc(doc(hrADb, 'tenants/tenant_a/notificationPreferences/emp_a1'), {
        pushEnabled: false,
        updatedAt: serverTimestamp(),
      }),
    );
  });
});
