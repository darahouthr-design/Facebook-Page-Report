import 'dotenv/config';
import crypto from 'node:crypto';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { createServer as createViteServer } from 'vite';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteSession,
  getAllActiveSessions,
  getRedirectUri,
  getSession,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveSession,
} from './server/oauthHelpers.ts';
import {
  exchangeForLongLivedToken,
  fetchDailyPageMetrics,
  fetchManagedPages,
  getLocalDateString,
} from './server/facebookGraph.ts';

const FACEBOOK_AUTHORIZE_URL = 'https://www.facebook.com/v21.0/dialog/oauth';
const FACEBOOK_TOKEN_URL = 'https://graph.facebook.com/v21.0/oauth/access_token';
const FACEBOOK_SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_messaging',
  'pages_read_user_content',
].join(',');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const NUMERIC_ID_REGEX = /^[0-9]+$/;

const app = express();
// Nginx terminates TLS upstream and proxies HTTP to port 3000.
app.set('trust proxy', 1);
app.use(express.json({ limit: '256kb' }));
app.use(cookieParser());

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

function getFacebookCredentials(): { appId: string; appSecret: string } {
  return {
    appId: (process.env['FACEBOOK_APP_ID'] || '').trim(),
    appSecret: (process.env['FACEBOOK_APP_SECRET'] || '').trim(),
  };
}

// 1. OAuth configuration & connection status
app.get('/api/auth/status', (req, res) => {
  const { appId, appSecret } = getFacebookCredentials();
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSession(sid);
  res.json({
    configured: Boolean(appId && appSecret),
    connected: Boolean(session),
    callbackUrl: getRedirectUri('/auth/callback'),
    autoSyncCount: session ? session.autoSyncPageIds.size : 0,
  });
});

// 2. Mint Facebook authorization URL with CSRF state bound to browser cookie
app.get('/api/auth/url', (_req, res) => {
  const { appId, appSecret } = getFacebookCredentials();
  if (!appId || !appSecret) {
    res.status(500).json({
      error: 'FACEBOOK_APP_ID និង FACEBOOK_APP_SECRET មិនទាន់ត្រូវបានកំណត់នៅក្នុង Settings > Secrets នៅឡើយទេ។',
    });
    return;
  }

  const { state, nonce } = createOAuthState();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_OPTIONS,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: getRedirectUri('/auth/callback'),
    response_type: 'code',
    scope: FACEBOOK_SCOPES,
    state,
  });

  res.json({ url: `${FACEBOOK_AUTHORIZE_URL}?${params.toString()}` });
});

// 3. OAuth callback handler (register both with and without trailing slash)
app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const errorDesc =
    typeof req.query['error_description'] === 'string'
      ? req.query['error_description']
      : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_OPTIONS);

  if (error || !code || !consumeOAuthState(state, stateNonce)) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, errorDesc || error || 'Invalid OAuth state'));
    return;
  }

  const { appId, appSecret } = getFacebookCredentials();
  if (!appId || !appSecret) {
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'Facebook App credentials not configured'));
    return;
  }

  try {
    const tokenParams = new URLSearchParams({
      client_id: appId,
      client_secret: appSecret,
      redirect_uri: getRedirectUri('/auth/callback'),
      code,
    });
    const tokenResp = await fetch(`${FACEBOOK_TOKEN_URL}?${tokenParams.toString()}`);
    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      error?: { message?: string };
    };
    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error?.message || 'Facebook token exchange failed');
    }

    const longLivedToken = await exchangeForLongLivedToken(
      tokenData.access_token,
      appId,
      appSecret,
    );
    const managedPages = await fetchManagedPages(longLivedToken);

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveSession(sessionId, longLivedToken, managedPages);

    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
    res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('Facebook OAuth callback error:', err);
    // Never return 502/503/504 (Nginx warmup interception)
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'មិនអាចភ្ជាប់គណនី Facebook បានទេ។'));
  }
});

// 4. Disconnect Facebook session (Origin CSRF checked)
app.post('/api/auth/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteSession(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});

// 5. List Facebook Pages managed by the connected Facebook user (tokens never leave server)
app.get('/api/facebook/pages', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSession(sid);
  if (!session) {
    res.status(401).json({ error: 'មិនទាន់បានភ្ជាប់គណនី Facebook ទេ។' });
    return;
  }

  try {
    const freshPages = await fetchManagedPages(session.accessToken);
    session.pages.clear();
    for (const p of freshPages) {
      session.pages.set(p.id, p);
    }
    res.json({
      pages: freshPages.map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        link: p.link,
      })),
    });
  } catch (err) {
    console.error('Failed to refresh managed Facebook pages:', err);
    res.status(400).json({
      error: err instanceof Error ? err.message : 'មិនអាចទាញបញ្ជី Page Facebook បានទេ។',
    });
  }
});

