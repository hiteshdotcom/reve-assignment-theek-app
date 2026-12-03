import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { DB } from './db.ts';
import { resetAndSeed, topUpSlots } from './seed.ts';
import {
  AppError, cancelBooking, createBooking, getBooking, listServices, listSlots,
  parseBookingInput, parseIdempotencyKey,
} from './bookings.ts';

export type AppOptions = {
  db: DB;
  secret: string;
  now?: () => Date;
  staticDir?: string;
  log?: (line: string) => void;
  testHooks?: boolean;
};

/** Removes private-link tokens from anything that gets logged. */
export function redactPath(path: string): string {
  return path
    .replace(/(\/api\/bookings\/)[^/?]+/, '$1:token')
    .replace(/^(\/b\/)[^/?]+/, '$1:token');
}

export function createApp(opts: AppOptions) {
  const { db, secret } = opts;
  const now = opts.now ?? (() => new Date());
  const log = opts.log ?? ((line: string) => console.log(line));
  const app = express();
  app.disable('x-powered-by');

  // Access log: method, redacted path, status, duration. Never bodies, names, emails or tokens.
  app.use((req, res, next) => {
    const started = performance.now();
    res.on('finish', () => {
      log(`${req.method} ${redactPath(req.path)} ${res.statusCode} ${Math.round(performance.now() - started)}ms`);
    });
    next();
  });

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Private links live in the URL — never leak them to other sites via Referer.
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', express.json({ limit: '10kb' }));

  const ctx = () => ({ db, secret, now: now() });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/services', (_req, res) => {
    res.json({ services: listServices(db) });
  });

  app.get('/api/slots', (_req, res) => {
    topUpSlots(db, now()); // no-op unless a day has expired
    res.json(listSlots(db, now()));
  });

  app.post('/api/bookings', (req, res) => {
    const key = parseIdempotencyKey(req.get('Idempotency-Key'));
    const input = parseBookingInput(req.body);
    const result = createBooking(ctx(), input, key);
    res.status(result.replayed ? 200 : 201).json({
      replayed: result.replayed,
      token: result.token,
      manageUrl: `/b/${result.token}`,
      booking: result.booking,
    });
  });

  app.get('/api/bookings/:token', (req, res) => {
    res.json({ booking: getBooking(ctx(), req.params.token) });
  });

  app.post('/api/bookings/:token/cancel', (req, res) => {
    const result = cancelBooking(ctx(), req.params.token);
    res.json(result);
  });

  // E2E-only hooks, mounted solely when E2E_TEST_HOOKS=1 (never in normal runs).
  if (opts.testHooks) {
    app.post('/api/__test__/reset', (_req, res) => {
      res.json(resetAndSeed(db, now()));
    });
    // Moves an appointment so it started 10 minutes ago (to test past-appointment states).
    app.post('/api/__test__/start-slot/:id', (req, res) => {
      const start = new Date(now().getTime() - 10 * 60_000);
      db.prepare('UPDATE slots SET starts_at = ?, ends_at = ? WHERE id = ?')
        .run(start.toISOString(), new Date(start.getTime() + 30 * 60_000).toISOString(), Number(req.params.id));
      res.json({ ok: true });
    });
    app.get('/api/__test__/stats', (_req, res) => {
      res.json(db.prepare(`SELECT COUNT(*) AS bookings,
        COALESCE(SUM(status = 'confirmed'), 0) AS confirmed FROM bookings`).get());
    });
  }

  app.use('/api', (_req, _res, next) => {
    next(new AppError('not_found', 404, 'Unknown API route.'));
  });

  // Built frontend (npm run build). In dev, Vite serves the UI and proxies /api here.
  const staticDir = opts.staticDir;
  if (staticDir && existsSync(join(staticDir, 'index.html'))) {
    app.use(express.static(staticDir, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/).*/, (req, res) => {
      if (req.path.startsWith('/b/')) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(join(staticDir, 'index.html'));
    });
  }

  // Errors: known AppErrors become structured JSON; anything else is a generic 500 with no internals.
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.status).json({ error: err.code, message: err.message, ...err.details });
      return;
    }
    const e = err as { type?: string; status?: number };
    if (e?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'invalid_json', message: 'Request body must be valid JSON.' });
      return;
    }
    if (e?.type === 'entity.too.large') {
      res.status(413).json({ error: 'payload_too_large', message: 'Request body is too large.' });
      return;
    }
    log(`ERROR ${req.method} ${redactPath(req.path)} ${(err as Error)?.name ?? 'Error'}: ${(err as Error)?.message ?? ''}`);
    res.status(500).json({ error: 'server_error', message: 'Something went wrong on our side.' });
  });

  return app;
}
