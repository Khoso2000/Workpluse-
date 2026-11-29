import crypto from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { serverConfig } from '../config/env.ts';
import type { CompanyRole } from '../types/domain.ts';
import { getAdminApp, getAdminAuth, getAdminDb } from './firebaseAdmin.ts';
import { sendWhatsAppAlertTemplate } from './whatsappOtp.ts';

export type ApprovalModule = 'leave' | 'attendance_correction' | 'pf_request' | 'travel' | 'expense';

export interface WorkflowStepSnapshot {
  stepOrder: number;
  label: string;
  requiredRole: CompanyRole;
  maxAuthorityPkr: number;
}

export interface SubmitApprovalParams {
  tenantId: string;
  module: ApprovalModule;
  targetId: string;
  requesterUid: string;
  requesterName: string;
  departmentId: string | null;
  amountPkr: number;
  summary: string;
}

export async function emitTenantNotification(params: {
  tenantId: string;
  recipientUid: string;
  category: 'approval' | 'attendance' | 'leave' | 'pf' | 'payroll' | 'training' | 'system';
  title: string;
  body: string;
  createdBy: string;
}): Promise<void> {
  const db = getAdminDb();
  const now = Timestamp.now();
  const notificationId = `ntf_${crypto.randomBytes(6).toString('hex')}`;
  const tenantRef = db.collection('tenants').doc(params.tenantId);

  const prefSnap = await tenantRef.collection('notificationPreferences').doc(params.recipientUid).get().catch(() => null);
  const prefs = prefSnap && prefSnap.exists ? prefSnap.data()! : {};
  const inAppEnabled = prefs.inAppEnabled !== false;
  const pushEnabled = prefs.pushEnabled !== false;
  const whatsappEnabled = prefs.whatsappEnabled !== false;
  const fcmTokens = Array.isArray(prefs.fcmTokens)
    ? (prefs.fcmTokens.filter((t): t is string => typeof t === 'string' && t.length > 10))
    : [];

  let fcmPushStatus: string = 'no_device_token';
  let fcmError: string | null = null;
  if (!pushEnabled) {
    fcmPushStatus = 'disabled_by_user';
  } else if (fcmTokens.length > 0) {
    if (serverConfig.isEmulatorMode) {
      fcmPushStatus = 'emulator_skipped';
    } else {
      try {
        const res = await getMessaging(getAdminApp()).sendEachForMulticast({
          tokens: fcmTokens.slice(0, 10),
          notification: {
            title: params.title.slice(0, 120),
            body: params.body.slice(0, 240),
          },
          data: {
            tenantId: params.tenantId,
            category: params.category,
            notificationId,
          },
        });
        fcmPushStatus =
          res.failureCount === 0
            ? 'sent'
            : res.successCount > 0
            ? 'partial_failure'
            : 'failed';
      } catch (err) {
        fcmPushStatus = 'failed';
        fcmError = (err instanceof Error ? err.message : 'FCM dispatch failed').slice(0, 200);
      }
    }
  }

  let whatsappDispatchStatus: string = 'pending_whatsapp_credentials';
  let whatsappMessageId: string | null = null;
  let whatsappError: string | null = null;

  if (!whatsappEnabled) {
    whatsappDispatchStatus = 'disabled_by_user';
  } else if (serverConfig.whatsapp.tokenConfigured && serverConfig.whatsapp.phoneNumberIdConfigured) {
    try {
      const userRecord = await getAdminAuth().getUser(params.recipientUid);
      if (userRecord.phoneNumber) {
        const waRes = await sendWhatsAppAlertTemplate({
          phoneE164: userRecord.phoneNumber,
          tenantId: params.tenantId,
          title: params.title,
          body: params.body,
        });
        whatsappDispatchStatus = waRes.dispatched ? 'sent' : 'failed';
        whatsappMessageId = waRes.providerMessageId || null;
        if (!waRes.dispatched) whatsappError = waRes.message.slice(0, 200);
      } else {
        whatsappDispatchStatus = 'no_phone_number';
      }
    } catch (err) {
      whatsappDispatchStatus = 'failed';
      whatsappError = (err instanceof Error ? err.message : 'WhatsApp dispatch failed').slice(0, 200);
    }
  }

  await tenantRef
    .collection('notifications')
    .doc(notificationId)
    .set({
      tenantId: params.tenantId,
      notificationId,
      recipientUid: params.recipientUid,
      channel: 'in_app',
      category: params.category,
      title: params.title.slice(0, 160),
      body: params.body.slice(0, 500),
      read: !inAppEnabled,
      status: inAppEnabled ? 'sent' : 'muted_in_app',
      whatsappDispatchStatus,
      whatsappMessageId,
      whatsappError,
      fcmPushStatus,
      fcmError,
      createdAt: now,
      updatedAt: now,
      createdBy: params.createdBy,
    });
}

