import dotenv from 'dotenv';
dotenv.config({ path: ['.env.local', '.env'] });

import express from 'express';
import path from 'path';
import {
  IS_VERCEL,
  addSseClient,
  removeSseClient,
  fetchGoogleAndFreeNews,
  fetchLiveMarketTicker,
  getRiverPayload,
  getSourceHealthPayload,
  handleGoogleNewsSearch,
  getRiverCount,
  getLastSyncTime,
  sourceHealthMap,
  startPersistentBackgroundLoops,
} from './server/wireEngine.js';

export const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '512kb' }));

// --- API ROUTES (100% Zero-AI Pure Live Wire Endpoints) ---

// Real-time Server-Sent Events (SSE) in persistent Node; graceful HTTP 204 on Vercel serverless
app.get('/api/news/stream', (req, res) => {
  if (IS_VERCEL) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(204).end();
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  res.write(': connected\n\n');
  addSseClient(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      removeSseClient(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    removeSseClient(res);
  });
});

// Live chronological news river with optional delta ?since=<epochMs> & CDN SWR caching
app.get('/api/news/river', async (req, res) => {
  try {
    const rawSince = typeof req.query.since === 'string' ? req.query.since.trim() : '';
    let sinceMs: number | undefined;
    if (rawSince && /^\d{10,15}$/.test(rawSince)) {
      const parsed = Number(rawSince);
      if (Number.isSafeInteger(parsed) && parsed > 0) {
        sinceMs = parsed;
      }
    }

    const payload = await getRiverPayload(sinceMs);
    res.setHeader(
      'Cache-Control',
      sinceMs
        ? 'public, s-maxage=15, stale-while-revalidate=60'
        : 'public, s-maxage=45, stale-while-revalidate=120'
    );
    res.json(payload);
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err?.message || 'Failed to load live wire stream.',
    });
  }
});

// Live RSS & Google News feed health telemetry
app.get('/api/news/sources', (_req, res) => {
  res.setHeader('Cache-Control', 'public, s-maxage=45, stale-while-revalidate=120');
  res.json(getSourceHealthPayload());
});

// Live Market Ticker (Yahoo Finance v8 with query1/query2 failover)
app.get('/api/market-ticker', async (req, res) => {
  try {
    const force = req.query.force === '1';
    const data = await fetchLiveMarketTicker(force);
    res.setHeader(
      'Cache-Control',
      force ? 'no-store' : 'public, s-maxage=30, stale-while-revalidate=90'
    );
    res.json({
      success: true,
      updatedAt: data.updatedAt,
      quotes: data.quotes,
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err?.message || 'Failed to fetch market ticker',
    });
  }
});

// Live Google News RSS Search Trigger (Zero API Key)
app.post('/api/news/google-search', async (req, res) => {
  try {
    const { query, category } = req.body || {};
    const result = await handleGoogleNewsSearch(query, category);
    res.status(result.status).json(result.body);
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err?.message || 'Failed to pull live results from Google News RSS.',
    });
  }
});

// Force trigger live RSS & Google News refresh (shares activeSyncPromise lock)
app.post('/api/news/sync-google-news', async (req, res) => {
  try {
    const force = req.body?.force !== false;
    await fetchGoogleAndFreeNews(force);
    res.json({
      success: true,
      message: 'Synced live RSS & Google News feeds successfully.',
      totalRiverItems: getRiverCount(),
      lastSyncTime: getLastSyncTime(),
      sourceHealth: Array.from(sourceHealthMap.values()),
    });
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: 'Failed to sync RSS feeds',
      details: err?.message || 'Unknown sync error',
    });
  }
});

// Start persistent server + Vite/static middleware only outside Vercel Serverless
async function startLocalOrContainerServer() {
  startPersistentBackgroundLoops();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LIVE WIRE server listening on http://0.0.0.0:${PORT}`);
  });
}

if (!IS_VERCEL) {
  startLocalOrContainerServer();
}

export default app;