// 6. Sync daily Chat & Comment metrics for authorized Facebook Pages
app.post('/api/facebook/sync', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getSession(sid);
  if (!session) {
    res.status(401).json({ error: 'សូមភ្ជាប់គណនី Facebook ជាមុនសិន។' });
    return;
  }

  const body = req.body as {
    fbPageIds?: unknown;
    dates?: unknown;
    tzOffsetMinutes?: unknown;
    registerAutoSync?: unknown;
  };

  if (!Array.isArray(body.fbPageIds) || !Array.isArray(body.dates)) {
    res.status(400).json({ error: 'ទម្រង់ទិន្នន័យស្នើសុំមិនត្រឹមត្រូវ។' });
    return;
  }

  const rawTz = typeof body.tzOffsetMinutes === 'number' ? body.tzOffsetMinutes : -420;
  const tzOffsetMinutes = Math.max(-840, Math.min(840, Math.round(rawTz)));
  session.tzOffsetMinutes = tzOffsetMinutes;

  const requestedPageIds = body.fbPageIds
    .filter((id): id is string => typeof id === 'string' && NUMERIC_ID_REGEX.test(id))
    .slice(0, 20);

  const requestedDates = body.dates
    .filter((d): d is string => typeof d === 'string' && DATE_REGEX.test(d))
    .slice(0, 14);

  if (requestedPageIds.length === 0 || requestedDates.length === 0) {
    res.status(400).json({ error: 'សូមជ្រើសរើស Page និងកាលបរិច្ឆេទត្រឹមត្រូវ។' });
    return;
  }

  if (body.registerAutoSync === true) {
    session.autoSyncPageIds.clear();
    for (const id of requestedPageIds) {
      if (session.pages.has(id)) {
        session.autoSyncPageIds.add(id);
      }
    }
  }

  const results: Array<{
    fbPageId: string;
    date: string;
    chatCount: number;
    commentCount: number;
  }> = [];
  const errors: Array<{ fbPageId: string; message: string }> = [];
  const syncedAt = new Date().toISOString();

  for (const fbPageId of requestedPageIds) {
    const pageSecret = session.pages.get(fbPageId);
    if (!pageSecret) {
      errors.push({ fbPageId, message: 'Page នេះមិនស្ថិតក្នុងគណនី Facebook ដែលបានភ្ជាប់ទេ។' });
      continue;
    }

    try {
      const pageMetrics = await fetchDailyPageMetrics(
        fbPageId,
        pageSecret.pageAccessToken,
        requestedDates,
        tzOffsetMinutes,
      );
      for (const m of pageMetrics) {
        results.push(m);
        session.cachedMetrics.set(`${fbPageId}_${m.date}`, {
          ...m,
          syncedAt,
        });
      }
    } catch (err) {
      errors.push({
        fbPageId,
        message: err instanceof Error ? err.message : 'បរាជ័យក្នុងការទាញទិន្នន័យពី Facebook',
      });
    }
  }

  res.json({ results, errors, syncedAt });
});

// Background server scheduler: refreshes auto-synced Page metrics every 6 hours for active sessions
const AUTO_SYNC_INTERVAL_MS = 6 * 60 * 60 * 1000;
const backgroundSyncTimer = setInterval(async () => {
  const activeSessions = getAllActiveSessions();
  for (const session of activeSessions) {
    if (session.autoSyncPageIds.size === 0) continue;
    const today = getLocalDateString(session.tzOffsetMinutes, 0);
    const yesterday = getLocalDateString(session.tzOffsetMinutes, 1);
    for (const fbPageId of session.autoSyncPageIds) {
      const pageSecret = session.pages.get(fbPageId);
      if (!pageSecret) continue;
      try {
        const metrics = await fetchDailyPageMetrics(
          fbPageId,
          pageSecret.pageAccessToken,
          [yesterday, today],
          session.tzOffsetMinutes,
        );
        const syncedAt = new Date().toISOString();
        for (const m of metrics) {
          session.cachedMetrics.set(`${fbPageId}_${m.date}`, { ...m, syncedAt });
        }
      } catch (err) {
        console.error(`Background sync failed for page ${fbPageId}:`, err);
      }
    }
  }
}, AUTO_SYNC_INTERVAL_MS);
backgroundSyncTimer.unref();

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
