import crypto from 'node:crypto';
import { Router } from 'express';
import { Timestamp } from 'firebase-admin/firestore';
import { requireAuth, requireTenantRole, type AuthenticatedRequest } from '../middleware/auth.ts';
import { isValidDocId } from '../middleware/security.ts';
import {
  assertNotSelfApproval,
  createDynamicApprovalRequest,
  emitTenantNotification,
  writeTenantAuditLog,
  type WorkflowStepSnapshot,
} from '../services/approvalEngine.ts';
import { getAdminDb } from '../services/firebaseAdmin.ts';

export const operationsRouter = Router();
operationsRouter.use(requireAuth);

// --- MODULE 7: TRAVEL & OUTDOOR DUTY (Route A / Route B + Settlements) ---
operationsRouter.get('/travel', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  try {
    const colRef = getAdminDb().collection('tenants').doc(tenantId).collection('travelRequests');
    const snap =
      actor.role === 'super_admin' || actor.role === 'hr_admin' || actor.role === 'finance_approver'
        ? await colRef.orderBy('createdAt', 'desc').limit(150).get()
        : await colRef.where('uid', '==', actor.uid).limit(100).get();
    res.json({ requests: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
  } catch {
    res.status(500).json({ error: 'TRAVEL_LIST_FAILED', message: 'Failed to list travel requests.' });
  }
});

operationsRouter.post('/travel', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { destination, purpose, startDate, endDate, routeType, advanceAmountPkr } = req.body as {
    destination?: string;
    purpose?: string;
    startDate?: string;
    endDate?: string;
    routeType?: 'route_a_no_cash' | 'route_b_cash_advance';
    advanceAmountPkr?: number;
  };

  const advance = routeType === 'route_b_cash_advance' ? Math.max(0, Math.round(Number(advanceAmountPkr ?? 0))) : 0;
  if (!destination || !purpose || !startDate || !endDate) {
    res.status(400).json({ error: 'INVALID_TRAVEL', message: 'Destination, purpose, and travel dates are required.' });
    return;
  }
  if (routeType === 'route_b_cash_advance' && advance <= 0) {
    res.status(400).json({ error: 'INVALID_ADVANCE', message: 'Route B cash advance requires a positive PKR amount.' });
    return;
  }

  try {
    const requestId = `trv_${crypto.randomBytes(6).toString('hex')}`;
    const now = Timestamp.now();
    const payload = {
      tenantId,
      requestId,
      employeeId: actor.employeeId || actor.uid,
      uid: actor.uid,
      departmentId: actor.departmentId || '',
      destination: destination.trim(),
      purpose: purpose.trim(),
      startDate,
      endDate,
      routeType: routeType === 'route_b_cash_advance' ? 'route_b_cash_advance' : 'route_a_no_cash',
      advanceAmountPkr: advance,
      settledAmountPkr: 0,
      settlementStatus: advance > 0 ? 'pending_settlement' : 'not_applicable',
      status: 'pending',
      createdAt: now,
      updatedAt: now,
      createdBy: actor.uid,
    };

    await getAdminDb().collection('tenants').doc(tenantId).collection('travelRequests').doc(requestId).set(payload);

    await createDynamicApprovalRequest({
      tenantId,
      module: 'travel',
      targetId: requestId,
      requesterUid: actor.uid,
      requesterName: actor.uid,
      departmentId: actor.departmentId,
      amountPkr: advance,
      summary: `${payload.routeType === 'route_b_cash_advance' ? `Route B (PKR ${advance.toLocaleString()})` : 'Route A (No Cash)'} — ${destination.trim()}`,
    });

    res.status(201).json({ ok: true, request: { id: requestId, ...payload } });
  } catch {
    res.status(500).json({ error: 'TRAVEL_CREATE_FAILED', message: 'Failed to submit travel request.' });
  }
});

