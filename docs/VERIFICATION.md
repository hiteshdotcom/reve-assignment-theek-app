# Verification note

Run on Windows 11, Node 26.13.1, Chromium (Playwright 1.65). Every result below comes from an automated test unless it is marked **manual**.

## 1. Two (or more) simultaneous requests for one slot

**Automated:** `server/tests/booking-invariant.test.ts`

| Test | Setup | Result |
|---|---|---|
| 20 simultaneous requests, one process | `Promise.all` of 20 `POST /api/bookings` for the same slot, each with its own key, mixing both services | exactly **1 × 201** and **19 × 409 `slot_unavailable`**. Every 409 carries open `alternatives`. The database holds 1 confirmed row and `/api/slots` shows the slot as taken. |
| Same race across **two server processes** | Two `node server/index.ts` processes on one SQLite file, with 16 requests split between them | **1 × 201, 15 × 409**, and 1 confirmed row in the database |
| Constraint backstop | Raw `INSERT` of a second confirmed booking, bypassing the app | rejected: `UNIQUE constraint failed: bookings.slot_id` |

**Automated in the browser:** `e2e/booking.spec.ts › slot conflict`. Customer B fills in details for slot X. Customer A books slot X through the API. B then submits and gets the warning panel, which receives focus. Name and email are unchanged. One tap on "Book … instead" books the nearest alternative. The database ends with 2 bookings, both confirmed.

**Why it holds:**
- `BEGIN IMMEDIATE` serialises writers, so the second transaction sees the first booking and returns 409.
- The partial unique index `ON bookings(slot_id) WHERE status='confirmed'` makes a second confirmed booking impossible to commit, whatever the application code does.

## 2. Retried and double-clicked submissions

**Automated (API):** `server/tests/retry-and-recovery.test.ts`

| Test | Result |
|---|---|
| The same `Idempotency-Key` sent **3× concurrently** (double-click) | statuses `[200, 200, 201]`, one token in all three responses, **1 row** in `bookings` |
| A retry after the first response was lost (sequential, same key; the email differs only in case and whitespace) | `200`, `replayed: true`, same reference |
| The same key with a *different* slot | `422 idempotency_key_reused`, and nothing booked for the second slot |
| No key | `400 idempotency_key_required` |

**Automated (browser):**
- `lost response` test: Playwright forwards the first `POST` to the server (which commits), then aborts the connection, so the browser never sees the reply. The UI shows *"Your booking didn't go through yet… Trying again is safe."* Test stats show 1 booking. Clicking **Try again** reaches the confirmation page, and stats still show **1** booking.
- `double-click` test: the request is delayed by 400 ms and the confirm button is double-clicked. Result: exactly **1** booking.

## 3. Persistence

**Automated:** a booking and a cancellation are made against a real server process. The process is killed and a new one is started on the same file. Both bookings come back with the correct status (confirmed and cancelled), and the 6 appointments are not seeded again.

**Automated in the browser:** the happy-path test reloads the private link (still confirmed), cancels, then opens the link in a new page (still cancelled). The slot is bookable again from the home page.

## 4. How to reproduce

```bash
npm test                 # 20 API tests
npm run test:e2e         # 25 scenarios × phone + desktop
```

**Live demo against a running server:** `npm run verify:live` (`scripts/verify-live.ts`). Start the server first with `npm run dev`. The script sends real HTTP requests and prints each response:
- **Test 1:** two customers book the same appointment at the same instant. Result: HTTP 201 for one, HTTP 409 `slot_unavailable` with 3 alternatives for the other, and the slot is no longer listed as open.
- **Test 2:** one customer's submission is double-clicked and then retried with the same Idempotency-Key. Result: one 201 and two 200 `replayed=true`, all with the same reference and private link. Reusing that key for a different slot returns 422 `idempotency_key_reused`.

**Video:** [`recordings/3-verification-concurrency-and-retry.mp4`](recordings/3-verification-concurrency-and-retry.mp4) shows this test running against the server. It is a manually recorded run.

The script exits 0 only if both checks pass. It changes data, so run `npm run db:reset` afterwards. This is a scripted check you run by hand; the test suites above provide the automated evidence.

Last run: **20/20 API tests passed. E2E: 48 passed, 2 skipped** (keyboard-only tests run on desktop only). A fresh copy of the project (no node_modules, .env, DB or build) also passed `npm ci`, `npm run setup`, `npm test`, `npm run build` and `npm start`.

## 5. Manual checks (labelled honestly)

- **Manual:** visual review of all states at 390 px and 1366 px. Screenshots are in `docs/screenshots/`.
- **Manual:** the two screen recordings in `docs/recordings/` are produced by `npm run record`. They are scripted Playwright runs at phone width, not hand-held recordings.
- **Not done:**
  - Real screen-reader pass.
  - Import of the `.ics` file into an actual calendar app.
  - Testing on physical phones.
  - Load testing beyond the concurrency tests above.
