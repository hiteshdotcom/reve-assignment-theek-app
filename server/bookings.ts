import { immediateTransaction, type DB } from './db.ts';
import { decryptToken, encryptToken, newAccessToken, newReference, sha256 } from './crypto.ts';
import { SHOP_TIMEZONE } from './seed.ts';

// ---------- Errors ----------

export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: Record<string, unknown> | undefined;
  constructor(code: string, status: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

// ---------- Row types ----------

type ServiceRow = {
  id: string; name: string; summary: string; includes_json: string;
  price_paise: number; duration_min: number;
};
type SlotRow = { id: number; starts_at: string; ends_at: string; taken: number };
type BookingRow = {
  id: number; reference: string; token_hash: string; token_enc: string;
  idempotency_key: string; request_fingerprint: string; slot_id: number; service_id: string;
  customer_name: string; customer_email: string; price_paise: number; duration_min: number;
  status: 'confirmed' | 'cancelled'; created_at: string; cancelled_at: string | null;
};

// ---------- Public read models ----------

export function listServices(db: DB) {
  const rows = db.prepare('SELECT * FROM services ORDER BY sort_order').all() as ServiceRow[];
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    summary: s.summary,
    includes: JSON.parse(s.includes_json) as string[],
    pricePaise: s.price_paise,
    durationMin: s.duration_min,
  }));
}

/** Future appointments only. Exposes availability, never who booked. */
export function listSlots(db: DB, now: Date) {
  const rows = db.prepare(`
    SELECT s.id, s.starts_at, s.ends_at,
           EXISTS (SELECT 1 FROM bookings b WHERE b.slot_id = s.id AND b.status = 'confirmed') AS taken
    FROM slots s
    WHERE s.starts_at > ?
    ORDER BY s.starts_at
  `).all(now.toISOString()) as SlotRow[];
  return {
    timezone: SHOP_TIMEZONE,
    slots: rows.map((r) => ({ id: r.id, startsAt: r.starts_at, endsAt: r.ends_at, available: r.taken === 0 })),
  };
}

/** Up to `limit` open future appointments, nearest in time to the one the customer wanted. */
function alternativesFor(db: DB, now: Date, wantedSlotId: number, limit = 3) {
  const wanted = db.prepare('SELECT starts_at FROM slots WHERE id = ?').get(wantedSlotId) as
    | { starts_at: string } | undefined;
  const pivot = wanted ? Date.parse(wanted.starts_at) : now.getTime();
  return listSlots(db, now)
    .slots.filter((s) => s.available && s.id !== wantedSlotId)
    .sort((a, b) => Math.abs(Date.parse(a.startsAt) - pivot) - Math.abs(Date.parse(b.startsAt) - pivot))
    .slice(0, limit)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

function toBookingView(db: DB, row: BookingRow, now: Date) {
  const slot = db.prepare('SELECT starts_at, ends_at FROM slots WHERE id = ?').get(row.slot_id) as {
    starts_at: string; ends_at: string;
  };
  const service = db.prepare('SELECT id, name FROM services WHERE id = ?').get(row.service_id) as {
    id: string; name: string;
  };
  const isFuture = Date.parse(slot.starts_at) > now.getTime();
  return {
    reference: row.reference,
    status: row.status,
    service: { id: service.id, name: service.name },
    slot: { startsAt: slot.starts_at, endsAt: slot.ends_at },
    timezone: SHOP_TIMEZONE,
    pricePaise: row.price_paise,
    durationMin: row.duration_min,
    customer: { name: row.customer_name, email: row.customer_email },
    createdAt: row.created_at,
    cancelledAt: row.cancelled_at,
    isPast: !isFuture,
    canCancel: row.status === 'confirmed' && isFuture,
  };
}
export type BookingView = ReturnType<typeof toBookingView>;

// ---------- Validation ----------

export type BookingInput = { serviceId: string; slotId: number; name: string; email: string };

const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[A-Za-z]{2,}$/;

/** Validates and normalises the body. Only these four fields are read — anything else (price, status…) is ignored. */
export function parseBookingInput(body: unknown): BookingInput {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const fields: Record<string, string> = {};

  const serviceId = typeof b.serviceId === 'string' ? b.serviceId.trim() : '';
  if (!serviceId) fields.serviceId = 'Choose a repair service.';

  const slotId = typeof b.slotId === 'number' ? b.slotId : Number.NaN;
  if (!Number.isInteger(slotId) || slotId <= 0) fields.slotId = 'Choose an appointment time.';

  const name = typeof b.name === 'string' ? b.name.trim().replace(/\s+/g, ' ') : '';
  if (!name) fields.name = 'Enter your name so the technician knows who to expect.';
  else if (name.length < 2) fields.name = 'Name looks too short — enter at least 2 characters.';
  else if (name.length > 80) fields.name = 'Name is too long — keep it under 80 characters.';
  else if (!/\p{L}/u.test(name)) fields.name = 'Name should include at least one letter.';

  const email = typeof b.email === 'string' ? b.email.trim() : '';
  if (!email) fields.email = 'Enter your email address.';
  else if (email.length > 254 || !EMAIL_RE.test(email)) fields.email = 'Enter an email like name@example.com.';

  if (Object.keys(fields).length > 0) {
    throw new AppError('validation_failed', 400, 'Some details need a fix.', { fields });
  }
  return { serviceId, slotId, name, email };
}

export function parseIdempotencyKey(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(raw)) {
    throw new AppError(
      'idempotency_key_required',
      400,
      'Send an Idempotency-Key header (16–128 URL-safe characters) so retries cannot double-book.',
    );
  }
  return raw;
}

