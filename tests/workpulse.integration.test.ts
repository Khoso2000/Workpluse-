import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import { Timestamp } from 'firebase-admin/firestore';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attachRequestId, securityHeaders } from '../server/middleware/security.ts';
import { attendanceRouter } from '../server/routes/attendance.ts';
import { authRouter } from '../server/routes/auth.ts';
import { leaveRouter } from '../server/routes/leave.ts';
import { operationsRouter } from '../server/routes/operations.ts';
import { orgRouter } from '../server/routes/org.ts';
import { payrollRouter } from '../server/routes/payroll.ts';
import { pfRouter } from '../server/routes/pf.ts';
import { platformRouter } from '../server/routes/platform.ts';
import { webhooksRouter } from '../server/routes/webhooks.ts';
import { getAdminAuth, getAdminDb } from '../server/services/firebaseAdmin.ts';
import { hashOtp, hashPhoneLookup, verifyOtpChallenge } from '../server/services/whatsappOtp.ts';

let server: http.Server;
let baseUrl = '';

async function exchangeCustomTokenForIdToken(customToken: string): Promise<string> {
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
  const res = await fetch(
    `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=fake-emulator-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: customToken, returnSecureToken: true }),
    }
  );
  const data = (await res.json()) as { idToken?: string };
  if (!res.ok || !data.idToken) {
    throw new Error(`Failed to exchange custom token: ${JSON.stringify(data)}`);
  }
  return data.idToken;
}

async function api<T>(path: string, token?: string, init: RequestInit = {}): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(init.headers as Record<string, string> | undefined) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, { ...init, headers });
  const text = await res.text();
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    // keep raw text when endpoint returns text/plain (e.g. Meta webhook challenge)
  }
  return { status: res.status, data: data as T };
}

describe('WorkPulse Backend End-to-End Integration Suite (Auth + Firestore Emulators)', () => {
  let platformOwnerToken = '';
  let tenantId = '';
  let tenantBId = '';
  let departmentId = '';
  let otherDeptId = '';
  let superAdminToken = '';
  let deptMgrToken = '';
  let financeToken = '';
  let hrToken = '';
  let employeeToken = '';
  let employeeUid = '';
  let tenantBAdminToken = '';

  beforeAll(async () => {
    const app = express();
    app.use(securityHeaders);
    app.use(attachRequestId);
    // Mount webhooks BEFORE express.json() so express.raw() captures the exact raw body buffer
    app.use('/api/v1/webhooks', webhooksRouter);
    app.use(express.json());
    app.use('/api/v1/auth', authRouter);
    app.use('/api/v1/platform', platformRouter);
    app.use('/api/v1/org', orgRouter);
    app.use('/api/v1/attendance', attendanceRouter);
    app.use('/api/v1/leave', leaveRouter);
    app.use('/api/v1/pf', pfRouter);
    app.use('/api/v1/payroll', payrollRouter);
    app.use('/api/v1/ops', operationsRouter);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    // Seed controlled Platform Owner identity in Auth + Firestore Emulators
    const db = getAdminDb();
    const auth = getAdminAuth();
    const ownerUid = 'platform_owner_test';
    const ownerPhone = '+923001112233';
    const ownerPhoneHash = hashPhoneLookup(ownerPhone);

    try {
      await auth.createUser({ uid: ownerUid, displayName: 'Master Admin', phoneNumber: ownerPhone });
    } catch {
      // ignore if already exists
    }

    await db.collection('platformAdmins').doc(ownerUid).set({
      uid: ownerUid,
      displayName: 'Master Admin',
      status: 'active',
      createdAt: Timestamp.now(),
    });
    await db.collection('phoneIdentities').doc(ownerPhoneHash).set({
      phoneHash: ownerPhoneHash,
      uid: ownerUid,
      tenantId: null,
      status: 'active',
      createdAt: Timestamp.now(),
    });

    // Seed a valid OTP challenge directly in Firestore Emulator to test cryptographic verifyOtpChallenge
    const otp = '482910';
    await db.collection('otpChallenges').doc('chl_owner_1').set({
      challengeId: 'chl_owner_1',
      phoneHash: ownerPhoneHash,
      uid: ownerUid,
      tenantId: null,
      otpHash: hashOtp(ownerPhone, otp),
      attempts: 0,
      maxAttempts: 5,
      status: 'pending',
      expiresAt: Timestamp.fromMillis(Date.now() + 300_000),
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    const verifyRes = await verifyOtpChallenge(ownerPhone, otp);
    expect(verifyRes.ok).toBe(true);
    expect(verifyRes.customToken).toBeTruthy();
    platformOwnerToken = await exchangeCustomTokenForIdToken(verifyRes.customToken!);

    // Reuse of same OTP must fail cleanly
    const reuseRes = await verifyOtpChallenge(ownerPhone, otp);
    expect(reuseRes.ok).toBe(false);
    expect(reuseRes.statusCode).toBe(401);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('1. Rejects OTP dispatch cleanly when Meta WhatsApp Cloud API credentials are missing (no simulation)', async () => {
    const res = await api<{ code: string; pendingConfiguration: boolean }>('/api/v1/auth/otp/request', undefined, {
      method: 'POST',
      body: JSON.stringify({ mobileNumber: '+923001112233' }),
    });
    expect(res.status).toBe(503);
    expect(res.data.code).toBe('WHATSAPP_CREDENTIALS_PENDING');
    expect(res.data.pendingConfiguration).toBe(true);
  });

  it('2. Locks OTP challenge after 5 failed attempts and blocks reuse', async () => {
    const db = getAdminDb();
    const phone = '+923009998877';
    const phoneHash = hashPhoneLookup(phone);
    await db.collection('otpChallenges').doc('chl_lock_test').set({
      challengeId: 'chl_lock_test',
      phoneHash,
      uid: 'usr_lock',
      tenantId: 'ten_none',
      otpHash: hashOtp(phone, '654321'),
      attempts: 0,
      maxAttempts: 5,
      status: 'pending',
      expiresAt: Timestamp.fromMillis(Date.now() + 300_000),
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    for (let i = 0; i < 4; i++) {
      const r = await api<{ code: string }>('/api/v1/auth/otp/verify', undefined, {
        method: 'POST',
        body: JSON.stringify({ mobileNumber: phone, otp: '000000' }),
      });
      expect(r.status).toBe(401);
      expect(r.data.code).toBe('OTP_INVALID');
    }

    const fifth = await api<{ code: string }>('/api/v1/auth/otp/verify', undefined, {
      method: 'POST',
      body: JSON.stringify({ mobileNumber: phone, otp: '000000' }),
    });
    expect(fifth.status).toBe(401);
    expect(fifth.data.code).toBe('OTP_MAX_ATTEMPTS_EXCEEDED');

    // Correct OTP now fails because challenge is locked
    const afterLock = await api<{ code: string }>('/api/v1/auth/otp/verify', undefined, {
      method: 'POST',
      body: JSON.stringify({ mobileNumber: phone, otp: '654321' }),
    });
    expect(afterLock.status).toBe(401);
  });

  it('3. Platform Owner provisions Tenant A & Tenant B; Super Admin blocked from platform endpoints', async () => {
    const provRes = await api<{
      ok: boolean;
      tenant: { tenantId: string; superAdminUid: string };
    }>('/api/v1/platform/tenants', platformOwnerToken, {
      method: 'POST',
      body: JSON.stringify({
        companyName: 'Indus Motors Works',
        slug: 'indus-motors',
        planCode: 'enterprise',
        durationMonths: 12,
        superAdminName: 'Tariq Mahmood',
        superAdminMobile: '+923005551122',
        manualPaymentRef: 'IBFT-778899',
        amountPaidPkr: 950000,
      }),
    });

    expect(provRes.status).toBe(201);
    expect(provRes.data.ok).toBe(true);
    tenantId = provRes.data.tenant.tenantId;

    const customToken = await getAdminAuth().createCustomToken(provRes.data.tenant.superAdminUid, {
      tenantId,
      role: 'super_admin',
      memberStatus: 'active',
    });
    superAdminToken = await exchangeCustomTokenForIdToken(customToken);

    // Super Admin cannot access Platform Owner endpoints
    const forbiddenPlatform = await api<{ error: string }>('/api/v1/platform/tenants', superAdminToken);
    expect(forbiddenPlatform.status).toBe(403);
    expect(forbiddenPlatform.data.error).toBe('FORBIDDEN_PLATFORM_OWNER_REQUIRED');

    // Provision Tenant B for subscription expiry & cross-tenant testing
    const provBRes = await api<{
      ok: boolean;
      tenant: { tenantId: string; superAdminUid: string };
    }>('/api/v1/platform/tenants', platformOwnerToken, {
      method: 'POST',
      body: JSON.stringify({
        companyName: 'Khyber Logistics',
        slug: 'khyber-logistics',
        planCode: 'starter',
        durationMonths: 1,
        superAdminName: 'Zainab Khan',
        superAdminMobile: '+923005559900',
        manualPaymentRef: 'IBFT-112233',
        amountPaidPkr: 25000,
      }),
    });
    expect(provBRes.status).toBe(201);
    tenantBId = provBRes.data.tenant.tenantId;

    const bToken = await getAdminAuth().createCustomToken(provBRes.data.tenant.superAdminUid, {
      tenantId: tenantBId,
      role: 'super_admin',
      memberStatus: 'active',
    });
    tenantBAdminToken = await exchangeCustomTokenForIdToken(bToken);
  });

  it('4. Super Admin creates departments & role users; Department Manager view hides salary/CNIC/phone', async () => {
    const deptRes = await api<{ ok: boolean; department: { id: string } }>('/api/v1/org/departments', superAdminToken, {
      method: 'POST',
      body: JSON.stringify({ name: 'Engineering', code: 'ENG' }),
    });
    expect(deptRes.status).toBe(201);
    departmentId = deptRes.data.department.id;

    const otherDeptRes = await api<{ ok: boolean; department: { id: string } }>('/api/v1/org/departments', superAdminToken, {
      method: 'POST',
      body: JSON.stringify({ name: 'Sales', code: 'SLS' }),
    });
    expect(otherDeptRes.status).toBe(201);
    otherDeptId = otherDeptRes.data.department.id;

    const empRes = await api<{ ok: boolean; employee: { id: string; uid: string } }>(
      '/api/v1/org/employees',
      superAdminToken,
      {
        method: 'POST',
        body: JSON.stringify({
          fullName: 'Ayesha Siddiqui',
          mobileNumber: '+923214445566',
          cnicNumber: '42101-9876543-2',
          departmentId,
          role: 'employee',
          shiftType: 'flexi',
          basicSalaryPkr: 120000,
          houseAllowancePkr: 20000,
          medicalAllowancePkr: 10000,
        }),
      }
    );
    expect(empRes.status).toBe(201);
    employeeUid = empRes.data.employee.uid;

    const empCustomToken = await getAdminAuth().createCustomToken(employeeUid, {
      tenantId,
      role: 'employee',
      memberStatus: 'active',
    });
    employeeToken = await exchangeCustomTokenForIdToken(empCustomToken);

    // Create Department Manager (Engineering), Finance Approver, and HR Admin
    const mgrRes = await api<{ ok: boolean; employee: { uid: string } }>('/api/v1/org/employees', superAdminToken, {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Bilal Qureshi',
        mobileNumber: '+923214445577',
        cnicNumber: '42101-1122334-1',
        departmentId,
        role: 'department_manager',
        shiftType: 'fixed',
        basicSalaryPkr: 180000,
      }),
    });
    expect(mgrRes.status).toBe(201);
    deptMgrToken = await exchangeCustomTokenForIdToken(
      await getAdminAuth().createCustomToken(mgrRes.data.employee.uid, { tenantId, role: 'department_manager', memberStatus: 'active' })
    );

    const finRes = await api<{ ok: boolean; employee: { uid: string } }>('/api/v1/org/employees', superAdminToken, {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Kamran Raza',
        mobileNumber: '+923214445588',
        departmentId: otherDeptId,
        role: 'finance_approver',
        shiftType: 'fixed',
        basicSalaryPkr: 210000,
        approvalLimitPkr: 500000,
      }),
    });
    expect(finRes.status).toBe(201);
    financeToken = await exchangeCustomTokenForIdToken(
      await getAdminAuth().createCustomToken(finRes.data.employee.uid, { tenantId, role: 'finance_approver', memberStatus: 'active' })
    );

    const hrRes = await api<{ ok: boolean; employee: { uid: string } }>('/api/v1/org/employees', superAdminToken, {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Sana Tariq',
        mobileNumber: '+923214445599',
        departmentId: otherDeptId,
        role: 'hr_admin',
        shiftType: 'fixed',
        basicSalaryPkr: 150000,
      }),
    });
    expect(hrRes.status).toBe(201);
    hrToken = await exchangeCustomTokenForIdToken(
      await getAdminAuth().createCustomToken(hrRes.data.employee.uid, { tenantId, role: 'hr_admin', memberStatus: 'active' })
    );

    // Department Manager lists team employees -> salary, CNIC, and phoneMasked MUST be stripped
    const mgrList = await api<{ employees: Array<Record<string, unknown>> }>('/api/v1/org/employees', deptMgrToken);
    expect(mgrList.status).toBe(200);
    expect(mgrList.data.employees.length).toBeGreaterThanOrEqual(2);
    for (const row of mgrList.data.employees) {
      expect(row.departmentId).toBe(departmentId);
      expect(row.basicSalaryPkr).toBeUndefined();
      expect(row.houseAllowancePkr).toBeUndefined();
      expect(row.medicalAllowancePkr).toBeUndefined();
      expect(row.cnicMasked).toBeUndefined();
      expect(row.phoneMasked).toBeUndefined();
    }

    // Invalid file storagePath traversal or cross-tenant path is rejected
    const badPath = await api<{ error: string }>('/api/v1/org/files', employeeToken, {
      method: 'POST',
      body: JSON.stringify({
        category: 'resume',
        fileName: 'cv.pdf',
        storagePath: `tenants/${tenantBId}/secret.pdf`,
      }),
    });
    expect(badPath.status).toBe(400);
    expect(badPath.data.error).toBe('INVALID_STORAGE_PATH');
  });

  it('5. Attendance check-in/out, correction validation & HR approval, Leave Manager workflow, Payroll & PF ledger integrity', async () => {
    const checkin = await api<{ ok: boolean }>('/api/v1/attendance/check-in', employeeToken, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    expect(checkin.status).toBe(201);

    const checkout = await api<{ ok: boolean }>('/api/v1/attendance/check-out', employeeToken, {
      method: 'POST',
    });
    expect(checkout.status).toBe(200);

    // Invalid date correction rejected cleanly
    const badCorr = await api<{ error: string }>('/api/v1/attendance/corrections', employeeToken, {
      method: 'POST',
      body: JSON.stringify({ date: 'bad/date', reason: 'Forgot punch' }),
    });
    expect(badCorr.status).toBe(400);
    expect(badCorr.data.error).toBe('INVALID_CORRECTION');

    // Valid correction submitted and approved by HR Admin
    const corr = await api<{ ok: boolean; attendanceId: string }>('/api/v1/attendance/corrections', employeeToken, {
      method: 'POST',
      body: JSON.stringify({
        date: '2026-11-10',
        requestedCheckInTime: '09:05',
        requestedCheckOutTime: '18:05',
        reason: 'Biometric terminal offline',
      }),
    });
    expect(corr.status).toBe(201);

    const corrApprove = await api<{ ok: boolean; decision: string }>(
      `/api/v1/attendance/corrections/${corr.data.attendanceId}/decision`,
      hrToken,
      { method: 'PATCH', body: JSON.stringify({ decision: 'approved' }) }
    );
    expect(corrApprove.status).toBe(200);
    expect(corrApprove.data.decision).toBe('approved');

    // Employee applies leave & verifies overlap rejection
    const lv1 = await api<{ ok: boolean; request: { id: string } }>('/api/v1/leave/requests', employeeToken, {
      method: 'POST',
      body: JSON.stringify({
        category: 'annual',
        startDate: '2026-12-15',
        endDate: '2026-12-16',
        reason: 'Personal travel',
      }),
    });
    expect(lv1.status).toBe(201);

    const lvOverlap = await api<{ error: string }>('/api/v1/leave/requests', employeeToken, {
      method: 'POST',
      body: JSON.stringify({
        category: 'casual',
        startDate: '2026-12-16',
        endDate: '2026-12-17',
        reason: 'Overlap test',
      }),
    });
    expect(lvOverlap.status).toBe(409);
    expect(lvOverlap.data.error).toBe('LEAVE_OVERLAP_DETECTED');

    // Employee cannot approve own leave
    const selfApprove = await api('/api/v1/leave/requests/' + lv1.data.request.id + '/decision', employeeToken, {
      method: 'PATCH',
      body: JSON.stringify({ decision: 'approved' }),
    });
    expect(selfApprove.status).toBe(403);

    // Department Manager approves team leave
    const approveLv = await api<{ ok: boolean }>(
      `/api/v1/leave/requests/${lv1.data.request.id}/decision`,
      deptMgrToken,
      { method: 'PATCH', body: JSON.stringify({ decision: 'approved' }) }
    );
    expect(approveLv.status).toBe(200);

    // Finance Approver runs payroll & duplicate month run is locked
    const payroll1 = await api<{ ok: boolean; totalNetPkr: number }>('/api/v1/payroll/runs', financeToken, {
      method: 'POST',
      body: JSON.stringify({ month: '2026-11', overtimeHourlyRatePkr: 500 }),
    });
    expect(payroll1.status).toBe(201);
    expect(payroll1.data.totalNetPkr).toBeGreaterThan(0);

    const payrollDup = await api<{ error: string }>('/api/v1/payroll/runs', financeToken, {
      method: 'POST',
      body: JSON.stringify({ month: '2026-11' }),
    });
    expect(payrollDup.status).toBe(409);
    expect(payrollDup.data.error).toBe('DUPLICATE_PAYROLL_RUN_LOCKED');

    // Employee reads own payslip
    const slips = await api<{ payslips: Array<{ month: string; netPayablePkr: number }> }>('/api/v1/payroll/payslips', employeeToken);
    expect(slips.status).toBe(200);
    expect(slips.data.payslips.length).toBe(1);
    expect(slips.data.payslips[0].month).toBe('2026-11');

    // PF ledger received exactly 1 monthly contribution (no duplicate)
    const pfLed = await api<{ ledger: Array<{ type: string; closingBalancePkr: number }> }>('/api/v1/pf/ledger', employeeToken);
    expect(pfLed.status).toBe(200);
    expect(pfLed.data.ledger.length).toBe(1);
    expect(pfLed.data.ledger[0].closingBalancePkr).toBeGreaterThan(0);

    // Training requires mandatory absence reason when absent
    const trn = await api<{ ok: boolean; training: { id: string } }>('/api/v1/ops/trainings', hrToken, {
      method: 'POST',
      body: JSON.stringify({ title: 'PDPA & Security', sessionDate: '2026-12-05' }),
    });
    expect(trn.status).toBe(201);

    const missingReason = await api<{ error: string }>(
      `/api/v1/ops/trainings/${trn.data.training.id}/attendance`,
      employeeToken,
      { method: 'POST', body: JSON.stringify({ attendanceStatus: 'absent', absenceReason: '' }) }
    );
    expect(missingReason.status).toBe(400);
    expect(missingReason.data.error).toBe('ABSENCE_REASON_MANDATORY');
  });

  it('6. Notification preferences, FCM token registration, mark-all-read & approval scoping work end-to-end', async () => {
    const savePrefs = await api<{ ok: boolean; preferences: { whatsappEnabled: boolean } }>(
      '/api/v1/ops/notifications/preferences',
      employeeToken,
      {
        method: 'PUT',
        body: JSON.stringify({ inAppEnabled: true, pushEnabled: true, whatsappEnabled: false }),
      }
    );
    expect(savePrefs.status).toBe(200);
    expect(savePrefs.data.preferences.whatsappEnabled).toBe(false);

    const regFcm = await api<{ ok: boolean; registeredCount: number }>('/api/v1/ops/notifications/fcm-token', employeeToken, {
      method: 'POST',
      body: JSON.stringify({ token: 'fcm_emulator_token_1234567890_abcdef' }),
    });
    expect(regFcm.status).toBe(200);
    expect(regFcm.data.registeredCount).toBe(1);

    const getPrefs = await api<{ preferences: { fcmTokenCount: number; whatsappEnabled: boolean } }>(
      '/api/v1/ops/notifications/preferences',
      employeeToken
    );
    expect(getPrefs.status).toBe(200);
    expect(getPrefs.data.preferences.fcmTokenCount).toBe(1);
    expect(getPrefs.data.preferences.whatsappEnabled).toBe(false);

    const markAll = await api<{ ok: boolean; markedCount: number }>('/api/v1/ops/notifications/mark-all-read', employeeToken, {
      method: 'POST',
    });
    expect(markAll.status).toBe(200);
    expect(markAll.data.markedCount).toBeGreaterThanOrEqual(1);
  });

  it('7. Meta WhatsApp Webhook verifies HMAC-SHA256 signatures and records delivery statuses server-side', async () => {
    const webhookPayload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                statuses: [
                  {
                    id: 'wamid.test.delivery.001',
                    status: 'delivered',
                    timestamp: '1795900000',
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const sig = process.env.WHATSAPP_APP_SECRET
      ? `sha256=${crypto.createHmac('sha256', process.env.WHATSAPP_APP_SECRET).update(Buffer.from(webhookPayload, 'utf8')).digest('hex')}`
      : undefined;

    const webhookRes = await api<{ ok: boolean; processedStatuses: number }>('/api/v1/webhooks/whatsapp', undefined, {
      method: 'POST',
      headers: sig ? { 'x-hub-signature-256': sig } : {},
      body: webhookPayload,
    });
    expect(webhookRes.status).toBe(200);
    expect(webhookRes.data.ok).toBe(true);
    expect(webhookRes.data.processedStatuses).toBe(1);

    const docSnap = await getAdminDb().collection('whatsappDeliveries').doc('wamid.test.delivery.001').get();
    expect(docSnap.exists).toBe(true);
    expect(docSnap.data()?.status).toBe('delivered');
  });

  it('8. Subscription expiry past grace period blocks API access and OTP verification', async () => {
    const db = getAdminDb();
    await db.collection('tenants').doc(tenantBId).update({
      subscriptionExpiresAt: Timestamp.fromMillis(Date.now() - 10 * 86400_000),
      gracePeriodDays: 2,
    });

    const expiredAccess = await api<{ error: string }>('/api/v1/org/employees', tenantBAdminToken);
    expect(expiredAccess.status).toBe(403);
    expect(expiredAccess.data.error).toBe('FORBIDDEN_TENANT_SUBSCRIPTION_EXPIRED');

    // Verify OTP login is also rejected for expired tenant
    const bPhone = '+923005559900';
    const bPhoneHash = hashPhoneLookup(bPhone);
    const identitySnap = await db.collection('phoneIdentities').doc(bPhoneHash).get();
    const bUid = identitySnap.data()?.uid as string;
    await db.collection('otpChallenges').doc('chl_expired_tenant').set({
      challengeId: 'chl_expired_tenant',
      phoneHash: bPhoneHash,
      uid: bUid,
      tenantId: tenantBId,
      otpHash: hashOtp(bPhone, '135790'),
      attempts: 0,
      maxAttempts: 5,
      status: 'pending',
      expiresAt: Timestamp.fromMillis(Date.now() + 300_000),
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    const otpExpired = await verifyOtpChallenge(bPhone, '135790');
    expect(otpExpired.ok).toBe(false);
    expect(otpExpired.statusCode).toBe(403);
    expect(otpExpired.code).toBe('SUBSCRIPTION_EXPIRED');
  });

  it('9. Logout revokes Firebase refresh tokens and rejects subsequent calls with revoked ID token', async () => {
    const logoutRes = await api<{ ok: boolean }>('/api/v1/auth/logout', employeeToken, {
      method: 'POST',
    });
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.data.ok).toBe(true);

    // Wait briefly so authTime < tokensValidAfterTime is guaranteed across 1s JWT precision
    await new Promise((r) => setTimeout(r, 1100));

    // Re-check with revoked token — must fail 401
    const afterLogout = await api<{ error: string }>('/api/v1/auth/session', employeeToken);
    expect(afterLogout.status).toBe(401);
    expect(afterLogout.data.error).toBe('INVALID_OR_REVOKED_TOKEN');
  });
});
