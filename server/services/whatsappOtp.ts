import crypto from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { serverConfig } from '../config/env.ts';
import type { AnyRole } from '../types/domain.ts';
import {
  AdminServiceUnavailableError,
  getAdminAuth,
  getAdminDb,
  isFirebasePermissionOrIamError,
} from './firebaseAdmin.ts';

export function normalizePhoneE164(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-()]/g, '');
  if (/^\+[1-9][0-9]{9,14}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^03[0-9]{9}$/.test(cleaned)) {
    return `+92${cleaned.slice(1)}`;
  }
  return null;
}

export function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashPhoneLookup(phoneE164: string): string {
  return crypto
    .createHmac('sha256', serverConfig.otp.getPepper())
    .update(`phone:${phoneE164}`)
    .digest('hex');
}

export function hashOtp(phoneE164: string, otp: string): string {
  return crypto
    .createHmac('sha256', serverConfig.otp.getPepper())
    .update(`otp:${phoneE164}:${otp}`)
    .digest('hex');
}

export function verifyOtpHash(phoneE164: string, submittedOtp: string, storedHashHex: string): boolean {
  const computedHex = hashOtp(phoneE164, submittedOtp);
  const a = Buffer.from(computedHex, 'hex');
  const b = Buffer.from(storedHashHex, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface WhatsAppDeliveryResult {
  dispatched: boolean;
  pendingConfiguration: boolean;
  code: string;
  message: string;
  providerMessageId?: string;
  errorCode?: string | number;
}

async function recordWhatsAppDeliveryLog(params: {
  deliveryId: string;
  phoneHash: string;
  tenantId: string | null;
  kind: 'otp_auth' | 'tenant_notification';
  templateName: string;
  status: 'sent' | 'failed' | 'delivered' | 'read';
  providerMessageId?: string;
  errorDetail?: string;
}): Promise<void> {
  try {
    const db = getAdminDb();
    const now = Timestamp.now();
    const docId = params.providerMessageId || params.deliveryId;
    await db.collection('whatsappDeliveries').doc(docId).set(
      {
        deliveryId: docId,
        phoneHash: params.phoneHash,
        tenantId: params.tenantId,
        kind: params.kind,
        templateName: params.templateName,
        status: params.status,
        providerMessageId: params.providerMessageId || null,
        errorDetail: params.errorDetail || null,
        createdAt: now,
        updatedAt: now,
      },
      { merge: true }
    );
  } catch {
    // Never leak OTP or fail primary flow solely on auxiliary log write
  }
}

export async function sendWhatsAppOtpTemplate(
  phoneE164: string,
  otp: string,
  context?: { tenantId?: string | null }
): Promise<WhatsAppDeliveryResult> {
  if (!serverConfig.whatsapp.tokenConfigured || !serverConfig.whatsapp.phoneNumberIdConfigured) {
    return {
      dispatched: false,
      pendingConfiguration: true,
      code: 'WHATSAPP_CREDENTIALS_PENDING',
      message:
        'Meta WhatsApp Cloud API credentials (WHATSAPP_CLOUD_API_TOKEN, WHATSAPP_PHONE_NUMBER_ID) are pending configuration. Real OTP delivery cannot proceed until credentials are supplied.',
    };
  }

  const endpoint = `https://graph.facebook.com/${serverConfig.whatsapp.apiVersion}/${serverConfig.whatsapp.phoneNumberId}/messages`;
  const recipientDigits = phoneE164.replace(/^\+/, '');
  const phoneKey = hashPhoneLookup(phoneE164);
  const fallbackId = `wa_otp_${crypto.randomBytes(8).toString('hex')}`;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serverConfig.whatsapp.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipientDigits,
        type: 'template',
        template: {
          name: serverConfig.whatsapp.templateName,
          language: { code: serverConfig.whatsapp.templateLanguage },
          components: [
            {
              type: 'body',
              parameters: [{ type: 'text', text: otp }],
            },
            {
              type: 'button',
              sub_type: 'url',
              index: '0',
              parameters: [{ type: 'text', text: otp }],
            },
          ],
        },
      }),
    });

    const rawBody = await response.text();
    let parsed: {
      messages?: Array<{ id?: string }>;
      error?: { message?: string; code?: number; error_data?: { details?: string } };
    } = {};
    try {
      parsed = JSON.parse(rawBody) as typeof parsed;
    } catch {
      parsed = {};
    }

    if (!response.ok) {
      const errDetail = parsed.error?.message || `HTTP ${response.status}`;
      await recordWhatsAppDeliveryLog({
        deliveryId: fallbackId,
        phoneHash: phoneKey,
        tenantId: context?.tenantId ?? null,
        kind: 'otp_auth',
        templateName: serverConfig.whatsapp.templateName,
        status: 'failed',
        errorDetail: `${parsed.error?.code ?? response.status}: ${errDetail}`.slice(0, 240),
      });
      return {
        dispatched: false,
        pendingConfiguration: false,
        code: 'WHATSAPP_PROVIDER_ERROR',
        errorCode: parsed.error?.code ?? response.status,
        message: `Meta WhatsApp Cloud API rejected the template message (${errDetail}).`,
      };
    }

    const msgId = parsed.messages?.[0]?.id;
    await recordWhatsAppDeliveryLog({
      deliveryId: fallbackId,
      phoneHash: phoneKey,
      tenantId: context?.tenantId ?? null,
      kind: 'otp_auth',
      templateName: serverConfig.whatsapp.templateName,
      status: 'sent',
      providerMessageId: msgId,
    });

    return {
      dispatched: true,
      pendingConfiguration: false,
      code: 'WHATSAPP_OTP_SENT',
      message: 'Verification code dispatched via Meta WhatsApp Cloud API.',
      providerMessageId: msgId,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Network error calling Meta Graph API';
    await recordWhatsAppDeliveryLog({
      deliveryId: fallbackId,
      phoneHash: phoneKey,
      tenantId: context?.tenantId ?? null,
      kind: 'otp_auth',
      templateName: serverConfig.whatsapp.templateName,
      status: 'failed',
      errorDetail: errMsg.slice(0, 240),
    });
    return {
      dispatched: false,
      pendingConfiguration: false,
      code: 'WHATSAPP_NETWORK_ERROR',
      message: 'Unable to reach Meta WhatsApp Cloud API.',
    };
  }
}

