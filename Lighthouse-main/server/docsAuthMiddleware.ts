import type express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const AUTHORIZED_MAINTAINER_EMAILS = new Set([
  'ali.shakil@artifactvirtual.com',
  'ali.shakil@live.com',
]);

let cachedProjectId: string | null = null;

function resolveFirebaseProjectId(): string | null {
  if (cachedProjectId) return cachedProjectId;
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      if (parsed?.projectId && parsed.projectId !== 'remixed-project-id') {
        cachedProjectId = String(parsed.projectId);
        return cachedProjectId;
      }
    }
  } catch {
    // ignore invalid config read
  }
  return process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || null;
}

function getFirebaseAdminAuth() {
  const projectId = resolveFirebaseProjectId();
  if (!projectId) {
    throw new Error('Firebase projectId unavailable for token verification.');
  }
  const adminApp = getApps().length ? getApp() : initializeApp({ projectId });
  return getAuth(adminApp);
}

export const requireMaintainerAuth: express.RequestHandler = async (req, res, next) => {
  try {
    const header = req.headers.authorization || '';
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());
    if (!match || !match[1]) {
      return res.status(401).json({ error: 'Unauthorized: valid credentials required.' });
    }

    const adminAuth = getFirebaseAdminAuth();
    const decoded = await adminAuth.verifyIdToken(match[1].trim());
    const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : '';
    const emailVerified = decoded.email_verified === true;

    if (!emailVerified || !AUTHORIZED_MAINTAINER_EMAILS.has(email)) {
      return res.status(403).json({ error: 'Forbidden: access restricted.' });
    }

    next();
  } catch {
    return res.status(401).json({ error: 'Unauthorized: invalid or expired session.' });
  }
};