operationsRouter.patch(
  '/travel/:requestId/decision',
  requireTenantRole(['super_admin', 'hr_admin', 'finance_approver', 'department_manager']),
  async (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const tenantId = actor.tenantId!;
    const { requestId } = req.params;
    if (!isValidDocId(requestId)) {
      res.status(400).json({ error: 'INVALID_ID', message: 'Invalid travel requestId.' });
      return;
    }
    const decision = req.body?.decision === 'approved' ? 'approved' : req.body?.decision === 'rejected' ? 'rejected' : null;
    if (!decision) {
      res.status(400).json({ error: 'INVALID_DECISION', message: 'Decision must be approved or rejected.' });
      return;
    }

    try {
      const ref = getAdminDb().collection('tenants').doc(tenantId).collection('travelRequests').doc(requestId);
      const snap = await ref.get();
      if (!snap.exists) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Travel request not found.' });
        return;
      }
      const data = snap.data()!;
      assertNotSelfApproval(data.uid, actor.uid);

      if (data.routeType === 'route_b_cash_advance' && decision === 'approved' && actor.role === 'department_manager') {
        await ref.update({ status: 'escalated_to_finance', managerApprovedBy: actor.uid, updatedAt: Timestamp.now() });
        res.json({ ok: true, status: 'escalated_to_finance' });
        return;
      }

      if (data.routeType === 'route_b_cash_advance' && decision === 'approved' && actor.role !== 'finance_approver' && actor.role !== 'super_admin') {
        res.status(403).json({ error: 'FINANCE_APPROVAL_REQUIRED', message: 'Route B cash advance requires Finance Approver or Super Admin.' });
        return;
      }

      await ref.update({ status: decision, decidedByUid: actor.uid, updatedAt: Timestamp.now() });
      await emitTenantNotification({
        tenantId,
        recipientUid: data.uid,
        category: 'approval',
        title: `Travel Request ${decision.toUpperCase()}`,
        body: `Your travel request to ${data.destination} was ${decision}.`,
        createdBy: actor.uid,
      });
      res.json({ ok: true, status: decision });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({ error: 'TRAVEL_DECISION_FAILED', message: err instanceof Error ? err.message : 'Error' });
    }
  }
);

operationsRouter.post('/travel/:requestId/settle', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { requestId } = req.params;
  if (!isValidDocId(requestId)) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Invalid travel requestId.' });
    return;
  }
  const actualSpentPkr = Math.max(0, Math.round(Number(req.body?.actualSpentPkr ?? 0)));
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

  try {
    const db = getAdminDb();
    const tenantRef = db.collection('tenants').doc(tenantId);
    const travelSnap = await tenantRef.collection('travelRequests').doc(requestId).get();
    if (!travelSnap.exists) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Travel request not found.' });
      return;
    }
    const travel = travelSnap.data()!;
    if (travel.uid !== actor.uid && actor.role !== 'finance_approver' && actor.role !== 'super_admin') {
      res.status(403).json({ error: 'FORBIDDEN', message: 'Only the traveler or Finance can submit settlement.' });
      return;
    }

    const settlementId = `tst_${crypto.randomBytes(6).toString('hex')}`;
    const now = Timestamp.now();
    await db.runTransaction(async (tx) => {
      tx.set(tenantRef.collection('travelSettlements').doc(settlementId), {
        tenantId,
        settlementId,
        travelRequestId: requestId,
        uid: travel.uid,
        advanceAmountPkr: Number(travel.advanceAmountPkr || 0),
        actualSpentPkr,
        variancePkr: Number(travel.advanceAmountPkr || 0) - actualSpentPkr,
        notes,
        status: 'submitted',
        createdAt: now,
        updatedAt: now,
        createdBy: actor.uid,
      });
      tx.update(travelSnap.ref, {
        settledAmountPkr: actualSpentPkr,
        settlementStatus: 'settled',
        updatedAt: now,
      });
    });

    res.status(201).json({ ok: true, settlementId });
  } catch {
    res.status(500).json({ error: 'SETTLEMENT_FAILED', message: 'Failed to record travel settlement.' });
  }
});

