import crypto from 'node:crypto';
import { Router } from 'express';
import { Timestamp } from 'firebase-admin/firestore';
import { requireAuth, requireTenantRole, type AuthenticatedRequest } from '../middleware/auth.ts';
import { isValidDocId } from '../middleware/security.ts';
import { writeTenantAuditLog } from '../services/approvalEngine.ts';
import { getAdminAuth, getAdminDb } from '../services/firebaseAdmin.ts';
import { hashPhoneLookup, normalizePhoneE164 } from '../services/whatsappOtp.ts';
import type { CompanyRole } from '../types/domain.ts';

const VALID_COMPANY_ROLES: ReadonlySet<CompanyRole> = new Set([
  'super_admin',
  'hr_admin',
  'finance_approver',
  'department_manager',
  'employee',
]);

export const orgRouter = Router();

orgRouter.use(requireAuth);

function requireTenant(req: AuthenticatedRequest): string {
  if (!req.actor?.tenantId) {
    throw Object.assign(new Error('Tenant membership required.'), { statusCode: 403 });
  }
  return req.actor.tenantId;
}

// --- Departments ---
orgRouter.get('/departments', async (req: AuthenticatedRequest, res) => {
  try {
    const tenantId = requireTenant(req);
    const snap = await getAdminDb()
      .collection('tenants')
      .doc(tenantId)
      .collection('departments')
      .orderBy('name', 'asc')
      .get();
    res.json({
      departments: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
    });
  } catch (err) {
    res.status(500).json({ error: 'LIST_DEPARTMENTS_FAILED', message: err instanceof Error ? err.message : 'Error' });
  }
});

orgRouter.post('/departments', requireTenantRole(['super_admin', 'hr_admin']), async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
  const managerUid = typeof req.body?.managerUid === 'string' ? req.body.managerUid.trim() : '';

  if (name.length < 2 || code.length < 1) {
    res.status(400).json({ error: 'INVALID_DEPARTMENT', message: 'Department name and code are required.' });
    return;
  }

  try {
    const db = getAdminDb();
    const departmentId = `dept_${crypto.randomBytes(5).toString('hex')}`;
    const now = Timestamp.now();

    const payload: Record<string, unknown> = {
      tenantId,
      departmentId,
      name,
      code,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      createdBy: actor.uid,
    };
    if (managerUid) payload.managerUid = managerUid;

    await db.collection('tenants').doc(tenantId).collection('departments').doc(departmentId).set(payload);
    await writeTenantAuditLog({
      tenantId,
      actorUid: actor.uid,
      action: 'DEPARTMENT_CREATED',
      module: 'departments',
      targetId: departmentId,
      metadata: { name, code },
    });

    res.status(201).json({ ok: true, department: { id: departmentId, ...payload } });
  } catch {
    res.status(500).json({ error: 'CREATE_DEPARTMENT_FAILED', message: 'Failed to create department.' });
  }
});

orgRouter.patch('/departments/:departmentId', requireTenantRole(['super_admin', 'hr_admin']), async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { departmentId } = req.params;
  if (!isValidDocId(departmentId)) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Invalid departmentId.' });
    return;
  }
  const updates: Record<string, unknown> = { updatedAt: Timestamp.now() };
  if (typeof req.body?.name === 'string' && req.body.name.trim().length >= 2) updates.name = req.body.name.trim();
  if (typeof req.body?.code === 'string' && req.body.code.trim().length >= 1) updates.code = req.body.code.trim().toUpperCase();
  if (req.body?.status === 'active' || req.body?.status === 'inactive') updates.status = req.body.status;
  if (typeof req.body?.managerUid === 'string') updates.managerUid = req.body.managerUid.trim();

  try {
    await getAdminDb().collection('tenants').doc(tenantId).collection('departments').doc(departmentId).update(updates);
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'UPDATE_DEPARTMENT_FAILED', message: 'Failed to update department.' });
  }
});

// --- Designations ---
orgRouter.get('/designations', async (req: AuthenticatedRequest, res) => {
  try {
    const tenantId = requireTenant(req);
    const snap = await getAdminDb()
      .collection('tenants')
      .doc(tenantId)
      .collection('designations')
      .orderBy('title', 'asc')
      .get();
    res.json({
      designations: snap.docs.map((d) => ({ id: d.id, ...d.data() })),
    });
  } catch {
    res.status(500).json({ error: 'LIST_DESIGNATIONS_FAILED', message: 'Failed to load designations.' });
  }
});

