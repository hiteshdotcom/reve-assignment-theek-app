// Home page: live availability, symptom shortcuts, deep links into booking, saved bookings,
// failure states, accessibility and responsive checks.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { bookViaApi, fillDetails, resetDb, slotsApi, stats } from './helpers.ts';

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

const ist = (iso: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const istStart = (iso: string) => `${ist(iso).split(" ")[0]} –`; // fmtRange: "10:00 – 10:30 AM"

/** Scrolls top to bottom so every scroll-revealed section has appeared, then back to the top. */
async function revealAll(page: Page) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.documentElement.scrollHeight; y += 300) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 40));
    }
    window.scrollTo(0, 0);
  });
}

async function axe(page: Page, label: string) {
  await revealAll(page);
  // Let entry animations finish (infinite decorative ones never do — cap the wait).
  await page.evaluate(() => Promise.race([
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
    new Promise((r) => setTimeout(r, 2500)),
  ]));
  await page.waitForTimeout(250);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const summary = results.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(summary, `axe violations on ${label}`).toEqual([]);
}

test('home shows live availability, services, symptoms and FAQ', async ({ page, request }) => {
  const slots = await slotsApi(request);
  await bookViaApi(request, slots[0].id); // the soonest time is taken
  await page.goto('/');

  await expect(page).toHaveTitle(/Theek Repair Studio/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Booked in a minute');
  // "Next open" skips the taken slot and shows the next one, in IST.
  await expect(page.getByTestId('next-open')).toContainText(`${ist(slots[1].startsAt)} IST`);
  await expect(page.getByText('5 of 6 times still open')).toBeVisible();

  // Quick pick lists only open times; the taken one is shown as booked in the calendar section.
  await expect(page.getByTestId(`quick-slot-${slots[0].id}`)).toHaveCount(0);
  await expect(page.getByTestId(`quick-slot-${slots[1].id}`)).toBeVisible();
  await expect(page.getByTestId(`home-slot-${slots[0].id}`)).toContainText('Booked');
  await expect(page.getByTestId(`home-slot-${slots[0].id}`)).not.toHaveAttribute('href');
  await expect(page.getByTestId(`home-slot-${slots[1].id}`)).toHaveAttribute('href', `/book?slot=${slots[1].id}`);

  // Prices come from the server catalogue.
  await expect(page.getByTestId('home-service-phone-diagnosis')).toContainText('₹299');
  await expect(page.getByTestId('home-service-laptop-diagnosis')).toContainText('₹499');
  await expect(page.getByRole('link', { name: /Cracked screen/ })).toBeVisible();

  // FAQ is a native disclosure: closed by default, opens on click.
  const faq = page.getByText('Do I pay anything now?');
  const answer = page.getByText('Booking is free and takes under a minute.');
  await expect(answer).toBeHidden();
  await faq.click();
  await expect(answer).toBeVisible();

  await expect(page.getByTestId('cta-book')).toBeVisible();
});

test('a symptom tile opens booking with the right service chosen', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /Overheating/ }).click();
  await expect(page).toHaveURL(/\/book$/); // query string tidied away
  await expect(page.getByRole('heading', { name: /Pick a time/ })).toBeFocused();
  await expect(page.getByText(/Laptop diagnosis.*₹499/).first()).toBeVisible();
});

test('service card "Book" button preselects that service', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('home-book-phone-diagnosis').click();
  await expect(page.getByRole('heading', { name: /Pick a time/ })).toBeFocused();
  await expect(page.getByText(/Phone diagnosis.*₹299/).first()).toBeVisible();
});

