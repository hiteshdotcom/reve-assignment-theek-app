// Failure and recovery paths: retries, double-clicks, cancellation releasing a slot,
// server-decided prices, validation, private-link access and log hygiene.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { book, confirmedCount, customer, firstSlot, getJson, startProcess, startServer, tempDbPath } from './helpers.ts';

describe('retried and double-clicked submissions', () => {
  test('a double-click (same Idempotency-Key, sent concurrently) creates one booking and returns the same link', async () => {
    const srv = await startServer();
    after(() => srv.close());
    const slot = await firstSlot(srv.base);
    const key = randomUUID();
    const body = { serviceId: 'laptop-diagnosis', slotId: slot.id, ...customer(1) };

    const [r1, r2, r3] = await Promise.all([book(srv.base, body, key), book(srv.base, body, key), book(srv.base, body, key)]);
    const statuses = [r1.status, r2.status, r3.status].sort();
    assert.deepEqual(statuses, [200, 200, 201], 'one create, two replays');
    assert.equal(new Set([r1.body.token, r2.body.token, r3.body.token]).size, 1, 'every response carries the same private link');
    assert.equal(confirmedCount(srv.db, slot.id), 1);
    const { n } = srv.db.prepare('SELECT COUNT(*) AS n FROM bookings').get() as { n: number };
    assert.equal(n, 1);
  });

  test('a retry after a lost response returns the original booking (replayed: true), not a conflict', async () => {
    const srv = await startServer();
    after(() => srv.close());
    const slot = await firstSlot(srv.base);
    const key = randomUUID();
    const body = { serviceId: 'phone-diagnosis', slotId: slot.id, ...customer(2) };
    const first = await book(srv.base, body, key);
    const retry = await book(srv.base, { ...body, email: '  CUSTOMER2@example.test ' }, key); // whitespace/case-insensitive email
    assert.equal(first.status, 201);
    assert.equal(retry.status, 200);
    assert.equal(retry.body.replayed, true);
    assert.equal(retry.body.booking.reference, first.body.booking.reference);
  });

  test('reusing a key for a different request is refused (422) instead of silently booking something else', async () => {
    const srv = await startServer();
    after(() => srv.close());
    const { body: { slots } } = await getJson(`${srv.base}/api/slots`);
    const key = randomUUID();
    await book(srv.base, { serviceId: 'phone-diagnosis', slotId: slots[0].id, ...customer(3) }, key);
    const reused = await book(srv.base, { serviceId: 'phone-diagnosis', slotId: slots[1].id, ...customer(3) }, key);
    assert.equal(reused.status, 422);
    assert.equal(reused.body.error, 'idempotency_key_reused');
    assert.equal(confirmedCount(srv.db, slots[1].id), 0);
  });

  test('a request without an Idempotency-Key is rejected', async () => {
    const srv = await startServer();
    after(() => srv.close());
    const slot = await firstSlot(srv.base);
    const res = await book(srv.base, { serviceId: 'phone-diagnosis', slotId: slot.id, ...customer(4) }, null);
    assert.equal(res.status, 400);
    assert.equal(res.body.error, 'idempotency_key_required');
  });
});

describe('cancellation and recovery', () => {
  test('cancelling releases the appointment so another customer can book it; cancelling twice is harmless', async () => {
    const srv = await startServer();
    after(() => srv.close());
    const slot = await firstSlot(srv.base);
    const first = await book(srv.base, { serviceId: 'phone-diagnosis', slotId: slot.id, ...customer(5) });
    const blocked = await book(srv.base, { serviceId: 'laptop-diagnosis', slotId: slot.id, ...customer(6) });
    assert.equal(blocked.status, 409);

    const cancel = await getJson(`${srv.base}/api/bookings/${first.body.token}/cancel`, { method: 'POST' });
    assert.equal(cancel.status, 200);
    assert.equal(cancel.body.changed, true);
    assert.equal(cancel.body.booking.status, 'cancelled');
    assert.equal(cancel.body.booking.canCancel, false);

    const again = await getJson(`${srv.base}/api/bookings/${first.body.token}/cancel`, { method: 'POST' });
    assert.equal(again.status, 200);
    assert.equal(again.body.changed, false);

    const { body: slotsBody } = await getJson(`${srv.base}/api/slots`);
    assert.equal(slotsBody.slots.find((s: any) => s.id === slot.id).available, true, 'slot is open again');

    const second = await book(srv.base, { serviceId: 'laptop-diagnosis', slotId: slot.id, ...customer(6) });
    assert.equal(second.status, 201, 'another customer can now book the released slot');
    const view = await getJson(`${srv.base}/api/bookings/${first.body.token}`);
    assert.equal(view.body.booking.status, 'cancelled', 'the original link still shows the cancelled booking');
  });

  test('past appointments cannot be booked or cancelled', async () => {
    const srv = await startServer();
    after(() => srv.close());
    const slot = await firstSlot(srv.base);
    const booked = await book(srv.base, { serviceId: 'phone-diagnosis', slotId: slot.id, ...customer(7) });
    const { body: { slots } } = await getJson(`${srv.base}/api/slots`);
    const second = slots[1];

    // Jump to one minute after the *second* appointment started: both are now in the past.
    srv.clock.now = new Date(Date.parse(second.startsAt) + 60_000);

    const late = await book(srv.base, { serviceId: 'phone-diagnosis', slotId: second.id, ...customer(8) });
    assert.equal(late.status, 409);
    assert.equal(late.body.error, 'slot_in_past');
    assert.ok(late.body.alternatives.every((a: any) => Date.parse(a.startsAt) > srv.clock.now.getTime()));
    assert.equal(confirmedCount(srv.db, second.id), 0);

    const cancel = await getJson(`${srv.base}/api/bookings/${booked.body.token}/cancel`, { method: 'POST' });
    assert.equal(cancel.status, 409);
    assert.equal(cancel.body.error, 'appointment_started');
    const visible = await getJson(`${srv.base}/api/slots`);
    assert.ok(!visible.body.slots.some((s: any) => s.id === slot.id), 'started slots are no longer listed');
  });

  test('bookings and cancellations persist across a server restart', async () => {
    const dbPath = tempDbPath();
    let srv = await startProcess(dbPath, 41741);
    const slot = await firstSlot(srv.base);
    const a = await book(srv.base, { serviceId: 'phone-diagnosis', slotId: slot.id, ...customer(9) });
    const { body: { slots } } = await getJson(`${srv.base}/api/slots`);
    const b = await book(srv.base, { serviceId: 'laptop-diagnosis', slotId: slots[1].id, ...customer(10) });
    await getJson(`${srv.base}/api/bookings/${b.body.token}/cancel`, { method: 'POST' });
    await srv.stop();

    srv = await startProcess(dbPath, 41742);
    after(() => srv.stop());
    const viewA = await getJson(`${srv.base}/api/bookings/${a.body.token}`);
    const viewB = await getJson(`${srv.base}/api/bookings/${b.body.token}`);
    assert.equal(viewA.body.booking.status, 'confirmed');
    assert.equal(viewB.body.booking.status, 'cancelled');
    const { body: { slots: after_ } } = await getJson(`${srv.base}/api/slots`);
    assert.equal(after_.length, 6, 'restart does not re-seed or duplicate appointments');
  });
});

