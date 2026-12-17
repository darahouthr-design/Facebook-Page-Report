import 'dotenv/config';
import express, { type Request } from 'express';
import cookieParser from 'cookie-parser';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createEncryptedSession,
  createOAuthState,
  deleteSession,
  getRedirectUri,
  getRequestAppUrl,
  getSession,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
} from './oauthHelpers.ts';
import {
  exchangeForLongLivedToken,
  fetchDailyPageMetrics,
  fetchManagedPages,
  type DailyPageMetricResult,
  type SyncedInteractionItem,
} from './facebookGraph.ts';

const FACEBOOK_AUTHORIZE_URL = 'https://www.facebook.com/v21.0/dialog/oauth';
const FACEBOOK_TOKEN_URL = 'https://graph.facebook.com/v21.0/oauth/access_token';
const DEFAULT_FACEBOOK_SCOPES = [
  'pages_show_list',
  'pages_read_engagement',
  'pages_messaging',
  'pages_read_user_content',
].join(',');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const NUMERIC_ID_REGEX = /^[0-9]+$/;

function getCookieOptions(req: Request, path = '/') {
  const isHttps = getRequestAppUrl(req).startsWith('https://');
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? ('none' as const) : ('lax' as const),
    path,
  };
}

function getFacebookCredentials(): {
  appId: string;
  appSecret: string;
  configId: string;
  scopes: string;
} {
  return {
    appId: (process.env['FACEBOOK_APP_ID'] || '').trim(),
    appSecret: (process.env['FACEBOOK_APP_SECRET'] || '').trim(),
    configId: (process.env['FACEBOOK_LOGIN_CONFIG_ID'] || '').trim(),
    scopes: (process.env['FACEBOOK_SCOPES'] || '').trim() || DEFAULT_FACEBOOK_SCOPES,
  };
}