test('tapping a time on the home page carries it into booking — end to end', async ({ page, request }) => {
  const slots = await slotsApi(request);
  const target = slots[2];
  await page.goto('/');
  await page.getByTestId(`quick-slot-${target.id}`).click();
  await expect(page).toHaveURL(/\/book$/);
  // Time is already chosen; only the service is left before details.
  await expect(page.getByRole('heading', { name: /What needs a check/ })).toBeFocused();
  await page.getByTestId('service-laptop-diagnosis').click();
  await expect(page.getByRole('heading', { name: /Your details/ })).toBeFocused();
  await expect(page.getByText(istStart(target.startsAt)).first()).toBeVisible();
  await fillDetails(page, 'Kabir Shah', 'kabir@example.test');
  await page.getByTestId('confirm-booking').click();
  await expect(page.getByTestId('booking-status')).toContainText('Booking confirmed');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await stats(request)).toEqual({ bookings: 1, confirmed: 1 });

  // Back on the home page, that time now shows as booked.
  await page.goto('/');
  await expect(page.getByTestId(`home-slot-${target.id}`)).toContainText('Booked');
  await expect(page.getByText('5 of 6 times still open')).toBeVisible();
});

test('a deep link to a time someone else just took sends the customer to pick another', async ({ page, request }) => {
  const [first] = await slotsApi(request);
  await page.goto('/');
  await page.getByTestId(`quick-slot-${first.id}`).waitFor();
  await bookViaApi(request, first.id); // taken between seeing the home page and clicking
  await page.getByTestId(`quick-slot-${first.id}`).click();
  await page.getByTestId('service-phone-diagnosis').click();
  await expect(page.getByRole("heading", { name: /Pick a time/ })).toBeFocused();
  await expect(page.getByTestId(`slot-${first.id}`)).toBeDisabled();
  expect(await stats(request)).toEqual({ bookings: 1, confirmed: 1 });
});

test('bogus deep-link values fall back to the normal flow', async ({ page }) => {
  await page.goto('/book?service=toaster-repair&slot=99999');
  await expect(page.getByTestId('service-phone-diagnosis')).toBeVisible();
  await expect(page.getByTestId('service-phone-diagnosis')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('service-laptop-diagnosis')).toHaveAttribute('aria-pressed', 'false');
});

test('save on this device: the booking appears on home with live status, and can be removed', async ({ page, request }) => {
  const [first] = await slotsApi(request);
  const res = await (await bookViaApi(request, first.id, 'Nisha Rao')).json();

  // Not saved by default.
  await page.goto('/');
  await expect(page.getByTestId('saved-bookings')).toHaveCount(0);

  await page.goto(res.manageUrl);
  await page.getByTestId('save-device').click();
  await expect(page.getByTestId('saved-note')).toContainText('Saved on this device');
  await expect(page.getByTestId('save-device')).toHaveCount(0);

  await page.getByRole('link', { name: /Theek Repair Studio, home/ }).click();
  const card = page.getByTestId(`saved-${res.booking.reference}`);
  await expect(card).toBeVisible();
  await expect(card.getByTestId('saved-status')).toHaveText('Confirmed');
  await expect(card).toContainText(istStart(first.startsAt));

  // Cancelled elsewhere (e.g. from the calendar link) — home reflects the server's status.
  await request.post(`/api/bookings/${res.token}/cancel`);
  await page.reload();
  await expect(card.getByTestId('saved-status')).toHaveText('Cancelled');

  // Open goes to the private page.
  await card.getByRole('link', { name: /Open booking/ }).click();
  await expect(page.getByTestId('booking-status')).toContainText('Booking cancelled');

  await page.goto('/');
  await card.getByRole('button', { name: /Remove booking/ }).click();
  await expect(page.getByTestId('saved-bookings')).toHaveCount(0);
  // Removing from the device never touches the booking itself.
  expect(await stats(request)).toEqual({ bookings: 1, confirmed: 0 });
});

