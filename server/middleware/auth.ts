import type { NextFunction, Request, Response } from 'express';
import {
  AdminServiceUnavailableError,
  getAdminAuth,
  getAdminDb,
  isFirebasePermissionOrIamError,
} from '../services/firebaseAdmin.ts';
import type { AnyRole, CompanyRole } from '../types/domain.ts';

export interface VerifiedActor {
  uid: string;
  tenantId: string | null;
  role: AnyRole;
  isPlatformOwner: boolean;
  departmentId: string | null;
  approvalLimitPkr: number;
  employeeId: string | null;
}

export interface AuthenticatedRequest extends Request {
  actor?: VerifiedActor;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const parts = header.split(' ');
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') return null;
  const token = parts[1].trim();
  return token.length > 0 ? token : null;
}

/**
 * Verifies Firebase ID token with revocation check and resolves authoritative
 * platform/tenant membership directly from Firestore (never trusts client headers).
 */
export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Valid Firebase ID bearer token is required.',
    });
    return;
  }

  try {
    const adminAuth = getAdminAuth();
    const db = getAdminDb();

    const decoded = await adminAuth.verifyIdToken(token, true);
    const uid = decoded.uid;

    // 1. Check authoritative Platform Owner collection first
    const platformSnap = await db.collection('platformAdmins').doc(uid).get();
    if (platformSnap.exists && platformSnap.data()?.status === 'active') {
      req.actor = {
        uid,
        tenantId: null,
        role: 'platform_owner',
        isPlatformOwner: true,
        departmentId: null,
        approvalLimitPkr: 0,
        employeeId: null,
      };
      next();
      return;
    }

    // 2. Resolve tenantId strictly from verified token claim or URL param fallback ONLY if member doc proves active membership
    const claimTenantId = typeof decoded.tenantId === 'string' && decoded.tenantId.length > 0
      ? decoded.tenantId
      : null;

    if (!claimTenantId) {
      res.status(403).json({
        error: 'FORBIDDEN_TENANT_MEMBERSHIP_REQUIRED',
        message: 'Authenticated user does not belong to an active company workspace.',
      });
      return;
    }

    const [tenantSnap, memberSnap] = await Promise.all([
      db.collection('tenants').doc(claimTenantId).get(),
      db.collection('tenants').doc(claimTenantId).collection('members').doc(uid).get(),
    ]);

    if (!tenantSnap.exists || tenantSnap.data()?.status !== 'active') {
      res.status(403).json({
        error: 'FORBIDDEN_TENANT_INACTIVE',
        message: 'Company workspace is suspended or deactivated.',
      });
      return;
    }

    const tenantData = tenantSnap.data() as {
      subscriptionExpiresAt?: { toMillis?: () => number };
      gracePeriodDays?: number;
    };
    const expiresMs =
      tenantData.subscriptionExpiresAt && typeof tenantData.subscriptionExpiresAt.toMillis === 'function'
        ? tenantData.subscriptionExpiresAt.toMillis()
        : null;
    if (expiresMs !== null) {
      const graceDays = typeof tenantData.gracePeriodDays === 'number' ? Math.max(0, tenantData.gracePeriodDays) : 0;
      const effectiveExpiryMs = expiresMs + graceDays * 86400_000;
      if (Date.now() > effectiveExpiryMs) {
        res.status(403).json({
          error: 'FORBIDDEN_TENANT_SUBSCRIPTION_EXPIRED',
          message: 'Company subscription and grace period have expired. Contact the Platform Owner to renew.',
        });
        return;
      }
    }

    if (!memberSnap.exists || memberSnap.data()?.status !== 'active') {
      res.status(403).json({
        error: 'FORBIDDEN_MEMBER_INACTIVE',
        message: 'User membership is inactive or revoked.',
      });
      return;
    }

    const memberData = memberSnap.data() as {
      role: CompanyRole;
      departmentId?: string | null;
      approvalLimitPkr?: number;
      employeeId?: string | null;
    };

    req.actor = {
      uid,
      tenantId: claimTenantId,
      role: memberData.role,
      isPlatformOwner: false,
      departmentId: memberData.departmentId ?? null,
      approvalLimitPkr: typeof memberData.approvalLimitPkr === 'number' ? memberData.approvalLimitPkr : 0,
      employeeId: memberData.employeeId ?? null,
    };

    next();
  } catch (err) {
    if (err instanceof AdminServiceUnavailableError) {
      res.status(err.statusCode).json({ error: err.code, message: err.message });
      return;
    }
    if (isFirebasePermissionOrIamError(err)) {
      res.status(503).json({
        error: 'FIREBASE_ADMIN_IAM_REQUIRED',
        message: 'Server-side Firestore IAM access is required to resolve authoritative RBAC membership.',
      });
      return;
    }
    res.status(401).json({
      error: 'INVALID_OR_REVOKED_TOKEN',
      message: 'Authentication token is invalid, expired, or has been revoked.',
    });
  }
}

export function requirePlatformOwner(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.actor || !req.actor.isPlatformOwner) {
    res.status(403).json({
      error: 'FORBIDDEN_PLATFORM_OWNER_REQUIRED',
      message: 'Platform Owner privileges are required for this endpoint.',
    });
    return;
  }
  next();
}

export function requireTenantRole(allowedRoles: CompanyRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const actor = req.actor;
    const requestedTenantId = typeof req.params.tenantId === 'string' ? req.params.tenantId : null;

    if (!actor || !actor.tenantId) {
      res.status(403).json({
        error: 'FORBIDDEN_TENANT_CONTEXT_MISSING',
        message: 'Verified tenant membership is required.',
      });
      return;
    }

    if (requestedTenantId && requestedTenantId !== actor.tenantId) {
      res.status(403).json({
        error: 'FORBIDDEN_CROSS_TENANT_ACCESS',
        message: 'Cross-tenant access is strictly prohibited.',
      });
      return;
    }

    if (actor.isPlatformOwner || !allowedRoles.includes(actor.role as CompanyRole)) {
      res.status(403).json({
        error: 'FORBIDDEN_INSUFFICIENT_ROLE',
        message: 'Your role does not permit this operation.',
      });
      return;
    }

    next();
  };
}
