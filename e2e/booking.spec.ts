import { test, expect } from '@playwright/test';
import { bookViaApi, chooseService, chooseSlot, fillDetails, resetDb, slotsApi, stats } from './helpers.ts';

test.beforeEach(async ({ request }) => {
  await resetDb(request);
});

test('happy path: book → reload private link → cancel → slot released for others', async ({ page, request }) => {
  await page.goto('/book');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Book a repair check');

  // Prices and durations are visible before anything else is asked.
  await expect(page.getByTestId('service-phone-diagnosis')).toContainText('₹299');
  await expect(page.getByTestId('service-laptop-diagnosis')).toContainText('₹499');
  await expect(page.getByTestId('service-laptop-diagnosis')).toContainText('30 min');

  await chooseService(page, 'laptop-diagnosis');
  // Availability is shown before any personal details are requested.
  await expect(page.getByLabel('Your name')).toHaveCount(0);
  const [first] = await slotsApi(request);
  await chooseSlot(page, first.id);
  await fillDetails(page);
  await page.getByTestId('confirm-booking').click();

  await expect(page).toHaveURL(/\/b\/[A-Za-z0-9_-]{43}$/);
  await expect(page.getByTestId('booking-status')).toContainText('Booking confirmed');
  await expect(page.getByText('You’re booked. See you soon.')).toBeVisible();
  await expect(page.getByText('₹499 diagnosis fee')).toBeVisible();
  await expect(page.getByText('asha.verma@example.test')).toBeVisible();
  const reference = (await page.locator('.ref').textContent())!.trim();
  expect(reference).toMatch(/^TK-[A-Z0-9]{6}$/);

  // Reload: the saved booking comes back from the server.
  const privateUrl = page.url();
  await page.reload();
  await expect(page.getByTestId('booking-status')).toContainText('Booking confirmed');
  await expect(page.locator('.ref')).toHaveText(reference);
  await expect(page.getByText('Your appointment')).toBeVisible();

  // Cancel through the confirmation dialog. "Keep my booking" is the default focus.
  await page.getByTestId('cancel-booking').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Keep my booking' })).toBeFocused();
  await page.getByTestId('confirm-cancel').click();
  await expect(page.getByTestId('booking-status')).toContainText('Booking cancelled');
  await expect(page.getByText('this time has been released for other customers')).toBeVisible();
  await expect(page.getByTestId('cancel-booking')).toHaveCount(0);

  // Reopen the link in a fresh page: the cancellation persisted.
  const again = await page.context().newPage();
  await again.goto(privateUrl);
  await expect(again.getByTestId('booking-status')).toContainText('Booking cancelled');

  // The appointment is bookable again for someone else.
  await again.goto('/book');
  await chooseService(again);
  await expect(again.getByTestId(`slot-${first.id}`)).toBeEnabled();
  expect(await stats(request)).toEqual({ bookings: 1, confirmed: 0 });
});

test('slot conflict: the loser keeps their details and books an alternative in one tap', async ({ page, request }) => {
  const slots = await slotsApi(request);
  const last = slots[slots.length - 1];

  await page.goto('/book');
  await chooseService(page);
  await chooseSlot(page, last.id);
  await fillDetails(page, 'Ravi Kumar', 'ravi.kumar@example.test');

  // Someone else takes the same appointment while Ravi is typing.
  expect((await bookViaApi(request, last.id)).status()).toBe(201);

  await page.getByTestId('confirm-booking').click();
  const alert = page.getByRole('alert').filter({ hasText: 'was just booked by someone else' });
  await expect(alert).toBeVisible();
  await expect(alert).toBeFocused();
  await expect(alert).toContainText('Nothing was booked for you');
  // No re-entry: what Ravi typed is still there.
  await expect(page.getByLabel('Your name')).toHaveValue('Ravi Kumar');
  await expect(page.getByLabel('Email')).toHaveValue('ravi.kumar@example.test');

  const alternative = alert.getByRole('button', { name: /^Book .* instead$/ }).first();
  const altLabel = (await alternative.textContent())!;
  await alternative.click();

  await expect(page.getByTestId('booking-status')).toContainText('Booking confirmed');
  await expect(page.getByText('Ravi Kumar')).toBeVisible();
  // e.g. "Book Mon 30 Nov, 11:00 AM instead" → the confirmation reads "11:00 – 11:30 AM IST"
  const [, hm, meridiem] = altLabel.match(/(\d{1,2}:\d{2}) ([AP]M)/)!;
  await expect(page.locator('.ticket__time')).toContainText(new RegExp(`^${hm}( ${meridiem})? – `));
  expect(await stats(request)).toEqual({ bookings: 2, confirmed: 2 });
});

test('validation: errors are announced, linked to their fields, and focus the first problem', async ({ page, request }) => {
  const [first] = await slotsApi(request);
  await page.goto('/book');
  await chooseService(page);
  await chooseSlot(page, first.id);

  await page.getByTestId('confirm-booking').click();
  const name = page.getByLabel('Your name');
  const email = page.getByLabel('Email');
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toHaveAttribute('aria-describedby', 'name-error');
  await expect(page.locator('#name-error')).toContainText('Enter your name');
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#email-error')).toContainText('Enter your email');

  await name.fill('Asha');
  await expect(name).toHaveAttribute('aria-invalid', 'false');

  await email.fill('asha@gmial');
  await email.blur();
  await expect(page.locator('#email-error')).toContainText('name@example.com');

  // Typo helper: one tap fixes a likely domain mistake.
  await email.fill('asha@gmial.com');
  await page.getByRole('button', { name: /Did you mean asha@gmail.com/ }).click();
  await expect(email).toHaveValue('asha@gmail.com');
  expect(await stats(request)).toEqual({ bookings: 0, confirmed: 0 });
});