// --- MODULE 8: TRAINING & SEMINARS ---
operationsRouter.get('/trainings', async (req: AuthenticatedRequest, res) => {
  const tenantId = req.actor!.tenantId!;
  try {
    const db = getAdminDb();
    const [trainingsSnap, attSnap] = await Promise.all([
      db.collection('tenants').doc(tenantId).collection('trainings').orderBy('createdAt', 'desc').limit(100).get(),
      db.collection('tenants').doc(tenantId).collection('trainingAttendance').limit(200).get(),
    ]);
    res.json({
      trainings: trainingsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      attendance: attSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    });
  } catch {
    res.status(500).json({ error: 'TRAININGS_FAILED', message: 'Failed to load trainings.' });
  }
});

operationsRouter.post('/trainings', requireTenantRole(['super_admin', 'hr_admin']), async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { title, topic, sessionDate, venue, mandatory } = req.body as {
    title?: string;
    topic?: string;
    sessionDate?: string;
    venue?: string;
    mandatory?: boolean;
  };
  if (!title || !sessionDate) {
    res.status(400).json({ error: 'INVALID_TRAINING', message: 'Title and sessionDate are required.' });
    return;
  }
  try {
    const trainingId = `trn_${crypto.randomBytes(6).toString('hex')}`;
    const now = Timestamp.now();
    const payload = {
      tenantId,
      trainingId,
      title: title.trim(),
      topic: (topic || '').trim(),
      sessionDate,
      venue: (venue || 'Head Office').trim(),
      mandatory: Boolean(mandatory ?? true),
      status: 'scheduled',
      createdAt: now,
      updatedAt: now,
      createdBy: actor.uid,
    };
    await getAdminDb().collection('tenants').doc(tenantId).collection('trainings').doc(trainingId).set(payload);
    res.status(201).json({ ok: true, training: { id: trainingId, ...payload } });
  } catch {
    res.status(500).json({ error: 'TRAINING_CREATE_FAILED', message: 'Failed to create training session.' });
  }
});

operationsRouter.post('/trainings/:trainingId/attendance', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { trainingId } = req.params;
  if (!isValidDocId(trainingId)) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Invalid trainingId.' });
    return;
  }
  const { attendanceStatus, absenceReason, learningSummary } = req.body as {
    attendanceStatus?: 'attended' | 'absent';
    absenceReason?: string;
    learningSummary?: string;
  };

  if (attendanceStatus === 'absent' && (!absenceReason || absenceReason.trim().length < 5)) {
    res.status(400).json({
      error: 'ABSENCE_REASON_MANDATORY',
      message: 'A clear absence reason (min 5 characters) is mandatory when absent from training.',
    });
    return;
  }
  if (attendanceStatus === 'attended' && (!learningSummary || learningSummary.trim().length < 5)) {
    res.status(400).json({
      error: 'LEARNING_SUMMARY_REQUIRED',
      message: 'Post-training learning summary is required upon attendance.',
    });
    return;
  }

  try {
    const recordId = `tra_${trainingId}_${actor.uid}`;
    const now = Timestamp.now();
    const payload = {
      tenantId,
      recordId,
      trainingId,
      uid: actor.uid,
      employeeId: actor.employeeId || actor.uid,
      attendanceStatus,
      absenceReason: attendanceStatus === 'absent' ? absenceReason?.trim() : '',
      learningSummary: attendanceStatus === 'attended' ? learningSummary?.trim() : '',
      createdAt: now,
      updatedAt: now,
      createdBy: actor.uid,
    };
    await getAdminDb().collection('tenants').doc(tenantId).collection('trainingAttendance').doc(recordId).set(payload, { merge: true });
    res.status(201).json({ ok: true, record: payload });
  } catch {
    res.status(500).json({ error: 'TRAINING_ATTENDANCE_FAILED', message: 'Failed to record training attendance.' });
  }
});

