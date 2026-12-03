// Edge states, accessibility and responsive checks beyond the main journeys in booking.spec.ts.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { bookViaApi, chooseService, chooseSlot, fillDetails, resetDb, slotsApi, stats } from './helpers.ts';

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

async function axe(page: Page, label: string) {
  // Let entry fades / colour transitions settle so contrast is measured on the final colours.
  // Wait for finite entry animations only; looping ones (pulse rings, sweeps) never finish, so cap the wait.
  await page.evaluate(() =>
    Promise.race([
      Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))),
      new Promise((r) => setTimeout(r, 2500)),
    ]),
  );
  await page.waitForTimeout(250);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const summary = results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(summary, `axe violations on ${label}`).toEqual([]);
}

async function noHorizontalScroll(page: Page, label: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `horizontal overflow on ${label}`).toBeLessThanOrEqual(0);
}

test('final available slot: the race loser keeps their details and is told nothing else is open', async ({ page, request }) => {
  const slots = await slotsApi(request);
  for (const s of slots.slice(0, -1)) await bookViaApi(request, s.id);
  const finalSlot = slots[slots.length - 1];

  await page.goto('/book');
  await chooseService(page);
  await expect(page.getByText('1 of 6 times open')).toBeVisible();
  await chooseSlot(page, finalSlot.id);
  await fillDetails(page, 'Leela Rao', 'leela@example.test');
  expect((await bookViaApi(request, finalSlot.id, 'Winner')).status()).toBe(201);

  await page.getByTestId('confirm-booking').click();
  const alert = page.getByRole('alert').filter({ hasText: 'was just booked by someone else' });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('every other time is now taken');
  await expect(alert.getByRole('button', { name: /instead/ })).toHaveCount(0);
  // The stale submit button is replaced by the recovery actions.
  await expect(page.getByTestId('confirm-booking')).toHaveCount(0);
  await expect(page.getByLabel('Your name')).toHaveValue('Leela Rao');
  await expect(page.getByLabel('Email')).toHaveValue('leela@example.test');
  await expect(page.getByText('— no longer available')).toBeVisible();

  await alert.getByRole('button', { name: 'See all times' }).click();
  await expect(page.getByText('No open times right now')).toBeVisible();
  expect(await stats(request)).toEqual({ bookings: 6, confirmed: 6 });
});

test('a time taken while the customer is typing is flagged before they submit', async ({ page, request }) => {
  const [first] = await slotsApi(request);
  await page.goto('/book');
  await chooseService(page);
  await chooseSlot(page, first.id);
  await fillDetails(page);
  await bookViaApi(request, first.id);
  // Customer switches back to the tab — availability refreshes.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('alert').filter({ hasText: 'was just booked by someone else' })).toBeVisible();
  await expect(page.getByTestId('confirm-booking')).toHaveCount(0);
  await expect(page.getByLabel('Your name')).toHaveValue('Asha Verma');
});

test('server error (500) on submit: clear message, details kept, retry succeeds once', async ({ page, request }) => {
  const [first] = await slotsApi(request);
  let fail = true;
  await page.route('**/api/bookings', async (route) => {
    if (fail && route.request().method() === 'POST') {
      fail = false;
      return route.fulfill({ status: 500, json: { error: 'server_error', message: 'Something went wrong on our side.' } });
    }
    return route.continue();
  });
  await page.goto('/book');
  await chooseService(page);
  await chooseSlot(page, first.id);
  await fillDetails(page);
  await page.getByTestId('confirm-booking').click();
  const alert = page.getByRole('alert').filter({ hasText: 'didn’t go through yet' });
  await expect(alert).toContainText('Something went wrong on our side');
  await expect(alert).toBeFocused();
  expect(await stats(request)).toEqual({ bookings: 0, confirmed: 0 });
  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('booking-status')).toContainText('Booking confirmed');
  expect(await stats(request)).toEqual({ bookings: 1, confirmed: 1 });
});

test('slots fail to load: error state, retry recovers', async ({ page }) => {
  let failures = 1;
  await page.route('**/api/slots', (route) => (failures-- > 0 ? route.fulfill({ status: 503, body: 'down' }) : route.continue()));
  await page.goto('/book');
  await chooseService(page);
  await expect(page.getByText('We couldn’t load open times')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('[data-testid^="slot-"]').first()).toBeVisible();
});

test('loading states are shown while data is on its way', async ({ page }) => {
  await page.route('**/api/services', async (route) => {
    await new Promise((r) => setTimeout(r, 800));
    await route.continue();
  });
  await page.goto('/book');
  await expect(page.getByLabel('Loading repair options')).toBeVisible();
  await expect(page.getByTestId('service-phone-diagnosis')).toBeVisible();
});