// ---------- Commands ----------

type Ctx = { db: DB; now: Date; secret: string };

/**
 * Creates a booking. Safe to retry with the same Idempotency-Key:
 *  - same key + same request  -> the original booking is returned (replayed: true), nothing new is written
 *  - same key + different request -> 422, so a key can't silently book something else
 *
 * Concurrency: everything runs in a BEGIN IMMEDIATE transaction (one writer at a time,
 * across processes too), and the partial unique index on bookings(slot_id) WHERE
 * status='confirmed' is the final backstop — two confirmed bookings for one slot
 * cannot exist in the database, whatever the application code does.
 */
export function createBooking(ctx: Ctx, input: BookingInput, idempotencyKey: string) {
  const { db, now, secret } = ctx;
  const fingerprint = sha256(
    JSON.stringify([input.serviceId, input.slotId, input.name, input.email.toLowerCase()]),
  );

  try {
    return immediateTransaction(db, () => {
      const prior = db.prepare('SELECT * FROM bookings WHERE idempotency_key = ?').get(idempotencyKey) as
        | BookingRow | undefined;
      if (prior) {
        if (prior.request_fingerprint !== fingerprint) {
          throw new AppError(
            'idempotency_key_reused',
            422,
            'This request key was already used for a different booking. Refresh and try again.',
          );
        }
        return {
          replayed: true,
          token: decryptToken(prior.token_enc, secret),
          booking: toBookingView(db, prior, now),
        };
      }

      const service = db.prepare('SELECT * FROM services WHERE id = ?').get(input.serviceId) as
        | ServiceRow | undefined;
      if (!service) {
        throw new AppError('validation_failed', 400, 'Some details need a fix.', {
          fields: { serviceId: 'That service isn’t offered. Choose phone or laptop diagnosis.' },
        });
      }

      const slot = db.prepare('SELECT id, starts_at, ends_at FROM slots WHERE id = ?').get(input.slotId) as
        | { id: number; starts_at: string; ends_at: string } | undefined;
      if (!slot) throw new AppError('slot_not_found', 404, 'That appointment doesn’t exist any more.');

      if (Date.parse(slot.starts_at) <= now.getTime()) {
        throw new AppError('slot_in_past', 409, 'That appointment time has already started.');
      }
      const slotMinutes = (Date.parse(slot.ends_at) - Date.parse(slot.starts_at)) / 60_000;
      if (service.duration_min > slotMinutes) {
        throw new AppError('slot_too_short', 409, 'That appointment is too short for this service.');
      }

      const taken = db.prepare(
        "SELECT 1 FROM bookings WHERE slot_id = ? AND status = 'confirmed'",
      ).get(slot.id);
      if (taken) throw new AppError('slot_unavailable', 409, 'Someone else just booked that time.');

      const token = newAccessToken();
      const reference = uniqueReference(db);
      const insert = db.prepare(`
        INSERT INTO bookings (reference, token_hash, token_enc, idempotency_key, request_fingerprint,
          slot_id, service_id, customer_name, customer_email, price_paise, duration_min, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)
      `);
      const result = insert.run(
        reference, sha256(token), encryptToken(token, secret), idempotencyKey, fingerprint,
        slot.id, service.id, input.name, input.email,
        service.price_paise, service.duration_min, // server-decided, never from the request
        now.toISOString(),
      );
      const row = db.prepare('SELECT * FROM bookings WHERE id = ?').get(result.lastInsertRowid) as BookingRow;
      return { replayed: false, token, booking: toBookingView(db, row, now) };
    });
  } catch (err) {
    // Backstop: if the unique index fires (e.g. a writer that bypassed the check), report a clean conflict.
    if (err instanceof Error && !(err instanceof AppError) && /UNIQUE constraint failed: bookings\.slot_id/.test(err.message)) {
      err = new AppError('slot_unavailable', 409, 'Someone else just booked that time.');
    }
    if (err instanceof AppError && (err.code === 'slot_unavailable' || err.code === 'slot_in_past')) {
      throw new AppError(err.code, err.status, err.message, {
        alternatives: alternativesFor(db, now, input.slotId),
      });
    }
    throw err;
  }
}