export async function sendWhatsAppAlertTemplate(params: {
  phoneE164: string;
  tenantId: string;
  title: string;
  body: string;
}): Promise<WhatsAppDeliveryResult> {
  if (!serverConfig.whatsapp.tokenConfigured || !serverConfig.whatsapp.phoneNumberIdConfigured) {
    return {
      dispatched: false,
      pendingConfiguration: true,
      code: 'WHATSAPP_CREDENTIALS_PENDING',
      message: 'Meta WhatsApp Cloud API credentials are pending configuration.',
    };
  }

  const endpoint = `https://graph.facebook.com/${serverConfig.whatsapp.apiVersion}/${serverConfig.whatsapp.phoneNumberId}/messages`;
  const recipientDigits = params.phoneE164.replace(/^\+/, '');
  const phoneKey = hashPhoneLookup(params.phoneE164);
  const fallbackId = `wa_ntf_${crypto.randomBytes(8).toString('hex')}`;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${serverConfig.whatsapp.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipientDigits,
        type: 'template',
        template: {
          name: serverConfig.whatsapp.notificationTemplateName,
          language: { code: serverConfig.whatsapp.templateLanguage },
          components: [
            {
              type: 'body',
              parameters: [
                { type: 'text', text: params.title.slice(0, 100) },
                { type: 'text', text: params.body.slice(0, 300) },
              ],
            },
          ],
        },
      }),
    });

    const data = (await response.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string; code?: number };
    };

    if (!response.ok) {
      await recordWhatsAppDeliveryLog({
        deliveryId: fallbackId,
        phoneHash: phoneKey,
        tenantId: params.tenantId,
        kind: 'tenant_notification',
        templateName: serverConfig.whatsapp.notificationTemplateName,
        status: 'failed',
        errorDetail: (data.error?.message || `HTTP ${response.status}`).slice(0, 240),
      });
      return {
        dispatched: false,
        pendingConfiguration: false,
        code: 'WHATSAPP_PROVIDER_ERROR',
        message: data.error?.message || `Meta API status ${response.status}`,
      };
    }

    const msgId = data.messages?.[0]?.id;
    await recordWhatsAppDeliveryLog({
      deliveryId: fallbackId,
      phoneHash: phoneKey,
      tenantId: params.tenantId,
      kind: 'tenant_notification',
      templateName: serverConfig.whatsapp.notificationTemplateName,
      status: 'sent',
      providerMessageId: msgId,
    });

    return {
      dispatched: true,
      pendingConfiguration: false,
      code: 'WHATSAPP_ALERT_SENT',
      message: 'WhatsApp alert dispatched.',
      providerMessageId: msgId,
    };
  } catch (err) {
    await recordWhatsAppDeliveryLog({
      deliveryId: fallbackId,
      phoneHash: phoneKey,
      tenantId: params.tenantId,
      kind: 'tenant_notification',
      templateName: serverConfig.whatsapp.notificationTemplateName,
      status: 'failed',
      errorDetail: (err instanceof Error ? err.message : 'Network failure').slice(0, 240),
    });
    return {
      dispatched: false,
      pendingConfiguration: false,
      code: 'WHATSAPP_NETWORK_ERROR',
      message: 'Network failure dispatching WhatsApp template.',
    };
  }
}

