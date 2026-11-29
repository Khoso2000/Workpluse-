import crypto from 'node:crypto';
import { Router } from 'express';
import { Timestamp } from 'firebase-admin/firestore';
import { requireAuth, requirePlatformOwner, type AuthenticatedRequest } from '../middleware/auth.ts';
import {
  AdminServiceUnavailableError,
  getAdminAuth,
  getAdminDb,
  isFirebasePermissionOrIamError,
} from '../services/firebaseAdmin.ts';
import { hashPhoneLookup, normalizePhoneE164 } from '../services/whatsappOtp.ts';
import { SUBSCRIPTION_TIERS, type SubscriptionPlanCode } from '../types/domain.ts';

export const platformRouter = Router();

platformRouter.use(requireAuth, requirePlatformOwner);

function handlePlatformError(res: import('express').Response, err: unknown, fallbackMessage: string) {
  if (err instanceof AdminServiceUnavailableError) {
    res.status(err.statusCode).json({ error: err.code, message: err.message });
    return;
  }
  if (isFirebasePermissionOrIamError(err)) {
    res.status(503).json({
      error: 'FIREBASE_ADMIN_IAM_REQUIRED',
      message: 'Server-side Firestore IAM role is required to perform Platform Owner actions.',
    });
    return;
  }
  res.status(500).json({ error: 'PLATFORM_OPERATION_FAILED', message: fallbackMessage });
}

function toIso(ts: unknown): string {
  if (ts instanceof Timestamp) return ts.toDate().toISOString();
  if (typeof ts === 'string') return ts;
  return '';
}

platformRouter.get('/overview', async (_req, res) => {
  try {
    const db = getAdminDb();
    const [tenantsSnap, subsSnap, logsSnap] = await Promise.all([
      db.collection('tenants').get(),
      db.collection('platformSubscriptions').orderBy('createdAt', 'desc').limit(50).get(),
      db.collection('platformAuditLogs').orderBy('createdAt', 'desc').limit(25).get(),
    ]);

    const tenants = tenantsSnap.docs.map((d) => d.data());
    const activeCompanies = tenants.filter((t) => t.status === 'active').length;
    const suspendedCompanies = tenants.filter((t) => t.status === 'suspended').length;
    const inactiveCompanies = tenants.filter((t) => t.status === 'inactive').length;

    const totalUsersEstimate = tenants.reduce(
      (sum, t) => sum + (typeof t.activeMemberCount === 'number' ? t.activeMemberCount : 1),
      0
    );

    const activeSubscriptions = subsSnap.docs.filter((d) => d.data().status === 'active').length;
    const verifiedRevenuePkr = subsSnap.docs.reduce((sum, d) => {
      const data = d.data();
      return data.paymentStatus === 'verified' && typeof data.amountPaidPkr === 'number'
        ? sum + data.amountPaidPkr
        : sum;
    }, 0);

    res.json({
      totalCompanies: tenants.length,
      activeCompanies,
      suspendedCompanies,
      inactiveCompanies,
      activeSubscriptions,
      totalPlatformUsers: totalUsersEstimate,
      verifiedRevenuePkr,
      recentAuditCount: logsSnap.size,
    });
  } catch (err) {
    handlePlatformError(res, err, 'Failed to load platform overview.');
  }
});

platformRouter.get('/tenants', async (_req, res) => {
  try {
    const db = getAdminDb();
    const snap = await db.collection('tenants').orderBy('createdAt', 'desc').limit(200).get();
    const tenants = snap.docs.map((d) => {
      const data = d.data();
      return {
        tenantId: d.id,
        name: data.name || '',
        slug: data.slug || '',
        ntnNumber: data.ntnNumber || '',
        plan: data.plan || 'free_trial',
        status: data.status || 'active',
        employeeLimit: data.employeeLimit || 15,
        storageLimitMb: data.storageLimitMb || 512,
        activeMemberCount: data.activeMemberCount || 1,
        superAdminName: data.superAdminName || '',
        superAdminPhoneMasked: data.superAdminPhoneMasked || '',
        subscriptionExpiresAt: toIso(data.subscriptionExpiresAt),
        gracePeriodDays: data.gracePeriodDays ?? 7,
        createdAt: toIso(data.createdAt),
      };
    });
    res.json({ tenants });
  } catch (err) {
    handlePlatformError(res, err, 'Failed to list tenant companies.');
  }
});