test('a saved link that no longer works is flagged and can be removed', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() =>
    localStorage.setItem('theek.saved.v1', JSON.stringify([{
      token: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', reference: 'TK-GONE00', serviceName: 'Phone diagnosis',
      startsAt: new Date(Date.now() + 864e5).toISOString(), endsAt: new Date(Date.now() + 864e5 + 18e5).toISOString(), savedAt: new Date().toISOString(),
    }])),
  );
  await page.reload();
  const card = page.getByTestId('saved-TK-GONE00');
  await expect(card.getByTestId('saved-status')).toHaveText('Link no longer works');
  await expect(card.getByRole('link')).toHaveCount(0);
  await card.getByRole('button', { name: /Remove/ }).click();
  await expect(page.getByTestId('saved-bookings')).toHaveCount(0);
});

test('fully booked: home says so instead of offering times', async ({ page, request }) => {
  for (const s of await slotsApi(request)) await bookViaApi(request, s.id);
  await page.goto('/');
  await expect(page.getByTestId('next-open')).toContainText('Fully booked for the next three days');
  await expect(page.getByText('Every time is taken for now')).toBeVisible();
  await expect(page.getByText('Fully booked', { exact: true })).toHaveCount(3);
  await expect(page.locator('[data-testid^="quick-slot-"]')).toHaveCount(0);
});

test('API failures on home: clear messages and working retries', async ({ page }) => {
  let failSlots = true;
  let failServices = true;
  await page.route('**/api/slots', (r) => (failSlots ? r.fulfill({ status: 503, body: '{}' }) : r.continue()));
  await page.route('**/api/services', (r) => (failServices ? r.fulfill({ status: 500, body: '{}' }) : r.continue()));
  await page.goto('/');
  await expect(page.getByTestId('next-open')).toContainText('Live times are unavailable');
  await expect(page.getByText('We couldn’t load the open times.')).toBeVisible();
  await expect(page.getByText('We couldn’t load the services just now.')).toBeVisible();
  // The main call to action still works without live data.
  await expect(page.getByTestId('hero-book')).toBeVisible();

  failSlots = false;
  failServices = false;
  await page.locator('#availability').getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('next-open')).toContainText('Next open');
  await page.locator('#services').getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('home-service-phone-diagnosis')).toBeVisible();
});

test('navigation: hero, top bar and final CTA lead to booking; brand leads home', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('hero-book').click();
  await expect(page).toHaveURL(/\/book$/);
  await expect(page.getByTestId('topbar-book')).toHaveCount(0); // no "Book" button on the booking page itself
  await page.getByRole('link', { name: /Theek Repair Studio, home/ }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.getByTestId('topbar-book').click();
  await expect(page).toHaveURL(/\/book$/);
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Booked in a minute');
  await page.getByTestId('cta-book').click();
  await expect(page.getByTestId('service-phone-diagnosis')).toBeVisible();
});

test('"See open times" jumps to the live calendar', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'See open times' }).click();
  await expect(page.getByRole('heading', { name: 'Open times for the next three days' })).toBeInViewport();
});

test('home accessibility scan (axe, WCAG 2.2 AA): default, saved bookings, FAQ open, fully booked', async ({ page, request }) => {
  const [first] = await slotsApi(request);
  const res = await (await bookViaApi(request, first.id)).json();
  await page.goto('/');
  await page.getByTestId(`quick-slot-${(await slotsApi(request)).find((s) => s.available)!.id}`).waitFor();
  await axe(page, 'home');

  await page.goto(res.manageUrl);
  await page.getByTestId('save-device').click();
  await axe(page, 'manage with saved note');
  await page.goto('/');
  await expect(page.getByTestId('saved-status')).toHaveText('Confirmed');
  await page.getByText('What should I bring?').click();
  await axe(page, 'home with saved booking + FAQ open');

  for (const s of (await slotsApi(request)).filter((s) => s.available)) await bookViaApi(request, s.id);
  await page.reload();
  await expect(page.getByTestId('next-open')).toContainText('Fully booked');
  await axe(page, 'home fully booked');
});

