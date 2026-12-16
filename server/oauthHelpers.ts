import crypto from 'node:crypto';
import type { Request } from 'express';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_SESSIONS = 2000;

export interface ManagedFacebookPageSecret {
  id: string;
  name: string;
  category: string;
  link: string;
  pageAccessToken: string;
}

export interface CachedDailyMetric {
  fbPageId: string;
  date: string;
  chatCount: number;
  commentCount: number;
  syncedAt: string;
}

export interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

export interface SessionEntry {
  sid: string;
  accessToken: string;
  pages: Map<string, ManagedFacebookPageSecret>;
  autoSyncPageIds: Set<string>;
  tzOffsetMinutes: number;
  cachedMetrics: Map<string, CachedDailyMetric>;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __oauthPendingStates?: Map<string, PendingStateEntry>;
  __oauthConsumedIds?: Set<string>;
  __oauthSessions?: Map<string, SessionEntry>;
  __oauthFallbackKey?: Buffer;
};

const pendingStates = (globalStore.__oauthPendingStates ??= new Map());
const consumedStateIds = (globalStore.__oauthConsumedIds ??= new Set());
const sessions = (globalStore.__oauthSessions ??= new Map());

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

function getServerCryptoKey(): Buffer {
  const secret = process.env['SESSION_SECRET'] || process.env['FACEBOOK_APP_SECRET'];
  if (secret && secret.trim().length > 0) {
    return crypto.createHash('sha256').update(`pagepulse:${secret.trim()}`, 'utf8').digest();
  }
  if (!globalStore.__oauthFallbackKey) {
    globalStore.__oauthFallbackKey = crypto.randomBytes(32);
  }
  return globalStore.__oauthFallbackKey;
}

export function getAppUrl(): string {
  const appUrl = process.env['APP_URL'];
  if (appUrl && appUrl.trim()) {
    return appUrl.trim().replace(/\/+$/, '');
  }
  const vercelProd = process.env['VERCEL_PROJECT_PRODUCTION_URL'];
  if (vercelProd && vercelProd.trim()) {
    return `https://${vercelProd.trim().replace(/\/+$/, '')}`;
  }
  const vercelUrl = process.env['VERCEL_URL'];
  if (vercelUrl && vercelUrl.trim()) {
    return `https://${vercelUrl.trim().replace(/\/+$/, '')}`;
  }
  return 'http://localhost:3000';
}

function isTrustedHostname(hostname: string): boolean {
  const clean = hostname.toLowerCase();
  if (!clean || clean.includes('..') || clean.startsWith('.') || clean.endsWith('.')) {
    return false;
  }
  if (clean === 'localhost' || clean === '127.0.0.1') return true;
  if (/^[a-z0-9.-]+\.run\.app$/i.test(clean)) return true;
  if (/^[a-z0-9.-]+\.vercel\.app$/i.test(clean)) return true;

  const configuredHosts = [
    process.env['APP_URL'],
    process.env['VERCEL_PROJECT_PRODUCTION_URL'],
    process.env['VERCEL_URL'],
  ];
  for (const candidate of configuredHosts) {
    if (!candidate || !candidate.trim()) continue;
    try {
      const normalized = candidate.includes('://') ? candidate.trim() : `https://${candidate.trim()}`;
      if (new URL(normalized).hostname.toLowerCase() === clean) return true;
    } catch {
      // Ignore invalid env URL
    }
  }
  return false;
}