platformRouter.post('/tenants', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const body = req.body as {
    companyName?: string;
    slug?: string;
    ntnNumber?: string;
    planCode?: SubscriptionPlanCode;
    durationMonths?: number;
    gracePeriodDays?: number;
    superAdminName?: string;
    superAdminMobile?: string;
    manualPaymentRef?: string;
    amountPaidPkr?: number;
  };

  const companyName = typeof body.companyName === 'string' ? body.companyName.trim() : '';
  const rawSlug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
  const slug = rawSlug.replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
  const planCode = body.planCode || 'free_trial';
  const durationMonths = Number(body.durationMonths || 1);
  const gracePeriodDays = Number(body.gracePeriodDays ?? 7);
  const superAdminName = typeof body.superAdminName === 'string' ? body.superAdminName.trim() : '';
  const normalizedPhone = normalizePhoneE164(body.superAdminMobile || '');

  const tier = SUBSCRIPTION_TIERS.find((t) => t.code === planCode);

  if (companyName.length < 2 || slug.length < 2 || !tier || superAdminName.length < 2 || !normalizedPhone) {
    res.status(400).json({
      error: 'INVALID_TENANT_PROVISIONING_PAYLOAD',
      message:
        'Provide valid companyName, slug, subscription planCode, superAdminName, and Pakistani/E.164 mobile number.',
    });
    return;
  }

  if (!Number.isFinite(durationMonths) || durationMonths < 1 || durationMonths > 36) {
    res.status(400).json({
      error: 'INVALID_DURATION',
      message: 'Subscription duration must be between 1 and 36 months.',
    });
    return;
  }

  try {
    const db = getAdminDb();
    const auth = getAdminAuth();
    const phoneKey = hashPhoneLookup(normalizedPhone);

    const existingPhoneSnap = await db.collection('phoneIdentities').doc(phoneKey).get();
    if (existingPhoneSnap.exists) {
      res.status(409).json({
        error: 'PHONE_ALREADY_REGISTERED',
        message: 'The Super Admin mobile number is already bound to an active WorkPulse account.',
      });
      return;
    }

    const existingSlugSnap = await db.collection('tenants').where('slug', '==', slug).limit(1).get();
    if (!existingSlugSnap.empty) {
      res.status(409).json({
        error: 'TENANT_SLUG_TAKEN',
        message: 'Company workspace slug is already registered.',
      });
      return;
    }

    const tenantId = `ten_${slug.replace(/-/g, '_').slice(0, 24)}_${crypto.randomBytes(3).toString('hex')}`;
    const superAdminUid = `usr_${crypto.randomBytes(8).toString('hex')}`;
    const superAdminEmpId = `emp_${crypto.randomBytes(6).toString('hex')}`;
    const subscriptionId = `sub_${crypto.randomBytes(8).toString('hex')}`;
    const auditId = crypto.randomUUID();
    const nowMs = Date.now();
    const nowTs = Timestamp.fromMillis(nowMs);
    const expiresMs =
      planCode === 'free_trial'
        ? nowMs + tier.trialDays * 86400_000
        : nowMs + durationMonths * 30 * 86400_000;
    const expiresTs = Timestamp.fromMillis(expiresMs);

    // Ensure Firebase Auth user exists (creates identity cleanly without email/password)
    try {
      await auth.getUser(superAdminUid);
    } catch {
      await auth.createUser({
        uid: superAdminUid,
        displayName: superAdminName,
        phoneNumber: normalizedPhone,
        disabled: false,
      });
    }

    const maskedPhone = `${normalizedPhone.slice(0, 5)}****${normalizedPhone.slice(-3)}`;
    const amountPaidPkr = typeof body.amountPaidPkr === 'number' && body.amountPaidPkr >= 0 ? body.amountPaidPkr : 0;
    const hasManualPayment = Boolean(body.manualPaymentRef && body.manualPaymentRef.trim());

    await db.runTransaction(async (tx) => {
      const tenantRef = db.collection('tenants').doc(tenantId);
      tx.set(tenantRef, {
        tenantId,
        name: companyName,
        slug,
        ntnNumber: typeof body.ntnNumber === 'string' ? body.ntnNumber.trim() : '',
        status: 'active',
        plan: planCode,
        employeeLimit: tier.employeeLimit,
        storageLimitMb: tier.storageLimitMb,
        activeMemberCount: 1,
        superAdminUid,
        superAdminName,
        superAdminPhoneMasked: maskedPhone,
        currency: 'PKR',
        timezone: 'Asia/Karachi',
        language: 'en',
        subscriptionExpiresAt: expiresTs,
        gracePeriodDays,
        createdAt: nowTs,
        updatedAt: nowTs,
        createdBy: actor.uid,
      });

      tx.set(db.collection('phoneIdentities').doc(phoneKey), {
        phoneHash: phoneKey,
        uid: superAdminUid,
        tenantId,
        status: 'active',
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      tx.set(tenantRef.collection('members').doc(superAdminUid), {
        tenantId,
        uid: superAdminUid,
        employeeId: superAdminEmpId,
        displayName: superAdminName,
        role: 'super_admin',
        status: 'active',
        approvalLimitPkr: 10000000,
        createdAt: nowTs,
        updatedAt: nowTs,
        createdBy: actor.uid,
      });

      tx.set(tenantRef.collection('employees').doc(superAdminEmpId), {
        tenantId,
        employeeId: superAdminEmpId,
        employeeCode: 'WP-0001',
        uid: superAdminUid,
        fullName: superAdminName,
        phoneMasked: maskedPhone,
        shiftType: 'fixed',
        shiftId: 'shift_fixed',
        basicSalaryPkr: 0,
        status: 'active',
        joinedAt: nowTs,
        createdAt: nowTs,
        updatedAt: nowTs,
        createdBy: actor.uid,
      });

      // Default Fixed & Flexi shifts
      tx.set(tenantRef.collection('shifts').doc('shift_fixed'), {
        tenantId,
        shiftId: 'shift_fixed',
        name: 'Standard Fixed Shift',
        mode: 'fixed',
        startTime: '09:00',
        endTime: '17:45',
        requiredMinutes: 525,
        graceMinutes: 15,
        status: 'active',
        createdAt: nowTs,
        updatedAt: nowTs,
        createdBy: actor.uid,
      });

      tx.set(tenantRef.collection('shifts').doc('shift_flexi'), {
        tenantId,
        shiftId: 'shift_flexi',
        name: 'Flexi Window (9h)',
        mode: 'flexi',
        windowStart: '09:00',
        windowEnd: '10:30',
        requiredMinutes: 540,
        status: 'active',
        createdAt: nowTs,
        updatedAt: nowTs,
        createdBy: actor.uid,
      });

      // Default leave & PF policies
      tx.set(tenantRef.collection('leavePolicies').doc('default'), {
        tenantId,
        policyId: 'default',
        annualQuota: 14,
        sickQuota: 10,
        casualQuota: 10,
        allowHalfDay: true,
        allowUnpaid: true,
        createdAt: nowTs,
        updatedAt: nowTs,
        createdBy: actor.uid,
      });

      tx.set(tenantRef.collection('pfPolicies').doc('default'), {
        tenantId,
        policyId: 'default',
        enabled: true,
        employeeContributionPct: 8.33,
        employerContributionPct: 8.33,
        vestingMonths: 36,
        maxLoanPctOfVested: 70,
        createdAt: nowTs,
        updatedAt: nowTs,
        createdBy: actor.uid,
      });

      tx.set(tenantRef.collection('settings').doc('company'), {
        tenantId,
        companyName,
        timezone: 'Asia/Karachi',
        currency: 'PKR',
        geofenceEnabled: false,
        geofenceRadiusMeters: 250,
        selfieRequired: false,
        createdAt: nowTs,
        updatedAt: nowTs,
        createdBy: actor.uid,
      });

      tx.set(db.collection('platformSubscriptions').doc(subscriptionId), {
        subscriptionId,
        tenantId,
        companyName,
        planCode,
        billingCycle: durationMonths >= 12 ? 'annual' : 'monthly',
        durationMonths,
        employeeLimit: tier.employeeLimit,
        storageLimitMb: tier.storageLimitMb,
        amountPaidPkr,
        paymentMethod: hasManualPayment ? 'manual_bank_transfer' : 'trial_or_pending',
        paymentReference: body.manualPaymentRef?.trim() || '',
        paymentStatus: planCode === 'free_trial' ? 'trial' : hasManualPayment ? 'verified' : 'pending_manual_verification',
        status: 'active',
        startsAt: nowTs,
        expiresAt: expiresTs,
        gracePeriodDays,
        createdAt: nowTs,
        updatedAt: nowTs,
        createdBy: actor.uid,
      });

      tx.set(db.collection('platformAuditLogs').doc(auditId), {
        logId: auditId,
        actorUid: actor.uid,
        action: 'TENANT_PROVISIONED',
        targetType: 'tenant',
        targetId: tenantId,
        metadata: {
          companyName,
          planCode,
          durationMonths,
          superAdminUid,
        },
        createdAt: nowTs,
      });
    });

    res.status(201).json({
      ok: true,
      tenant: {
        tenantId,
        name: companyName,
        slug,
        plan: planCode,
        status: 'active',
        superAdminUid,
        subscriptionExpiresAt: expiresTs.toDate().toISOString(),
      },
    });
  } catch (err) {
    handlePlatformError(res, err, 'Failed to provision new tenant company.');
  }
});

platformRouter.patch('/tenants/:tenantId/status', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const { tenantId } = req.params;
  const status = req.body?.status;
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';

  if (!['active', 'suspended', 'inactive'].includes(status)) {
    res.status(400).json({ error: 'INVALID_STATUS', message: 'Status must be active, suspended, or inactive.' });
    return;
  }

  try {
    const db = getAdminDb();
    const tenantRef = db.collection('tenants').doc(tenantId);
    const snap = await tenantRef.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'TENANT_NOT_FOUND', message: 'Company workspace not found.' });
      return;
    }

    const nowTs = Timestamp.now();
    const auditId = crypto.randomUUID();

    await db.runTransaction(async (tx) => {
      tx.update(tenantRef, { status, updatedAt: nowTs });
      tx.set(db.collection('platformAuditLogs').doc(auditId), {
        logId: auditId,
        actorUid: actor.uid,
        action: `TENANT_STATUS_${status.toUpperCase()}`,
        targetType: 'tenant',
        targetId: tenantId,
        metadata: { previousStatus: snap.data()?.status, nextStatus: status, reason },
        createdAt: nowTs,
      });
    });

    res.json({ ok: true, tenantId, status });
  } catch (err) {
    handlePlatformError(res, err, 'Failed to update company status.');
  }
});

