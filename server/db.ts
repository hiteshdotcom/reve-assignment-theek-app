import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type DB = DatabaseSync;

/**
 * Opens (and migrates) the SQLite database.
 *
 * - WAL lets readers continue while a booking transaction is writing.
 * - busy_timeout makes a second writer (e.g. another server process) wait
 *   for the lock instead of failing immediately.
 */
export function openDb(path: string): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
  `);
  migrate(db);
  return db;
}

function migrate(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS services (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      summary       TEXT NOT NULL,
      includes_json TEXT NOT NULL,
      price_paise   INTEGER NOT NULL CHECK (price_paise >= 0),
      duration_min  INTEGER NOT NULL CHECK (duration_min > 0),
      sort_order    INTEGER NOT NULL DEFAULT 0
    );

    -- One row per bookable appointment with the single shared technician.
    -- Timestamps are ISO-8601 UTC strings; the UI renders them in Asia/Kolkata.
    CREATE TABLE IF NOT EXISTS slots (
      id        INTEGER PRIMARY KEY,
      starts_at TEXT NOT NULL UNIQUE,
      ends_at   TEXT NOT NULL,
      CHECK (ends_at > starts_at)
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id                  INTEGER PRIMARY KEY,           -- internal only, never grants access
      reference           TEXT NOT NULL UNIQUE,          -- human-friendly, e.g. TK-7Q4M9C (not a secret)
      token_hash          TEXT NOT NULL UNIQUE,          -- sha256 of the private-link token
      token_enc           TEXT NOT NULL,                 -- AES-GCM encrypted token, only for idempotent replays
      idempotency_key     TEXT NOT NULL UNIQUE,
      request_fingerprint TEXT NOT NULL,
      slot_id             INTEGER NOT NULL REFERENCES slots(id),
      service_id          TEXT NOT NULL REFERENCES services(id),
      customer_name       TEXT NOT NULL,
      customer_email      TEXT NOT NULL,
      price_paise         INTEGER NOT NULL,              -- snapshot of the server price at booking time
      duration_min        INTEGER NOT NULL,
      status              TEXT NOT NULL CHECK (status IN ('confirmed', 'cancelled')),
      created_at          TEXT NOT NULL,
      cancelled_at        TEXT
    );

    -- THE booking invariant: an appointment holds at most one confirmed booking.
    -- Cancelled rows stay for history but no longer occupy the slot.
    CREATE UNIQUE INDEX IF NOT EXISTS bookings_one_confirmed_per_slot
      ON bookings (slot_id) WHERE status = 'confirmed';
  `);
}

/** Runs fn inside BEGIN IMMEDIATE so the write lock is taken up-front. */
export function immediateTransaction<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
