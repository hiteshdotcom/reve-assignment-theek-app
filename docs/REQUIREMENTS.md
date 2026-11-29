# Requirements checklist

Every requirement in the assignment PDF, with where it is implemented and how it is verified.

**How each one is verified:**
- **API**: `npm test` (20 tests)
- **E2E**: `npm run test:e2e` (25 scenarios, run at phone and desktop widths; 48 passed, 2 skipped by design)
- **Manual**: checked by hand; called out explicitly

## Customer journey

| # | Requirement | Implementation | Verified by |
|---|---|---|---|
| 1 | Understand and choose between two services, with clear price and duration | Service cards show a plain-language description, ₹ fee, "30 min" chip, what's included, and a note that the fee is a diagnosis fee, not the repair price | E2E happy path (asserts ₹299, ₹499, 30 min) |
| 2 | See availability **before** personal info | The details step is not rendered until a time is chosen | E2E happy path asserts the name field doesn't exist before then |
| 3 | Book with name and email; unambiguous confirmation and next step | Confirmation page: "Booking confirmed" band, date and IST time, reference, *What happens next*, keep-link actions | E2E happy path |
| 4 | Reload or reopen the private link to see the saved booking | `/b/:token` fetches from the server | E2E reload and open-in-new-page; API restart persistence test |
| 5 | Cancel, see the updated status, slot released | Cancel dialog → "Booking cancelled" page; slot becomes available again | E2E happy path (another customer sees the slot enabled); API cancel releases the slot and a second customer books it |

## Business rules

| Rule | Implementation | Verified by |
|---|---|---|
| Phone ₹299 / 30 min, laptop ₹499 / 30 min; fixed diagnostic fees | `server/seed.ts` catalogue, upserted on start; copy says "not the repair price" | API seeding test |
| One technician; every appointment is 30 min and holds one booking across both services | Slots are shared by both services; partial unique index on `bookings(slot_id) WHERE status='confirmed'` | API invariant tests (mixed services racing for one slot) |
| No payment collected | No payment code; copy says "pay at the shop" | Manual / code |
| Seed six non-overlapping appointments over the next three days on first setup | `seedIfEmpty` runs only when the table is empty: 2 per day for the next 3 IST days | API seeding test (6 slots, 3 IST days, 30 min each, no overlap, future, seeds only once); fresh-copy `npm run seed` reports "already exist" |
| Store real timestamps; display in Asia/Kolkata | ISO UTC in the DB; `Intl` with `timeZone: 'Asia/Kolkata'`, every time labelled IST | E2E timezone test (London device shows IST plus a local-time hint); `.ics` DTSTART matches the UTC instant |
| Booking only for a future, available appointment | Checked in the transaction (`slot_in_past`, `slot_unavailable`) | API past-slot test; E2E past appointment |
| A future confirmed booking can be cancelled immediately with no fee | `POST /cancel`; past → `409 appointment_started` | API and E2E (past: no cancel button, API 409) |
| The server decides price, duration and availability | Request reads only 4 fields; price and duration copied from `services` | API test sends `pricePaise: 100`, `durationMin: 240`, `status: 'cancelled'` → stored 49900 / 30 / confirmed |
| Two customers, final appointment: exactly one succeeds; the other gets recovery without losing input | `BEGIN IMMEDIATE` + unique index; 409 with ranked alternatives; UI keeps name and email | API: 20-way race, 2-process race, **final-slot race** (losers get `alternatives: []`); E2E: conflict with one-tap alternative, **final available slot** (details kept, "every other time is now taken") |
| A retried or double-clicked submission does not duplicate | Required `Idempotency-Key` + request fingerprint; client reuses the key for the same payload and ignores clicks while in flight | API: concurrent same-key, sequential retry, key reuse → 422; E2E: lost response → Try again (1 booking), double-click (1 booking), 500 → retry (1 booking) |
| Server-generated, unguessable private link; numeric ID grants nothing | 256-bit token; stored as sha256 plus AES-GCM ciphertext; id never exposed | API: id, reference and near-miss token → 404 with no data; raw token not in the DB; E2E bad links → not-found state |
| Bearer-link limitation explained | README *Private-link access*; "Keep this link" copy on the page | Docs / manual |
| Fictional contact details only | `@example.test` addresses, "Example Lane" address, footer disclaimer | Code |

## UX, visual design and problem solving

| Expectation | Implementation | Verified by |
|---|---|---|
| Primary path clear on a narrow phone and on desktop | Single-page stepper; desktop sticky summary | E2E at 390 px and 1366 px; **320 px no-horizontal-scroll test**; screenshots |
| Intentional typography, spacing, hierarchy, helpful copy | Dukaan Dost tokens; Exo display over Nunito Sans | Manual (screenshots) |
| Loading state | Skeletons for services, times and booking | E2E loading test |
| Validation state | Inline field errors, focus moves to the first error, typo suggestion | E2E validation |
| No-availability state | "No open times right now" + Check again | E2E (all booked) |
| Server-error state | Load errors and submit errors (500, dropped connection) with Try again | E2E: services 500, slots 503, submit 500, lost response, cancel 500 |
| Slot-conflict state | Warning panel with alternatives; stale submit hidden; also flagged proactively when the tab regains focus | E2E conflict, final slot, proactive warning |
| Confirmation state | Confirmed band, *What happens next*, keep link | E2E |
| Cancelled state | Struck date, "Nothing to pay", Book a new time | E2E |
| Keyboard operable, visible focus, real labels, readable contrast, errors tied to fields | Skip link, focus management, `<dialog>`, `aria-describedby` / `aria-invalid`, AA-adjusted tokens | E2E keyboard-only booking, focus-ring test, Escape closes dialog, **axe WCAG 2.2 AA scan of 10 states (0 violations)** |
| One small interaction that reduces effort or uncertainty | Add to calendar with the private link inside (plus copy link, timezone hint, email-typo fix) | E2E `.ics` content test, clipboard test, timezone test, typo test |
| Respect reduced motion | All animations off under `prefers-reduced-motion` | E2E reduced-motion test |
| Three sources of effort; one implemented, one automation explained | README *Effort in the original process* | Docs |
| How to measure; observed counts versus hypotheses | README *Measuring the improvement* | Docs |

## Engineering

| Requirement | Verified by |
|---|---|
| Persist across restarts; reproducible setup and seed | API restart test; fresh-copy run of `npm ci && npm run setup && npm test && npm run build && npm start` (clean folder, passed) |
| Server validation, deliberate error handling | API validation tests, 413 oversized body, JSON 404 for unknown routes with no stack traces |
| Secrets and customer details out of public responses and logs | API log-hygiene test; `/api/slots` leaks no names; server refuses to start without `APP_SECRET` (checked on the fresh copy) |
| Tests for the key invariant plus failure and recovery paths | See above |
| Data model, API, concurrency and private-link access explained | README *Architecture* |

## Scope rules respected

No payments, email or SMS, admin panel, live chat, reviews, maps, multiple technicians, recurring calendars, or authentication. Everything runs locally.

## Still manual or not done

- Real screen-reader pass (NVDA or VoiceOver).
- Physical-device testing (iOS and Android). Only Chromium mobile emulation was used.
- Importing the `.ics` file into Google, Apple or Outlook calendars. Its content is tested; the import isn't.
- Load testing beyond the concurrency tests.
