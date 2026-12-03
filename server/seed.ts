import type { DB } from './db.ts';

export const SHOP_TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET_MIN = 330; // Asia/Kolkata has no DST, so a fixed offset is exact.

export const SERVICES = [
  {
    id: 'phone-diagnosis',
    name: 'Phone diagnosis',
    summary:
      'Not charging, cracked screen, battery draining, water damage or something you can’t name — we find the cause and quote the fix.',
    includes: ['Hardware + software check', 'Battery and charging-port test', 'Written repair quote'],
    pricePaise: 29900,
    durationMin: 30,
  },
  {
    id: 'laptop-diagnosis',
    name: 'Laptop diagnosis',
    summary:
      'Slow, overheating, won’t boot, keyboard or hinge trouble — we test the laptop end to end and quote the fix.',
    includes: ['Boot, storage and memory tests', 'Thermal and fan check', 'Written repair quote'],
    pricePaise: 49900,
    durationMin: 30,
  },
] as const;

/** Day offset (from today in IST) and local IST start times for the six seeded appointments. */
const SEED_PLAN: Array<{ dayOffset: number; times: Array<[number, number]> }> = [
  { dayOffset: 1, times: [[10, 0], [15, 30]] },
  { dayOffset: 2, times: [[11, 0], [16, 0]] },
  { dayOffset: 3, times: [[10, 30], [17, 0]] },
];
export const SLOT_MINUTES = 30;

/** Converts an IST wall-clock time on the IST calendar day of `now` + dayOffset to a UTC Date. */
export function istWallClockToUtc(now: Date, dayOffset: number, hour: number, minute: number): Date {
  const istNow = new Date(now.getTime() + IST_OFFSET_MIN * 60_000);
  const utcMs =
    Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() + dayOffset, hour, minute) -
    IST_OFFSET_MIN * 60_000;
  return new Date(utcMs);
}

/** Services are always upserted so the server-side catalogue (price, duration) is authoritative. */
export function upsertServices(db: DB): void {
  const stmt = db.prepare(`
    INSERT INTO services (id, name, summary, includes_json, price_paise, duration_min, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO UPDATE SET
      name = excluded.name, summary = excluded.summary, includes_json = excluded.includes_json,
      price_paise = excluded.price_paise, duration_min = excluded.duration_min, sort_order = excluded.sort_order
  `);
  SERVICES.forEach((s, i) =>
    stmt.run(s.id, s.name, s.summary, JSON.stringify(s.includes), s.pricePaise, s.durationMin, i),
  );
}

/** Seeds six non-overlapping appointments across the next three days — only on first setup (empty table). */
export function seedIfEmpty(db: DB, now: Date = new Date()): { seededSlots: number } {
  upsertServices(db);
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM slots').get() as { n: number };
  if (n > 0) return { seededSlots: 0 };
  const insert = db.prepare('INSERT INTO slots (starts_at, ends_at) VALUES (?, ?)');
  let count = 0;
  for (const day of SEED_PLAN) {
    for (const [h, m] of day.times) {
      const start = istWallClockToUtc(now, day.dayOffset, h, m);
      const end = new Date(start.getTime() + SLOT_MINUTES * 60_000);
      insert.run(start.toISOString(), end.toISOString());
      count++;
    }
  }
  return { seededSlots: count };
}

/** Wipes bookings + slots and seeds fresh ones (used by `npm run db:reset` and the e2e suite). */
export function resetAndSeed(db: DB, now: Date = new Date()): { seededSlots: number } {
  db.exec('DELETE FROM bookings; DELETE FROM slots;');
  return seedIfEmpty(db, now);
}

const istDay = (d: Date) => new Date(d.getTime() + IST_OFFSET_MIN * 60_000).toISOString().slice(0, 10);

/**
 * Keeps three days of upcoming appointments on the calendar after the first-setup seed starts to expire.
 * Only adds whole days that have no appointments yet, so existing slots and bookings are never touched
 * and nothing can overlap. Safe to run from several processes at once (starts_at is UNIQUE).
 */
export function topUpSlots(db: DB, now: Date = new Date()): { addedSlots: number } {
  const rows = db.prepare('SELECT starts_at FROM slots WHERE starts_at > ?').all(now.toISOString()) as Array<{ starts_at: string }>;
  const days = new Set(rows.map((r) => istDay(new Date(r.starts_at))));
  const insert = db.prepare('INSERT OR IGNORE INTO slots (starts_at, ends_at) VALUES (?, ?)');
  let addedSlots = 0;
  for (let offset = 1; days.size < SEED_PLAN.length; offset++) {
    const day = istDay(istWallClockToUtc(now, offset, 12, 0));
    if (days.has(day)) continue;
    days.add(day);
    // The pattern depends only on the date, so every process picks the same times.
    const { times } = SEED_PLAN[(Date.parse(day) / 86_400_000) % SEED_PLAN.length];
    for (const [h, m] of times) {
      const start = istWallClockToUtc(now, offset, h, m);
      const end = new Date(start.getTime() + SLOT_MINUTES * 60_000);
      addedSlots += Number(insert.run(start.toISOString(), end.toISOString()).changes);
    }
  }
  return { addedSlots };
}