function uniqueReference(db: DB): string {
  for (let i = 0; i < 5; i++) {
    const ref = newReference();
    if (!db.prepare('SELECT 1 FROM bookings WHERE reference = ?').get(ref)) return ref;
  }
  throw new Error('Could not allocate a booking reference');
}

function findByToken(db: DB, token: string): BookingRow {
  // Tokens are 43 base64url chars. Anything else can't match, so skip the query.
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw notFound();
  const row = db.prepare('SELECT * FROM bookings WHERE token_hash = ?').get(sha256(token)) as
    | BookingRow | undefined;
  if (!row) throw notFound();
  return row;
}
const notFound = () =>
  new AppError('booking_not_found', 404, 'We couldn’t find a booking for this link.');

export function getBooking(ctx: Ctx, token: string) {
  return toBookingView(ctx.db, findByToken(ctx.db, token), ctx.now);
}

/** Cancels a future confirmed booking and releases the slot. Cancelling twice is a no-op (idempotent). */
export function cancelBooking(ctx: Ctx, token: string) {
  const { db, now } = ctx;
  return immediateTransaction(db, () => {
    const row = findByToken(db, token);
    if (row.status === 'cancelled') return { changed: false, booking: toBookingView(db, row, now) };
    const view = toBookingView(db, row, now);
    if (view.isPast) {
      throw new AppError('appointment_started', 409, 'This appointment has already started, so it can’t be cancelled online.');
    }
    db.prepare("UPDATE bookings SET status = 'cancelled', cancelled_at = ? WHERE id = ? AND status = 'confirmed'")
      .run(now.toISOString(), row.id);
    const updated = db.prepare('SELECT * FROM bookings WHERE id = ?').get(row.id) as BookingRow;
    return { changed: true, booking: toBookingView(db, updated, now) };
  });
}