test('cancel fails on the server: booking stays confirmed, dialog explains, retry works; Escape closes', async ({ page, request }) => {
  const [first] = await slotsApi(request);
  const res = await (await bookViaApi(request, first.id, 'Dev Patel')).json();
  let fail = true;
  await page.route('**/cancel', (route) => {
    if (fail) {
      fail = false;
      return route.fulfill({ status: 500, json: { error: 'server_error' } });
    }
    return route.continue();
  });
  await page.goto(res.manageUrl);
  await expect(page.getByTestId('booking-status')).toContainText('Booking confirmed');

  // Escape dismisses without cancelling.
  await page.getByTestId('cancel-booking').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByTestId('booking-status')).toContainText('Booking confirmed');

  await page.getByTestId('cancel-booking').click();
  await page.getByTestId('confirm-cancel').click();
  await expect(page.getByRole('dialog')).toContainText('your booking is unchanged');
  expect(await stats(request)).toEqual({ bookings: 1, confirmed: 1 });
  await page.getByTestId('confirm-cancel').click();
  await expect(page.getByTestId('booking-status')).toContainText('Booking cancelled');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  expect(await stats(request)).toEqual({ bookings: 1, confirmed: 0 });
});

test('past appointment: shown as passed, no cancel button, API refuses cancellation', async ({ page, request }) => {
  const [first] = await slotsApi(request);
  const res = await (await bookViaApi(request, first.id)).json();
  await request.post(`/api/__test__/start-slot/${first.id}`);
  await page.goto(res.manageUrl);
  await expect(page.getByTestId('booking-status')).toContainText('This appointment has passed');
  await expect(page.getByTestId('cancel-booking')).toHaveCount(0);
  const cancel = await request.post(`/api/bookings/${res.token}/cancel`);
  expect(cancel.status()).toBe(409);
  // A started slot is no longer offered to new customers.
  await page.goto('/book');
  await chooseService(page);
  await expect(page.getByTestId(`slot-${first.id}`)).toHaveCount(0);
});

test('changing the service after choosing a time keeps the time', async ({ page, request }) => {
  const [first] = await slotsApi(request);
  await page.goto('/book');
  await chooseService(page, 'phone-diagnosis');
  await chooseSlot(page, first.id);
  await page.getByRole('button', { name: 'Change repair service' }).click();
  await expect(page.getByRole('heading', { name: /What needs a check/ })).toBeFocused();
  await page.getByTestId('service-laptop-diagnosis').click();
  await expect(page.getByRole('heading', { name: /Your details/ })).toBeFocused();
  await expect(page.getByText('₹499 at the shop')).toBeVisible();
  await fillDetails(page);
  await page.getByTestId('confirm-booking').click();
  await expect(page.getByText('Laptop diagnosis with our technician')).toBeVisible();
});

test('accessibility scan (axe, WCAG 2.2 AA) across every main state', async ({ page, request }) => {
  const slots = await slotsApi(request);
  await page.goto('/book');
  await page.getByTestId('service-phone-diagnosis').waitFor();
  await axe(page, 'services');
  await chooseService(page);
  await axe(page, 'times');
  await chooseSlot(page, slots[0].id);
  await page.getByTestId('confirm-booking').click();
  await axe(page, 'details with errors');
  await fillDetails(page, 'Asha', 'asha@gmial.com');
  await axe(page, 'details with suggestion');
  await bookViaApi(request, slots[0].id);
  await page.getByLabel('Email').fill('asha@example.test');
  await page.getByTestId('confirm-booking').click();
  await expect(page.getByRole('alert').first()).toBeVisible();
  await axe(page, 'conflict');
  await page.getByRole('button', { name: /instead/ }).first().click();
  await expect(page.getByTestId('booking-status')).toContainText('Booking confirmed');
  await axe(page, 'confirmed');
  await page.getByTestId('cancel-booking').click();
  await axe(page, 'cancel dialog');
  await page.getByTestId('confirm-cancel').click();
  await expect(page.getByTestId('booking-status')).toContainText('Booking cancelled');
  await axe(page, 'cancelled');
  await page.goto('/b/not-a-real-link');
  await expect(page.getByText('This link doesn’t match a booking')).toBeVisible();
  await axe(page, 'not found');
  for (const s of slots.slice(1)) await bookViaApi(request, s.id);
  await page.goto('/book');
  await chooseService(page);
  await expect(page.getByText('No open times right now')).toBeVisible();
  await axe(page, 'no availability');
});

test('keyboard focus is clearly visible', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard checked on desktop');
  await page.goto('/book');
  await page.getByTestId('service-phone-diagnosis').waitFor();
  await page.getByTestId('service-phone-diagnosis').focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  // Crimson focus ring — polled because it fades in over 200 ms.
  await expect
    .poll(() => page.getByTestId('service-phone-diagnosis').evaluate((el) => getComputedStyle(el).boxShadow))
    .toContain('rgb(227, 0, 71)');
});