describe('server-side rules and validation', () => {
  test('price and duration come from the server, whatever the client sends', async () => {
    const srv = await startServer();
    after(() => srv.close());
    const slot = await firstSlot(srv.base);
    const res = await book(srv.base, {
      serviceId: 'laptop-diagnosis', slotId: slot.id, ...customer(11),
      pricePaise: 100, price: 1, durationMin: 240, status: 'cancelled',
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.booking.pricePaise, 49900);
    assert.equal(res.body.booking.durationMin, 30);
    assert.equal(res.body.booking.status, 'confirmed');
  });

  test('invalid input returns field-level errors', async () => {
    const srv = await startServer();
    after(() => srv.close());
    const res = await book(srv.base, { serviceId: '', slotId: 'abc', name: ' ', email: 'not-an-email' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error, 'validation_failed');
    assert.deepEqual(Object.keys(res.body.fields).sort(), ['email', 'name', 'serviceId', 'slotId']);

    const unknownService = await book(srv.base, { serviceId: 'tablet-repair', slotId: 1, ...customer(12) });
    assert.equal(unknownService.status, 400);
    assert.ok(unknownService.body.fields.serviceId);

    const missingSlot = await book(srv.base, { serviceId: 'phone-diagnosis', slotId: 9999, ...customer(12) });
    assert.equal(missingSlot.status, 404);

    const badJson = await fetch(`${srv.base}/api/bookings`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() }, body: '{oops',
    });
    assert.equal(badJson.status, 400);
  });
});

describe('private-link access and privacy', () => {
  test('only the unguessable token grants access; references, ids and malformed tokens do not', async () => {
    const srv = await startServer();
    after(() => srv.close());
    const slot = await firstSlot(srv.base);
    const res = await book(srv.base, { serviceId: 'phone-diagnosis', slotId: slot.id, ...customer(13) });
    assert.match(res.body.token, /^[A-Za-z0-9_-]{43}$/, '256-bit base64url token');

    for (const guess of ['1', res.body.booking.reference, res.body.token.slice(0, -1) + (res.body.token.endsWith('A') ? 'B' : 'A')]) {
      const r = await getJson(`${srv.base}/api/bookings/${encodeURIComponent(guess)}`);
      assert.equal(r.status, 404);
      assert.ok(!JSON.stringify(r.body).includes('customer13'));
      const c = await getJson(`${srv.base}/api/bookings/${encodeURIComponent(guess)}/cancel`, { method: 'POST' });
      assert.equal(c.status, 404);
    }

    const owner = await getJson(`${srv.base}/api/bookings/${res.body.token}`);
    assert.equal(owner.body.booking.customer.email, 'customer13@example.test');

    const publicSlots = await (await fetch(`${srv.base}/api/slots`)).text();
    assert.ok(!publicSlots.includes('customer13') && !publicSlots.includes('Test Customer'), 'availability never leaks who booked');
  });

  test('tokens, names and emails never reach the logs; the raw token is not stored', async () => {
    const srv = await startServer();
    after(() => srv.close());
    const slot = await firstSlot(srv.base);
    const res = await book(srv.base, { serviceId: 'phone-diagnosis', slotId: slot.id, ...customer(14) });
    await getJson(`${srv.base}/api/bookings/${res.body.token}`);
    await getJson(`${srv.base}/api/bookings/${res.body.token}/cancel`, { method: 'POST' });

    const allLogs = srv.logs.join('\n');
    assert.ok(allLogs.includes('/api/bookings/:token'));
    assert.ok(!allLogs.includes(res.body.token));
    assert.ok(!allLogs.includes('customer14'));
    assert.ok(!allLogs.includes('Test Customer'));

    const row = srv.db.prepare('SELECT * FROM bookings').get() as Record<string, unknown>;
    assert.ok(!Object.values(row).includes(res.body.token), 'only a hash + ciphertext of the token are stored');
  });

  test('booking API responses are not cacheable and never send a Referer', async () => {
    const srv = await startServer();
    after(() => srv.close());
    const res = await fetch(`${srv.base}/api/slots`);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  });
});