// --- MODULE 9: EXPENSES & ASSETS ---
operationsRouter.get('/expenses', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  try {
    const colRef = getAdminDb().collection('tenants').doc(tenantId).collection('expenses');
    const snap =
      actor.role === 'super_admin' || actor.role === 'finance_approver'
        ? await colRef.orderBy('createdAt', 'desc').limit(150).get()
        : await colRef.where('uid', '==', actor.uid).limit(100).get();
    res.json({ expenses: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
  } catch {
    res.status(500).json({ error: 'EXPENSES_LIST_FAILED', message: 'Failed to load expenses.' });
  }
});

operationsRouter.post('/expenses', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { category, title, amountPkr, expenseDate, receiptRef } = req.body as {
    category?: 'hardware' | 'software' | 'operations' | 'travel_misc';
    title?: string;
    amountPkr?: number;
    expenseDate?: string;
    receiptRef?: string;
  };
  const amt = Math.round(Number(amountPkr ?? 0));
  if (!category || !title || amt <= 0) {
    res.status(400).json({ error: 'INVALID_EXPENSE', message: 'Category, title, and positive PKR amount are required.' });
    return;
  }

  try {
    const expenseId = `exp_${crypto.randomBytes(6).toString('hex')}`;
    const now = Timestamp.now();
    const payload = {
      tenantId,
      expenseId,
      uid: actor.uid,
      employeeId: actor.employeeId || actor.uid,
      category,
      title: title.trim(),
      amountPkr: amt,
      expenseDate: expenseDate || new Date().toISOString().slice(0, 10),
      receiptRef: (receiptRef || '').trim(),
      status: 'pending',
      createdAt: now,
      updatedAt: now,
      createdBy: actor.uid,
    };
    await getAdminDb().collection('tenants').doc(tenantId).collection('expenses').doc(expenseId).set(payload);

    await createDynamicApprovalRequest({
      tenantId,
      module: 'expense',
      targetId: expenseId,
      requesterUid: actor.uid,
      requesterName: actor.uid,
      departmentId: actor.departmentId,
      amountPkr: amt,
      summary: `${category} expense (${title.trim()}) — PKR ${amt.toLocaleString()}`,
    });

    res.status(201).json({ ok: true, expense: { id: expenseId, ...payload } });
  } catch {
    res.status(500).json({ error: 'EXPENSE_CREATE_FAILED', message: 'Failed to submit expense.' });
  }
});

operationsRouter.patch(
  '/expenses/:expenseId/decision',
  requireTenantRole(['super_admin', 'finance_approver']),
  async (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const tenantId = actor.tenantId!;
    const { expenseId } = req.params;
    if (!isValidDocId(expenseId)) {
      res.status(400).json({ error: 'INVALID_ID', message: 'Invalid expenseId.' });
      return;
    }
    const decision = req.body?.decision === 'approved' ? 'approved' : req.body?.decision === 'rejected' ? 'rejected' : null;
    if (!decision) {
      res.status(400).json({ error: 'INVALID_DECISION', message: 'Invalid decision.' });
      return;
    }

    try {
      const ref = getAdminDb().collection('tenants').doc(tenantId).collection('expenses').doc(expenseId);
      const snap = await ref.get();
      if (!snap.exists) {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Expense not found.' });
        return;
      }
      const data = snap.data()!;
      assertNotSelfApproval(data.uid, actor.uid);

      if (actor.role !== 'super_admin' && actor.approvalLimitPkr > 0 && data.amountPkr > actor.approvalLimitPkr) {
        res.status(403).json({
          error: 'APPROVAL_LIMIT_EXCEEDED',
          message: `Expense PKR ${data.amountPkr} exceeds your approval limit (PKR ${actor.approvalLimitPkr}).`,
        });
        return;
      }

      await ref.update({ status: decision, decidedByUid: actor.uid, updatedAt: Timestamp.now() });
      await emitTenantNotification({
        tenantId,
        recipientUid: data.uid,
        category: 'approval',
        title: `Expense ${decision.toUpperCase()}`,
        body: `Your expense "${data.title}" (PKR ${Number(data.amountPkr).toLocaleString()}) was ${decision}.`,
        createdBy: actor.uid,
      });
      res.json({ ok: true, status: decision });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({ error: 'EXPENSE_DECISION_FAILED', message: err instanceof Error ? err.message : 'Error' });
    }
  }
);