export async function writeTenantAuditLog(params: {
  tenantId: string;
  actorUid: string;
  action: string;
  module: string;
  targetId: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const db = getAdminDb();
  const now = Timestamp.now();
  const logId = `aud_${crypto.randomBytes(8).toString('hex')}`;

  await db
    .collection('tenants')
    .doc(params.tenantId)
    .collection('auditLogs')
    .doc(logId)
    .set({
      tenantId: params.tenantId,
      logId,
      actorUid: params.actorUid,
      action: params.action,
      module: params.module,
      targetId: params.targetId,
      metadata: params.metadata || {},
      createdAt: now,
      updatedAt: now,
      createdBy: params.actorUid,
    });
}

function defaultStepsForModule(module: ApprovalModule, amountPkr: number): WorkflowStepSnapshot[] {
  if (module === 'leave' || module === 'attendance_correction') {
    return [
      { stepOrder: 1, label: 'Department Manager Review', requiredRole: 'department_manager', maxAuthorityPkr: 0 },
      { stepOrder: 2, label: 'HR Admin Verification', requiredRole: 'hr_admin', maxAuthorityPkr: 0 },
    ];
  }
  if (module === 'pf_request') {
    return [
      { stepOrder: 1, label: 'Finance Approver Review', requiredRole: 'finance_approver', maxAuthorityPkr: 500000 },
      ...(amountPkr > 500000
        ? [{ stepOrder: 2, label: 'Super Admin Financial Escalation', requiredRole: 'super_admin' as CompanyRole, maxAuthorityPkr: 10000000 }]
        : []),
    ];
  }
  if (amountPkr <= 0) {
    return [
      { stepOrder: 1, label: 'Department Manager Approval', requiredRole: 'department_manager', maxAuthorityPkr: 0 },
    ];
  }
  return [
    { stepOrder: 1, label: 'Department Manager Review', requiredRole: 'department_manager', maxAuthorityPkr: 25000 },
    { stepOrder: 2, label: 'Finance Approver Settlement', requiredRole: 'finance_approver', maxAuthorityPkr: 500000 },
    ...(amountPkr > 500000
      ? [{ stepOrder: 3, label: 'Super Admin Executive Sign-Off', requiredRole: 'super_admin' as CompanyRole, maxAuthorityPkr: 10000000 }]
      : []),
  ];
}

export async function createDynamicApprovalRequest(params: SubmitApprovalParams): Promise<{
  requestId: string;
  currentStepRole: CompanyRole;
  steps: WorkflowStepSnapshot[];
}> {
  const db = getAdminDb();
  const tenantRef = db.collection('tenants').doc(params.tenantId);

  const wfSnap = await tenantRef
    .collection('approvalWorkflows')
    .where('module', '==', params.module)
    .where('status', '==', 'active')
    .limit(1)
    .get();

  let steps: WorkflowStepSnapshot[];
  if (!wfSnap.empty && Array.isArray(wfSnap.docs[0].data().steps) && wfSnap.docs[0].data().steps.length > 0) {
    const configured = wfSnap.docs[0].data().steps as WorkflowStepSnapshot[];
    const sorted = [...configured].sort((a, b) => a.stepOrder - b.stepOrder);
    steps = sorted.filter((s, idx) => {
      if (params.amountPkr <= 0) return true;
      if (idx === sorted.length - 1) return true;
      return s.maxAuthorityPkr === 0 || params.amountPkr <= s.maxAuthorityPkr || idx === 0;
    });
  } else {
    steps = defaultStepsForModule(params.module, params.amountPkr);
  }

  const firstStep = steps[0];
  const requestId = `apr_${crypto.randomBytes(6).toString('hex')}`;
  const now = Timestamp.now();

  const candidateSnap = await tenantRef
    .collection('members')
    .where('role', '==', firstStep.requiredRole)
    .where('status', '==', 'active')
    .limit(5)
    .get();
  const approverDoc = candidateSnap.docs.find((d) => d.id !== params.requesterUid);
  const currentApproverUid = approverDoc ? approverDoc.id : '';

  await tenantRef.collection('approvalRequests').doc(requestId).set({
    tenantId: params.tenantId,
    requestId,
    module: params.module,
    targetId: params.targetId,
    requesterUid: params.requesterUid,
    requesterName: params.requesterName,
    departmentId: params.departmentId,
    amountPkr: params.amountPkr,
    summary: params.summary,
    workflowSnapshot: steps,
    currentStepIndex: 0,
    currentRequiredRole: firstStep.requiredRole,
    currentApproverUid,
    history: [],
    status: 'pending',
    createdAt: now,
    updatedAt: now,
    createdBy: params.requesterUid,
  });

  if (currentApproverUid) {
    await emitTenantNotification({
      tenantId: params.tenantId,
      recipientUid: currentApproverUid,
      category: 'approval',
      title: `Approval Required: ${params.module.replace('_', ' ')}`,
      body: `${params.requesterName}: ${params.summary}`,
      createdBy: params.requesterUid,
    });
  }

  return { requestId, currentStepRole: firstStep.requiredRole, steps };
}

export function assertNotSelfApproval(requesterUid: string, actorUid: string): void {
  if (requesterUid === actorUid) {
    const err = new Error('Self-approval is strictly prohibited by WorkPulse governance rules.') as Error & {
      statusCode?: number;
      code?: string;
    };
    err.statusCode = 403;
    err.code = 'SELF_APPROVAL_PROHIBITED';
    throw err;
  }
}