orgRouter.post('/designations', requireTenantRole(['super_admin', 'hr_admin']), async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const grade = typeof req.body?.grade === 'string' ? req.body.grade.trim() : '';

  if (title.length < 2) {
    res.status(400).json({ error: 'INVALID_DESIGNATION', message: 'Designation title is required.' });
    return;
  }

  try {
    const designationId = `desig_${crypto.randomBytes(5).toString('hex')}`;
    const now = Timestamp.now();
    const payload = {
      tenantId,
      designationId,
      title,
      grade,
      status: 'active',
      createdAt: now,
      updatedAt: now,
      createdBy: actor.uid,
    };
    await getAdminDb().collection('tenants').doc(tenantId).collection('designations').doc(designationId).set(payload);
    res.status(201).json({ ok: true, designation: { id: designationId, ...payload } });
  } catch {
    res.status(500).json({ error: 'CREATE_DESIGNATION_FAILED', message: 'Failed to create designation.' });
  }
});

// --- Employees ---
orgRouter.get('/employees', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;

  try {
    const colRef = getAdminDb().collection('tenants').doc(tenantId).collection('employees');
    let snap;
    if (actor.role === 'super_admin' || actor.role === 'hr_admin' || actor.role === 'finance_approver') {
      snap = await colRef.orderBy('createdAt', 'desc').limit(300).get();
    } else if (actor.role === 'department_manager' && actor.departmentId) {
      snap = await colRef.where('departmentId', '==', actor.departmentId).limit(200).get();
    } else {
      snap = await colRef.where('uid', '==', actor.uid).limit(1).get();
    }

    const employees = snap.docs.map((d) => {
      const data = d.data();
      // Hide compensation, CNIC, and masked phone from Department Managers
      if (actor.role === 'department_manager') {
        const {
          basicSalaryPkr: _b,
          houseAllowancePkr: _h,
          medicalAllowancePkr: _m,
          cnicMasked: _c,
          phoneMasked: _p,
          ...rest
        } = data;
        return { id: d.id, ...rest };
      }
      return { id: d.id, ...data };
    });

    res.json({ employees });
  } catch {
    res.status(500).json({ error: 'LIST_EMPLOYEES_FAILED', message: 'Failed to list employees.' });
  }
});

