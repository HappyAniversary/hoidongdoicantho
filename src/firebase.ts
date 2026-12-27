import { getApps, initializeApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth } from 'firebase/auth';
import {
  Firestore,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import appletConfig from '../firebase-applet-config.json';

function readViteEnv(key: string): string {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  if (metaEnv && typeof metaEnv[key] === 'string' && metaEnv[key]!.trim()) {
    return metaEnv[key]!.trim();
  }
  const proc = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }).process;
  if (proc?.env && typeof proc.env[key] === 'string' && proc.env[key]!.trim()) {
    return proc.env[key]!.trim();
  }
  return '';
}

export const firebaseConfig = {
  projectId: readViteEnv('VITE_FIREBASE_PROJECT_ID') || appletConfig.projectId,
  appId: readViteEnv('VITE_FIREBASE_APP_ID') || appletConfig.appId,
  apiKey: readViteEnv('VITE_FIREBASE_API_KEY') || appletConfig.apiKey,
  authDomain: readViteEnv('VITE_FIREBASE_AUTH_DOMAIN') || appletConfig.authDomain,
  firestoreDatabaseId:
    readViteEnv('VITE_FIREBASE_FIRESTORE_DATABASE_ID') || appletConfig.firestoreDatabaseId || '(default)',
  storageBucket: readViteEnv('VITE_FIREBASE_STORAGE_BUCKET') || appletConfig.storageBucket,
  messagingSenderId: readViteEnv('VITE_FIREBASE_MESSAGING_SENDER_ID') || appletConfig.messagingSenderId,
  measurementId: readViteEnv('VITE_FIREBASE_MEASUREMENT_ID') || appletConfig.measurementId || '',
  oAuthClientId: readViteEnv('VITE_FIREBASE_OAUTH_CLIENT_ID') || appletConfig.oAuthClientId || '',
  recaptchaSiteKey: readViteEnv('VITE_FIREBASE_RECAPTCHA_SITE_KEY') || appletConfig.recaptchaSiteKey || '',
};

export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

const appInitConfig = isFirebaseConfigured
  ? firebaseConfig
  : {
      ...firebaseConfig,
      projectId: 'local-offline-placeholder',
      apiKey: 'local-offline-placeholder',
      authDomain: 'localhost',
    };

const app = getApps().find((a) => a.name === '[DEFAULT]') || initializeApp(appInitConfig);

const resolvedDbId = firebaseConfig.firestoreDatabaseId?.trim();
const useNamedDb = Boolean(resolvedDbId && resolvedDbId !== '(default)');

function initOptimizedFirestore(): Firestore {
  const canUseIndexedDb =
    typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined' && isFirebaseConfigured;
  if (canUseIndexedDb) {
    try {
      const settings = {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      };
      return useNamedDb
        ? initializeFirestore(app, settings, resolvedDbId!)
        : initializeFirestore(app, settings);
    } catch {
      // Already initialized (e.g. HMR) or private-browsing IndexedDB restriction
    }
  }
  return useNamedDb ? getFirestore(app, resolvedDbId!) : getFirestore(app);
}

export const db: Firestore = initOptimizedFirestore();

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export const AUTH_EMAIL_DOMAIN = readViteEnv('VITE_AUTH_EMAIL_DOMAIN') || 'doi-cantho.local';

/**
 * Converts a username (e.g. "nk-thninhkieu" or "tvt") into a deterministic
 * Firebase Auth email while leaving real emails untouched.
 */
export function usernameToAuthEmail(identifier: string): string {
  const clean = String(identifier || '').trim().toLowerCase();
  if (!clean) return '';
  if (clean.includes('@')) return clean;
  return `${clean}@${AUTH_EMAIL_DOMAIN}`;
}

/**
 * Secondary Firebase Auth instance used ONLY by the verified Owner to
 * pre-provision Email/Password accounts without signing out their own session.
 */
export function getProvisionerAuth() {
  const name = 'ct-account-provisioner';
  const existing = getApps().find((a) => a.name === name);
  const secondaryApp = existing || initializeApp(firebaseConfig, name);
  return getAuth(secondaryApp);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: boolean | string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  if (!isFirebaseConfigured) {
    console.warn(
      'Chưa cấu hình biến môi trường VITE_FIREBASE_API_KEY / VITE_FIREBASE_PROJECT_ID. Hệ thống đang chạy ở chế độ cục bộ (LOCAL).'
    );
    return false;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // Permission-denied on the default-deny probe confirms Firestore responded online
    return true;
  }
}