test('reduced motion: animations are switched off', async ({ browser, request }) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce', baseURL: 'http://localhost:4173', timezoneId: 'Asia/Kolkata' });
  const page = await ctx.newPage();
  const [first] = await slotsApi(request);
  await page.goto('/book');
  await chooseService(page);
  const anim = await page.locator('.step--active .step__body').evaluate((el) => getComputedStyle(el).animationName);
  expect(anim).toBe('none');
  await chooseSlot(page, first.id);
  await ctx.close();
});

test('small phones (320 px): no horizontal scrolling in any step', async ({ browser, request }) => {
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, baseURL: 'http://localhost:4173', timezoneId: 'Asia/Kolkata' });
  const page = await ctx.newPage();
  const [first] = await slotsApi(request);
  await page.goto('/book');
  await page.getByTestId('service-phone-diagnosis').waitFor();
  await noHorizontalScroll(page, 'services');
  await chooseService(page);
  await noHorizontalScroll(page, 'times');
  await chooseSlot(page, first.id);
  await fillDetails(page);
  await noHorizontalScroll(page, 'details');
  await page.getByTestId('confirm-booking').click();
  await expect(page.getByTestId('booking-status')).toContainText('Booking confirmed');
  await noHorizontalScroll(page, 'confirmation');
  await ctx.close();
});

test('the calendar file has the right time and the private link', async ({ page, request }) => {
  const [first] = await slotsApi(request);
  const res = await (await bookViaApi(request, first.id)).json();
  await page.goto(res.manageUrl);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Add to calendar' }).click()]);
  const ics = await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString('utf8'));
  const expected = new Date(first.startsAt).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  expect(ics).toContain(`DTSTART:${expected}`);
  expect(ics).toContain(`/b/${res.token}`);
  expect(ics).toContain('BEGIN:VALARM');
  await expect(page.getByRole('button', { name: 'Calendar file saved' })).toBeVisible();
});

test('copy link button copies the private link', async ({ browser, request, browserName }) => {
  const ctx = await browser.newContext({ baseURL: 'http://localhost:4173', permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  const [first] = await slotsApi(request);
  const res = await (await bookViaApi(request, first.id)).json();
  await page.goto(res.manageUrl);
  await page.getByTestId('copy-link').click();
  await expect(page.getByTestId('copy-link')).toHaveText('Link copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`http://localhost:4173/b/${res.token}`);
  await ctx.close();
});

test('progress tracker follows the steps; a fresh booking gets a confetti burst', async ({ page, request }) => {
  const [first] = await slotsApi(request);
  await page.goto('/book');
  const tracker = page.getByTestId('progress');
  await expect(tracker).toHaveAttribute('aria-hidden', 'true'); // headings already announce "Step n of 3"
  await expect(tracker).toContainText('Step 1 of 3');
  await chooseService(page);
  await expect(tracker).toContainText('Step 2 of 3');
  await expect(tracker.locator('.progress-x__step--done')).toHaveCount(1);
  await chooseSlot(page, first.id);
  await expect(tracker).toContainText('Step 3 of 3');
  await expect(tracker.locator('.progress-x__step--done')).toHaveCount(2);
  await fillDetails(page);
  await page.getByTestId('confirm-booking').click();
  await expect(page.getByTestId('booking-status')).toBeVisible();
  const confetti = page.locator('.confetti');
  await expect(confetti).toHaveAttribute('aria-hidden', 'true');
  await expect(confetti).toBeAttached();
  await expect(confetti).not.toBeAttached({ timeout: 6000 }); // removes itself
  // Opening the same link later (not fresh) shows no confetti.
  await page.reload();
  await expect(page.getByTestId('booking-status')).toBeVisible();
  await expect(page.locator('.confetti')).toHaveCount(0);
});

test('reduced motion: no tracker pulse, no slot stagger, no confetti', async ({ browser, request }) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce', baseURL: 'http://localhost:4173', timezoneId: 'Asia/Kolkata' });
  const page = await ctx.newPage();
  const [first] = await slotsApi(request);
  await page.goto('/book');
  await chooseService(page);
  const names = await page.evaluate(() =>
    ['.progress-x', '.flow .slot', '.flow .day', '.flow .layout > .card'].map((s) => getComputedStyle(document.querySelector(s)!).animationName),
  );
  expect(names).toEqual(['none', 'none', 'none', 'none']);
  const ring = await page.locator('.progress-x__step--active .progress-x__dot').evaluate((el) => getComputedStyle(el, '::after').animationName);
  expect(ring).toBe('none');
  await chooseSlot(page, first.id);
  await fillDetails(page);
  await page.getByTestId('confirm-booking').click();
  await expect(page.getByTestId('booking-status')).toBeVisible();
  await expect(page.locator('.confetti')).toBeHidden();
  const ticket = await page.locator('.manage > *').first().evaluate((el) => getComputedStyle(el).animationName);
  expect(ticket).toBe('none');
  await ctx.close();
});