operationsRouter.get('/assets', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  try {
    const colRef = getAdminDb().collection('tenants').doc(tenantId).collection('assets');
    const snap =
      actor.role === 'super_admin' || actor.role === 'hr_admin' || actor.role === 'finance_approver'
        ? await colRef.orderBy('createdAt', 'desc').limit(200).get()
        : await colRef.where('assignedUid', '==', actor.uid).limit(50).get();
    res.json({ assets: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
  } catch {
    res.status(500).json({ error: 'ASSETS_LIST_FAILED', message: 'Failed to list assets.' });
  }
});

operationsRouter.post('/assets', requireTenantRole(['super_admin', 'hr_admin']), async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { assetTag, name, category, valuePkr, assignedUid, assignedName } = req.body as {
    assetTag?: string;
    name?: string;
    category?: string;
    valuePkr?: number;
    assignedUid?: string;
    assignedName?: string;
  };
  if (!assetTag || !name) {
    res.status(400).json({ error: 'INVALID_ASSET', message: 'Asset tag and name are required.' });
    return;
  }

  try {
    const assetId = `ast_${crypto.randomBytes(6).toString('hex')}`;
    const now = Timestamp.now();
    const payload = {
      tenantId,
      assetId,
      assetTag: assetTag.trim().toUpperCase(),
      name: name.trim(),
      category: (category || 'Laptop / Hardware').trim(),
      valuePkr: Math.max(0, Number(valuePkr ?? 0)),
      assignedUid: assignedUid || '',
      assignedName: assignedName || '',
      status: assignedUid ? 'assigned' : 'available',
      createdAt: now,
      updatedAt: now,
      createdBy: actor.uid,
    };
    await getAdminDb().collection('tenants').doc(tenantId).collection('assets').doc(assetId).set(payload);
    res.status(201).json({ ok: true, asset: { id: assetId, ...payload } });
  } catch {
    res.status(500).json({ error: 'ASSET_CREATE_FAILED', message: 'Failed to register asset.' });
  }
});

operationsRouter.patch('/assets/:assetId', requireTenantRole(['super_admin', 'hr_admin']), async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { assetId } = req.params;
  if (!isValidDocId(assetId)) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Invalid assetId.' });
    return;
  }
  const action = req.body?.action;

  try {
    const ref = getAdminDb().collection('tenants').doc(tenantId).collection('assets').doc(assetId);
    const now = Timestamp.now();
    if (action === 'return') {
      await ref.update({ status: 'returned', assignedUid: '', assignedName: '', returnedAt: now, updatedAt: now });
    } else if (action === 'assign' && req.body?.assignedUid) {
      await ref.update({
        status: 'assigned',
        assignedUid: req.body.assignedUid,
        assignedName: req.body.assignedName || req.body.assignedUid,
        updatedAt: now,
      });
    } else {
      res.status(400).json({ error: 'INVALID_ASSET_ACTION', message: 'Action must be assign or return.' });
      return;
    }
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'ASSET_UPDATE_FAILED', message: 'Failed to update asset.' });
  }
});

