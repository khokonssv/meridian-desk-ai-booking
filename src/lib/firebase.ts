import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  initializeAuth,
  inMemoryPersistence,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Auth,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const FIREBASE_AUTH_DOMAIN = firebaseConfig.authDomain || '';

// Isolated persistent session for the separate Doctor Portal (/doctor)
// so signing in/out as a doctor never interferes with the Staff/Admin session (/admin).
const DOCTOR_PORTAL_APP_NAME = 'doctor-portal';
const doctorApp = getApps().some((a) => a.name === DOCTOR_PORTAL_APP_NAME)
  ? getApp(DOCTOR_PORTAL_APP_NAME)
  : initializeApp(firebaseConfig, DOCTOR_PORTAL_APP_NAME);
export const doctorAuth = getAuth(doctorApp);
export const doctorDb = getFirestore(doctorApp, firebaseConfig.firestoreDatabaseId);

export type PortalScope = 'staff' | 'doctor';

let activePortalScope: PortalScope =
  typeof window !== 'undefined' && window.location.pathname.startsWith('/doctor')
    ? 'doctor'
    : 'staff';

export function setActivePortalScope(scope: PortalScope): void {
  activePortalScope = scope;
}

export function getActivePortalScope(): PortalScope {
  return activePortalScope;
}

export function getActiveAuth(): Auth {
  return activePortalScope === 'doctor' ? doctorAuth : auth;
}

export function getActiveDb() {
  return activePortalScope === 'doctor' ? doctorDb : db;
}

export const GOOGLE_DOCS_SCOPE = 'https://www.googleapis.com/auth/documents';

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
googleProvider.addScope(GOOGLE_DOCS_SCOPE);

// In-memory cache ONLY (never persisted in localStorage or sessionStorage)
let cachedAccessToken: string | null = null;

export function getCachedAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearCachedAccessToken(): void {
  cachedAccessToken = null;
}

export function mapAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'Incorrect email or password. Please check your credentials and try again.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in or resetting your password.';
    case 'auth/weak-password':
      return 'Password is too weak. Please use at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many requests sent to Firebase. Please wait 1–2 minutes before requesting another email.';
    case 'auth/quota-exceeded':
      return 'Firebase email quota has been exceeded for today. Please try again later or configure custom SMTP in Firebase Console.';
    case 'auth/unauthorized-continue-uri':
    case 'auth/invalid-continue-uri':
      return 'Email link domain is not authorized in Firebase Authentication settings.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact an administrator.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is currently disabled in Firebase Authentication.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your internet connection and try again.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
  }
}

export async function signInWithEmail(
  email: string,
  password: string,
  scope: PortalScope = 'staff',
): Promise<User> {
  const targetAuth = scope === 'doctor' ? doctorAuth : auth;
  const result = await signInWithEmailAndPassword(targetAuth, email.trim(), password);
  return result.user;
}

export async function signUpWithEmail(
  name: string,
  email: string,
  password: string,
): Promise<User> {
  const result = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const cleanName = name.trim();
  if (cleanName) {
    await updateProfile(result.user, { displayName: cleanName });
  }
  await sendEmailVerification(result.user);
  return result.user;
}

export async function sendPasswordReset(
  email: string,
  scope: PortalScope = 'staff',
): Promise<void> {
  const targetAuth = scope === 'doctor' ? doctorAuth : auth;
  await sendPasswordResetEmail(targetAuth, email.trim());
}

export async function resendVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function reloadUserAndToken(user: User): Promise<boolean> {
  await reload(user);
  await user.getIdToken(true);
  return user.emailVerified;
}

const PROVISIONER_APP_NAME = 'doctor-provisioner';
let cachedProvisionerAuth: Auth | null = null;

function getProvisionerAuth(): Auth {
  if (cachedProvisionerAuth) return cachedProvisionerAuth;
  const secondaryApp = getApps().some((a) => a.name === PROVISIONER_APP_NAME)
    ? getApp(PROVISIONER_APP_NAME)
    : initializeApp(firebaseConfig, PROVISIONER_APP_NAME);
  try {
    cachedProvisionerAuth = initializeAuth(secondaryApp, {
      persistence: inMemoryPersistence,
    });
  } catch {
    cachedProvisionerAuth = getAuth(secondaryApp);
  }
  return cachedProvisionerAuth;
}

/**
 * Provisions a doctor Email/Password account using an isolated in-memory
 * secondary Firebase App instance so the signed-in Mother Admin stays logged in.
 * Never persists the password anywhere in Firestore or browser storage.
 * Skips Firebase's default verification email by default because admin-created
 * doctor accounts are onboarded via the customized Meridian Desk n8n email.
 */
export async function provisionDoctorAuthAccount(
  name: string,
  email: string,
  password: string,
  options?: { sendVerification?: boolean },
): Promise<{
  uid: string;
  email: string;
  verificationSent: boolean;
  verificationError?: string;
}> {
  const cleanEmail = email.trim();
  const cleanName = name.trim();
  if (!cleanEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid doctor login email address.');
  }
  if (!password || password.length < 6) {
    throw new Error('Doctor password must be at least 6 characters.');
  }

  const secondaryAuth = getProvisionerAuth();
  try {
    const credential = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, password);
    if (cleanName) {
      await updateProfile(credential.user, { displayName: cleanName });
    }
    let verificationSent = false;
    let verificationError: string | undefined;
    if (options?.sendVerification === true) {
      try {
        await sendEmailVerification(credential.user);
        verificationSent = true;
      } catch (verifyErr) {
        verificationSent = false;
        verificationError = mapAuthError(verifyErr);
      }
    }
    return {
      uid: credential.user.uid,
      email: credential.user.email || cleanEmail,
      verificationSent,
      verificationError,
    };
  } finally {
    await signOut(secondaryAuth).catch(() => {});
  }
}

export async function requestGoogleDocsAccessToken(): Promise<string> {
  if (cachedAccessToken) {
    return cachedAccessToken;
  }
  try {
    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken ?? null;
    if (!token) {
      throw new Error('Google Docs access permission was not returned. Please try again.');
    }
    cachedAccessToken = token;
    return token;
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        'Google Sign-In is disabled in Firebase Console. Re-enable Google Sign-In in Firebase Authentication to use Google Docs export.',
      );
    }
    throw err;
  }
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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const currentUser = getActiveAuth().currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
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

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'settings', 'public'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
