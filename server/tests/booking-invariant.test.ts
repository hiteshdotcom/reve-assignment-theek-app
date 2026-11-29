// The most important invariant: one appointment can hold at most one confirmed booking,
// even when many customers (or many server processes) race for it.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../db.ts';
import { book, confirmedCount, customer, firstSlot, startProcess, startServer, tempDbPath } from './helpers.ts';

describe('one confirmed booking per appointment', () => {
  test('20 simultaneous requests for the same final slot: exactly one succeeds, the rest get 409 + alternatives', async () => {
    const srv = await startServer();
    after(() => srv.close());
    const slot = await firstSlot(srv.base);

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        book(srv.base, { serviceId: i % 2 ? 'phone-diagnosis' : 'laptop-diagnosis', slotId: slot.id, ...customer(i) }),
      ),
    );

    const ok = results.filter((r) => r.status === 201);
    const conflicts = results.filter((r) => r.status === 409);
    assert.equal(ok.length, 1, 'exactly one booking is created');
    assert.equal(conflicts.length, 19, 'every other request is told the slot is taken');
    for (const c of conflicts) {
      assert.equal(c.body.error, 'slot_unavailable');
      assert.ok(Array.isArray(c.body.alternatives) && c.body.alternatives.length > 0, 'conflict offers other times');
      assert.ok(c.body.alternatives.every((a: any) => a.available && a.id !== slot.id));
    }
    assert.equal(confirmedCount(srv.db, slot.id), 1);

    const after_ = await (await fetch(`${srv.base}/api/slots`)).json() as any;
    assert.equal(after_.slots.find((s: any) => s.id === slot.id).available, false);
  });

  test('two separate server processes sharing one database still allow only one winner', async () => {
    const dbPath = tempDbPath();
    const a = await startProcess(dbPath, 41731);
    const b = await startProcess(dbPath, 41732);
    after(async () => { await a.stop(); await b.stop(); });
    const slot = await firstSlot(a.base);

    const results = await Promise.all(
      Array.from({ length: 16 }, (_, i) =>
        book(i % 2 ? a.base : b.base, { serviceId: 'phone-diagnosis', slotId: slot.id, ...customer(i) }),
      ),
    );
    assert.equal(results.filter((r) => r.status === 201).length, 1);
    assert.equal(results.filter((r) => r.status === 409).length, 15);

    const db = openDb(dbPath);
    assert.equal(confirmedCount(db, slot.id), 1);
    db.close();
  });

  test('the database itself rejects a second confirmed booking for a slot (constraint backstop)', async () => {
    const srv = await startServer();
    after(() => srv.close());
    const slot = await firstSlot(srv.base);
    const first = await book(srv.base, { serviceId: 'phone-diagnosis', slotId: slot.id, ...customer(1) });
    assert.equal(first.status, 201);

    // Bypass the application entirely and try to write a duplicate directly.
    assert.throws(
      () =>
        srv.db.prepare(`INSERT INTO bookings (reference, token_hash, token_enc, idempotency_key, request_fingerprint,
          slot_id, service_id, customer_name, customer_email, price_paise, duration_min, status, created_at)
          VALUES ('TK-DUP', 'h', 'e', 'k-dup-0000000000', 'f', ?, 'phone-diagnosis', 'X', 'x@example.test', 1, 30, 'confirmed', 'now')`)
          .run(slot.id),
      /UNIQUE constraint failed: bookings\.slot_id/,
    );
  });
});