orgRouter.post('/employees', requireTenantRole(['super_admin', 'hr_admin']), async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const body = req.body as {
    fullName?: string;
    mobileNumber?: string;
    employeeCode?: string;
    cnicNumber?: string;
    departmentId?: string;
    designationId?: string;
    role?: CompanyRole;
    shiftType?: 'fixed' | 'flexi';
    basicSalaryPkr?: number;
    houseAllowancePkr?: number;
    medicalAllowancePkr?: number;
    approvalLimitPkr?: number;
  };

  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  const normalizedPhone = normalizePhoneE164(body.mobileNumber || '');
  const role: CompanyRole = body.role && VALID_COMPANY_ROLES.has(body.role) ? body.role : 'employee';
  const shiftType = body.shiftType === 'flexi' ? 'flexi' : 'fixed';
  const basicSalaryPkr = Number(body.basicSalaryPkr ?? 0);
  const houseAllowancePkr = Number(body.houseAllowancePkr ?? 0);
  const medicalAllowancePkr = Number(body.medicalAllowancePkr ?? 0);

  if (body.role && !VALID_COMPANY_ROLES.has(body.role)) {
    res.status(400).json({ error: 'INVALID_ROLE', message: 'Unsupported company role.' });
    return;
  }

  if (fullName.length < 2 || !normalizedPhone || basicSalaryPkr < 0 || houseAllowancePkr < 0 || medicalAllowancePkr < 0) {
    res.status(400).json({
      error: 'INVALID_EMPLOYEE_PAYLOAD',
      message: 'Valid fullName, mobileNumber, and non-negative PKR compensation are required.',
    });
    return;
  }

  // Only Super Admin can assign super_admin, hr_admin, or finance_approver
  if (actor.role !== 'super_admin' && role !== 'employee' && role !== 'department_manager') {
    res.status(403).json({
      error: 'FORBIDDEN_ROLE_ASSIGNMENT',
      message: 'Only Company Super Admin can assign admin or finance roles.',
    });
    return;
  }

  try {
    const db = getAdminDb();
    const auth = getAdminAuth();
    const phoneKey = hashPhoneLookup(normalizedPhone);

    const [tenantSnap, phoneSnap] = await Promise.all([
      db.collection('tenants').doc(tenantId).get(),
      db.collection('phoneIdentities').doc(phoneKey).get(),
    ]);

    if (!tenantSnap.exists) {
      res.status(404).json({ error: 'TENANT_NOT_FOUND', message: 'Tenant not found.' });
      return;
    }

    const tenantData = tenantSnap.data()!;
    const activeCount = Number(tenantData.activeMemberCount || 0);
    const limit = Number(tenantData.employeeLimit || 15);
    if (activeCount >= limit) {
      res.status(403).json({
        error: 'SUBSCRIPTION_EMPLOYEE_LIMIT_REACHED',
        message: `Employee limit (${limit}) reached for current subscription tier.`,
      });
      return;
    }

    if (phoneSnap.exists) {
      res.status(409).json({
        error: 'MOBILE_ALREADY_REGISTERED',
        message: 'This WhatsApp mobile number is already registered on WorkPulse.',
      });
      return;
    }

    const uid = `usr_${crypto.randomBytes(8).toString('hex')}`;
    const employeeId = `emp_${crypto.randomBytes(6).toString('hex')}`;
    const employeeCode =
      typeof body.employeeCode === 'string' && body.employeeCode.trim()
        ? body.employeeCode.trim().toUpperCase()
        : `WP-${String(activeCount + 1).padStart(4, '0')}`;

    const rawCnic = typeof body.cnicNumber === 'string' ? body.cnicNumber.trim() : '';
    const cnicMasked =
      rawCnic.length >= 6 ? `${rawCnic.slice(0, 5)}-*******-${rawCnic.slice(-1)}` : rawCnic;
    const maskedPhone = `${normalizedPhone.slice(0, 5)}****${normalizedPhone.slice(-3)}`;

    try {
      await auth.getUser(uid);
    } catch {
      await auth.createUser({
        uid,
        displayName: fullName,
        phoneNumber: normalizedPhone,
        disabled: false,
      });
    }

    const now = Timestamp.now();
    const tenantRef = db.collection('tenants').doc(tenantId);

    await db.runTransaction(async (tx) => {
      tx.set(db.collection('phoneIdentities').doc(phoneKey), {
        phoneHash: phoneKey,
        uid,
        tenantId,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      });

      tx.set(tenantRef.collection('members').doc(uid), {
        tenantId,
        uid,
        employeeId,
        displayName: fullName,
        role,
        departmentId: body.departmentId || null,
        approvalLimitPkr: typeof body.approvalLimitPkr === 'number' ? body.approvalLimitPkr : role === 'finance_approver' ? 500000 : 0,
        status: 'active',
        createdAt: now,
        updatedAt: now,
        createdBy: actor.uid,
      });

      tx.set(tenantRef.collection('employees').doc(employeeId), {
        tenantId,
        employeeId,
        employeeCode,
        uid,
        fullName,
        phoneMasked: maskedPhone,
        cnicMasked,
        departmentId: body.departmentId || '',
        designationId: body.designationId || '',
        role,
        shiftType,
        shiftId: shiftType === 'flexi' ? 'shift_flexi' : 'shift_fixed',
        basicSalaryPkr,
        houseAllowancePkr,
        medicalAllowancePkr,
        leaveBalances: { annual: 14, sick: 10, casual: 10 },
        status: 'active',
        joinedAt: now,
        createdAt: now,
        updatedAt: now,
        createdBy: actor.uid,
      });

      tx.set(tenantRef.collection('pfAccounts').doc(employeeId), {
        tenantId,
        employeeId,
        uid,
        employeeName: fullName,
        employeeContributionTotalPkr: 0,
        employerContributionTotalPkr: 0,
        accruedProfitPkr: 0,
        activeLoanBalancePkr: 0,
        closingBalancePkr: 0,
        vested: false,
        createdAt: now,
        updatedAt: now,
        createdBy: actor.uid,
      });

      tx.update(tenantRef, {
        activeMemberCount: activeCount + 1,
        updatedAt: now,
      });
    });

    await writeTenantAuditLog({
      tenantId,
      actorUid: actor.uid,
      action: 'EMPLOYEE_ONBOARDED',
      module: 'employees',
      targetId: employeeId,
      metadata: { employeeCode, role, shiftType },
    });

    res.status(201).json({
      ok: true,
      employee: { id: employeeId, employeeId, employeeCode, uid, fullName, role, shiftType, status: 'active' },
    });
  } catch (err) {
    res.status(500).json({
      error: 'CREATE_EMPLOYEE_FAILED',
      message: err instanceof Error ? err.message : 'Failed to onboard employee.',
    });
  }
});