// --- MODULE 10: DYNAMIC APPROVAL WORKFLOWS & NOTIFICATIONS ---
operationsRouter.get('/workflows', requireTenantRole(['super_admin']), async (req: AuthenticatedRequest, res) => {
  const tenantId = req.actor!.tenantId!;
  try {
    const snap = await getAdminDb().collection('tenants').doc(tenantId).collection('approvalWorkflows').get();
    res.json({ workflows: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
  } catch {
    res.status(500).json({ error: 'WORKFLOWS_FAILED', message: 'Failed to list workflows.' });
  }
});

operationsRouter.post('/workflows', requireTenantRole(['super_admin']), async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { module, name, steps } = req.body as {
    module?: string;
    name?: string;
    steps?: WorkflowStepSnapshot[];
  };
  if (!module || !name || !Array.isArray(steps) || steps.length === 0) {
    res.status(400).json({ error: 'INVALID_WORKFLOW', message: 'Module, name, and at least one step are required.' });
    return;
  }

  try {
    const workflowId = `wf_${module}`;
    const now = Timestamp.now();
    const payload = {
      tenantId,
      workflowId,
      module,
      name: name.trim(),
      steps,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      createdBy: actor.uid,
    };
    await getAdminDb().collection('tenants').doc(tenantId).collection('approvalWorkflows').doc(workflowId).set(payload);
    res.status(201).json({ ok: true, workflow: payload });
  } catch {
    res.status(500).json({ error: 'WORKFLOW_SAVE_FAILED', message: 'Failed to save workflow.' });
  }
});

operationsRouter.get('/approvals', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  try {
    const colRef = getAdminDb().collection('tenants').doc(tenantId).collection('approvalRequests');
    let docs;
    if (actor.role === 'super_admin' || actor.role === 'finance_approver' || actor.role === 'hr_admin') {
      const snap = await colRef.orderBy('createdAt', 'desc').limit(150).get();
      docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } else if (actor.role === 'department_manager') {
      const snap = await colRef.orderBy('createdAt', 'desc').limit(150).get();
      docs = snap.docs
        .map((d): { id: string } & Record<string, unknown> => ({ ...(d.data() as Record<string, unknown>), id: d.id }))
        .filter(
          (row) =>
            (actor.departmentId && row.departmentId === actor.departmentId) ||
            row.requesterUid === actor.uid ||
            row.currentApproverUid === actor.uid,
        );
    } else {
      const snap = await colRef.where('requesterUid', '==', actor.uid).limit(100).get();
      docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    }

    res.json({ approvals: docs });
  } catch {
    res.status(500).json({ error: 'APPROVALS_LIST_FAILED', message: 'Failed to load approval requests.' });
  }
});

operationsRouter.patch('/approvals/:requestId/decision', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { requestId } = req.params;
  if (!isValidDocId(requestId)) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Invalid approval requestId.' });
    return;
  }
  const decision = req.body?.decision === 'approved' ? 'approved' : req.body?.decision === 'rejected' ? 'rejected' : null;
  const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim() : '';

  if (!decision) {
    res.status(400).json({ error: 'INVALID_DECISION', message: 'Decision must be approved or rejected.' });
    return;
  }

  try {
    const db = getAdminDb();
    const tenantRef = db.collection('tenants').doc(tenantId);
    const reqRef = tenantRef.collection('approvalRequests').doc(requestId);
    const snap = await reqRef.get();
    if (!snap.exists) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Approval request not found.' });
      return;
    }

    const data = snap.data()!;
    assertNotSelfApproval(data.requesterUid, actor.uid);

    if (
      actor.role === 'department_manager' &&
      data.departmentId &&
      actor.departmentId &&
      data.departmentId !== actor.departmentId &&
      data.currentApproverUid !== actor.uid
    ) {
      res.status(403).json({
        error: 'FORBIDDEN_OTHER_DEPARTMENT',
        message: 'Department managers can only decide requests for their own department.',
      });
      return;
    }

    if (actor.role !== 'super_admin' && data.currentRequiredRole !== actor.role && data.currentApproverUid !== actor.uid) {
      res.status(403).json({
        error: 'FORBIDDEN_APPROVAL_STEP',
        message: `Current step requires ${data.currentRequiredRole}.`,
      });
      return;
    }

    const now = Timestamp.now();
    const steps = (data.workflowSnapshot || []) as WorkflowStepSnapshot[];
    const nextIdx = Number(data.currentStepIndex || 0) + 1;
    const history = Array.isArray(data.history) ? [...data.history] : [];
    history.push({
      stepIndex: data.currentStepIndex || 0,
      actorUid: actor.uid,
      role: actor.role,
      decision,
      comment,
      decidedAt: now.toDate().toISOString(),
    });

    if (decision === 'rejected' || nextIdx >= steps.length) {
      await reqRef.update({
        status: decision,
        history,
        updatedAt: now,
      });
      await emitTenantNotification({
        tenantId,
        recipientUid: data.requesterUid,
        category: 'approval',
        title: `Request ${decision.toUpperCase()}`,
        body: `${data.summary} was ${decision}.`,
        createdBy: actor.uid,
      });
      res.json({ ok: true, status: decision });
      return;
    }

    const nextStep = steps[nextIdx];
    await reqRef.update({
      currentStepIndex: nextIdx,
      currentRequiredRole: nextStep.requiredRole,
      history,
      status: 'pending',
      updatedAt: now,
    });

    await writeTenantAuditLog({
      tenantId,
      actorUid: actor.uid,
      action: 'APPROVAL_STEP_ADVANCED',
      module: 'approvals',
      targetId: requestId,
      metadata: { nextStep: nextStep.requiredRole },
    });

    res.json({ ok: true, status: 'pending', nextRole: nextStep.requiredRole });
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode || 500;
    res.status(status).json({ error: 'APPROVAL_STEP_FAILED', message: err instanceof Error ? err.message : 'Error' });
  }
});

