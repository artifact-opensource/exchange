import { initializeApp, getApps, getApp, type FirebaseOptions } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';

export const AUTHORIZED_MAINTAINER_EMAILS = new Set([
  'ali.shakil@artifactvirtual.com',
  'ali.shakil@live.com',
]);

interface AppletFirebaseConfig extends FirebaseOptions {
  firestoreDatabaseId?: string;
}

const configModules = import.meta.glob('../../../firebase-applet-config.json', { eager: true }) as Record<
  string,
  { default?: AppletFirebaseConfig } & AppletFirebaseConfig
>;

function loadFirebaseConfig(): AppletFirebaseConfig | null {
  const entry = Object.values(configModules)[0];
  if (!entry) return null;
  const cfg = entry.default || entry;
  if (!cfg?.apiKey || !cfg?.projectId || cfg.projectId === 'remixed-project-id') {
    return null;
  }
  return cfg;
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
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

function ensureInitialized(): { auth: Auth | null; db: Firestore | null } {
  if (authInstance && dbInstance) {
    return { auth: authInstance, db: dbInstance };
  }
  const cfg = loadFirebaseConfig();
  if (!cfg) {
    return { auth: null, db: null };
  }
  const app = getApps().length ? getApp() : initializeApp(cfg);
  authInstance = getAuth(app);
  dbInstance = cfg.firestoreDatabaseId && cfg.firestoreDatabaseId !== '(default)'
    ? getFirestore(app, cfg.firestoreDatabaseId)
    : getFirestore(app);
  return { auth: authInstance, db: dbInstance };
}

export const { auth, db } = ensureInitialized();

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const current = ensureInitialized().auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: current?.uid,
      email: current?.email,
      emailVerified: current?.emailVerified,
      isAnonymous: current?.isAnonymous,
      tenantId: current?.tenantId,
      providerInfo:
        current?.providerData?.map((provider) => ({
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

async function testConnection() {
  const { db: firestore } = ensureInitialized();
  if (!firestore) return;
  try {
    await getDocFromServer(doc(firestore, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}

export function isAuthorizedMaintainer(user: User | null | undefined): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return AUTHORIZED_MAINTAINER_EMAILS.has(user.email.trim().toLowerCase());
}

export function subscribeAuth(callback: (user: User | null) => void): () => void {
  const { auth: firebaseAuth } = ensureInitialized();
  if (!firebaseAuth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(firebaseAuth, callback);
}

export async function signInWithGooglePopup(): Promise<User | null> {
  const { auth: firebaseAuth } = ensureInitialized();
  if (!firebaseAuth) return null;
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(firebaseAuth, provider);
  return result.user;
}

export async function signOutMaintainer(): Promise<void> {
  const { auth: firebaseAuth } = ensureInitialized();
  if (!firebaseAuth) return;
  await signOut(firebaseAuth);
}

export async function getAuthIdToken(): Promise<string | null> {
  const { auth: firebaseAuth } = ensureInitialized();
  if (!firebaseAuth?.currentUser) return null;
  return firebaseAuth.currentUser.getIdToken();
}