export function verifyMetaWebhookSignature(rawBody: Buffer, signatureHeader: string | undefined): boolean {
  if (!serverConfig.whatsapp.appSecret) {
    return serverConfig.nodeEnv !== 'production';
  }
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false;
  }
  const providedHex = signatureHeader.slice('sha256='.length).trim();
  const expectedHex = crypto
    .createHmac('sha256', serverConfig.whatsapp.appSecret)
    .update(rawBody)
    .digest('hex');

  const a = Buffer.from(providedHex, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function processMetaWebhookStatuses(payload: unknown): Promise<number> {
  const db = getAdminDb();
  const body = payload as {
    entry?: Array<{
      changes?: Array<{
        value?: {
          statuses?: Array<{
            id?: string;
            status?: 'sent' | 'delivered' | 'read' | 'failed';
            timestamp?: string;
            errors?: Array<{ code?: number; title?: string; message?: string }>;
          }>;
        };
      }>;
    }>;
  };

  let updated = 0;
  const entries = Array.isArray(body?.entry) ? body.entry : [];
  for (const entry of entries) {
    for (const change of entry.changes || []) {
      for (const st of change.value?.statuses || []) {
        if (!st.id || !st.status) continue;
        const allowed = ['sent', 'delivered', 'read', 'failed'].includes(st.status);
        if (!allowed) continue;
        const ref = db.collection('whatsappDeliveries').doc(st.id);
        await ref.set(
          {
            deliveryId: st.id,
            providerMessageId: st.id,
            status: st.status,
            providerStatusTimestamp: st.timestamp || null,
            errorDetail:
              st.status === 'failed' && st.errors?.[0]
                ? `${st.errors[0].code || 'ERR'}: ${st.errors[0].message || st.errors[0].title || 'Delivery failed'}`.slice(0, 240)
                : null,
            updatedAt: Timestamp.now(),
          },
          { merge: true }
        );
        updated += 1;
      }
    }
  }
  return updated;
}

export interface RequestOtpOutcome {
  ok: boolean;
  statusCode: number;
  code: string;
  message: string;
  pendingConfiguration?: boolean;
  expiresInSeconds?: number;
  resendCooldownSeconds?: number;
}

export async function requestOtpChallenge(rawMobile: string): Promise<RequestOtpOutcome> {
  const phoneE164 = normalizePhoneE164(rawMobile);
  if (!phoneE164) {
    return {
      ok: false,
      statusCode: 400,
      code: 'INVALID_MOBILE_FORMAT',
      message: 'Provide a valid mobile number in +923XXXXXXXXX or 03XXXXXXXXX format.',
    };
  }

  // Require real Meta WhatsApp Cloud API credentials before issuing OTP challenges.
  // Never simulate OTP delivery.
  if (!serverConfig.whatsapp.tokenConfigured || !serverConfig.whatsapp.phoneNumberIdConfigured) {
    return {
      ok: false,
      statusCode: 503,
      code: 'WHATSAPP_CREDENTIALS_PENDING',
      pendingConfiguration: true,
      message:
        'Meta WhatsApp Cloud API credentials are pending configuration. Configure WHATSAPP_CLOUD_API_TOKEN and WHATSAPP_PHONE_NUMBER_ID to enable real WhatsApp OTP delivery.',
    };
  }

  try {
    const db = getAdminDb();
    const phoneKey = hashPhoneLookup(phoneE164);
    const identitySnap = await db.collection('phoneIdentities').doc(phoneKey).get();

    if (!identitySnap.exists || identitySnap.data()?.status !== 'active') {
      // Do not enumerate whether the number exists in the system
      return {
        ok: true,
        statusCode: 200,
        code: 'OTP_REQUEST_ACCEPTED',
        message: 'If your mobile number is active on WorkPulse, a 6-digit verification code has been sent via WhatsApp.',
        expiresInSeconds: serverConfig.otp.ttlSeconds,
        resendCooldownSeconds: serverConfig.otp.resendCooldownSeconds,
      };
    }

    const identity = identitySnap.data() as { uid: string; tenantId?: string | null };
    const challengeId = crypto.randomUUID();
    const otp = generateSixDigitOtp();
    const otpDigest = hashOtp(phoneE164, otp);
    const nowMs = Date.now();
    const nowTs = Timestamp.fromMillis(nowMs);
    const expiresTs = Timestamp.fromMillis(nowMs + serverConfig.otp.ttlSeconds * 1000);
    const cooldownCutoff = Timestamp.fromMillis(nowMs - serverConfig.otp.resendCooldownSeconds * 1000);

    const txOutcome = await db.runTransaction(async (tx) => {
      const recentQuery = db
        .collection('otpChallenges')
        .where('phoneHash', '==', phoneKey)
        .where('status', '==', 'pending')
        .limit(10);
      const recentSnap = await tx.get(recentQuery);

      for (const docSnap of recentSnap.docs) {
        const createdAt = docSnap.data().createdAt as Timestamp | undefined;
        if (createdAt && createdAt.toMillis() > cooldownCutoff.toMillis()) {
          return { cooldownBlocked: true as const };
        }
        tx.update(docSnap.ref, { status: 'superseded', updatedAt: nowTs });
      }

      tx.set(db.collection('otpChallenges').doc(challengeId), {
        challengeId,
        phoneHash: phoneKey,
        uid: identity.uid,
        tenantId: identity.tenantId ?? null,
        otpHash: otpDigest,
        attempts: 0,
        maxAttempts: serverConfig.otp.maxAttempts,
        status: 'pending',
        expiresAt: expiresTs,
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      return { cooldownBlocked: false as const };
    });

    if (txOutcome.cooldownBlocked) {
      return {
        ok: false,
        statusCode: 429,
        code: 'OTP_RESEND_COOLDOWN',
        message: `Please wait ${serverConfig.otp.resendCooldownSeconds} seconds before requesting another OTP.`,
        resendCooldownSeconds: serverConfig.otp.resendCooldownSeconds,
      };
    }

    const delivery = await sendWhatsAppOtpTemplate(phoneE164, otp, { tenantId: identity.tenantId ?? null });
    if (!delivery.dispatched) {
      await db.collection('otpChallenges').doc(challengeId).update({
        status: 'delivery_failed',
        deliveryErrorCode: delivery.code,
        updatedAt: Timestamp.now(),
      });
      return {
        ok: false,
        statusCode: delivery.pendingConfiguration ? 503 : 502,
        code: delivery.code,
        pendingConfiguration: delivery.pendingConfiguration,
        message: delivery.message,
      };
    }

    await db.collection('otpChallenges').doc(challengeId).update({
      providerMessageId: delivery.providerMessageId || null,
      updatedAt: Timestamp.now(),
    });

    return {
      ok: true,
      statusCode: 200,
      code: 'OTP_REQUEST_ACCEPTED',
      message: 'If your mobile number is active on WorkPulse, a 6-digit verification code has been sent via WhatsApp.',
      expiresInSeconds: serverConfig.otp.ttlSeconds,
      resendCooldownSeconds: serverConfig.otp.resendCooldownSeconds,
    };
  } catch (err) {
    if (err instanceof AdminServiceUnavailableError) {
      return { ok: false, statusCode: err.statusCode, code: err.code, message: err.message };
    }
    if (isFirebasePermissionOrIamError(err)) {
      return {
        ok: false,
        statusCode: 503,
        code: 'FIREBASE_ADMIN_IAM_REQUIRED',
        message: 'Firebase Admin SDK permissions are required for server-side OTP challenge storage.',
      };
    }
    return {
      ok: false,
      statusCode: 500,
      code: 'OTP_REQUEST_FAILED',
      message: 'Unable to process OTP request right now.',
    };
  }
}

export interface VerifyOtpOutcome {
  ok: boolean;
  statusCode: number;
  code: string;
  message: string;
  customToken?: string;
  session?: {
    uid: string;
    tenantId: string | null;
    role: AnyRole;
    isPlatformOwner: boolean;
  };
}

export async function verifyOtpChallenge(rawMobile: string, rawOtp: string): Promise<VerifyOtpOutcome> {
  const phoneE164 = normalizePhoneE164(rawMobile);
  const otp = typeof rawOtp === 'string' ? rawOtp.trim() : '';

  if (!phoneE164 || !/^[0-9]{6}$/.test(otp)) {
    return {
      ok: false,
      statusCode: 400,
      code: 'INVALID_OTP_PAYLOAD',
      message: 'Provide a valid mobile number and 6-digit numeric verification code.',
    };
  }

  try {
    const db = getAdminDb();
    const auth = getAdminAuth();
    const phoneKey = hashPhoneLookup(phoneE164);

    const txResult = await db.runTransaction(async (tx) => {
      const pendingSnap = await tx.get(
        db
          .collection('otpChallenges')
          .where('phoneHash', '==', phoneKey)
          .where('status', '==', 'pending')
          .limit(5)
      );

      if (pendingSnap.empty) {
        return { verified: false as const, code: 'OTP_INVALID_OR_EXPIRED', message: 'Verification code is invalid or expired.' };
      }

      const sorted = [...pendingSnap.docs].sort((a, b) => {
        const aMs = (a.data().createdAt as Timestamp | undefined)?.toMillis() ?? 0;
        const bMs = (b.data().createdAt as Timestamp | undefined)?.toMillis() ?? 0;
        return bMs - aMs;
      });

      const challengeDoc = sorted[0];
      const data = challengeDoc.data() as {
        uid: string;
        tenantId?: string | null;
        otpHash: string;
        attempts: number;
        maxAttempts: number;
        expiresAt: Timestamp;
      };

      const now = Timestamp.now();
      if (data.expiresAt.toMillis() < now.toMillis()) {
        tx.update(challengeDoc.ref, { status: 'expired', updatedAt: now });
        return { verified: false as const, code: 'OTP_EXPIRED', message: 'Verification code has expired. Request a new code.' };
      }

      const nextAttempts = (data.attempts || 0) + 1;
      const matches = verifyOtpHash(phoneE164, otp, data.otpHash);

      if (!matches) {
        const locked = nextAttempts >= (data.maxAttempts || serverConfig.otp.maxAttempts);
        tx.update(challengeDoc.ref, {
          attempts: nextAttempts,
          status: locked ? 'locked' : 'pending',
          updatedAt: now,
        });
        return {
          verified: false as const,
          code: locked ? 'OTP_MAX_ATTEMPTS_EXCEEDED' : 'OTP_INVALID',
          message: locked
            ? 'Maximum verification attempts exceeded. Request a new code.'
            : 'Invalid verification code.',
        };
      }

      tx.update(challengeDoc.ref, {
        attempts: nextAttempts,
        status: 'verified',
        verifiedAt: now,
        updatedAt: now,
      });

      return {
        verified: true as const,
        uid: data.uid,
        tenantId: data.tenantId ?? null,
      };
    });

    if (!txResult.verified) {
      return {
        ok: false,
        statusCode: 401,
        code: txResult.code,
        message: txResult.message,
      };
    }

    // Resolve authoritative membership / platform admin status from Firestore
    const platformAdminSnap = await db.collection('platformAdmins').doc(txResult.uid).get();
    if (platformAdminSnap.exists && platformAdminSnap.data()?.status === 'active') {
      const customToken = await auth.createCustomToken(txResult.uid, {
        isPlatformOwner: true,
        role: 'platform_owner',
        tenantId: null,
        memberStatus: 'active',
      });
      return {
        ok: true,
        statusCode: 200,
        code: 'AUTHENTICATED',
        message: 'Authenticated as Platform Owner.',
        customToken,
        session: {
          uid: txResult.uid,
          tenantId: null,
          role: 'platform_owner',
          isPlatformOwner: true,
        },
      };
    }

    if (!txResult.tenantId) {
      return {
        ok: false,
        statusCode: 403,
        code: 'ACCOUNT_NOT_AUTHORIZED',
        message: 'Your account is not bound to an active company workspace.',
      };
    }

    const [tenantSnap, memberSnap] = await Promise.all([
      db.collection('tenants').doc(txResult.tenantId).get(),
      db.collection('tenants').doc(txResult.tenantId).collection('members').doc(txResult.uid).get(),
    ]);

    if (!tenantSnap.exists || tenantSnap.data()?.status !== 'active') {
      return {
        ok: false,
        statusCode: 403,
        code: 'TENANT_INACTIVE',
        message: 'This company workspace is currently suspended or inactive.',
      };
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
      if (Date.now() > expiresMs + graceDays * 86400_000) {
        return {
          ok: false,
          statusCode: 403,
          code: 'SUBSCRIPTION_EXPIRED',
          message: 'Your company subscription and grace period have expired. Please contact the Platform Owner.',
        };
      }
    }

    if (!memberSnap.exists || memberSnap.data()?.status !== 'active') {
      return {
        ok: false,
        statusCode: 403,
        code: 'MEMBER_INACTIVE',
        message: 'Your employee membership is inactive or pending activation.',
      };
    }

    const role = memberSnap.data()?.role as AnyRole;
    const customToken = await auth.createCustomToken(txResult.uid, {
      isPlatformOwner: false,
      tenantId: txResult.tenantId,
      role,
      memberStatus: 'active',
    });

    return {
      ok: true,
      statusCode: 200,
      code: 'AUTHENTICATED',
      message: 'Verified successfully.',
      customToken,
      session: {
        uid: txResult.uid,
        tenantId: txResult.tenantId,
        role,
        isPlatformOwner: false,
      },
    };
  } catch (err) {
    if (err instanceof AdminServiceUnavailableError) {
      return { ok: false, statusCode: err.statusCode, code: err.code, message: err.message };
    }
    if (isFirebasePermissionOrIamError(err)) {
      return {
        ok: false,
        statusCode: 503,
        code: 'FIREBASE_ADMIN_IAM_REQUIRED',
        message: 'Firebase Admin SDK permissions (Service Account Token Creator & Firestore User) are required.',
      };
    }
    return {
      ok: false,
      statusCode: 500,
      code: 'OTP_VERIFY_FAILED',
      message: 'Unable to verify OTP at this time.',
    };
  }
}
