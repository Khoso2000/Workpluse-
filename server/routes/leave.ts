import crypto from 'node:crypto';
import { Router } from 'express';
import { Timestamp } from 'firebase-admin/firestore';
import { requireAuth, requireTenantRole, type AuthenticatedRequest } from '../middleware/auth.ts';
import {
  assertNotSelfApproval,
  createDynamicApprovalRequest,
  emitTenantNotification,
  writeTenantAuditLog,
} from '../services/approvalEngine.ts';
import { getAdminDb } from '../services/firebaseAdmin.ts';

export const leaveRouter = Router();
leaveRouter.use(requireAuth);

leaveRouter.get('/policies', async (req: AuthenticatedRequest, res) => {
  const tenantId = req.actor?.tenantId;
  if (!tenantId) {
    res.status(403).json({ error: 'TENANT_REQUIRED', message: 'Tenant required.' });
    return;
  }
  try {
    const snap = await getAdminDb().collection('tenants').doc(tenantId).collection('leavePolicies').doc('default').get();
    res.json({
      policy: snap.exists
        ? snap.data()
        : { annualQuota: 14, sickQuota: 10, casualQuota: 10, allowHalfDay: true, allowUnpaid: true },
    });
  } catch {
    res.status(500).json({ error: 'LEAVE_POLICY_FAILED', message: 'Failed to load leave policy.' });
  }
});

leaveRouter.put('/policies', requireTenantRole(['super_admin', 'hr_admin']), async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { annualQuota, sickQuota, casualQuota, allowHalfDay, allowUnpaid } = req.body as {
    annualQuota?: number;
    sickQuota?: number;
    casualQuota?: number;
    allowHalfDay?: boolean;
    allowUnpaid?: boolean;
  };
  try {
    const now = Timestamp.now();
    const payload = {
      tenantId,
      policyId: 'default',
      annualQuota: Math.max(0, Number(annualQuota ?? 14)),
      sickQuota: Math.max(0, Number(sickQuota ?? 10)),
      casualQuota: Math.max(0, Number(casualQuota ?? 10)),
      allowHalfDay: Boolean(allowHalfDay ?? true),
      allowUnpaid: Boolean(allowUnpaid ?? true),
      updatedAt: now,
    };
    await getAdminDb().collection('tenants').doc(tenantId).collection('leavePolicies').doc('default').set(payload, { merge: true });
    res.json({ ok: true, policy: payload });
  } catch {
    res.status(500).json({ error: 'LEAVE_POLICY_SAVE_FAILED', message: 'Failed to save leave policy.' });
  }
});

leaveRouter.get('/balances', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  try {
    const db = getAdminDb();
    const empId = actor.employeeId;
    if (!empId) {
      res.json({ balances: { annual: 14, sick: 10, casual: 10 } });
      return;
    }
    const empSnap = await db.collection('tenants').doc(tenantId).collection('employees').doc(empId).get();
    res.json({
      balances: empSnap.data()?.leaveBalances || { annual: 14, sick: 10, casual: 10 },
    });
  } catch {
    res.status(500).json({ error: 'BALANCES_FAILED', message: 'Failed to fetch leave balances.' });
  }
});