export function getRequestAppUrl(req?: Request): string {
  if (req) {
    const rawForwarded = req.headers['x-forwarded-host'];
    const forwardedHost = Array.isArray(rawForwarded) ? rawForwarded[0] : rawForwarded;
    const rawHost = (forwardedHost || req.headers.host || '').split(',')[0]?.trim();

    if (rawHost && /^[a-z0-9.-]+(:\d{1,5})?$/i.test(rawHost)) {
      const hostname = rawHost.split(':')[0] || '';
      if (isTrustedHostname(hostname)) {
        const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
        const rawProto = req.headers['x-forwarded-proto'];
        const forwardedProto = (Array.isArray(rawProto) ? rawProto[0] : rawProto || '')
          .split(',')[0]
          ?.trim();
        const proto = isLocal
          ? forwardedProto === 'https' || req.protocol === 'https'
            ? 'https'
            : 'http'
          : 'https';
        return `${proto}://${rawHost}`;
      }
    }
  }
  return getAppUrl();
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(
  originHeader: string | undefined,
  req?: Request,
): boolean {
  if (!originHeader) return false;
  if (originHeader === getExpectedOrigin()) return true;
  if (req && originHeader === getRequestAppUrl(req)) return true;
  const vercelProd = process.env['VERCEL_PROJECT_PRODUCTION_URL'];
  if (vercelProd && originHeader === `https://${vercelProd.trim()}`) return true;
  const vercelUrl = process.env['VERCEL_URL'];
  if (vercelUrl && originHeader === `https://${vercelUrl.trim()}`) return true;
  return false;
}

export function getRedirectUri(callbackPath = '/auth/callback', req?: Request): string {
  return `${getRequestAppUrl(req)}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function signHmac(dataB64: string): string {
  return crypto
    .createHmac('sha256', getServerCryptoKey())
    .update(dataB64, 'utf8')
    .digest('base64url');
}

export function createOAuthState(): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  if (consumedStateIds.size > MAX_PENDING_STATES) {
    consumedStateIds.clear();
  }

  const id = crypto.randomBytes(16).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const nonceHash = sha256Hex(nonce);
  const expiresAt = now + STATE_TTL_MS;

  const payloadB64 = Buffer.from(
    JSON.stringify({ id, nonceHash, exp: expiresAt }),
    'utf8',
  ).toString('base64url');
  const sig = signHmac(payloadB64);
  const state = `${payloadB64}.${sig}`;

  pendingStates.set(id, { nonceHash, expiresAt });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): boolean {
  if (!incomingState || !cookieNonce) return false;
  const parts = incomingState.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return false;

  const expectedSigBuf = Buffer.from(signHmac(payloadB64), 'utf8');
  const actualSigBuf = Buffer.from(sig, 'utf8');
  if (
    expectedSigBuf.length !== actualSigBuf.length ||
    !crypto.timingSafeEqual(expectedSigBuf, actualSigBuf)
  ) {
    return false;
  }

  let parsed: { id?: string; nonceHash?: string; exp?: number };
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      id?: string;
      nonceHash?: string;
      exp?: number;
    };
  } catch {
    return false;
  }

  if (!parsed.id || !parsed.nonceHash || typeof parsed.exp !== 'number') return false;
  if (parsed.exp <= Date.now()) return false;
  if (consumedStateIds.has(parsed.id)) return false;

  // Enforce single-use in current instance
  pendingStates.delete(parsed.id);
  consumedStateIds.add(parsed.id);

  const expectedNonceBuf = Buffer.from(parsed.nonceHash, 'utf8');
  const actualNonceBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return (
    expectedNonceBuf.length === actualNonceBuf.length &&
    crypto.timingSafeEqual(expectedNonceBuf, actualNonceBuf)
  );
}

function encryptSessionCookiePayload(payload: {
  sid: string;
  accessToken: string;
  exp: number;
}): string {
  const key = getServerCryptoKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

function decryptSessionCookiePayload(
  token: string,
): { sid: string; accessToken: string; exp: number } | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [ivB64, tagB64, encB64] = parts;
  if (!ivB64 || !tagB64 || !encB64) return null;

  try {
    const key = getServerCryptoKey();
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const enc = Buffer.from(encB64, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(decrypted) as {
      sid?: string;
      accessToken?: string;
      exp?: number;
    };
    if (!parsed.sid || !parsed.accessToken || typeof parsed.exp !== 'number') {
      return null;
    }
    if (parsed.exp <= Date.now()) return null;
    return {
      sid: parsed.sid,
      accessToken: parsed.accessToken,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function createEncryptedSession(
  accessToken: string,
  pagesList: ManagedFacebookPageSecret[],
): string {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }

  const sid = crypto.randomBytes(24).toString('hex');
  const expiresAt = now + SESSION_TTL_MS;
  const pagesMap = new Map<string, ManagedFacebookPageSecret>();
  for (const p of pagesList) {
    pagesMap.set(p.id, p);
  }

  sessions.set(sid, {
    sid,
    accessToken,
    pages: pagesMap,
    autoSyncPageIds: new Set(),
    tzOffsetMinutes: -420,
    cachedMetrics: new Map(),
    expiresAt,
  });

  return encryptSessionCookiePayload({ sid, accessToken, exp: expiresAt });
}

export function getSession(cookieValue: string | undefined): SessionEntry | null {
  if (!cookieValue) return null;
  const decrypted = decryptSessionCookiePayload(cookieValue);
  if (!decrypted) return null;

  const existing = sessions.get(decrypted.sid);
  if (existing && existing.expiresAt > Date.now()) {
    return existing;
  }

  // Stateless serverless fallback (reconstruct session from encrypted HttpOnly cookie)
  const restored: SessionEntry = {
    sid: decrypted.sid,
    accessToken: decrypted.accessToken,
    pages: new Map(),
    autoSyncPageIds: new Set(),
    tzOffsetMinutes: -420,
    cachedMetrics: new Map(),
    expiresAt: decrypted.exp,
  };
  sessions.set(decrypted.sid, restored);
  return restored;
}

export function getAllActiveSessions(): SessionEntry[] {
  const now = Date.now();
  const active: SessionEntry[] = [];
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) {
      sessions.delete(key);
    } else {
      active.push(entry);
    }
  }
  return active;
}

export function deleteSession(cookieValue: string | undefined): void {
  if (!cookieValue) return;
  const decrypted = decryptSessionCookiePayload(cookieValue);
  if (decrypted) {
    sessions.delete(decrypted.sid);
  }
}

export function renderOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string,
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'ភ្ជាប់ Facebook Page បានជោគជ័យ។ បង្អួចនេះនឹងបិទដោយស្វ័យប្រវត្តិ។'
    : 'ការភ្ជាប់ Facebook Page មិនបានសម្រេចទេ។ សូមបិទបង្អួចនេះហើយព្យាយាមម្ដងទៀត។';

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>Facebook OAuth Callback</title></head>
  <body style="font-family: system-ui, sans-serif; padding: 24px; color: #0f172a;">
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