export function createApiApp() {
  const app = express();
  // Nginx / Vercel terminates TLS upstream and forwards X-Forwarded-Proto: https.
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));
  app.use(cookieParser());

  // 1. OAuth configuration & connection status
  app.get('/api/auth/status', (req, res) => {
    const { appId, appSecret } = getFacebookCredentials();
    const sidCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSession(sidCookie);
    res.json({
      configured: Boolean(appId && appSecret),
      connected: Boolean(session),
      callbackUrl: getRedirectUri('/auth/callback', req),
      autoSyncCount: session ? session.autoSyncPageIds.size : 0,
    });
  });

  // 2. Mint Facebook authorization URL with CSRF state bound to browser cookie
  app.get('/api/auth/url', (req, res) => {
    const { appId, appSecret, configId, scopes } = getFacebookCredentials();
    if (!appId || !appSecret) {
      res.status(500).json({
        error:
          'FACEBOOK_APP_ID និង FACEBOOK_APP_SECRET មិនទាន់ត្រូវបានកំណត់នៅក្នុង Settings > Secrets នៅឡើយទេ។',
      });
      return;
    }

    const { state, nonce } = createOAuthState();
    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...getCookieOptions(req, '/auth/callback'),
      maxAge: 10 * 60 * 1000,
    });

    const includeBusiness = req.query['includeBusiness'] === '1';
    const scopeList = scopes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (includeBusiness && !scopeList.includes('business_management')) {
      scopeList.push('business_management');
    }

    const params = new URLSearchParams({
      client_id: appId,
      redirect_uri: getRedirectUri('/auth/callback', req),
      response_type: 'code',
      auth_type: 'rerequest',
      state,
    });

    if (configId) {
      params.set('config_id', configId);
      params.set('override_default_response_type', 'true');
    } else {
      params.set('scope', scopeList.join(','));
    }

    res.json({ url: `${FACEBOOK_AUTHORIZE_URL}?${params.toString()}` });
  });

  // 3. OAuth callback handler (register both with and without trailing slash)
  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const errorCode =
      typeof req.query['error_code'] === 'string' ? req.query['error_code'] : undefined;
    const errorDesc =
      typeof req.query['error_description'] === 'string'
        ? req.query['error_description']
        : typeof req.query['error_message'] === 'string'
          ? req.query['error_message']
          : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, getCookieOptions(req, '/auth/callback'));

    if (error || errorCode || !code || !consumeOAuthState(state, stateNonce)) {
      const currentUrl = getRequestAppUrl(req);
      const currentHost = new URL(currentUrl).hostname;
      const friendlyError =
        errorCode === '1349048'
          ? `Domain (${currentHost}) ឬ Redirect URI (${currentUrl}/auth/callback) មិនទាន់បានបន្ថែមក្នុង Meta App ទេ។ សូមបន្ថែមក្នុង Meta for Developers → App Settings → Basic → App Domains និង Facebook Login → Settings → Valid OAuth Redirect URIs ហើយចុច Save Changes។`
          : errorDesc || error || (errorCode ? `Facebook OAuth error (${errorCode})` : 'Invalid OAuth state');

      res.status(400).type('html').send(renderOAuthCallbackHtml(false, friendlyError));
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
        redirect_uri: getRedirectUri('/auth/callback', req),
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
      const encryptedSessionCookie = createEncryptedSession(longLivedToken, managedPages);

      res.cookie(SESSION_COOKIE_NAME, encryptedSessionCookie, {
        ...getCookieOptions(req, '/'),
        maxAge: 30 * 24 * 60 * 60 * 1000,
      });
      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      console.error('Facebook OAuth callback error:', err);
      res
        .status(500)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'មិនអាចភ្ជាប់គណនី Facebook បានទេ។'));
    }
  });

  // 4. Disconnect Facebook session (Origin CSRF checked)
  app.post('/api/auth/logout', (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const sidCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    deleteSession(sidCookie);
    res.clearCookie(SESSION_COOKIE_NAME, getCookieOptions(req, '/'));
    res.json({ ok: true });
  });

  // 5. List Facebook Pages managed by the connected Facebook user
  app.get('/api/facebook/pages', async (req, res) => {
    const sidCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSession(sidCookie);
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
    if (!isAllowedRequestOrigin(req.headers.origin, req)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const sidCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getSession(sidCookie);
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
      .slice(0, 50);

    const requestedDates = body.dates
      .filter((d): d is string => typeof d === 'string' && DATE_REGEX.test(d))
      .slice(0, 31);

    if (requestedPageIds.length === 0 || requestedDates.length === 0) {
      res.status(400).json({ error: 'សូមជ្រើសរើស Page និងកាលបរិច្ឆេទត្រឹមត្រូវ។' });
      return;
    }

    // Populate managed pages on stateless/cold-start invocations
    if (session.pages.size === 0) {
      try {
        const freshPages = await fetchManagedPages(session.accessToken);
        for (const p of freshPages) {
          session.pages.set(p.id, p);
        }
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'មិនអាចផ្ទៀងផ្ទាត់សិទ្ធិ Page Facebook បានទេ។',
        });
        return;
      }
    }

    if (body.registerAutoSync === true) {
      session.autoSyncPageIds.clear();
      for (const id of requestedPageIds) {
        if (session.pages.has(id)) {
          session.autoSyncPageIds.add(id);
        }
      }
    }

    const results: DailyPageMetricResult[] = [];
    const interactions: SyncedInteractionItem[] = [];
    const errors: Array<{ fbPageId: string; message: string }> = [];
    const syncedAt = new Date().toISOString();

    const CONCURRENCY = 3;
    for (let i = 0; i < requestedPageIds.length; i += CONCURRENCY) {
      const batchIds = requestedPageIds.slice(i, i + CONCURRENCY);
      await Promise.all(
        batchIds.map(async (fbPageId) => {
          const pageSecret = session.pages.get(fbPageId);
          if (!pageSecret) {
            errors.push({
              fbPageId,
              message: 'Page នេះមិនស្ថិតក្នុងគណនី Facebook ដែលបានភ្ជាប់ទេ។',
            });
            return;
          }

          try {
            const { metrics: pageMetrics, interactions: pageInteractions } =
              await fetchDailyPageMetrics(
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
            for (const item of pageInteractions) {
              interactions.push(item);
            }
          } catch (err) {
            errors.push({
              fbPageId,
              message: err instanceof Error ? err.message : 'បរាជ័យក្នុងការទាញទិន្នន័យពី Facebook',
            });
          }
        }),
      );
    }

    res.json({ results, interactions, errors, syncedAt });
  });

  app.use(
    '/api',
    (
      err: unknown,
      _req: Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      console.error('Unhandled API error:', err);
      if (res.headersSent) return;
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Internal server error',
      });
    },
  );

  return app;
}