test('home is keyboard friendly: skip link, then reachable CTAs and FAQ', async ({ page, isMobile }) => {
  test.skip(isMobile, 'keyboard checked on desktop');
  await page.goto('/');
  await page.getByTestId('hero-book').waitFor();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('hero-book')).toBeFocused();
  await expect
    .poll(() => page.getByTestId('hero-book').evaluate((el) => getComputedStyle(el).boxShadow))
    .toContain('rgb(227, 0, 71)');
  const summary = page.locator('summary', { hasText: 'Do I need an account?' });
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('No account and no password.')).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Space');
  await expect(page.getByText('No account and no password.')).toBeHidden();
});

test('home on a 320 px phone: no horizontal scrolling', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, baseURL: 'http://localhost:4173', timezoneId: 'Asia/Kolkata' });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.locator('[data-testid^="quick-slot-"]').first().waitFor();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await ctx.close();
});

test('home respects reduced motion', async ({ browser }) => {
  const ctx = await browser.newContext({ reducedMotion: 'reduce', baseURL: 'http://localhost:4173', timezoneId: 'Asia/Kolkata' });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.locator('[data-testid^="quick-slot-"]').first().waitFor();
  const checks: Array<[string, string | null]> = [
    ['.blob--1', null], ['.hero-x__title', null], ['.quick', null], ['.live-pill__dot--on', '::after'],
    ['.rotator > span >> nth=1', null], ['.btn--glow', '::after'], ['.svc__icon >> nth=0', null],
    ['.aday__head >> nth=0', '::after'], ['.aday__dot--on >> nth=0', '::after'],
  ];
  for (const [sel, pseudo] of checks) {
    const name = await page.locator(sel).evaluate((el, p) => getComputedStyle(el, p).animationName, pseudo);
    expect(name, sel).toBe('none');
  }
  // No scroll-reveal: every section is visible immediately, and the headline holds still on its first word.
  await expect(page.locator('.home')).not.toHaveClass(/home--reveal/);
  expect(await page.locator('.faq__item').first().evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  expect(await page.locator('.rotator > span').first().evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  expect(await page.locator('.rotator > span').nth(1).evaluate((el) => getComputedStyle(el).opacity)).toBe('0');
  await expect(page.locator('.floaty').first()).toBeHidden();
  await ctx.close();
});

test('sections animate in as they scroll into view, and end fully visible', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-testid^="quick-slot-"]').first().waitFor();
  await expect(page.locator('.home')).toHaveClass(/home--reveal/);
  const faq = page.locator('.faq__item').last();
  // Below the fold: waiting to be revealed.
  await expect(faq).not.toHaveClass(/is-in/);
  expect(await faq.evaluate((el) => getComputedStyle(el).opacity)).toBe('0');
  await faq.scrollIntoViewIfNeeded();
  await expect(faq).toHaveClass(/is-in/);
  await expect.poll(() => faq.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  // Day cards reveal with their slot rows sliding in after them.
  const day = page.locator('.aday').first();
  await day.scrollIntoViewIfNeeded();
  await expect(day).toHaveClass(/is-in/);
  await expect.poll(() => day.locator('.aday__slots > li').last().evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
});

test('day cards: header with date badge, open count and bookable rows', async ({ page, request }) => {
  const slots = await slotsApi(request);
  await bookViaApi(request, slots[0].id);
  await page.goto('/');
  const day = page.locator('.aday').first();
  await expect(day.locator('.aday__count')).toHaveText('1 of 2 open');
  await expect(day.locator('.aday__badge strong')).toHaveText(/^\d{1,2}$/);
  await expect(page.locator('.aday').nth(1).locator('.aday__count')).toHaveText('2 of 2 open');
  // Accessible name carries the day, time and timezone; the visible row stays short.
  await expect(page.getByTestId(`home-slot-${slots[1].id}`)).toHaveAccessibleName(new RegExp(`^Book .+, ${ist(slots[1].startsAt)} IST`));
  for (const s of slots.slice(1, 2)) await bookViaApi(request, s.id);
  await page.reload();
  await expect(day.locator('.aday__count')).toHaveText('Fully booked');
  await expect(day).toHaveClass(/aday--full/);
});
