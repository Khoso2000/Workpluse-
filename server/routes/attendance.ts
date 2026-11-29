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
} from '../services/approvalEngine.ts';
import { getAdminDb } from '../services/firebaseAdmin.ts';

export const attendanceRouter = Router();
attendanceRouter.use(requireAuth);

function karachiDateKey(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  return `${y}-${m}-${d}`;
}

function karachiMinutesOfDay(date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hh = Number(parts.find((p) => p.type === 'hour')?.value || '0');
  const mm = Number(parts.find((p) => p.type === 'minute')?.value || '0');
  return hh * 60 + mm;
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

attendanceRouter.get('/shifts', async (req: AuthenticatedRequest, res) => {
  const tenantId = req.actor?.tenantId;
  if (!tenantId) {
    res.status(403).json({ error: 'TENANT_REQUIRED', message: 'Tenant required.' });
    return;
  }
  try {
    const snap = await getAdminDb().collection('tenants').doc(tenantId).collection('shifts').get();
    res.json({ shifts: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
  } catch {
    res.status(500).json({ error: 'SHIFTS_LIST_FAILED', message: 'Failed to load shifts.' });
  }
});

attendanceRouter.post('/shifts', requireTenantRole(['super_admin', 'hr_admin']), async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { name, mode, startTime, endTime, windowStart, windowEnd, requiredMinutes } = req.body as {
    name?: string;
    mode?: 'fixed' | 'flexi';
    startTime?: string;
    endTime?: string;
    windowStart?: string;
    windowEnd?: string;
    requiredMinutes?: number;
  };

  if (!name || (mode !== 'fixed' && mode !== 'flexi')) {
    res.status(400).json({ error: 'INVALID_SHIFT', message: 'Shift name and mode (fixed/flexi) required.' });
    return;
  }

  try {
    const shiftId = `shf_${crypto.randomBytes(5).toString('hex')}`;
    const now = Timestamp.now();
    const payload = {
      tenantId,
      shiftId,
      name: name.trim(),
      mode,
      startTime: startTime || '09:00',
      endTime: endTime || '17:45',
      windowStart: windowStart || '09:00',
      windowEnd: windowEnd || '10:30',
      requiredMinutes: Number(requiredMinutes || (mode === 'flexi' ? 540 : 525)),
      status: 'active',
      createdAt: now,
      updatedAt: now,
      createdBy: actor.uid,
    };
    await getAdminDb().collection('tenants').doc(tenantId).collection('shifts').doc(shiftId).set(payload);
    res.status(201).json({ ok: true, shift: { id: shiftId, ...payload } });
  } catch {
    res.status(500).json({ error: 'SHIFT_CREATE_FAILED', message: 'Failed to create shift.' });
  }
});

attendanceRouter.get('/records', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  try {
    const colRef = getAdminDb().collection('tenants').doc(tenantId).collection('attendance');
    let snap;
    if (actor.role === 'super_admin' || actor.role === 'hr_admin') {
      snap = await colRef.orderBy('createdAt', 'desc').limit(200).get();
    } else if (actor.role === 'department_manager' && actor.departmentId) {
      snap = await colRef.where('departmentId', '==', actor.departmentId).limit(150).get();
    } else {
      snap = await colRef.where('uid', '==', actor.uid).limit(90).get();
    }
    res.json({ records: snap.docs.map((d) => ({ id: d.id, ...d.data() })) });
  } catch {
    res.status(500).json({ error: 'ATTENDANCE_LIST_FAILED', message: 'Failed to load attendance records.' });
  }
});

attendanceRouter.post('/check-in', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { lat, lng, directDuty, directDutyNote, selfiePath } = req.body as {
    lat?: number;
    lng?: number;
    directDuty?: boolean;
    directDutyNote?: string;
    selfiePath?: string;
  };

  try {
    const db = getAdminDb();
    const tenantRef = db.collection('tenants').doc(tenantId);
    const nowDate = new Date();
    const nowTs = Timestamp.fromDate(nowDate);
    const dateKey = karachiDateKey(nowDate);
    const attendanceId = `att_${actor.uid}_${dateKey}`;

    const [attSnap, empSnap, settingsSnap] = await Promise.all([
      tenantRef.collection('attendance').doc(attendanceId).get(),
      actor.employeeId ? tenantRef.collection('employees').doc(actor.employeeId).get() : Promise.resolve(null),
      tenantRef.collection('settings').doc('company').get(),
    ]);

    if (attSnap.exists && attSnap.data()?.checkInAt) {
      res.status(409).json({ error: 'ALREADY_CHECKED_IN', message: `Already checked in for ${dateKey}.` });
      return;
    }

    const empData = empSnap && empSnap.exists ? empSnap.data() : null;
    const shiftType = empData?.shiftType === 'flexi' ? 'flexi' : 'fixed';
    const settings = settingsSnap.exists ? settingsSnap.data() : {};

    let geofenceVerified = true;
    let distanceMeters: number | null = null;
    if (settings?.geofenceEnabled && !directDuty) {
      if (typeof lat !== 'number' || typeof lng !== 'number') {
        res.status(400).json({ error: 'GPS_REQUIRED', message: 'GPS coordinates are required for office check-in.' });
        return;
      }
      if (typeof settings.officeLat === 'number' && typeof settings.officeLng === 'number') {
        distanceMeters = Math.round(haversineMeters(lat, lng, settings.officeLat, settings.officeLng));
        const radius = Number(settings.geofenceRadiusMeters || 250);
        geofenceVerified = distanceMeters <= radius;
        if (!geofenceVerified) {
          res.status(403).json({
            error: 'OUTSIDE_GEOFENCE',
            message: `Check-in location is ${distanceMeters}m from office (limit ${radius}m). Use Direct Duty if on client visit.`,
          });
          return;
        }
      }
    }

    if (settings?.selfieRequired && !selfiePath) {
      res.status(400).json({ error: 'SELFIE_REQUIRED', message: 'Selfie upload is required by company policy.' });
      return;
    }

    const minutes = karachiMinutesOfDay(nowDate);
    let lateMinutes = 0;
    let attendanceStatus = 'present';
    if (shiftType === 'fixed') {
      // Fixed: 09:00 (540m) to 17:45 (1065m)
      if (minutes > 540) {
        lateMinutes = minutes - 540;
        if (lateMinutes > 15) attendanceStatus = 'late';
      }
    } else {
      // Flexi: arrival window 09:00 (540m) to 10:30 (630m), 9h required duration
      if (minutes > 630) {
        lateMinutes = minutes - 630;
        attendanceStatus = 'late';
      }
    }

    const targetEndMinutes = shiftType === 'flexi' ? Math.max(minutes, 540) + 540 : 1065;
    const checkInTimeStr = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(nowDate);

    const payload = {
      tenantId,
      attendanceId,
      employeeId: actor.employeeId || actor.uid,
      uid: actor.uid,
      employeeName: empData?.fullName || actor.uid,
      departmentId: actor.departmentId || '',
      date: dateKey,
      shiftType,
      checkInAt: nowTs,
      checkInTimeKarachi: checkInTimeStr,
      targetCheckOutMinutes: targetEndMinutes,
      lateMinutes,
      workedMinutes: 0,
      overtimeMinutes: 0,
      directDuty: Boolean(directDuty),
      directDutyNote: directDutyNote || '',
      geofenceVerified,
      distanceMeters,
      status: directDuty ? 'direct_duty_pending' : attendanceStatus,
      correctionStatus: 'none',
      createdAt: nowTs,
      updatedAt: nowTs,
      createdBy: actor.uid,
    };

    await tenantRef.collection('attendance').doc(attendanceId).set(payload);

    if (directDuty) {
      await createDynamicApprovalRequest({
        tenantId,
        module: 'attendance_correction',
        targetId: attendanceId,
        requesterUid: actor.uid,
        requesterName: String(empData?.fullName || actor.uid),
        departmentId: actor.departmentId,
        amountPkr: 0,
        summary: `Direct Duty check-in on ${dateKey}: ${directDutyNote || 'Field assignment'}`,
      });
    }

    res.status(201).json({ ok: true, record: payload });
  } catch (err) {
    res.status(500).json({ error: 'CHECKIN_FAILED', message: err instanceof Error ? err.message : 'Check-in failed.' });
  }
});

