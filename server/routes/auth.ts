import crypto from 'node:crypto';
import { Router } from 'express';
import { Timestamp } from 'firebase-admin/firestore';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { createRateLimiter } from '../middleware/security.ts';
import { getAdminAuth, getAdminDb } from '../services/firebaseAdmin.ts';
import { requestOtpChallenge, verifyOtpChallenge } from '../services/whatsappOtp.ts';

export const authRouter = Router();

const otpLimiter = createRateLimiter(8, 60_000);

authRouter.post('/otp/request', otpLimiter, async (req, res) => {
  const mobile = typeof req.body?.mobileNumber === 'string' ? req.body.mobileNumber : '';
  const result = await requestOtpChallenge(mobile);

  res.status(result.statusCode).json({
    ok: result.ok,
    code: result.code,
    message: result.message,
    pendingConfiguration: Boolean(result.pendingConfiguration),
    expiresInSeconds: result.expiresInSeconds,
    resendCooldownSeconds: result.resendCooldownSeconds,
  });
});

authRouter.post('/otp/verify', otpLimiter, async (req, res) => {
  const mobile = typeof req.body?.mobileNumber === 'string' ? req.body.mobileNumber : '';
  const otp = typeof req.body?.otp === 'string' ? req.body.otp : '';
  const result = await verifyOtpChallenge(mobile, otp);

  res.status(result.statusCode).json({
    ok: result.ok,
    code: result.code,
    message: result.message,
    customToken: result.customToken,
    session: result.session,
  });
});

authRouter.get('/session', requireAuth, async (req: AuthenticatedRequest, res) => {
  const actor = req.actor;
  if (!actor) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'No active session.' });
    return;
  }

  try {
    const db = getAdminDb();
    let tenantName: string | null = null;
    let tenantPlan: string | null = null;
    let tenantStatus: string | null = null;
    let displayName: string | null = null;

    if (actor.isPlatformOwner) {
      const adminSnap = await db.collection('platformAdmins').doc(actor.uid).get();
      displayName = (adminSnap.data()?.displayName as string) || 'Platform Owner';
    } else if (actor.tenantId) {
      const [tenantSnap, memberSnap] = await Promise.all([
        db.collection('tenants').doc(actor.tenantId).get(),
        db.collection('tenants').doc(actor.tenantId).collection('members').doc(actor.uid).get(),
      ]);
      tenantName = (tenantSnap.data()?.name as string) || actor.tenantId;
      tenantPlan = (tenantSnap.data()?.plan as string) || 'starter';
      tenantStatus = (tenantSnap.data()?.status as string) || 'active';
      displayName = (memberSnap.data()?.displayName as string) || null;
    }

    res.json({
      authenticated: true,
      uid: actor.uid,
      tenantId: actor.tenantId,
      tenantName,
      tenantPlan,
      tenantStatus,
      role: actor.role,
      isPlatformOwner: actor.isPlatformOwner,
      departmentId: actor.departmentId,
      approvalLimitPkr: actor.approvalLimitPkr,
      employeeId: actor.employeeId,
      displayName,
    });
  } catch {
    res.status(500).json({ error: 'SESSION_LOOKUP_FAILED', message: 'Failed to resolve session profile.' });
  }
});

authRouter.post('/logout', requireAuth, async (req: AuthenticatedRequest, res) => {
  const actor = req.actor;
  if (!actor) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'No active session.' });
    return;
  }

  try {
    await getAdminAuth().revokeRefreshTokens(actor.uid);
    const db = getAdminDb();
    const now = Timestamp.now();
    const logId = crypto.randomUUID();

    if (actor.isPlatformOwner) {
      await db.collection('platformAuditLogs').doc(logId).set({
        logId,
        actorUid: actor.uid,
        action: 'PLATFORM_SESSION_REVOKED',
        targetType: 'platformAdmin',
        targetId: actor.uid,
        createdAt: now,
      });
    } else if (actor.tenantId) {
      await db.collection('tenants').doc(actor.tenantId).collection('auditLogs').doc(logId).set({
        tenantId: actor.tenantId,
        logId,
        actorUid: actor.uid,
        action: 'SESSION_REVOKED',
        module: 'auth',
        targetId: actor.uid,
        createdAt: now,
        updatedAt: now,
        createdBy: actor.uid,
      });
    }

    res.json({ ok: true, message: 'Refresh tokens revoked and session terminated.' });
  } catch {
    res.status(500).json({ error: 'LOGOUT_FAILED', message: 'Failed to revoke session tokens.' });
  }
});