operationsRouter.get('/notifications', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  try {
    const snap = await getAdminDb()
      .collection('tenants')
      .doc(tenantId)
      .collection('notifications')
      .where('recipientUid', '==', actor.uid)
      .orderBy('createdAt', 'desc')
      .limit(50)
      .get();
    res.json({ notifications: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
  } catch {
    res.status(500).json({ error: 'NOTIFICATIONS_FAILED', message: 'Failed to load notifications.' });
  }
});

operationsRouter.get('/notifications/preferences', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  try {
    const snap = await getAdminDb()
      .collection('tenants')
      .doc(tenantId)
      .collection('notificationPreferences')
      .doc(actor.uid)
      .get();
    const data = snap.exists ? snap.data()! : {};
    res.json({
      preferences: {
        tenantId,
        uid: actor.uid,
        inAppEnabled: data.inAppEnabled !== false,
        pushEnabled: data.pushEnabled !== false,
        whatsappEnabled: data.whatsappEnabled !== false,
        fcmTokenCount: Array.isArray(data.fcmTokens) ? data.fcmTokens.length : 0,
      },
    });
  } catch {
    res.status(500).json({ error: 'NOTIFICATION_PREFS_FAILED', message: 'Failed to load notification preferences.' });
  }
});

operationsRouter.put('/notifications/preferences', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const inAppEnabled = req.body?.inAppEnabled !== false;
  const pushEnabled = req.body?.pushEnabled !== false;
  const whatsappEnabled = req.body?.whatsappEnabled !== false;

  try {
    const now = Timestamp.now();
    const ref = getAdminDb()
      .collection('tenants')
      .doc(tenantId)
      .collection('notificationPreferences')
      .doc(actor.uid);
    const existing = await ref.get();

    await ref.set(
      {
        tenantId,
        uid: actor.uid,
        inAppEnabled,
        pushEnabled,
        whatsappEnabled,
        updatedAt: now,
        createdAt: existing.exists ? existing.data()?.createdAt || now : now,
        createdBy: existing.exists ? existing.data()?.createdBy || actor.uid : actor.uid,
      },
      { merge: true }
    );

    res.json({
      ok: true,
      preferences: { tenantId, uid: actor.uid, inAppEnabled, pushEnabled, whatsappEnabled },
    });
  } catch {
    res.status(500).json({ error: 'NOTIFICATION_PREFS_SAVE_FAILED', message: 'Failed to save notification preferences.' });
  }
});

operationsRouter.post('/notifications/fcm-token', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';

  if (token.length < 20 || token.length > 512) {
    res.status(400).json({ error: 'INVALID_FCM_TOKEN', message: 'Valid FCM registration token is required.' });
    return;
  }

  try {
    const now = Timestamp.now();
    const ref = getAdminDb()
      .collection('tenants')
      .doc(tenantId)
      .collection('notificationPreferences')
      .doc(actor.uid);
    const existing = await ref.get();
    const currentTokens = Array.isArray(existing.data()?.fcmTokens)
      ? existing.data()!.fcmTokens.filter((t: unknown): t is string => typeof t === 'string')
      : [];
    const nextTokens = Array.from(new Set([token, ...currentTokens])).slice(0, 10);

    await ref.set(
      {
        tenantId,
        uid: actor.uid,
        fcmTokens: nextTokens,
        pushEnabled: existing.data()?.pushEnabled !== false,
        inAppEnabled: existing.data()?.inAppEnabled !== false,
        whatsappEnabled: existing.data()?.whatsappEnabled !== false,
        updatedAt: now,
        createdAt: existing.exists ? existing.data()?.createdAt || now : now,
        createdBy: existing.exists ? existing.data()?.createdBy || actor.uid : actor.uid,
      },
      { merge: true }
    );

    res.json({ ok: true, registeredCount: nextTokens.length });
  } catch {
    res.status(500).json({ error: 'FCM_TOKEN_REGISTER_FAILED', message: 'Failed to register FCM token.' });
  }
});

