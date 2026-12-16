import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from './server/app.ts';
import { getAllActiveSessions } from './server/oauthHelpers.ts';
import { fetchDailyPageMetrics, getLocalDateString } from './server/facebookGraph.ts';

const app = createApiApp();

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
        const { metrics } = await fetchDailyPageMetrics(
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