platformRouter.patch('/tenants/:tenantId/subscription', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const { tenantId } = req.params;
  const { planCode, durationMonths, amountPaidPkr, manualPaymentRef, gracePeriodDays } = req.body as {
    planCode?: SubscriptionPlanCode;
    durationMonths?: number;
    amountPaidPkr?: number;
    manualPaymentRef?: string;
    gracePeriodDays?: number;
  };

  const tier = SUBSCRIPTION_TIERS.find((t) => t.code === planCode);
  const months = Number(durationMonths || 1);
  if (!tier || !Number.isFinite(months) || months < 1 || months > 36) {
    res.status(400).json({ error: 'INVALID_SUBSCRIPTION_UPDATE', message: 'Invalid plan or duration.' });
    return;
  }

  try {
    const db = getAdminDb();
    const tenantRef = db.collection('tenants').doc(tenantId);
    const snap = await tenantRef.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'TENANT_NOT_FOUND', message: 'Company workspace not found.' });
      return;
    }

    const nowMs = Date.now();
    const nowTs = Timestamp.fromMillis(nowMs);
    const expiresTs = Timestamp.fromMillis(nowMs + months * 30 * 86400_000);
    const subId = `sub_${crypto.randomBytes(8).toString('hex')}`;
    const auditId = crypto.randomUUID();
    const paid = typeof amountPaidPkr === 'number' && amountPaidPkr >= 0 ? amountPaidPkr : 0;
    const ref = typeof manualPaymentRef === 'string' ? manualPaymentRef.trim() : '';

    await db.runTransaction(async (tx) => {
      tx.update(tenantRef, {
        plan: tier.code,
        employeeLimit: tier.employeeLimit,
        storageLimitMb: tier.storageLimitMb,
        subscriptionExpiresAt: expiresTs,
        gracePeriodDays: typeof gracePeriodDays === 'number' ? gracePeriodDays : snap.data()?.gracePeriodDays ?? 7,
        updatedAt: nowTs,
      });

      tx.set(db.collection('platformSubscriptions').doc(subId), {
        subscriptionId: subId,
        tenantId,
        companyName: snap.data()?.name || tenantId,
        planCode: tier.code,
        billingCycle: months >= 12 ? 'annual' : 'monthly',
        durationMonths: months,
        employeeLimit: tier.employeeLimit,
        storageLimitMb: tier.storageLimitMb,
        amountPaidPkr: paid,
        paymentMethod: ref ? 'manual_bank_transfer' : 'manual_adjustment',
        paymentReference: ref,
        paymentStatus: ref && paid > 0 ? 'verified' : 'pending_manual_verification',
        status: 'active',
        startsAt: nowTs,
        expiresAt: expiresTs,
        gracePeriodDays: typeof gracePeriodDays === 'number' ? gracePeriodDays : 7,
        createdAt: nowTs,
        updatedAt: nowTs,
        createdBy: actor.uid,
      });

      tx.set(db.collection('platformAuditLogs').doc(auditId), {
        logId: auditId,
        actorUid: actor.uid,
        action: 'TENANT_SUBSCRIPTION_UPDATED',
        targetType: 'platformSubscription',
        targetId: subId,
        metadata: { tenantId, planCode: tier.code, durationMonths: months, amountPaidPkr: paid, paymentReference: ref },
        createdAt: nowTs,
      });
    });

    res.json({ ok: true, subscriptionId: subId, expiresAt: expiresTs.toDate().toISOString() });
  } catch (err) {
    handlePlatformError(res, err, 'Failed to update subscription plan.');
  }
});

