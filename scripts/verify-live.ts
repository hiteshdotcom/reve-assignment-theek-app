// Live demo of the two booking guarantees, against a running server.
//   1. Two customers submit for the same appointment at the same instant -> exactly one wins.
//   2. One customer's submission is retried / double-clicked -> exactly one booking.
// Usage: start the server (`npm run dev` or `npm start`), then `npm run verify:live`.
// Optional: BASE_URL=http://localhost:3000 (default). Uses fictional @example.test contacts.

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';

type Slot = { id: number; startsAt: string; available: boolean };

const ist = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  }) + ' IST';

async function openSlots(): Promise<Slot[]> {
  const res = await fetch(`${BASE}/api/slots`);
  if (!res.ok) throw new Error(`GET /api/slots -> ${res.status}`);
  return ((await res.json()) as { slots: Slot[] }).slots.filter((s) => s.available);
}

async function book(slotId: number, name: string, email: string, key: string) {
  const res = await fetch(`${BASE}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify({ serviceId: 'phone-diagnosis', slotId, name, email }),
  });
  const body = (await res.json()) as Record<string, any>;
  return { status: res.status, body };
}

const line = (s = '') => console.log(s);
const heading = (s: string) => { line(); line(`=== ${s} ===`); };

async function main() {
  let slots: Slot[];
  try {
    slots = await openSlots();
  } catch {
    console.error(`Could not reach ${BASE}. Start the server first (npm run dev), or run npm run db:reset if needed.`);
    process.exit(1);
  }
  if (slots.length < 2) {
    console.error('Need at least 2 open appointments. Run `npm run db:reset`, restart the server, and try again.');
    process.exit(1);
  }
  line(`Server: ${BASE}`);
  line(`Open appointments before the test: ${slots.length}`);

  // ---- 1. Two simultaneous requests for one slot ----
  const contested = slots[0];
  heading(`TEST 1: Two customers book ${ist(contested.startsAt)} at the same instant`);
  line('Asha and Ravi each send a booking with their own Idempotency-Key, fired together with Promise.all.');
  const [asha, ravi] = await Promise.all([
    book(contested.id, 'Asha Demo', 'asha@example.test', crypto.randomUUID()),
    book(contested.id, 'Ravi Demo', 'ravi@example.test', crypto.randomUUID()),
  ]);
  for (const [who, r] of [['Asha', asha], ['Ravi', ravi]] as const) {
    const detail = r.status === 201
      ? `booked, reference ${r.body.booking?.reference}`
      : `${r.body.error}: ${r.body.message ?? ''} (${(r.body.alternatives ?? []).length} alternative times offered)`;
    line(`  ${who}: HTTP ${r.status} -> ${detail}`);
  }
  const winners = [asha, ravi].filter((r) => r.status === 201).length;
  const stillOpen = (await openSlots()).some((s) => s.id === contested.id);
  line(`  Result: ${winners} booking created; slot still shown as open: ${stillOpen}`);
  const test1 = winners === 1 && !stillOpen;
  line(`  ${test1 ? 'PASS' : 'FAIL'}: exactly one customer got the appointment.`);

  // ---- 2. Retried and double-clicked submission ----
  const target = slots[1];
  const key = crypto.randomUUID();
  heading(`TEST 2: Meera's submission for ${ist(target.startsAt)} is double-clicked, then retried`);
  line(`All three requests reuse ONE Idempotency-Key: ${key}`);
  const clicks = await Promise.all([
    book(target.id, 'Meera Demo', 'meera@example.test', key),
    book(target.id, 'Meera Demo', 'meera@example.test', key),
  ]);
  clicks.forEach((r, i) => line(`  Double-click ${i + 1}: HTTP ${r.status}, replayed=${r.body.replayed}, reference ${r.body.booking?.reference}`));
  line('  ...connection "drops", customer taps Try again with the same key...');
  const retry = await book(target.id, 'Meera Demo', 'meera@example.test', key);
  line(`  Retry:          HTTP ${retry.status}, replayed=${retry.body.replayed}, reference ${retry.body.booking?.reference}`);

  const all = [...clicks, retry];
  const created = all.filter((r) => r.status === 201).length;
  const sameLink = new Set(all.map((r) => r.body.token)).size === 1;
  const sameRef = new Set(all.map((r) => r.body.booking?.reference)).size === 1;
  line(`  Result: ${created} new booking (201), ${all.length - created} replays (200); same private link every time: ${sameLink}`);

  line('  Now the same key is reused for a DIFFERENT appointment:');
  const misuse = slots[2] ? await book(slots[2].id, 'Meera Demo', 'meera@example.test', key) : null;
  if (misuse) line(`  HTTP ${misuse.status} -> ${misuse.body.error}`);
  const test2 = created === 1 && sameLink && sameRef && (!misuse || misuse.status === 422);
  line(`  ${test2 ? 'PASS' : 'FAIL'}: retries and double-clicks created exactly one booking.`);

  heading('SUMMARY');
  line(`  Simultaneous requests for one slot: ${test1 ? 'PASS' : 'FAIL'}`);
  line(`  Retried / double-clicked submission: ${test2 ? 'PASS' : 'FAIL'}`);
  line('  Note: this script changes data. Run `npm run db:reset` afterwards for a clean demo.');
  process.exit(test1 && test2 ? 0 : 1);
}

main();