attendanceRouter.post('/check-out', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;

  try {
    const db = getAdminDb();
    const nowDate = new Date();
    const nowTs = Timestamp.fromDate(nowDate);
    const dateKey = karachiDateKey(nowDate);
    const attendanceId = `att_${actor.uid}_${dateKey}`;
    const attRef = db.collection('tenants').doc(tenantId).collection('attendance').doc(attendanceId);
    const snap = await attRef.get();

    if (!snap.exists || !snap.data()?.checkInAt) {
      res.status(400).json({ error: 'NOT_CHECKED_IN', message: 'Cannot check out before checking in today.' });
      return;
    }
    if (snap.data()?.checkOutAt) {
      res.status(409).json({ error: 'ALREADY_CHECKED_OUT', message: 'Already checked out for today.' });
      return;
    }

    const existing = snap.data()!;
    const checkInDate = (existing.checkInAt as Timestamp).toDate();
    const workedMinutes = Math.max(0, Math.round((nowDate.getTime() - checkInDate.getTime()) / 60000));
    const requiredMinutes = existing.shiftType === 'flexi' ? 540 : 525;
    const overtimeMinutes = Math.max(0, workedMinutes - requiredMinutes);
    const earlyOutMinutes = Math.max(0, requiredMinutes - workedMinutes);

    const checkOutTimeStr = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(nowDate);

    await attRef.update({
      checkOutAt: nowTs,
      checkOutTimeKarachi: checkOutTimeStr,
      workedMinutes,
      overtimeMinutes,
      earlyOutMinutes,
      updatedAt: nowTs,
    });

    res.json({
      ok: true,
      checkOutTimeKarachi: checkOutTimeStr,
      workedMinutes,
      overtimeMinutes,
      earlyOutMinutes,
    });
  } catch {
    res.status(500).json({ error: 'CHECKOUT_FAILED', message: 'Check-out failed.' });
  }
});

