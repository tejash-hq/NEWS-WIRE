import dotenv from 'dotenv';
dotenv.config({ path: ['.env.local', '.env'] });

import express from 'express';
import http from 'node:http';
import path from 'path';
import zlib from 'node:zlib';
import {
  IS_VERCEL,
  addSseClient,
  removeSseClient,
  fetchGoogleAndFreeNews,
  fetchLiveMarketTicker,
  getRiverPayload,
  getSourceHealthPayload,
  handleGoogleNewsSearch,
  handlePublisherDeepPull,
  healStaleAndErrorFeeds,
  getRiverCount,
  getLastSyncTime,
  sourceHealthMap,
  startPersistentBackgroundLoops,
  syncCustomFeeds,
  validateSingleCustomFeed,
} from './server/wireEngine.js';
import { extractArticleFromUrl } from './server/articleExtractor.js';

export const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '512kb' }));

// Native zero-dependency Brotli / Gzip JSON compression for /api/* payloads (>= 1 KB)
const MIN_COMPRESS_BYTES = 1024;
app.use('/api', (req, res, next) => {
  if (IS_VERCEL || req.path === '/news/stream' || req.originalUrl.startsWith('/api/news/stream')) {
    next();
    return;
  }

  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    const contentType = String(res.getHeader('Content-Type') || '');
    if (
      res.headersSent ||
      res.statusCode === 204 ||
      res.statusCode === 304 ||
      req.method === 'HEAD' ||
      contentType.includes('text/event-stream')
    ) {
      return originalJson(body);
    }

    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    const supportsBr = /\bbr\b/i.test(acceptEncoding);
    const supportsGzip = /\bgzip\b/i.test(acceptEncoding);

    if (!supportsBr && !supportsGzip) {
      return originalJson(body);
    }

    let jsonBuffer: Buffer;
    try {
      jsonBuffer = Buffer.from(JSON.stringify(body), 'utf8');
    } catch {
      return originalJson(body);
    }

    res.append('Vary', 'Accept-Encoding');

    if (jsonBuffer.byteLength < MIN_COMPRESS_BYTES) {
      return originalJson(body);
    }

    const sendUncompressed = () => {
      if (res.headersSent) return;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Length', String(jsonBuffer.byteLength));
      res.end(jsonBuffer);
    };

    if (supportsBr) {
      zlib.brotliCompress(
        jsonBuffer,
        {
          params: {
            [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
          },
        },
        (err, compressed) => {
          if (err || !compressed || res.headersSent) {
            sendUncompressed();
            return;
          }
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Content-Encoding', 'br');
          res.setHeader('Content-Length', String(compressed.byteLength));
          res.end(compressed);
        }
      );
      return res;
    }

    zlib.gzip(jsonBuffer, { level: 4 }, (err, compressed) => {
      if (err || !compressed || res.headersSent) {
        sendUncompressed();
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Length', String(compressed.byteLength));
      res.end(compressed);
    });
    return res;
  }) as express.Response['json'];

  next();
});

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

    const rawCursor = typeof req.query.cursor === 'string' ? req.query.cursor.trim() : '';
    let clientCursorMs: number | undefined;
    if (rawCursor && /^\d{10,15}$/.test(rawCursor)) {
      const parsedCursor = Number(rawCursor);
      if (Number.isSafeInteger(parsedCursor) && parsedCursor > 0) {
        clientCursorMs = parsedCursor;
      }
    }

    const rawBoot = typeof req.query.boot === 'string' ? req.query.boot.trim() : '';
    const clientBootId = rawBoot && /^[a-z0-9]{1,32}$/i.test(rawBoot) ? rawBoot : undefined;

    const isWake = req.query.wake === '1';
    const wakeStage: 'instant' | 'blitz' = req.query.stage === 'instant' ? 'instant' : 'blitz';
    const payload = await getRiverPayload(
      sinceMs,
      isWake,
      wakeStage,
      clientCursorMs,
      clientBootId
    );
    res.setHeader(
      'Cache-Control',
      isWake || sinceMs || clientCursorMs || clientBootId
        ? 'private, no-store, max-age=0'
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

// Deep per-publisher backfill (force-refreshes matching RSS feeds + site:domain 24h & 3h Google News pulls)
app.post('/api/news/source-deep-pull', async (req, res) => {
  try {
    const { sourceName, domain } = req.body || {};
    const result = await handlePublisherDeepPull(sourceName, domain);
    res.setHeader('Cache-Control', 'no-store');
    res.status(result.status).json(result.body);
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err?.message || 'Failed to deep-pull publisher archive.',
    });
  }
});

// Force heal all stale, aging, or errored feeds with cache-busted direct + 12h live Google News domain sweep
app.post('/api/news/heal-stale', async (_req, res) => {
  try {
    const result = await healStaleAndErrorFeeds();
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err?.message || 'Failed to heal stale or errored wires.',
    });
  }
});

// Force trigger live RSS & Google News refresh (shares activeSyncPromise lock)
app.post('/api/news/sync-google-news', async (_req, res) => {
  try {
    await fetchGoogleAndFreeNews(false, {
      bypassTtl: true,
      timeoutCapMs: 3800,
      chunkSize: 48,
    });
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

// Register & sync user-configured custom RSS / Google News Topic wires (SSRF-validated)
app.post('/api/news/custom-feeds/sync', async (req, res) => {
  try {
    const { feeds, force } = req.body || {};
    const result = await syncCustomFeeds(feeds, Boolean(force));
    res.setHeader('Cache-Control', 'no-store');
    res.status(result.status).json(result.body);
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err?.message || 'Failed to sync custom wires.',
    });
  }
});

// Validate, test-fetch & parse a single custom RSS / Google News Topic wire before adding
app.post('/api/news/custom-feeds/validate', async (req, res) => {
  try {
    const { feed } = req.body || {};
    const result = await validateSingleCustomFeed(feed);
    res.setHeader('Cache-Control', 'no-store');
    res.status(result.status).json(result.body);
  } catch (err: any) {
    res.status(500).json({
      success: false,
      error: err?.message || 'Failed to validate custom wire.',
    });
  }
});

// Zero-AI On-Demand Full-Article Extractor (SSRF-validated + 1.5MB cap + SWR CDN caching)
app.get('/api/article/extract', async (req, res) => {
  try {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const result = await extractArticleFromUrl(rawUrl);
    if (result.status === 200 && result.payload.success) {
      res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=1800');
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }
    res.status(result.status).json(result.payload);
  } catch (err: any) {
    res.status(500).json({
      success: false,
      url: '',
      paragraphs: [],
      wordCount: 0,
      readTimeMinutes: 1,
      error: err?.message || 'Failed to extract article.',
    });
  }
});

// Start persistent server + Vite/static middleware only outside Vercel Serverless
async function startLocalOrContainerServer() {
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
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

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`LIVE WIRE server listening on http://0.0.0.0:${PORT}`);
    setTimeout(() => {
      startPersistentBackgroundLoops();
    }, 1500);
  });
}

if (!IS_VERCEL) {
  startLocalOrContainerServer();
}

export default app;