test('lost response: “Try again” returns the same booking instead of creating a second one', async ({ page, request }) => {
  const [first] = await slotsApi(request);
  let dropped = 0;
  await page.route('**/api/bookings', async (route) => {
    if (route.request().method() === 'POST' && dropped === 0) {
      dropped++;
      await route.fetch(); // the server receives and commits the booking…
      await route.abort('connectionreset'); // …but the browser never sees the response.
      return;
    }
    await route.continue();
  });

  await page.goto('/book');
  await chooseService(page);
  await chooseSlot(page, first.id);
  await fillDetails(page);
  await page.getByTestId('confirm-booking').click();

  const alert = page.getByRole('alert').filter({ hasText: 'didn’t go through yet' });
  await expect(alert).toBeVisible();
  await expect(alert).toContainText('you can’t be booked twice');
  await expect(page.getByLabel('Your name')).toHaveValue('Asha Verma');
  expect(await stats(request)).toEqual({ bookings: 1, confirmed: 1 }); // it did commit server-side

  await alert.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('booking-status')).toContainText('Booking confirmed');
  expect(await stats(request)).toEqual({ bookings: 1, confirmed: 1 }); // still exactly one
});

test('double-click on confirm creates exactly one booking', async ({ page, request }) => {
  const [first] = await slotsApi(request);
  // Slow the request down so the second click lands while the first is in flight.
  await page.route('**/api/bookings', async (route) => {
    await new Promise((r) => setTimeout(r, 400));
    await route.continue();
  });
  await page.goto('/book');
  await chooseService(page);
  await chooseSlot(page, first.id);
  await fillDetails(page);
  await page.getByTestId('confirm-booking').dblclick();
  await expect(page.getByTestId('booking-status')).toContainText('Booking confirmed');
  expect(await stats(request)).toEqual({ bookings: 1, confirmed: 1 });
});

test('no availability: a clear empty state with a way to check again', async ({ page, request }) => {
  for (const s of await slotsApi(request)) expect((await bookViaApi(request, s.id)).status()).toBe(201);
  await page.goto('/book');
  await chooseService(page);
  await expect(page.getByText('No open times right now')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Check again' })).toBeVisible();
  await expect(page.getByLabel('Your name')).toHaveCount(0);
});

test('server error while loading: retry recovers without a page reload', async ({ page }) => {
  let failures = 1;
  await page.route('**/api/services', async (route) => {
    if (failures-- > 0) return route.fulfill({ status: 500, json: { error: 'server_error' } });
    return route.continue();
  });
  await page.goto('/book');
  await expect(page.getByText('We couldn’t load the repair options')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('service-phone-diagnosis')).toBeVisible();
});

test('a wrong or guessed link shows a helpful not-found state, not customer data', async ({ page }) => {
  await page.goto('/b/1');
  await expect(page.getByText('This link doesn’t match a booking')).toBeVisible();
  await page.goto('/b/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  await expect(page.getByText('This link doesn’t match a booking')).toBeVisible();
  await page.getByRole('button', { name: 'Book a repair' }).click();
  await expect(page).toHaveURL(/\/book$/);
  await expect(page.getByTestId('service-phone-diagnosis')).toBeVisible();
});

test('keyboard only: the whole booking can be completed without a mouse', async ({ page, request, isMobile }) => {
  test.skip(isMobile, 'keyboard path is checked on the desktop project');
  const [first] = await slotsApi(request);
  await page.goto('/book');
  await page.getByTestId('service-phone-diagnosis').waitFor();

  await page.keyboard.press('Tab'); // skip link
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  // Tab until the phone service card has focus.
  for (let i = 0; i < 10 && !(await page.getByTestId('service-phone-diagnosis').evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press('Tab');
  }
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: /Pick a time/ })).toBeFocused();
  for (let i = 0; i < 10 && !(await page.getByTestId(`slot-${first.id}`).evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press('Tab');
  }
  await page.keyboard.press('Space');
  await expect(page.getByRole('heading', { name: /Your details/ })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Your name')).toBeFocused();
  await page.keyboard.type('Meera Iyer');
  await page.keyboard.press('Tab');
  await page.keyboard.type('meera@example.test');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('booking-status')).toContainText('Booking confirmed');
});

test('visitors outside India see their local time next to shop time', async ({ browser, request }) => {
  const ctx = await browser.newContext({ timezoneId: 'Europe/London', baseURL: 'http://localhost:4173' });
  const page = await ctx.newPage();
  const [first] = await slotsApi(request);
  await page.goto('/book');
  await chooseService(page);
  await expect(page.getByText('Your device isn’t on India time')).toBeVisible();
  await expect(page.getByText(/All times are shop time \(IST\)/)).toBeVisible();
  await chooseSlot(page, first.id);
  await ctx.close();
});

test('a refresh mid-booking keeps the chosen service, time and typed details', async ({ page, request }) => {
  const [first] = await slotsApi(request);
  await page.goto('/book');
  await chooseService(page);
  await chooseSlot(page, first.id);
  await fillDetails(page, 'Kabir Shah', 'kabir@example.test');
  await page.reload();
  await expect(page.getByLabel('Your name')).toHaveValue('Kabir Shah');
  await expect(page.getByLabel('Email')).toHaveValue('kabir@example.test');
  await expect(page.getByText('Phone diagnosis').first()).toBeVisible();
});