platformRouter.get('/subscriptions', async (_req, res) => {
  try {
    const db = getAdminDb();
    const snap = await db.collection('platformSubscriptions').orderBy('createdAt', 'desc').limit(100).get();
    const subscriptions = snap.docs.map((d) => {
      const data = d.data();
      return {
        subscriptionId: d.id,
        tenantId: data.tenantId,
        companyName: data.companyName,
        planCode: data.planCode,
        durationMonths: data.durationMonths,
        amountPaidPkr: data.amountPaidPkr || 0,
        paymentMethod: data.paymentMethod || 'manual_bank_transfer',
        paymentReference: data.paymentReference || '',
        paymentStatus: data.paymentStatus || 'pending_manual_verification',
        status: data.status || 'active',
        expiresAt: toIso(data.expiresAt),
        createdAt: toIso(data.createdAt),
      };
    });
    res.json({ subscriptions });
  } catch (err) {
    handlePlatformError(res, err, 'Failed to load subscription records.');
  }
});

platformRouter.get('/audit-logs', async (_req, res) => {
  try {
    const db = getAdminDb();
    const snap = await db.collection('platformAuditLogs').orderBy('createdAt', 'desc').limit(100).get();
    const logs = snap.docs.map((d) => {
      const data = d.data();
      return {
        logId: d.id,
        actorUid: data.actorUid,
        action: data.action,
        targetType: data.targetType,
        targetId: data.targetId,
        metadata: data.metadata || {},
        createdAt: toIso(data.createdAt),
      };
    });
    res.json({ logs });
  } catch (err) {
    handlePlatformError(res, err, 'Failed to load platform audit logs.');
  }
});

