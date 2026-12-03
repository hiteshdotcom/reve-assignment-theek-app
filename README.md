# Theek — repair booking that feels effortless

A small, full-stack booking journey for a fictional phone & laptop repair shop. Customers choose a diagnosis, see real open times **before** giving any personal details, book with just a name and email, and manage the booking through a private link.

- **Stack:** React 19 + Vite (frontend), Express 5 on Node ≥ 24 (backend), SQLite through Node's built-in `node:sqlite`, so nothing needs a native build. TypeScript throughout; Node runs the server `.ts` files directly.
- **Visual language:** the provided Dukaan Dost design system (`../design`): navy `#180C44` and crimson `#E30047`, Exo display type over Nunito Sans, 8 px controls on 16 px cards, restrained two-tier shadows and Lucide icons (the system's documented icon substitute). A few tokens were darkened to pass WCAG AA. See [Accessibility](#accessibility).

## Demo videos

- **Walkthrough video 1 (Loom):** https://www.loom.com/share/3e34a0d5ecb24e328d1d34e12cff99de
- **Walkthrough video 2 (Loom):** https://www.loom.com/share/bbc983dcb7d5430198521c58e6c00574
- **Scripted phone-width recordings (Playwright, 390 px):**
  - [`docs/recordings/1-happy-path-and-persistence.webm`](docs/recordings/1-happy-path-and-persistence.webm): book, reload the private link, cancel, slot released.
  - [`docs/recordings/2-conflict-and-retry-recovery.webm`](docs/recordings/2-conflict-and-retry-recovery.webm): final slot taken mid-booking, one-tap alternative, dropped connection and safe retry.
- **Verification test video (MP4):** [`docs/recordings/3-verification-concurrency-and-retry.mp4`](docs/recordings/3-verification-concurrency-and-retry.mp4). Two API requests hit the server for the same slot at the same time, and the server lets exactly one succeed. It also shows how a retried submission is handled. See [`docs/VERIFICATION.md`](docs/VERIFICATION.md).

## Commands

```bash
npm install            # dependencies (lockfile included)
npm run setup          # creates .env with a random APP_SECRET, migrates and seeds 6 appointments
npm run build && npm start   # http://localhost:3000 (API and built UI on one port)
npm run dev            # API on :3000 plus the Vite dev server on :5173 with hot reload

npm run seed           # seed only if there are no appointments yet (the "first setup" rule)
npm run db:reset       # wipe bookings and appointments, then seed 6 fresh ones from tomorrow
npm test               # API and invariant tests (node:test), 20 tests
npx playwright install chromium   # once, before the e2e tests
npm run test:e2e       # 43 browser scenarios (incl. 18 for the home page) at phone (390 px) and desktop (1366 px) widths, incl. axe accessibility scan
npm run verify:live    # live check against a running server: simultaneous requests for one slot + retried submission
npm run record         # re-records docs/recordings/*.webm and docs/screenshots/*.png
npm run typecheck
```

Those six are created once. As days pass, the server adds the next day (two appointments) so three days of upcoming times are always listed; existing bookings are untouched.

## Deploying (Render)

`render.yaml` is a Render Blueprint for a **free** Node 24 web service. In the Render dashboard, choose **New → Blueprint**, then pick this repo and branch. The service builds with `npm ci --include=dev && npm run build`, starts with `npm start`, and is health-checked at `/api/health`. Render generates `APP_SECRET` once, and it survives later deploys.

- **Free-plan limits:** there is no persistent disk. The SQLite file is wiped on every redeploy or restart, and each start seeds 6 fresh appointments, so it suits a demo but not real bookings. The service also sleeps after about 15 idle minutes, and the next visit takes around a minute to wake it.
- **For real persistence:** switch to `plan: starter` and add a disk at `/var/data` with `DB_PATH=/var/data/theek.db`. The notes in `render.yaml` show how.
- **Why not Vercel:** serverless functions can't keep a SQLite file, and separate instances would each hold their own database, which breaks the one-booking-per-slot guarantee.
- **Why one instance:** SQLite with WAL is the right fit for one server. Scaling out means moving to Postgres first.

## Deliverables

| Item | Where |
|---|---|
| Source, lockfile, `.env.example` | this folder |
| Screen recordings | Loom walkthroughs and MP4 under [Demo videos](#demo-videos); scripted phone-width recordings in `docs/recordings/` |
| Screenshots | `docs/screenshots/` |
| Verification note (simultaneous requests and retried submission) | [`docs/VERIFICATION.md`](docs/VERIFICATION.md), with test video [`docs/recordings/3-verification-concurrency-and-retry.mp4`](docs/recordings/3-verification-concurrency-and-retry.mp4) |
| Requirement-by-requirement checklist | [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md) |

## Assumptions

- **"Next three days"** means the three calendar days after setup in IST (tomorrow, the day after and the day after that), with two appointments per day: 10:00 and 15:30, 11:00 and 16:00, 10:30 and 17:00. Today is never seeded, so every seeded appointment is in the future.
- **Seeding happens only once.** `seed` and server start-up add appointments only when the table is empty. `db:reset` exists so you can rerun the demo after the appointments pass.
- **A slot is no longer bookable once it starts.** Bookings and cancellations both require `starts_at > now`. Started appointments drop out of the public list.
- **Cancelling twice is not an error.** A second cancel returns the cancelled booking with `changed: false`.
- **The shop details are fictional:** "Theek Repair Studio", an address on "Example Lane", and `@example.test` emails in the tests.
- **Fees are shown as diagnosis fees, paid at the shop.** The copy says plainly that the fee is not a repair quote.

## Pages

| Route | What it is |
|---|---|
| `/` | **Home page.** Shows a live "next open time" pill, a card of the soonest open times (tap one to book it), symptom tiles ("Won't charge", "Overheating" and so on) that choose the right diagnosis, colourful service cards, a three-day availability calendar, how it works, promises, an FAQ and a final call to action. Every live block has loading, empty and error states. |
| `/book` | The booking flow. It accepts deep links from the home page: `?service=phone-diagnosis` and/or `?slot=3` pre-fill the choice. The URL is tidied back to `/book`, and unknown values fall back to the normal flow. |
| `/b/:token` | The private booking page. It adds an opt-in **Save on this device** control. |

**Save on this device (opt-in).** On the booking page, the customer can save the booking to `localStorage`. The home page then lists it under *Your bookings*, with the status fetched live from the server (Confirmed, Cancelled, Passed, or *Link no longer works*), an **Open** link and a **Remove** button. It is off by default, because the private link grants access. The copy tells people to skip it on a shared computer. Removing it only clears this device; the booking itself is unchanged.

The home page's extra colours (violet, teal, amber, sky and others) extend the navy and crimson palette. Text on tinted backgrounds uses each colour's dark shade, so it passes WCAG AA, and decorative motion stops under `prefers-reduced-motion`. That motion includes the rotating headline, floating icons, scroll-reveal sections, sliding time rows, the reading-progress bar and the live pulse. Only composited properties (transform, translate, opacity) are animated, so the page stays smooth.

## Three key product and design decisions

1. **Availability first, identity last, all on one page.** The old form asked for contact details before showing any times. Here the steps are: choose a service, pick a time, then enter two fields. Each finished step collapses to a one-line summary with a **Change** button, so the whole decision stays visible on a phone without scrolling back. Focus moves to the next step's heading so keyboard and screen-reader users follow along. Steps after the current one are shown greyed out with a hint (*"Just a name and email, asked only after you've found a time that works"*), so people can see how short the journey is before they start.
2. **The confirmation answers "is it confirmed and what do I do now?"** The confirmation page has a green **Booking confirmed** band, the date in large type with the IST time range, and a reference code (TK-XXXXXX). Below that is a three-step *What happens next* list, a section titled **Keep this link** with *Copy private link* and *Add to calendar*, and free cancellation. The cancelled and past states each get their own page (struck-through date, "Nothing to pay", **Book a new time**), not a small badge change.
3. **Every failure says what happened to the customer, keeps their input, and offers the next action.** For example, a slot conflict reads: *"Tue 1 Dec, 10:30 AM was just booked by someone else. Nothing was booked for you. Your name and email are saved."* It comes with one-tap **Book Tue 1 Dec, 5:00 PM instead** buttons for the nearest open times, ranked by the server. A dropped connection reads: *"Your booking didn't go through yet… Trying again is safe — you can't be booked twice."* That promise is backed by idempotency. Loading, empty ("No open times right now" with **Check again**), not-found and server-error states each have their own copy and a way out.

### The small interaction that reduces uncertainty

**Add to calendar with the private link inside the event.** Without accounts, the private link is the only way back to a booking, and the riskiest moment is after the customer closes the tab. One tap downloads an `.ics` event at the correct UTC instant (so it shows the right local time on any device). The event includes the address, a reminder one hour before, and the manage-or-cancel link. The calendar entry then answers both "when is it?" and "how do I cancel?".

Two smaller helpers support it:
- **Local-time hint.** If the device isn't on India time, the page adds a line such as *"10:00 AM IST is 4:30 AM GMT for you"*.
- **Email-typo fix.** Typing `@gmial.com` shows a one-tap *"Did you mean …@gmail.com?"* button.

Motion is limited to a 300 ms step fade, a check that draws once on a fresh confirmation, and a brief highlight on a slot that was just taken. All of it is turned off under `prefers-reduced-motion`.

## Effort in the original process

| # | Source of effort | Who | What this build does |
|---|---|---|---|
| 1 | Contact details asked **before** availability. People type, find no suitable time, leave, and type everything again next time. | Customer | **Implemented:** availability first. Details are asked once and survive a refresh (per-tab draft), a slot conflict and a failed request. |
| 2 | Vague confirmations. Customers phone or WhatsApp the shop asking "am I booked?", and staff look it up. | Customer + staff | **Implemented:** an explicit confirmed / cancelled / past status on a private page the customer can reopen, plus the calendar file. |
| 3 | The final slot double-promised. Staff have to call one customer to apologise and rebook, and cancellations that come in by phone need staff to free the slot. | Staff | **Implemented:** a database-enforced single booking per slot with in-flow alternatives, and self-serve cancellation that frees the slot immediately. **Proposed automation:** a reminder job (below). |

**Lightweight automation (proposed, not built, since email/SMS is out of scope):** an hourly cron job selects confirmed bookings that start in 20–24 hours and have `reminder_sent_at IS NULL`, sends one email or WhatsApp message with the time and the manage link (*"Can't make it? Cancel in one tap, no fee"*), and stamps `reminder_sent_at`. A cancellation from that message frees the slot without staff involvement. This targets no-shows and the staff calls that go with them.

### Measuring the improvement

**Observed in this build (counted from the automated tests, not from real users):**
- **Personal fields filled before seeing availability:** 0. The e2e happy path asserts the name field does not exist until a time is chosen.
- **Actions in the happy path:** 5 (choose service, choose time, type name, type email, confirm). The Playwright test performs exactly these.
- **Re-entry after a slot conflict:** 0 fields. Asserted in e2e: name and email are unchanged and one tap books an alternative.
- **Duplicate bookings:** 1 booking from 20 concurrent requests for one slot, and 1 booking from a retried request whose response was lost. See [`docs/VERIFICATION.md`](docs/VERIFICATION.md).

**How I'd measure it in production:**
- Funnel events: `service_chosen`, `slot_chosen`, `details_started`, `booked`, and `conflict_shown` → `alternative_booked`.
- Rates: drop-off between steps, the share of conflicts that recover to a booking, and median time from first view to booking.
- Staff effort: count of "is my booking confirmed?" contacts and manual reschedules, logged as a weekly tally before and after launch.
- Waste: self-serve cancellations and no-shows per 100 bookings.

**Hypotheses, not measured:** booking time under 60 seconds on a phone, and roughly a 50% drop in confirmation-check contacts. Both need the instrumentation above to confirm.

## Architecture

```
web/ (React SPA)  ──fetch──▶  server/app.ts (Express routes, headers, error mapping, redacted logs)
                               └─ server/bookings.ts (validation + domain rules + transactions)
                                    └─ server/db.ts (node:sqlite, WAL, schema + constraints)
```

### Data model (`server/db.ts`)
- `services(id, name, summary, includes_json, price_paise, duration_min)`: the catalogue, upserted on every start so the server stays the source of truth for prices.
- `slots(id, starts_at UNIQUE, ends_at)`: ISO-8601 UTC timestamps, rendered in `Asia/Kolkata`.
- `bookings(id, reference UNIQUE, token_hash UNIQUE, token_enc, idempotency_key UNIQUE, request_fingerprint, slot_id, service_id, customer_name, customer_email, price_paise, duration_min, status ∈ {confirmed, cancelled}, created_at, cancelled_at)`.
- **Invariant:** `CREATE UNIQUE INDEX … ON bookings(slot_id) WHERE status = 'confirmed'`. A slot can hold at most one confirmed booking. Cancelled rows stay for history and stop occupying the slot.

### API
| Method | Path | Notes |
|---|---|---|
| GET | `/api/services` | Price and duration come from the server |
| GET | `/api/slots` | Future slots with an `available` flag. Never says who booked. |
| POST | `/api/bookings` | Body `{serviceId, slotId, name, email}` plus an **`Idempotency-Key` header** (required). Returns `201` when new, `200` when replayed. Errors: `400` validation (per-field messages), `404` unknown slot, `409` `slot_unavailable` or `slot_in_past` (with `alternatives`), `422` key reused for a different request. |
| GET | `/api/bookings/:token` | Owner view of the booking |
| POST | `/api/bookings/:token/cancel` | Idempotent. Returns `409 appointment_started` once the appointment has begun. |

Unknown body fields such as `pricePaise` or `status` are ignored. Price and duration are copied from `services` inside the insert transaction, and a test checks this.

### Concurrency control
- Booking and cancelling run in `BEGIN IMMEDIATE` transactions, which take SQLite's single write lock up front. That serialises writers even across separate server processes, which wait up to `busy_timeout`.
- Inside the transaction the server checks that the slot exists, is in the future, is long enough for the service and is not already taken, then inserts the booking.
- The partial unique index is the backstop: even code that skipped the check could not commit a second confirmed booking. A constraint violation is reported as a normal `409` with alternatives.

### Retry semantics (idempotency)
- **Client side:** a new key (`crypto.randomUUID`) is generated whenever the booking payload changes. A retry of the same payload reuses the same key. A second click while a request is in flight is ignored.
- **Same key, same request:** the server returns the original booking and the same private link (`replayed: true`) and writes nothing new. This covers double-clicks, flaky networks and "Try again" after a lost response.
- **Same key, different request:** `422 idempotency_key_reused`. A reused key can never silently book something else.
- **Request fingerprint:** a hash of service, slot, normalised name and lower-cased email.
- **Key lifetime:** keys are stored in a `UNIQUE` column, so the check is atomic inside the same transaction.

### Private-link access
- **Token:** 256 bits from `crypto.randomBytes`, base64url-encoded (43 characters). The link is `/b/<token>`.
- **Storage:** only `sha256(token)` (for lookup) and an AES-256-GCM ciphertext keyed by `APP_SECRET` (so an idempotent replay can return the same link). A database copy alone does not yield working links.
- **What doesn't grant access:** the internal numeric `id` is never exposed, and the `TK-XXXXXX` reference grants nothing. Tests check that ids, references and near-miss tokens return `404` without customer data.
- **Leak prevention:** `Referrer-Policy: no-referrer` (header and meta tag) keeps the link out of other sites' logs. API responses are `Cache-Control: no-store`, and `/b/*` pages send `X-Robots-Tag: noindex`.
- **Logs:** method, *redacted* path (`/api/bookings/:token`), status and timing only. No bodies, names, emails or tokens; a test checks this.
- **Limitation:** the link is a bearer capability. Anyone who has it (a forwarded message, a shared screen, browser history on a shared device) can see the name and email and cancel the booking. There is no expiry, revocation or second factor. Production mitigations are listed under [Proposed improvements](#proposed-improvements).

## Accessibility

- Real `<label>`s. Errors are linked with `aria-describedby` and `aria-invalid`. Submitting moves focus to the first invalid field and announces it; validation runs on blur only after something has been typed.
- The whole flow works from the keyboard (covered by an e2e test): skip link, visible crimson focus ring, focus moved to each step heading, and a native `<dialog>` for cancelling with **Keep my booking** focused by default.
- A polite live region announces selections, conflicts, copy and cancel actions.
- Contrast adjustments to the design system:
  - Muted `#7F7F7F` text is never used.
  - Badge text colours are darkened (success `#05631F`, warning `#7A5300`).
  - Input borders are `#8A8A8A` instead of `#D3D3D3`, to meet the 3:1 non-text contrast requirement.
- 44–56 px touch targets, 16 px inputs (no iOS zoom on focus), and `prefers-reduced-motion` respected.

## Testing

- **`npm test` (20 tests):**
  - 20 concurrent requests for one slot, plus the same race across **two server processes** on one database file, plus a direct-SQL duplicate insert rejected by the constraint.
  - Concurrent double-click with the same key, a retry after a lost response, a key reused for a different request, and a missing key.
  - Cancellation releasing the slot for another customer, past-slot rules, and **persistence across a real process restart**.
  - Server-decided price, validation, private-link access, and log hygiene.
- **`npm run test:e2e` (25 scenarios × phone and desktop; 48 passed, 2 skipped by design):** also covers the final-available-slot race, a slot taken while typing, submit 500 and retry, cancel failure and Escape, the past-appointment state, Change navigation, an axe WCAG 2.2 AA scan of 10 states, focus-ring visibility, reduced motion, 320 px layouts, `.ics` content, and clipboard copy. Core journeys: happy path → reload → cancel → slot released; slot conflict with one-tap alternative and no re-entry; validation and focus; lost-response retry (one booking); double-click; no availability; services-load error and retry; bad link; keyboard-only booking; non-IST timezone hint; refresh keeps the draft.

**Checked manually or not automated:**
- Visual review of every state at 390 px and 1366 px (screenshots in `docs/screenshots`).
- The `.ics` content is tested, but it has not been imported into a real calendar app.
- No real screen-reader pass with NVDA or VoiceOver. Semantics were checked in code and through Playwright's accessible-role queries.
- No real-device iOS or Android testing (Chromium mobile emulation only).
- No load testing beyond the concurrency tests.

## Limitations

- SQLite with one write lock is ideal at this scale. It wouldn't suit many app servers on separate hosts; that would need Postgres with the same partial unique index.
- There is no rate limiting on booking or token lookup. Token guessing is impractical at 2²⁵⁶, but booking spam is not prevented.
- Idempotency keys are kept forever, with no expiry window.
- The seeding rule is literal, with no rolling calendar. Reseeding is manual (`db:reset`).
- The draft is stored in `sessionStorage`: it survives a refresh but not a new tab, by design.
- The e2e suite uses a reset/stats hook mounted only when `E2E_TEST_HOOKS=1`.

## Proposed improvements (not implemented)

1. The reminder automation described above (email or WhatsApp with the manage link).
2. Link hardening:
   - Rotate the token on request ("send me a new link").
   - Expire the token N days after the appointment.
   - Mask the email on the page, for example `a***@example.test`.
3. A waitlist: notify the next interested customer when a cancellation frees a slot.
4. Rate limiting per IP and email on `POST /api/bookings`.
5. Funnel analytics events for the measurements listed earlier.
6. Postgres with `SELECT … FOR UPDATE` or the same partial index, if the app outgrows one machine.

## Assistance used

- **AI assistance:** Claude (Anthropic) wrote the code, tests and docs, working from the assignment PDF and the Dukaan Dost design-system folder.
- **Decisions made:**
  - Stack: `node:sqlite`, so there's no native build.
  - Database-enforced invariant, and idempotency keys with a request fingerprint.
  - Token stored as a hash plus a ciphertext.
  - Availability-first single-page stepper.
  - Conflict recovery that books an alternative in one tap.
  - Calendar file carrying the private link as the "one small interaction".
  - Contrast fixes to the design tokens.
- **Libraries:** React, Vite, Express, Lucide icons, Playwright and concurrently.
- **Assets:** fonts are the design system's own (Nunito Sans, Exo). No proprietary code or brand assets are used.
