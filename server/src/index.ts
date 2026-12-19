import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import cors from 'cors';
import { PrayerDatabase } from './db.js';
import { CITIES_BY_ID } from './data/cities.js';
import { PRAYER_COOLDOWN_MS } from './prayerMath.js';
import { JoshuaProjectService } from './services/joshuaProject.js';
import type { PrayerRecordedResponse, PrayerSseEvent } from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(ROOT_DIR, '.env') });

const PORT = Number(process.env.PORT ?? 3001);
const DB_PATH = path.resolve(
  path.join(ROOT_DIR, 'server'),
  process.env.DB_PATH ?? './data/prayer-globe.db'
);
const JP_API_KEY = process.env.JOSHUA_PROJECT_API_KEY ?? '';

export function createApp(dbPath: string = DB_PATH, jpApiKey: string = JP_API_KEY) {
  const db = new PrayerDatabase(dbPath);
  const jp = new JoshuaProjectService(db, jpApiKey);

  const app = express();
  app.use(cors());
  app.use(express.json());

  // Connected SSE clients
  const sseClients = new Set<Response>();

  // Lightweight per-client-per-city cooldown map (`clientKey:cityId` -> last timestamp ms)
  const cooldownMap = new Map<string, number>();

  function broadcastSse(event: PrayerSseEvent): void {
    const payload = `data: ${JSON.stringify(event)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(payload);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  // Periodic housekeeping: prune old expired rows (>48h) and sync global counts every 60s
  const maintenanceTimer = setInterval(() => {
    try {
      db.pruneExpiredPrayers();
      const now = Date.now();
      for (const [key, ts] of cooldownMap.entries()) {
        if (now - ts > PRAYER_COOLDOWN_MS * 4) {
          cooldownMap.delete(key);
        }
      }
      if (sseClients.size > 0) {
        broadcastSse({ type: 'sync', global: db.getGlobalStats(now) });
      }
    } catch {
      // Keep running quietly
    }
  }, 60_000);
  maintenanceTimer.unref();

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      joshuaProjectConfigured: jp.isConfigured(),
      serverTimeMs: Date.now(),
    });
  });

  app.get('/api/bootstrap', (_req: Request, res: Response) => {
    res.json(db.getBootstrapState(Date.now()));
  });

  app.get('/api/events', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    sseClients.add(res);

    // Initial sync event
    const initial: PrayerSseEvent = {
      type: 'sync',
      global: db.getGlobalStats(Date.now()),
    };
    res.write(`data: ${JSON.stringify(initial)}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(res);
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
  });

  app.post('/api/prayers', (req: Request, res: Response) => {
    const cityId = typeof req.body?.cityId === 'string' ? req.body.cityId.trim() : '';
    if (!cityId || !CITIES_BY_ID.has(cityId)) {
      res.status(400).json({ error: 'Invalid or unknown cityId' });
      return;
    }

    const clientIdHeader = req.header('x-client-id');
    const clientKey = clientIdHeader || req.ip || 'anonymous';
    const cooldownKey = `${clientKey}:${cityId}`;
    const now = Date.now();
    const lastTs = cooldownMap.get(cooldownKey);

    if (lastTs !== undefined && now - lastTs < PRAYER_COOLDOWN_MS) {
      const remainingMs = PRAYER_COOLDOWN_MS - (now - lastTs);
      res.status(429).json({
        error: 'Please pause a moment before praying for this city again.',
        retryAfterMs: remainingMs,
      });
      return;
    }

    cooldownMap.set(cooldownKey, now);
    const city = db.recordPrayer(cityId, now);
    const global = db.getGlobalStats(now);

    broadcastSse({ type: 'prayer', city, global });

    const response: PrayerRecordedResponse = {
      city,
      global,
      cooldownMs: PRAYER_COOLDOWN_MS,
    };
    res.status(201).json(response);
  });

  app.get('/api/jp/country/:iso3', async (req: Request, res: Response) => {
    const iso3 = String(req.params.iso3 ?? '');
    const detail = await jp.getCountryDetail(iso3);
    res.json(detail);
  });

  app.get('/api/jp/daily-unreached', async (_req: Request, res: Response) => {
    const daily = await jp.getDailyUnreached();
    res.json(daily);
  });

  // Serve built client in production if present
  const clientDist = path.join(ROOT_DIR, 'client', 'dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req: Request, res: Response, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  return { app, db, jp };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const { app } = createApp();
  app.listen(PORT, () => {
    console.log(`Prayer Globe API listening on http://localhost:${PORT}`);
  });
}
