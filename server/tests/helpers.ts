import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { once } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { openDb, type DB } from '../db.ts';
import { seedIfEmpty } from '../seed.ts';
import { createApp } from '../app.ts';

export const SECRET = 'test-secret-test-secret-test-secret-0123';

export function tempDbPath(): string {
  return join(mkdtempSync(join(tmpdir(), 'theek-test-')), 'test.db');
}

/** An in-process server with a controllable clock and captured logs. */
export async function startServer(opts: { now?: Date; dbPath?: string } = {}) {
  const dbPath = opts.dbPath ?? tempDbPath();
  const db = openDb(dbPath);
  const clock = { now: opts.now ?? new Date() };
  seedIfEmpty(db, clock.now);
  const logs: string[] = [];
  const app = createApp({ db, secret: SECRET, now: () => clock.now, log: (l) => logs.push(l) });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    db,
    dbPath,
    clock,
    logs,
    async close() {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      db.close();
    },
  };
}

/** A real `node server/index.ts` process (used for cross-process races and restart persistence). */
export async function startProcess(dbPath: string, port: number) {
  const child: ChildProcess = spawn(process.execPath, [resolve(import.meta.dirname, '..', 'index.ts')], {
    env: { ...process.env, PORT: String(port), DB_PATH: dbPath, APP_SECRET: SECRET, RESET_DB_ON_START: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  await new Promise<void>((resolveReady, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${output}`)), 10_000);
    const onData = (chunk: Buffer) => {
      output += chunk.toString();
      if (output.includes('listening')) {
        clearTimeout(timer);
        resolveReady();
      }
    };
    child.stdout!.on('data', onData);
    child.stderr!.on('data', onData);
    child.on('exit', (code) => reject(new Error(`server exited early (${code}):\n${output}`)));
  });
  return {
    base: `http://127.0.0.1:${port}`,
    output: () => output,
    async stop() {
      if (child.exitCode !== null) return;
      child.kill();
      await once(child, 'exit');
    },
  };
}

export type BookBody = { serviceId?: unknown; slotId?: unknown; name?: unknown; email?: unknown; [k: string]: unknown };

export async function book(base: string, body: BookBody, key: string | null = randomUUID()) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (key) headers['idempotency-key'] = key;
  const res = await fetch(`${base}/api/bookings`, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as any };
}

export async function getJson(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  return { status: res.status, body: (await res.json()) as any };
}

export async function firstSlot(base: string) {
  const { body } = await getJson(`${base}/api/slots`);
  return body.slots[0] as { id: number; startsAt: string; endsAt: string; available: boolean };
}

export function confirmedCount(db: DB, slotId: number): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM bookings WHERE slot_id = ? AND status = 'confirmed'")
    .get(slotId) as { n: number };
  return row.n;
}

export const customer = (i: number) => ({ name: `Test Customer ${i}`, email: `customer${i}@example.test` });
