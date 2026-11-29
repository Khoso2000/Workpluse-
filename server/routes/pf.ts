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

export const pfRouter = Router();
pfRouter.use(requireAuth);

pfRouter.get('/policy', async (req: AuthenticatedRequest, res) => {
  const tenantId = req.actor?.tenantId;
  if (!tenantId) {
    res.status(403).json({ error: 'TENANT_REQUIRED', message: 'Tenant required.' });
    return;
  }
  try {
    const snap = await getAdminDb().collection('tenants').doc(tenantId).collection('pfPolicies').doc('default').get();
    res.json({
      policy: snap.exists
        ? snap.data()
        : { enabled: true, employeeContributionPct: 8.33, employerContributionPct: 8.33, vestingMonths: 36, maxLoanPctOfVested: 70 },
    });
  } catch {
    res.status(500).json({ error: 'PF_POLICY_FAILED', message: 'Failed to load PF policy.' });
  }
});

pfRouter.put('/policy', requireTenantRole(['super_admin']), async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const body = req.body as {
    enabled?: boolean;
    employeeContributionPct?: number;
    employerContributionPct?: number;
    vestingMonths?: number;
    maxLoanPctOfVested?: number;
  };
  try {
    const payload = {
      tenantId,
      policyId: 'default',
      enabled: Boolean(body.enabled ?? true),
      employeeContributionPct: Math.max(0, Math.min(25, Number(body.employeeContributionPct ?? 8.33))),
      employerContributionPct: Math.max(0, Math.min(25, Number(body.employerContributionPct ?? 8.33))),
      vestingMonths: Math.max(0, Number(body.vestingMonths ?? 36)),
      maxLoanPctOfVested: Math.max(0, Math.min(100, Number(body.maxLoanPctOfVested ?? 70))),
      updatedAt: Timestamp.now(),
    };
    await getAdminDb().collection('tenants').doc(tenantId).collection('pfPolicies').doc('default').set(payload, { merge: true });
    res.json({ ok: true, policy: payload });
  } catch {
    res.status(500).json({ error: 'PF_POLICY_SAVE_FAILED', message: 'Failed to update PF policy.' });
  }
});