orgRouter.patch('/employees/:employeeId', requireTenantRole(['super_admin', 'hr_admin']), async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { employeeId } = req.params;
  if (!isValidDocId(employeeId)) {
    res.status(400).json({ error: 'INVALID_ID', message: 'Invalid employeeId.' });
    return;
  }

  try {
    const db = getAdminDb();
    const tenantRef = db.collection('tenants').doc(tenantId);
    const empRef = tenantRef.collection('employees').doc(employeeId);
    const empSnap = await empRef.get();

    if (!empSnap.exists) {
      res.status(404).json({ error: 'EMPLOYEE_NOT_FOUND', message: 'Employee record not found.' });
      return;
    }

    const existing = empSnap.data()!;
    const now = Timestamp.now();
    const empUpdates: Record<string, unknown> = { updatedAt: now };
    const memberUpdates: Record<string, unknown> = { updatedAt: now };

    if (typeof req.body?.fullName === 'string' && req.body.fullName.trim().length >= 2) {
      empUpdates.fullName = req.body.fullName.trim();
      memberUpdates.displayName = req.body.fullName.trim();
    }
    if (typeof req.body?.departmentId === 'string') {
      empUpdates.departmentId = req.body.departmentId;
      memberUpdates.departmentId = req.body.departmentId || null;
    }
    if (typeof req.body?.designationId === 'string') empUpdates.designationId = req.body.designationId;
    if (req.body?.shiftType === 'fixed' || req.body?.shiftType === 'flexi') {
      empUpdates.shiftType = req.body.shiftType;
      empUpdates.shiftId = req.body.shiftType === 'flexi' ? 'shift_flexi' : 'shift_fixed';
    }
    if (typeof req.body?.basicSalaryPkr === 'number' && req.body.basicSalaryPkr >= 0) {
      empUpdates.basicSalaryPkr = req.body.basicSalaryPkr;
    }
    if (typeof req.body?.houseAllowancePkr === 'number' && req.body.houseAllowancePkr >= 0) {
      empUpdates.houseAllowancePkr = req.body.houseAllowancePkr;
    }
    if (typeof req.body?.medicalAllowancePkr === 'number' && req.body.medicalAllowancePkr >= 0) {
      empUpdates.medicalAllowancePkr = req.body.medicalAllowancePkr;
    }
    if (req.body?.status === 'active' || req.body?.status === 'inactive') {
      empUpdates.status = req.body.status;
      memberUpdates.status = req.body.status;
    }
    if (actor.role === 'super_admin' && typeof req.body?.role === 'string') {
      if (!VALID_COMPANY_ROLES.has(req.body.role as CompanyRole)) {
        res.status(400).json({ error: 'INVALID_ROLE', message: 'Unsupported company role.' });
        return;
      }
      empUpdates.role = req.body.role;
      memberUpdates.role = req.body.role;
    }
    if (actor.role === 'super_admin' && typeof req.body?.approvalLimitPkr === 'number' && req.body.approvalLimitPkr >= 0) {
      memberUpdates.approvalLimitPkr = req.body.approvalLimitPkr;
    }

    await db.runTransaction(async (tx) => {
      tx.update(empRef, empUpdates);
      tx.update(tenantRef.collection('members').doc(existing.uid), memberUpdates);
    });

    if (req.body?.status === 'inactive' && typeof existing.uid === 'string') {
      await getAdminAuth().revokeRefreshTokens(existing.uid).catch(() => {});
    }

    await writeTenantAuditLog({
      tenantId,
      actorUid: actor.uid,
      action: 'EMPLOYEE_UPDATED',
      module: 'employees',
      targetId: employeeId,
      metadata: { updatedKeys: Object.keys(empUpdates) },
    });

    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'UPDATE_EMPLOYEE_FAILED', message: 'Failed to update employee.' });
  }
});

