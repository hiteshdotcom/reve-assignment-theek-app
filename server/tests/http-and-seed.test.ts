// HTTP edge cases, the final-slot race, and seed rules.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { openDb } from '../db.ts';
import { seedIfEmpty, resetAndSeed, topUpSlots, SERVICES } from '../seed.ts';
import { createApp } from '../app.ts';
import { book, confirmedCount, customer, getJson, startServer, SECRET } from './helpers.ts';

describe('final available slot', () => {
  test('when only one appointment is left, simultaneous requests yield one booking and the losers learn nothing else is open', async () => {
    const srv = await startServer();
    after(() => srv.close());
    const { body: { slots } } = await getJson(`${srv.base}/api/slots`);
    for (const [i, s] of slots.slice(0, -1).entries()) {
      assert.equal((await book(srv.base, { serviceId: 'phone-diagnosis', slotId: s.id, ...customer(100 + i) })).status, 201);
    }
    const last = slots[slots.length - 1];
    const results = await Promise.all(
      [1, 2, 3, 4].map((i) => book(srv.base, { serviceId: 'laptop-diagnosis', slotId: last.id, ...customer(i) })),
    );
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409, 409]);
    for (const r of results.filter((x) => x.status === 409)) assert.deepEqual(r.body.alternatives, []);
    assert.equal(confirmedCount(srv.db, last.id), 1);
    const after_ = await getJson(`${srv.base}/api/slots`);
    assert.equal(after_.body.slots.filter((s: any) => s.available).length, 0);
  });
});

describe('HTTP edge cases', () => {
  test('oversized body → 413, unknown API route → JSON 404, no stack traces', async () => {
    const srv = await startServer();
    after(() => srv.close());
    const big = await fetch(`${srv.base}/api/bookings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() },
      body: JSON.stringify({ name: 'x'.repeat(20_000) }),
    });
    assert.equal(big.status, 413);
    const unknown = await getJson(`${srv.base}/api/nope`);
    assert.equal(unknown.status, 404);
    assert.equal(unknown.body.error, 'not_found');
    assert.ok(!JSON.stringify(unknown.body).includes('at '), 'no stack trace');
  });

  test('names without letters and over-long emails are rejected; whitespace is normalised', async () => {
    const srv = await startServer();
    after(() => srv.close());
    const { body: { slots } } = await getJson(`${srv.base}/api/slots`);
    const digits = await book(srv.base, { serviceId: 'phone-diagnosis', slotId: slots[0].id, name: '12345', email: 'a@example.test' });
    assert.equal(digits.status, 400);
    assert.ok(digits.body.fields.name);
    const longEmail = await book(srv.base, { serviceId: 'phone-diagnosis', slotId: slots[0].id, name: 'Asha', email: `${'a'.repeat(250)}@example.test` });
    assert.equal(longEmail.status, 400);
    assert.ok(longEmail.body.fields.email);
    const ok = await book(srv.base, { serviceId: 'phone-diagnosis', slotId: slots[0].id, name: '  Asha   Verma ', email: ' asha@example.test ' });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.booking.customer.name, 'Asha Verma');
    assert.equal(ok.body.booking.customer.email, 'asha@example.test');
  });

  test('private booking pages are served with noindex and no-referrer; the SPA handles deep links', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'theek-static-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>t</title>');
    const db = openDb(join(dir, 'x.db'));
    seedIfEmpty(db);
    const server = createApp({ db, secret: SECRET, staticDir: dir, log: () => {} }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    after(() => { server.closeAllConnections(); server.close(); db.close(); });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const page = await fetch(`${base}/b/someToken`);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
    assert.match(await page.text(), /<!doctype html>/);
    const testHook = await fetch(`${base}/api/__test__/stats`);
    assert.equal(testHook.status, 404, 'test hooks are absent unless explicitly enabled');
  });
});

describe('seeding', () => {
  test('six non-overlapping 30-minute appointments over the next three IST days, only on first setup', () => {
    const db = openDb(':memory:');
    const now = new Date('2026-11-28T20:00:00Z'); // 01:30 IST on 29 Nov
    assert.equal(seedIfEmpty(db, now).seededSlots, 6);
    assert.equal(seedIfEmpty(db, now).seededSlots, 0, 'second run does not add more');
    const rows = db.prepare('SELECT starts_at, ends_at FROM slots ORDER BY starts_at').all() as Array<{ starts_at: string; ends_at: string }>;
    assert.equal(rows.length, 6);
    const istDays = new Set(rows.map((r) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(r.starts_at))));
    assert.deepEqual([...istDays], ['2026-11-30', '2026-12-01', '2026-12-02'], 'the three IST days after "today" (29 Nov IST)');
    for (let i = 0; i < rows.length; i++) {
      assert.equal(Date.parse(rows[i].ends_at) - Date.parse(rows[i].starts_at), 30 * 60_000);
      assert.ok(Date.parse(rows[i].starts_at) > now.getTime(), 'all in the future');
      if (i > 0) assert.ok(Date.parse(rows[i].starts_at) >= Date.parse(rows[i - 1].ends_at), 'no overlap');
    }
    const services = db.prepare('SELECT id, price_paise, duration_min FROM services ORDER BY sort_order').all();
    assert.deepEqual(services.map((s: any) => [s.id, s.price_paise, s.duration_min]), SERVICES.map((s) => [s.id, s.pricePaise, s.durationMin]));
    assert.deepEqual(SERVICES.map((s) => [s.pricePaise, s.durationMin]), [[29900, 30], [49900, 30]]);
    assert.equal(resetAndSeed(db, now).seededSlots, 6);
    db.close();
  });
});

describe('rolling availability', () => {
  const upcomingDays = (db: ReturnType<typeof openDb>, now: Date) =>
    [...new Set((db.prepare('SELECT starts_at FROM slots WHERE starts_at > ? ORDER BY starts_at').all(now.toISOString()) as Array<{ starts_at: string }>)
      .map((r) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(r.starts_at))))];

  test('an expired day is replaced by the next one; existing appointments stay as they are', () => {
    const db = openDb(':memory:');
    const setup = new Date('2026-12-02T06:00:00Z'); // seeds 3, 4 and 5 Dec
    seedIfEmpty(db, setup);
    assert.equal(topUpSlots(db, setup).addedSlots, 0, 'nothing to add straight after setup');
    const before = db.prepare('SELECT * FROM slots ORDER BY id').all();

    const nextDay = new Date('2026-12-03T18:40:00Z'); // 00:10 IST on 4 Dec
    assert.equal(topUpSlots(db, nextDay).addedSlots, 2);
    assert.equal(topUpSlots(db, nextDay).addedSlots, 0, 'running again adds nothing');
    assert.deepEqual(upcomingDays(db, nextDay), ['2026-12-04', '2026-12-05', '2026-12-06']);
    assert.deepEqual(db.prepare('SELECT * FROM slots ORDER BY id LIMIT 6').all(), before);

    const muchLater = new Date('2027-01-10T06:00:00Z'); // everything has expired
    assert.equal(topUpSlots(db, muchLater).addedSlots, 6);
    assert.deepEqual(upcomingDays(db, muchLater), ['2027-01-11', '2027-01-12', '2027-01-13']);
    db.close();
  });
});