operationsRouter.post('/notifications/mark-all-read', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  try {
    const db = getAdminDb();
    const snap = await db
      .collection('tenants')
      .doc(tenantId)
      .collection('notifications')
      .where('recipientUid', '==', actor.uid)
      .where('read', '==', false)
      .limit(100)
      .get();

    const now = Timestamp.now();
    const batch = db.batch();
    for (const doc of snap.docs) {
      batch.update(doc.ref, { read: true, status: 'read', updatedAt: now });
    }
    if (!snap.empty) {
      await batch.commit();
    }
    res.json({ ok: true, markedCount: snap.size });
  } catch {
    res.status(500).json({ error: 'MARK_ALL_READ_FAILED', message: 'Failed to mark all notifications read.' });
  }
});

operationsRouter.patch('/notifications/:notificationId/read', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { notificationId } = req.params;
  if (!isValidDocId(notificationId)) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Invalid notificationId.' });
    return;
  }
  try {
    const ref = getAdminDb().collection('tenants').doc(tenantId).collection('notifications').doc(notificationId);
    const snap = await ref.get();
    if (!snap.exists || snap.data()?.recipientUid !== actor.uid) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Notification not found.' });
      return;
    }
    await ref.update({ read: true, status: 'read', updatedAt: Timestamp.now() });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'NOTIFICATION_READ_FAILED', message: 'Failed to mark notification read.' });
  }
});

// --- MODULE 11: TENANT REPORTS SUMMARY ---
operationsRouter.get('/reports/summary', requireTenantRole(['super_admin', 'hr_admin', 'finance_approver']), async (req: AuthenticatedRequest, res) => {
  const tenantId = req.actor!.tenantId!;
  try {
    const tenantRef = getAdminDb().collection('tenants').doc(tenantId);
    const [employeesSnap, attendanceSnap, leavesSnap, pfSnap, payrollSnap, expensesSnap, assetsSnap] = await Promise.all([
      tenantRef.collection('employees').get(),
      tenantRef.collection('attendance').limit(300).get(),
      tenantRef.collection('leaveRequests').limit(200).get(),
      tenantRef.collection('pfAccounts').get(),
      tenantRef.collection('payrollRuns').orderBy('createdAt', 'desc').limit(12).get(),
      tenantRef.collection('expenses').limit(200).get(),
      tenantRef.collection('assets').get(),
    ]);

    const pfTotalPkr = pfSnap.docs.reduce((s, d) => s + Number(d.data().closingBalancePkr || 0), 0);
    const payrollLatestNetPkr = payrollSnap.empty ? 0 : Number(payrollSnap.docs[0].data().totalNetPayablePkr || 0);
    const approvedExpensesPkr = expensesSnap.docs
      .filter((d) => d.data().status === 'approved')
      .reduce((s, d) => s + Number(d.data().amountPkr || 0), 0);

    res.json({
      headcountActive: employeesSnap.docs.filter((d) => d.data().status === 'active').length,
      headcountTotal: employeesSnap.size,
      attendanceRecords: attendanceSnap.size,
      pendingLeaves: leavesSnap.docs.filter((d) => d.data().status === 'pending').length,
      approvedLeaves: leavesSnap.docs.filter((d) => d.data().status === 'approved').length,
      pfTotalPoolPkr: pfTotalPkr,
      latestPayrollNetPkr: payrollLatestNetPkr,
      approvedExpensesPkr,
      assignedAssetsCount: assetsSnap.docs.filter((d) => d.data().status === 'assigned').length,
      payrollRuns: payrollSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    });
  } catch {
    res.status(500).json({ error: 'REPORTS_FAILED', message: 'Failed to aggregate tenant report summary.' });
  }
});