// --- Employee Document Metadata (/files) ---
orgRouter.get('/files', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;

  try {
    const colRef = getAdminDb().collection('tenants').doc(tenantId).collection('files');
    const snap =
      actor.role === 'super_admin' || actor.role === 'hr_admin'
        ? await colRef.orderBy('createdAt', 'desc').limit(200).get()
        : await colRef.where('ownerUid', '==', actor.uid).limit(100).get();

    res.json({ files: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
  } catch {
    res.status(500).json({ error: 'LIST_FILES_FAILED', message: 'Failed to list documents.' });
  }
});

orgRouter.post('/files', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const body = req.body as {
    ownerUid?: string;
    category?: 'cnic_front' | 'cnic_back' | 'resume' | 'contract' | 'leave_doc' | 'receipt' | 'company_doc' | 'avatar';
    fileName?: string;
    storagePath?: string;
    contentType?: string;
    sizeBytes?: number;
  };

  const targetOwnerUid =
    (actor.role === 'super_admin' || actor.role === 'hr_admin') && body.ownerUid
      ? body.ownerUid
      : actor.uid;

  if (!body.category || !body.fileName || !body.storagePath) {
    res.status(400).json({ error: 'INVALID_FILE_METADATA', message: 'category, fileName, and storagePath are required.' });
    return;
  }

  const normalizedPath = body.storagePath.trim();
  if (!normalizedPath.startsWith(`tenants/${tenantId}/`) || normalizedPath.includes('..')) {
    res.status(400).json({
      error: 'INVALID_STORAGE_PATH',
      message: 'storagePath must stay inside your tenant directory.',
    });
    return;
  }
  if (body.category === 'company_doc' && actor.role !== 'super_admin' && actor.role !== 'hr_admin') {
    res.status(403).json({
      error: 'FORBIDDEN_COMPANY_DOC',
      message: 'Only HR Admin or Super Admin can upload company documents.',
    });
    return;
  }

  try {
    const fileId = `fil_${crypto.randomBytes(6).toString('hex')}`;
    const now = Timestamp.now();
    const payload = {
      tenantId,
      fileId,
      ownerUid: targetOwnerUid,
      category: body.category,
      fileName: body.fileName.slice(0, 180),
      storagePath: body.storagePath,
      contentType: body.contentType || 'application/pdf',
      sizeBytes: Number(body.sizeBytes || 0),
      createdAt: now,
      updatedAt: now,
      createdBy: actor.uid,
    };
    await getAdminDb().collection('tenants').doc(tenantId).collection('files').doc(fileId).set(payload);
    res.status(201).json({ ok: true, file: { id: fileId, ...payload } });
  } catch {
    res.status(500).json({ error: 'SAVE_FILE_METADATA_FAILED', message: 'Failed to save document metadata.' });
  }
});

// --- Company Settings ---
orgRouter.get('/settings', async (req: AuthenticatedRequest, res) => {
  try {
    const tenantId = requireTenant(req);
    const snap = await getAdminDb().collection('tenants').doc(tenantId).collection('settings').doc('company').get();
    res.json({ settings: snap.exists ? snap.data() : {} });
  } catch {
    res.status(500).json({ error: 'READ_SETTINGS_FAILED', message: 'Failed to read company settings.' });
  }
});

orgRouter.put('/settings', requireTenantRole(['super_admin']), async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const body = req.body as {
    companyName?: string;
    geofenceEnabled?: boolean;
    officeLat?: number;
    officeLng?: number;
    geofenceRadiusMeters?: number;
    selfieRequired?: boolean;
    taxRatePct?: number;
  };

  try {
    const now = Timestamp.now();
    const payload: Record<string, unknown> = {
      tenantId,
      geofenceEnabled: Boolean(body.geofenceEnabled),
      geofenceRadiusMeters: Number(body.geofenceRadiusMeters ?? 250),
      selfieRequired: Boolean(body.selfieRequired),
      taxRatePct: Number(body.taxRatePct ?? 5),
      updatedAt: now,
    };
    if (typeof body.companyName === 'string' && body.companyName.trim().length >= 2) {
      payload.companyName = body.companyName.trim();
    }
    if (typeof body.officeLat === 'number') payload.officeLat = body.officeLat;
    if (typeof body.officeLng === 'number') payload.officeLng = body.officeLng;

    await getAdminDb().collection('tenants').doc(tenantId).collection('settings').doc('company').set(payload, { merge: true });
    res.json({ ok: true, settings: payload });
  } catch {
    res.status(500).json({ error: 'SAVE_SETTINGS_FAILED', message: 'Failed to update company settings.' });
  }
});