platformRouter.get('/settings', async (_req, res) => {
  try {
    const db = getAdminDb();
    const snap = await db.collection('platformSettings').doc('global').get();
    res.json({
      settings: snap.exists
        ? snap.data()
        : {
            defaultTimezone: 'Asia/Karachi',
            defaultCurrency: 'PKR',
            supportedLanguages: ['en', 'ur'],
            defaultGracePeriodDays: 7,
            allowPublicSignup: false,
            whatsappIntegrationMode: 'cloud_api_v21',
          },
    });
  } catch (err) {
    handlePlatformError(res, err, 'Failed to read platform settings.');
  }
});

platformRouter.put('/settings', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const body = req.body as {
    defaultGracePeriodDays?: number;
    supportEmail?: string;
    supportWhatsApp?: string;
  };

  try {
    const db = getAdminDb();
    const nowTs = Timestamp.now();
    const payload = {
      defaultTimezone: 'Asia/Karachi',
      defaultCurrency: 'PKR',
      supportedLanguages: ['en', 'ur'],
      allowPublicSignup: false,
      defaultGracePeriodDays: Number(body.defaultGracePeriodDays ?? 7),
      supportEmail: typeof body.supportEmail === 'string' ? body.supportEmail.trim() : '',
      supportWhatsApp: typeof body.supportWhatsApp === 'string' ? body.supportWhatsApp.trim() : '',
      updatedAt: nowTs,
      updatedBy: actor.uid,
    };
    await db.collection('platformSettings').doc('global').set(payload, { merge: true });
    await db.collection('platformAuditLogs').doc(crypto.randomUUID()).set({
      actorUid: actor.uid,
      action: 'PLATFORM_SETTINGS_UPDATED',
      targetType: 'platformSettings',
      targetId: 'global',
      createdAt: nowTs,
    });
    res.json({ ok: true, settings: payload });
  } catch (err) {
    handlePlatformError(res, err, 'Failed to save platform settings.');
  }
});