attendanceRouter.post('/corrections', async (req: AuthenticatedRequest, res) => {
  const actor = req.actor!;
  const tenantId = actor.tenantId!;
  const { date, requestedCheckInTime, requestedCheckOutTime, reason } = req.body as {
    date?: string;
    requestedCheckInTime?: string;
    requestedCheckOutTime?: string;
    reason?: string;
  };

  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !reason || reason.trim().length < 3) {
    res.status(400).json({ error: 'INVALID_CORRECTION', message: 'Valid date (YYYY-MM-DD) and correction reason are required.' });
    return;
  }

  try {
    const db = getAdminDb();
    const attendanceId = `att_${actor.uid}_${date}`;
    const attRef = db.collection('tenants').doc(tenantId).collection('attendance').doc(attendanceId);
    const now = Timestamp.now();

    const snap = await attRef.get();
    if (!snap.exists) {
      await attRef.set({
        tenantId,
        attendanceId,
        employeeId: actor.employeeId || actor.uid,
        uid: actor.uid,
        departmentId: actor.departmentId || '',
        date,
        shiftType: 'fixed',
        status: 'correction_pending',
        correctionStatus: 'pending',
        correctionRequest: {
          requestedCheckInTime: requestedCheckInTime || '09:00',
          requestedCheckOutTime: requestedCheckOutTime || '17:45',
          reason: reason.trim(),
        },
        createdAt: now,
        updatedAt: now,
        createdBy: actor.uid,
      });
    } else {
      await attRef.update({
        correctionStatus: 'pending',
        correctionRequest: {
          requestedCheckInTime: requestedCheckInTime || '09:00',
          requestedCheckOutTime: requestedCheckOutTime || '17:45',
          reason: reason.trim(),
        },
        updatedAt: now,
      });
    }

    await createDynamicApprovalRequest({
      tenantId,
      module: 'attendance_correction',
      targetId: attendanceId,
      requesterUid: actor.uid,
      requesterName: actor.uid,
      departmentId: actor.departmentId,
      amountPkr: 0,
      summary: `Attendance correction for ${date}: ${reason.trim()}`,
    });

    res.status(201).json({ ok: true, attendanceId });
  } catch {
    res.status(500).json({ error: 'CORRECTION_FAILED', message: 'Failed to submit attendance correction.' });
  }
});

attendanceRouter.patch(
  '/corrections/:attendanceId/decision',
  requireTenantRole(['super_admin', 'hr_admin', 'department_manager']),
  async (req: AuthenticatedRequest, res) => {
    const actor = req.actor!;
    const tenantId = actor.tenantId!;
    const { attendanceId } = req.params;
    if (!isValidDocId(attendanceId)) {
      res.status(400).json({ error: 'INVALID_ID', message: 'Invalid attendanceId.' });
      return;
    }
    const decision = req.body?.decision === 'approved' ? 'approved' : req.body?.decision === 'rejected' ? 'rejected' : null;
    if (!decision) {
      res.status(400).json({ error: 'INVALID_DECISION', message: 'Decision must be approved or rejected.' });
      return;
    }

    try {
      const db = getAdminDb();
      const attRef = db.collection('tenants').doc(tenantId).collection('attendance').doc(attendanceId);
      const snap = await attRef.get();
      if (!snap.exists) {
        res.status(404).json({ error: 'RECORD_NOT_FOUND', message: 'Attendance record not found.' });
        return;
      }

      const data = snap.data()!;
      assertNotSelfApproval(data.uid, actor.uid);

      if (actor.role === 'department_manager' && actor.departmentId !== data.departmentId) {
        res.status(403).json({ error: 'FORBIDDEN_OTHER_DEPARTMENT', message: 'Managers can only approve their own department.' });
        return;
      }

      const now = Timestamp.now();
      await attRef.update({
        correctionStatus: decision,
        status: decision === 'approved' ? 'present' : data.status,
        checkInTimeKarachi:
          decision === 'approved' && data.correctionRequest?.requestedCheckInTime
            ? data.correctionRequest.requestedCheckInTime
            : data.checkInTimeKarachi || '',
        checkOutTimeKarachi:
          decision === 'approved' && data.correctionRequest?.requestedCheckOutTime
            ? data.correctionRequest.requestedCheckOutTime
            : data.checkOutTimeKarachi || '',
        decidedByUid: actor.uid,
        decidedAt: now,
        updatedAt: now,
      });

      await emitTenantNotification({
        tenantId,
        recipientUid: data.uid,
        category: 'attendance',
        title: `Attendance Correction ${decision.toUpperCase()}`,
        body: `Your attendance request for ${data.date} was ${decision}.`,
        createdBy: actor.uid,
      });

      await writeTenantAuditLog({
        tenantId,
        actorUid: actor.uid,
        action: `ATTENDANCE_CORRECTION_${decision.toUpperCase()}`,
        module: 'attendance',
        targetId: attendanceId,
      });

      res.json({ ok: true, decision });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode || 500;
      res.status(status).json({ error: 'CORRECTION_DECISION_FAILED', message: err instanceof Error ? err.message : 'Error' });
    }
  }
);
