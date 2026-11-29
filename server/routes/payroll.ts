import crypto from 'node:crypto';
import { Router } from 'express';
import { Timestamp } from 'firebase-admin/firestore';
import { requireAuth, requireTenantRole, type AuthenticatedRequest } from '../middleware/auth.ts';
import { emitTenantNotification, writeTenantAuditLog } from '../services/approvalEngine.ts';
import { getAdminDb } from '../services/firebaseAdmin.ts';

export const payrollRouter = Router();
payrollRouter.use(requireAuth);

payrollRouter.get('/runs', requireTenantRole(['super_admin', 'finance_approver']), async (req: AuthenticatedRequest, res) => {
  const tenantId = req.actor!.tenantId!;
  try {
    const snap = await getAdminDb()
      .collection('tenants')
      .doc(tenantId)
      .collection('payrollRuns')
      .orderBy('createdAt', 'desc')
      .limit(48)
      .get();
    res.json({ runs: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
  } catch {
    res.status(500).json({ error: 'PAYROLL_RUNS_FAILED', message: 'Failed to list payroll runs.' });
  }
});

payrollRouter.get('/payslips', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  try {
    const colRef = getAdminDb().collection('tenants').doc(tenantId).collection('payslips');
    const snap =
      actor.role === 'super_admin' || actor.role === 'finance_approver'
        ? await colRef.orderBy('createdAt', 'desc').limit(300).get()
        : await colRef.where('uid', '==', actor.uid).orderBy('createdAt', 'desc').limit(36).get();
    res.json({ payslips: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
  } catch {
    res.status(500).json({ error: 'PAYSLIPS_FAILED', message: 'Failed to load payslips.' });
  }
});

payrollRouter.post('/runs', requireTenantRole(['super_admin', 'finance_approver']), async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const month = typeof req.body?.month === 'string' ? req.body.month.trim() : '';
  const overtimeHourlyRatePkr = Math.max(0, Number(req.body?.overtimeHourlyRatePkr ?? 0));

  if (!/^\d{4}-\d{2}$/.test(month)) {
    res.status(400).json({ error: 'INVALID_MONTH', message: 'Month must be in YYYY-MM format.' });
    return;
  }

  try {
    const db = getAdminDb();
    const tenantRef = db.collection('tenants').doc(tenantId);
    const runId = `pay_${month.replace('-', '_')}`;
    const runRef = tenantRef.collection('payrollRuns').doc(runId);

    const [existingRun, employeesSnap, pfPolicySnap, settingsSnap, attendanceSnap] = await Promise.all([
      runRef.get(),
      tenantRef.collection('employees').where('status', '==', 'active').get(),
      tenantRef.collection('pfPolicies').doc('default').get(),
      tenantRef.collection('settings').doc('company').get(),
      tenantRef.collection('attendance').where('date', '>=', `${month}-01`).where('date', '<=', `${month}-31`).get(),
    ]);

    if (existingRun.exists) {
      res.status(409).json({
        error: 'DUPLICATE_PAYROLL_RUN_LOCKED',
        message: `Payroll run for ${month} already exists (${existingRun.data()?.status}). Duplicate runs are prohibited.`,
      });
      return;
    }

    const pfPolicy = pfPolicySnap.exists
      ? pfPolicySnap.data()!
      : { enabled: true, employeeContributionPct: 8.33, employerContributionPct: 8.33 };
    const taxRatePct = Number(settingsSnap.data()?.taxRatePct ?? 5);

    const overtimeByUid = new Map<string, number>();
    for (const attDoc of attendanceSnap.docs) {
      const a = attDoc.data();
      const prev = overtimeByUid.get(a.uid) || 0;
      overtimeByUid.set(a.uid, prev + Number(a.overtimeMinutes || 0));
    }

    const now = Timestamp.now();
    let totalGrossPkr = 0;
    let totalNetPkr = 0;
    let totalPfPkr = 0;
    const notifyUids: Array<{ uid: string; netPkr: number }> = [];

    await db.runTransaction(async (tx) => {
      // Read all PF accounts first
      const pfDocs = await Promise.all(
        employeesSnap.docs.map((empDoc) =>
          tx.get(tenantRef.collection('pfAccounts').doc(empDoc.id))
        )
      );

      employeesSnap.docs.forEach((empDoc, index) => {
        const emp = empDoc.data();
        const basicPkr = Number(emp.basicSalaryPkr || 0);
        const housePkr = Number(emp.houseAllowancePkr || 0);
        const medicalPkr = Number(emp.medicalAllowancePkr || 0);
        const overtimeMins = overtimeByUid.get(emp.uid) || 0;
        const overtimePkr = Math.round((overtimeMins / 60) * overtimeHourlyRatePkr);

        const grossPkr = basicPkr + housePkr + medicalPkr + overtimePkr;
        const pfEmployeePkr = pfPolicy.enabled ? Math.round((basicPkr * Number(pfPolicy.employeeContributionPct || 8.33)) / 100) : 0;
        const pfEmployerPkr = pfPolicy.enabled ? Math.round((basicPkr * Number(pfPolicy.employerContributionPct || 8.33)) / 100) : 0;
        const taxPkr = Math.round((grossPkr * taxRatePct) / 100);

        const pfSnap = pfDocs[index];
        const pfData = pfSnap.exists ? pfSnap.data()! : null;
        const activeLoan = Number(pfData?.activeLoanBalancePkr || 0);
        const installmentCap = Number(pfData?.monthlyLoanInstallmentPkr || 0);
        const pfLoanDeductionPkr = activeLoan > 0 && installmentCap > 0 ? Math.min(activeLoan, installmentCap) : 0;

        const totalDeductionsPkr = pfEmployeePkr + taxPkr + pfLoanDeductionPkr;
        const netPayablePkr = Math.max(0, grossPkr - totalDeductionsPkr);

        const payslipId = `slp_${month.replace('-', '_')}_${empDoc.id}`;
        tx.set(tenantRef.collection('payslips').doc(payslipId), {
          tenantId,
          payslipId,
          runId,
          month,
          employeeId: empDoc.id,
          uid: emp.uid,
          employeeCode: emp.employeeCode || '',
          employeeName: emp.fullName || '',
          basicSalaryPkr: basicPkr,
          houseAllowancePkr: housePkr,
          medicalAllowancePkr: medicalPkr,
          overtimePkr,
          grossSalaryPkr: grossPkr,
          pfEmployeeDeductionPkr: pfEmployeePkr,
          pfEmployerContributionPkr: pfEmployerPkr,
          taxDeductionPkr: taxPkr,
          pfLoanDeductionPkr,
          totalDeductionsPkr,
          netPayablePkr,
          currency: 'PKR',
          status: 'generated',
          createdAt: now,
          updatedAt: now,
          createdBy: actor.uid,
        });

        // Post PF contribution + loan repayment atomically
        if (pfPolicy.enabled && (pfEmployeePkr + pfEmployerPkr > 0 || pfLoanDeductionPkr > 0)) {
          const opening = Number(pfData?.closingBalancePkr || 0);
          const credit = pfEmployeePkr + pfEmployerPkr + pfLoanDeductionPkr;
          const closing = opening + credit;
          const txId = `pftx_${crypto.randomBytes(6).toString('hex')}`;

          tx.set(
            tenantRef.collection('pfAccounts').doc(empDoc.id),
            {
              tenantId,
              employeeId: empDoc.id,
              uid: emp.uid,
              employeeName: emp.fullName || '',
              employeeContributionTotalPkr: Number(pfData?.employeeContributionTotalPkr || 0) + pfEmployeePkr,
              employerContributionTotalPkr: Number(pfData?.employerContributionTotalPkr || 0) + pfEmployerPkr,
              activeLoanBalancePkr: Math.max(0, activeLoan - pfLoanDeductionPkr),
              closingBalancePkr: closing,
              updatedAt: now,
              createdAt: pfData?.createdAt || now,
              createdBy: pfData?.createdBy || actor.uid,
            },
            { merge: true }
          );

          tx.set(tenantRef.collection('pfLedger').doc(txId), {
            tenantId,
            transactionId: txId,
            employeeId: empDoc.id,
            uid: emp.uid,
            type: 'monthly_payroll_contribution',
            periodLabel: month,
            openingBalancePkr: opening,
            employeeContributionPkr: pfEmployeePkr,
            employerContributionPkr: pfEmployerPkr,
            loanRepaymentPkr: pfLoanDeductionPkr,
            amountPkr: credit,
            closingBalancePkr: closing,
            createdAt: now,
            updatedAt: now,
            createdBy: actor.uid,
          });
        }

        totalGrossPkr += grossPkr;
        totalNetPkr += netPayablePkr;
        totalPfPkr += pfEmployeePkr + pfEmployerPkr;
        notifyUids.push({ uid: emp.uid, netPkr: netPayablePkr });
      });

      tx.set(runRef, {
        tenantId,
        runId,
        month,
        employeeCount: employeesSnap.size,
        totalGrossPkr,
        totalNetPayablePkr: totalNetPkr,
        totalPfContributionPkr: totalPfPkr,
        currency: 'PKR',
        status: 'processed',
        createdAt: now,
        updatedAt: now,
        createdBy: actor.uid,
      });
    });

    await Promise.all(
      notifyUids.slice(0, 50).map((item) =>
        emitTenantNotification({
          tenantId,
          recipientUid: item.uid,
          category: 'payroll',
          title: `Payslip Ready (${month})`,
          body: `Your monthly PKR payslip for ${month} has been processed (Net: PKR ${item.netPkr.toLocaleString()}).`,
          createdBy: actor.uid,
        })
      )
    );

    await writeTenantAuditLog({
      tenantId,
      actorUid: actor.uid,
      action: 'PAYROLL_RUN_PROCESSED',
      module: 'payroll',
      targetId: runId,
      metadata: { month, employeeCount: employeesSnap.size, totalNetPkr },
    });

    res.status(201).json({ ok: true, runId, employeeCount: employeesSnap.size, totalNetPkr });
  } catch (err) {
    res.status(500).json({ error: 'PAYROLL_RUN_FAILED', message: err instanceof Error ? err.message : 'Payroll run failed.' });
  }
});

payrollRouter.post('/runs/:runId/close', requireTenantRole(['super_admin', 'finance_approver']), async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { runId } = req.params;

  try {
    const now = Timestamp.now();
    await getAdminDb().collection('tenants').doc(tenantId).collection('payrollRuns').doc(runId).update({
      status: 'closed',
      closedByUid: actor.uid,
      closedAt: now,
      updatedAt: now,
    });
    res.json({ ok: true, status: 'closed' });
  } catch {
    res.status(500).json({ error: 'PAYROLL_CLOSE_FAILED', message: 'Failed to close payroll run.' });
  }
});