leaveRouter.get('/requests', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  try {
    const colRef = getAdminDb().collection('tenants').doc(tenantId).collection('leaveRequests');
    let snap;
    if (actor.role === 'super_admin' || actor.role === 'hr_admin') {
      snap = await colRef.orderBy('createdAt', 'desc').limit(200).get();
    } else if (actor.role === 'department_manager' && actor.departmentId) {
      snap = await colRef.where('departmentId', '==', actor.departmentId).limit(150).get();
    } else {
      snap = await colRef.where('uid', '==', actor.uid).limit(100).get();
    }
    res.json({ requests: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
  } catch {
    res.status(500).json({ error: 'LEAVE_LIST_FAILED', message: 'Failed to list leave requests.' });
  }
});

leaveRouter.post('/requests', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { category, startDate, endDate, reason } = req.body as {
    category?: 'annual' | 'sick' | 'casual' | 'unpaid' | 'half_day';
    startDate?: string;
    endDate?: string;
    reason?: string;
  };

  if (!category || !startDate || !endDate || !reason || reason.trim().length < 2) {
    res.status(400).json({ error: 'INVALID_LEAVE_PAYLOAD', message: 'Category, startDate, endDate, and reason are required.' });
    return;
  }

  const startMs = Date.parse(startDate);
  const endMs = Date.parse(endDate);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
    res.status(400).json({ error: 'INVALID_DATES', message: 'Invalid leave date range.' });
    return;
  }

  const totalDays =
    category === 'half_day' ? 0.5 : Math.floor((endMs - startMs) / 86400_000) + 1;

  try {
    const db = getAdminDb();
    const tenantRef = db.collection('tenants').doc(tenantId);
    const employeeId = actor.employeeId || actor.uid;

    // Overlap check & balance check in transaction
    const requestId = `lvr_${crypto.randomBytes(6).toString('hex')}`;
    const now = Timestamp.now();

    const existingSnap = await tenantRef
      .collection('leaveRequests')
      .where('uid', '==', actor.uid)
      .where('status', 'in', ['pending', 'approved'])
      .get();

    for (const d of existingSnap.docs) {
      const ex = d.data();
      if (startDate <= ex.endDate && endDate >= ex.startDate) {
        res.status(409).json({
          error: 'LEAVE_OVERLAP_DETECTED',
          message: `Requested dates overlap with existing ${ex.status} leave (${ex.startDate} to ${ex.endDate}).`,
        });
        return;
      }
    }

    const empSnap = await tenantRef.collection('employees').doc(employeeId).get();
    const balances = (empSnap.data()?.leaveBalances || { annual: 14, sick: 10, casual: 10 }) as Record<string, number>;
    if ((category === 'annual' || category === 'sick' || category === 'casual') && (balances[category] ?? 0) < totalDays) {
      res.status(400).json({
        error: 'INSUFFICIENT_LEAVE_BALANCE',
        message: `Insufficient ${category} leave balance (${balances[category] ?? 0} remaining, ${totalDays} requested).`,
      });
      return;
    }

    const payload = {
      tenantId,
      requestId,
      employeeId,
      uid: actor.uid,
      employeeName: empSnap.data()?.fullName || actor.uid,
      departmentId: actor.departmentId || '',
      category,
      startDate,
      endDate,
      totalDays,
      reason: reason.trim(),
      status: 'pending',
      createdAt: now,
      updatedAt: now,
      createdBy: actor.uid,
    };

    await tenantRef.collection('leaveRequests').doc(requestId).set(payload);

    await createDynamicApprovalRequest({
      tenantId,
      module: 'leave',
      targetId: requestId,
      requesterUid: actor.uid,
      requesterName: String(empSnap.data()?.fullName || actor.uid),
      departmentId: actor.departmentId,
      amountPkr: 0,
      summary: `${category} leave (${totalDays}d): ${startDate} to ${endDate}`,
    });

    res.status(201).json({ ok: true, request: { id: requestId, ...payload } });
  } catch (err) {
    res.status(500).json({ error: 'LEAVE_CREATE_FAILED', message: err instanceof Error ? err.message : 'Failed to create leave.' });
  }
});

leaveRouter.patch(
  '/requests/:requestId/decision',
  requireTenantRole(['super_admin', 'hr_admin', 'department_manager']),
  async (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const tenantId = actor.tenantId!;
    const { requestId } = req.params;
    const decision = req.body?.decision === 'approved' ? 'approved' : req.body?.decision === 'rejected' ? 'rejected' : null;
    if (!decision) {
      res.status(400).json({ error: 'INVALID_DECISION', message: 'Decision must be approved or rejected.' });
      return;
    }

    try {
      const db = getAdminDb();
      const tenantRef = db.collection('tenants').doc(tenantId);
      const reqRef = tenantRef.collection('leaveRequests').doc(requestId);
      const now = Timestamp.now();

      const outcome = await db.runTransaction(async (tx) => {
        const snap = await tx.get(reqRef);
        if (!snap.exists) {
          throw Object.assign(new Error('Leave request not found.'), { statusCode: 404 });
        }
        const data = snap.data()!;
        assertNotSelfApproval(data.uid, actor.uid);

        if (actor.role === 'department_manager' && actor.departmentId !== data.departmentId) {
          throw Object.assign(new Error('Managers can only review leave for their own department.'), { statusCode: 403 });
        }
        if (data.status !== 'pending') {
          throw Object.assign(new Error(`Leave request already ${data.status}.`), { statusCode: 409 });
        }

        if (decision === 'approved' && (data.category === 'annual' || data.category === 'sick' || data.category === 'casual')) {
          const empRef = tenantRef.collection('employees').doc(data.employeeId);
          const empSnap = await tx.get(empRef);
          if (empSnap.exists) {
            const balances = { ...(empSnap.data()?.leaveBalances || { annual: 14, sick: 10, casual: 10 }) };
            const current = Number(balances[data.category] ?? 0);
            if (current < Number(data.totalDays)) {
              throw Object.assign(new Error('Insufficient leave balance at approval time.'), { statusCode: 400 });
            }
            balances[data.category] = current - Number(data.totalDays);
            tx.update(empRef, { leaveBalances: balances, updatedAt: now });
          }
        }

        tx.update(reqRef, {
          status: decision,
          decidedByUid: actor.uid,
          decidedAt: now,
          updatedAt: now,
        });

        return data;
      });

      await emitTenantNotification({
        tenantId,
        recipientUid: outcome.uid,
        category: 'leave',
        title: `Leave Request ${decision.toUpperCase()}`,
        body: `Your ${outcome.category} leave (${outcome.startDate} to ${outcome.endDate}) was ${decision}.`,
        createdBy: actor.uid,
      });

      await writeTenantAuditLog({
        tenantId,
        actorUid: actor.uid,
        action: `LEAVE_${decision.toUpperCase()}`,
        module: 'leave',
        targetId: requestId,
      });

      res.json({ ok: true, decision });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({ error: 'LEAVE_DECISION_FAILED', message: err instanceof Error ? err.message : 'Error' });
    }
  }
);