pfRouter.get('/accounts', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  try {
    const colRef = getAdminDb().collection('tenants').doc(tenantId).collection('pfAccounts');
    const snap =
      actor.role === 'super_admin' || actor.role === 'finance_approver'
        ? await colRef.limit(300).get()
        : await colRef.where('uid', '==', actor.uid).limit(1).get();
    res.json({ accounts: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
  } catch {
    res.status(500).json({ error: 'PF_ACCOUNTS_FAILED', message: 'Failed to load PF accounts.' });
  }
});

pfRouter.get('/ledger', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  try {
    const colRef = getAdminDb().collection('tenants').doc(tenantId).collection('pfLedger');
    const snap =
      actor.role === 'super_admin' || actor.role === 'finance_approver'
        ? await colRef.orderBy('createdAt', 'desc').limit(300).get()
        : await colRef.where('uid', '==', actor.uid).orderBy('createdAt', 'desc').limit(150).get();
    res.json({ ledger: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
  } catch {
    res.status(500).json({ error: 'PF_LEDGER_FAILED', message: 'Failed to load PF ledger.' });
  }
});

pfRouter.post('/profit-posting', requireTenantRole(['super_admin', 'finance_approver']), async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const ratePct = Number(req.body?.profitRatePct ?? 0);
  const periodLabel = typeof req.body?.periodLabel === 'string' ? req.body.periodLabel.trim() : '';

  if (!Number.isFinite(ratePct) || ratePct <= 0 || ratePct > 30 || !periodLabel) {
    res.status(400).json({ error: 'INVALID_PROFIT_RATE', message: 'Provide profitRatePct (0-30) and periodLabel.' });
    return;
  }

  try {
    const db = getAdminDb();
    const tenantRef = db.collection('tenants').doc(tenantId);
    const accountsSnap = await tenantRef.collection('pfAccounts').get();
    const now = Timestamp.now();
    let totalPostedPkr = 0;
    let creditedCount = 0;

    await db.runTransaction(async (tx) => {
      for (const accDoc of accountsSnap.docs) {
        const acc = accDoc.data();
        const opening = Number(acc.closingBalancePkr || 0);
        if (opening <= 0) continue;
        const profitPkr = Math.round((opening * ratePct) / 100);
        if (profitPkr <= 0) continue;

        const closing = opening + profitPkr;
        const txId = `pftx_${crypto.randomBytes(6).toString('hex')}`;
        tx.update(accDoc.ref, {
          accruedProfitPkr: Number(acc.accruedProfitPkr || 0) + profitPkr,
          closingBalancePkr: closing,
          updatedAt: now,
        });
        tx.set(tenantRef.collection('pfLedger').doc(txId), {
          tenantId,
          transactionId: txId,
          employeeId: acc.employeeId,
          uid: acc.uid,
          type: 'profit_markup',
          periodLabel,
          openingBalancePkr: opening,
          amountPkr: profitPkr,
          closingBalancePkr: closing,
          createdAt: now,
          updatedAt: now,
          createdBy: actor.uid,
        });

        totalPostedPkr += profitPkr;
        creditedCount += 1;
      }
    });

    await writeTenantAuditLog({
      tenantId,
      actorUid: actor.uid,
      action: 'PF_PROFIT_POSTED',
      module: 'pf',
      targetId: periodLabel,
      metadata: { ratePct, totalPostedPkr, creditedCount },
    });

    res.status(201).json({ ok: true, creditedCount, totalPostedPkr });
  } catch {
    res.status(500).json({ error: 'PF_PROFIT_FAILED', message: 'Failed to post PF profit markup.' });
  }
});

pfRouter.get('/requests', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  try {
    const colRef = getAdminDb().collection('tenants').doc(tenantId).collection('pfRequests');
    const snap =
      actor.role === 'super_admin' || actor.role === 'finance_approver'
        ? await colRef.orderBy('createdAt', 'desc').limit(150).get()
        : await colRef.where('uid', '==', actor.uid).limit(100).get();
    res.json({ requests: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
  } catch {
    res.status(500).json({ error: 'PF_REQUESTS_FAILED', message: 'Failed to load PF requests.' });
  }
});

pfRouter.post('/requests', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { type, amountPkr, reason, repaymentMonths } = req.body as {
    type?: 'refundable_loan' | 'final_withdrawal';
    amountPkr?: number;
    reason?: string;
    repaymentMonths?: number;
  };

  const amt = Math.round(Number(amountPkr ?? 0));
  if ((type !== 'refundable_loan' && type !== 'final_withdrawal') || amt <= 0 || !reason || reason.trim().length < 3) {
    res.status(400).json({ error: 'INVALID_PF_REQUEST', message: 'Valid type, positive PKR amount, and reason are required.' });
    return;
  }

  try {
    const db = getAdminDb();
    const tenantRef = db.collection('tenants').doc(tenantId);
    const employeeId = actor.employeeId || actor.uid;

    const [accSnap, policySnap] = await Promise.all([
      tenantRef.collection('pfAccounts').doc(employeeId).get(),
      tenantRef.collection('pfPolicies').doc('default').get(),
    ]);

    const balance = Number(accSnap.data()?.closingBalancePkr || 0);
    const maxPct = Number(policySnap.data()?.maxLoanPctOfVested ?? 70);
    const maxEligible = type === 'refundable_loan' ? Math.floor((balance * maxPct) / 100) : balance;

    if (amt > maxEligible) {
      res.status(400).json({
        error: 'PF_LIMIT_EXCEEDED',
        message: `Requested PKR ${amt} exceeds eligible ${type} limit of PKR ${maxEligible}.`,
      });
      return;
    }

    const requestId = `pfr_${crypto.randomBytes(6).toString('hex')}`;
    const now = Timestamp.now();
    const months = type === 'refundable_loan' ? Math.max(1, Math.min(36, Number(repaymentMonths || 12))) : 0;
    const payload = {
      tenantId,
      requestId,
      employeeId,
      uid: actor.uid,
      employeeName: accSnap.data()?.employeeName || actor.uid,
      type,
      amountPkr: amt,
      repaymentMonths: months,
      monthlyInstallmentPkr: months > 0 ? Math.ceil(amt / months) : 0,
      reason: reason.trim(),
      status: 'pending',
      createdAt: now,
      updatedAt: now,
      createdBy: actor.uid,
    };

    await tenantRef.collection('pfRequests').doc(requestId).set(payload);

    await createDynamicApprovalRequest({
      tenantId,
      module: 'pf_request',
      targetId: requestId,
      requesterUid: actor.uid,
      requesterName: String(accSnap.data()?.employeeName || actor.uid),
      departmentId: actor.departmentId,
      amountPkr: amt,
      summary: `${type === 'refundable_loan' ? 'PF Loan' : 'PF Withdrawal'} of PKR ${amt.toLocaleString()}`,
    });

    res.status(201).json({ ok: true, request: { id: requestId, ...payload } });
  } catch {
    res.status(500).json({ error: 'PF_REQUEST_CREATE_FAILED', message: 'Failed to submit PF request.' });
  }
});

pfRouter.patch(
  '/requests/:requestId/decision',
  requireTenantRole(['super_admin', 'finance_approver']),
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
      const reqRef = tenantRef.collection('pfRequests').doc(requestId);
      const now = Timestamp.now();

      const reqData = await db.runTransaction(async (tx) => {
        const snap = await tx.get(reqRef);
        if (!snap.exists) {
          throw Object.assign(new Error('PF request not found.'), { statusCode: 404 });
        }
        const data = snap.data()!;
        assertNotSelfApproval(data.uid, actor.uid);

        if (actor.role !== 'super_admin' && actor.approvalLimitPkr > 0 && data.amountPkr > actor.approvalLimitPkr) {
          throw Object.assign(
            new Error(`Amount PKR ${data.amountPkr} exceeds your approval authority (PKR ${actor.approvalLimitPkr}).`),
            { statusCode: 403 }
          );
        }
        if (data.status !== 'pending') {
          throw Object.assign(new Error(`PF request already ${data.status}.`), { statusCode: 409 });
        }

        if (decision === 'approved') {
          const accRef = tenantRef.collection('pfAccounts').doc(data.employeeId);
          const accSnap = await tx.get(accRef);
          const opening = Number(accSnap.data()?.closingBalancePkr || 0);
          if (opening < data.amountPkr) {
            throw Object.assign(new Error('Insufficient PF balance for disbursement.'), { statusCode: 400 });
          }

          const closing = opening - Number(data.amountPkr);
          const txId = `pftx_${crypto.randomBytes(6).toString('hex')}`;
          tx.update(accRef, {
            closingBalancePkr: closing,
            activeLoanBalancePkr:
              data.type === 'refundable_loan'
                ? Number(accSnap.data()?.activeLoanBalancePkr || 0) + Number(data.amountPkr)
                : Number(accSnap.data()?.activeLoanBalancePkr || 0),
            monthlyLoanInstallmentPkr:
              data.type === 'refundable_loan' ? Number(data.monthlyInstallmentPkr || 0) : 0,
            updatedAt: now,
          });

          tx.set(tenantRef.collection('pfLedger').doc(txId), {
            tenantId,
            transactionId: txId,
            employeeId: data.employeeId,
            uid: data.uid,
            type: data.type === 'refundable_loan' ? 'loan_disbursement' : 'final_withdrawal',
            openingBalancePkr: opening,
            amountPkr: -Number(data.amountPkr),
            closingBalancePkr: closing,
            referenceRequestId: requestId,
            createdAt: now,
            updatedAt: now,
            createdBy: actor.uid,
          });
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
        recipientUid: reqData.uid,
        category: 'pf',
        title: `PF Request ${decision.toUpperCase()}`,
        body: `Your ${reqData.type} request for PKR ${Number(reqData.amountPkr).toLocaleString()} was ${decision}.`,
        createdBy: actor.uid,
      });

      await writeTenantAuditLog({
        tenantId,
        actorUid: actor.uid,
        action: `PF_REQUEST_${decision.toUpperCase()}`,
        module: 'pf',
        targetId: requestId,
      });

      res.json({ ok: true, decision });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({ error: 'PF_DECISION_FAILED', message: err instanceof Error ? err.message : 'Error' });
    }
  }
);
