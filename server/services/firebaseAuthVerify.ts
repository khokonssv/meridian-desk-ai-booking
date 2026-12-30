import fs from 'node:fs';
import path from 'node:path';
import type { Request } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';

const BOOTSTRAPPED_ADMIN_EMAIL = 'khokonh819@gmail.com';

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;

function getFirebaseConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig;
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = fs.readFileSync(configPath, 'utf-8');
  cachedConfig = JSON.parse(raw) as FirebaseAppletConfig;
  return cachedConfig;
}

function getAdminAuth() {
  const cfg = getFirebaseConfig();
  if (!cfg.projectId) {
    throw new Error('Firebase projectId is missing in firebase-applet-config.json.');
  }
  const app = getApps().length > 0 ? getApp() : initializeApp({ projectId: cfg.projectId });
  return getAuth(app);
}

async function fetchCallerRoleFromFirestoreRest(
  uid: string,
  idToken: string,
): Promise<string | null> {
  const cfg = getFirebaseConfig();
  const projectId = cfg.projectId?.trim();
  const databaseId = cfg.firestoreDatabaseId?.trim() || '(default)';
  if (!projectId) return null;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents/users/${encodeURIComponent(uid)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    // Authenticates with the caller's own Bearer ID token so firestore.rules enforces access
    // with zero elevated IAM / service-account privileges required on Starter Tier.
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      fields?: { role?: { stringValue?: string } };
    };
    const role = data.fields?.role?.stringValue;
    return typeof role === 'string' ? role : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export type AdminAuthResult =
  | { ok: true; uid: string; email: string; role: 'admin' }
  | { ok: false; statusCode: 401 | 403; error: string };

/**
 * Verifies a Firebase ID token (no IAM / no revocation check) and enforces that the caller
 * has a verified email address and the 'admin' role.
 */
export async function verifyVerifiedAdminRequest(
  req: Request,
  actionDescription = 'trigger doctor onboarding emails',
): Promise<AdminAuthResult> {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const idToken = match?.[1]?.trim() || '';
  if (!idToken) {
    return {
      ok: false,
      statusCode: 401,
      error: 'Missing Authorization Bearer token.',
    };
  }

  let decoded: DecodedIdToken;
  try {
    // 1-argument verifyIdToken validates JWT signature against Google public keys with zero IAM.
    decoded = await getAdminAuth().verifyIdToken(idToken);
  } catch {
    return {
      ok: false,
      statusCode: 401,
      error: 'Invalid or expired Firebase ID token.',
    };
  }

  const email = (decoded.email || '').trim().toLowerCase();
  if (!decoded.email_verified) {
    return {
      ok: false,
      statusCode: 403,
      error: `Email verification is required to ${actionDescription}.`,
    };
  }

  if (email === BOOTSTRAPPED_ADMIN_EMAIL) {
    return { ok: true, uid: decoded.uid, email, role: 'admin' };
  }

  const role = await fetchCallerRoleFromFirestoreRest(decoded.uid, idToken);
  if (role !== 'admin') {
    return {
      ok: false,
      statusCode: 403,
      error: `Only verified administrators can ${actionDescription}.`,
    };
  }

  return { ok: true, uid: decoded.uid, email, role: 'admin' };
}

export type StaffOrAdminAuthResult =
  | { ok: true; uid: string; email: string; role: 'admin' | 'manager' | 'staff' }
  | { ok: false; statusCode: 401 | 403; error: string };

/**
 * Verifies a Firebase ID token and enforces that the caller has a verified email
 * address and a clinic staff role ('admin', 'manager', or 'staff').
 */
export async function verifyVerifiedStaffOrAdminRequest(
  req: Request,
  actionDescription = 'manage calendar appointments',
): Promise<StaffOrAdminAuthResult> {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const idToken = match?.[1]?.trim() || '';
  if (!idToken) {
    return {
      ok: false,
      statusCode: 401,
      error: 'Missing Authorization Bearer token.',
    };
  }

  let decoded: DecodedIdToken;
  try {
    decoded = await getAdminAuth().verifyIdToken(idToken);
  } catch {
    return {
      ok: false,
      statusCode: 401,
      error: 'Invalid or expired Firebase ID token.',
    };
  }

  const email = (decoded.email || '').trim().toLowerCase();
  if (!decoded.email_verified) {
    return {
      ok: false,
      statusCode: 403,
      error: `Email verification is required to ${actionDescription}.`,
    };
  }

  if (email === BOOTSTRAPPED_ADMIN_EMAIL) {
    return { ok: true, uid: decoded.uid, email, role: 'admin' };
  }

  const role = await fetchCallerRoleFromFirestoreRest(decoded.uid, idToken);
  if (role === 'admin' || role === 'manager' || role === 'staff') {
    return { ok: true, uid: decoded.uid, email, role };
  }

  return {
    ok: false,
    statusCode: 403,
    error: `Only verified clinic staff or administrators can ${actionDescription}.`,
  };
}

