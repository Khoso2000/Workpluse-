import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

export interface FirebasePublicConfig {
  projectId: string;
  firestoreDatabaseId: string;
  storageBucket: string;
}

const DEFAULT_FALLBACK_PEPPER = crypto.randomBytes(32).toString('hex');

function loadFirebasePublicConfig(): FirebasePublicConfig {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) {
    return {
      projectId: process.env.FIREBASE_PROJECT_ID || '',
      firestoreDatabaseId: process.env.FIRESTORE_DATABASE_ID || '(default)',
      storageBucket: process.env.FIREBASE_STORAGE_BUCKET || '',
    };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Partial<FirebasePublicConfig>;
    return {
      projectId: typeof raw.projectId === 'string' ? raw.projectId : '',
      firestoreDatabaseId: typeof raw.firestoreDatabaseId === 'string' ? raw.firestoreDatabaseId : '(default)',
      storageBucket: typeof raw.storageBucket === 'string' ? raw.storageBucket : '',
    };
  } catch {
    return {
      projectId: '',
      firestoreDatabaseId: '(default)',
      storageBucket: '',
    };
  }
}

export const firebasePublicConfig = loadFirebasePublicConfig();

function parseAllowedOrigins(): string[] {
  const list = new Set<string>();
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && appUrl !== 'MY_APP_URL') {
    try {
      list.add(new URL(appUrl).origin);
    } catch {
      // ignore invalid APP_URL placeholder
    }
  }
  const extra = process.env.CORS_ALLOWED_ORIGINS?.trim() || '';
  for (const item of extra.split(',')) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    try {
      list.add(new URL(trimmed).origin);
    } catch {
      // ignore malformed origin
    }
  }
  return Array.from(list);
}

export const serverConfig = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  timezone: process.env.APP_TIMEZONE || 'Asia/Karachi',
  currency: process.env.APP_CURRENCY || 'PKR',
  appUrl: process.env.APP_URL || '',
  allowedOrigins: parseAllowedOrigins(),
  isEmulatorMode: Boolean(
    process.env.NODE_ENV !== 'production' &&
      (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST)
  ),
  whatsapp: {
    apiVersion: process.env.WHATSAPP_API_VERSION || 'v21.0',
    token: process.env.WHATSAPP_CLOUD_API_TOKEN?.trim() || '',
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '',
    businessAccountId: process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim() || '',
    webhookVerifyToken: process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim() || '',
    appSecret: process.env.WHATSAPP_APP_SECRET?.trim() || '',
    tokenConfigured: Boolean(process.env.WHATSAPP_CLOUD_API_TOKEN?.trim()),
    phoneNumberIdConfigured: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()),
    businessAccountIdConfigured: Boolean(process.env.WHATSAPP_BUSINESS_ACCOUNT_ID?.trim()),
    webhookVerifyTokenConfigured: Boolean(process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN?.trim()),
    templateName: process.env.WHATSAPP_OTP_TEMPLATE_NAME?.trim() || 'workpulse_otp_auth',
    notificationTemplateName:
      process.env.WHATSAPP_NOTIFICATION_TEMPLATE_NAME?.trim() || 'workpulse_alert_notification',
    templateLanguage: process.env.WHATSAPP_OTP_TEMPLATE_LANG?.trim() || 'en_US',
  },
  otp: {
    pepperConfigured: Boolean(process.env.OTP_PEPPER_SECRET?.trim()),
    getPepper: (): string => process.env.OTP_PEPPER_SECRET?.trim() || DEFAULT_FALLBACK_PEPPER,
    ttlSeconds: 300,
    maxAttempts: 5,
    resendCooldownSeconds: 60,
  },
  firebase: firebasePublicConfig,
};

export function getEnvironmentDiagnostics() {
  const missingProductionSecrets: string[] = [];
  if (!serverConfig.whatsapp.tokenConfigured) missingProductionSecrets.push('WHATSAPP_CLOUD_API_TOKEN');
  if (!serverConfig.whatsapp.phoneNumberIdConfigured) missingProductionSecrets.push('WHATSAPP_PHONE_NUMBER_ID');
  if (!serverConfig.whatsapp.businessAccountIdConfigured) missingProductionSecrets.push('WHATSAPP_BUSINESS_ACCOUNT_ID');
  if (!serverConfig.whatsapp.webhookVerifyTokenConfigured) missingProductionSecrets.push('WHATSAPP_WEBHOOK_VERIFY_TOKEN');
  if (!serverConfig.otp.pepperConfigured) missingProductionSecrets.push('OTP_PEPPER_SECRET');

  return {
    nodeEnv: serverConfig.nodeEnv,
    emulatorMode: serverConfig.isEmulatorMode,
    firebaseProjectConfigured: Boolean(serverConfig.firebase.projectId),
    missingProductionSecrets,
    readyForLiveWhatsAppOtp:
      serverConfig.whatsapp.tokenConfigured &&
      serverConfig.whatsapp.phoneNumberIdConfigured &&
      serverConfig.otp.pepperConfigured,
  };
}
