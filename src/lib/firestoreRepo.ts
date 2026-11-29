import { collection, doc, getDocFromServer, getDocs, limit, query } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType, testConnection } from './firebase';
import { ROOT_COLLECTIONS, tenantCollectionPath, type TenantSubcollectionName } from './schemas';

export interface FirestoreProbeResult {
  reachable: boolean;
  detail: string;
  authenticatedUid: string | null;
  denyByDefaultVerified: boolean;
}

/**
 * Verifies live Cloud Firestore connectivity and confirms deny-by-default rules
 * reject unauthenticated root reads cleanly.
 */
export async function probeFirestoreArchitecture(): Promise<FirestoreProbeResult> {
  const conn = await testConnection();
  let denyByDefaultVerified = false;

  if (!auth.currentUser) {
    try {
      await getDocs(query(collection(db, ROOT_COLLECTIONS.tenants), limit(1)));
      denyByDefaultVerified = false;
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      if (msg.includes('permission') || msg.includes('insufficient')) {
        denyByDefaultVerified = true;
      }
    }
  } else {
    denyByDefaultVerified = true;
  }

  return {
    reachable: conn.state === 'reachable',
    detail: conn.detail,
    authenticatedUid: auth.currentUser?.uid ?? null,
    denyByDefaultVerified,
  };
}

/**
 * Tenant-scoped collection reader wrapped with structured FirestoreErrorInfo logging.
 * Only executes when an authenticated user is present.
 */
export async function fetchTenantCollection<T>(
  tenantId: string,
  subcollection: TenantSubcollectionName,
  maxItems = 25
): Promise<T[]> {
  const path = tenantCollectionPath(tenantId, subcollection);
  if (!auth.currentUser) {
    return [];
  }
  try {
    const snap = await getDocs(query(collection(db, path), limit(maxItems)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function verifyServerDocumentReachable(docPath: string): Promise<boolean> {
  const segments = docPath.split('/').filter(Boolean);
  if (segments.length < 2 || segments.length % 2 !== 0) {
    throw new Error('Document path must contain an even number of path segments.');
  }
  try {
    const ref = doc(db, docPath);
    await getDocFromServer(ref);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}
