import { getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { serverConfig } from '../config/env.ts';

export interface AdminSdkStatus {
  initialized: boolean;
  emulatorMode: boolean;
  projectIdConfigured: boolean;
  databaseIdConfigured: boolean;
  firestoreDatabaseId: string;
  note: string;
}

export class AdminServiceUnavailableError extends Error {
  public readonly statusCode = 503;
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AdminServiceUnavailableError';
    this.code = code;
  }
}

let cachedApp: App | null = null;
let cachedDb: Firestore | null = null;
let cachedAuth: Auth | null = null;

export function getAdminApp(): App {
  if (cachedApp) return cachedApp;

  let firebaseConfigProjectId = '';
  if (process.env.FIREBASE_CONFIG) {
    try {
      const parsed = JSON.parse(process.env.FIREBASE_CONFIG) as { projectId?: string };
      if (typeof parsed.projectId === 'string') firebaseConfigProjectId = parsed.projectId;
    } catch {
      // ignore invalid FIREBASE_CONFIG
    }
  }

  const projectId =
    process.env.GCLOUD_PROJECT ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.FIREBASE_PROJECT_ID ||
    (serverConfig.isEmulatorMode ? firebaseConfigProjectId : '') ||
    serverConfig.firebase.projectId;

  if (!projectId) {
    throw new AdminServiceUnavailableError(
      'FIREBASE_PROJECT_ID_MISSING',
      'Firebase projectId is not configured in firebase-applet-config.json or environment.'
    );
  }

  cachedApp = getApps().length
    ? getApp()
    : initializeApp({
        projectId,
        storageBucket: serverConfig.firebase.storageBucket || undefined,
      });

  return cachedApp;
}

export function getAdminDb(): Firestore {
  if (cachedDb) return cachedDb;
  const app = getAdminApp();
  const databaseId = serverConfig.isEmulatorMode
    ? '(default)'
    : serverConfig.firebase.firestoreDatabaseId || '(default)';

  cachedDb = databaseId === '(default)' ? getFirestore(app) : getFirestore(app, databaseId);
  return cachedDb;
}

export function getAdminAuth(): Auth {
  if (cachedAuth) return cachedAuth;
  cachedAuth = getAuth(getAdminApp());
  return cachedAuth;
}

export function isFirebasePermissionOrIamError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('permission_denied') ||
    msg.includes('permission denied') ||
    msg.includes('insufficient permission') ||
    msg.includes('iam.serviceaccounts.signblob') ||
    msg.includes('could not load the default credentials') ||
    msg.includes('unable to detect a project id')
  );
}

export function getAdminBoundaryStatus(): AdminSdkStatus {
  const projectConfigured = Boolean(serverConfig.firebase.projectId);
  const dbId = serverConfig.isEmulatorMode
    ? '(default) [emulator]'
    : serverConfig.firebase.firestoreDatabaseId || '(default)';

  return {
    initialized: true,
    emulatorMode: serverConfig.isEmulatorMode,
    projectIdConfigured: projectConfigured,
    databaseIdConfigured: Boolean(serverConfig.firebase.firestoreDatabaseId),
    firestoreDatabaseId: dbId,
    note: serverConfig.isEmulatorMode
      ? 'Firebase Admin SDK connected to local Firebase Emulators.'
      : 'Firebase Admin SDK initialized via Application Default Credentials; cloud IAM required on non-emulator projects.',
  };
}
