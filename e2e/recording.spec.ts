// `npm run record` — produces the phone-width screen recordings and screenshots in docs/.
// Each test is one video: happy path + persisted state, and an error/recovery path.
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, copyFileSync } from 'node:fs';
import { bookViaApi, chooseService, chooseSlot, resetDb, slotsApi } from './helpers.ts';

// Recordings are deliberately slowed (slowMo + pauses) so they're watchable.
test.setTimeout(120_000);

const OUT = 'docs/recordings';
mkdirSync(OUT, { recursive: true });
mkdirSync('docs/screenshots', { recursive: true });

const pause = (page: Page, ms = 900) => page.waitForTimeout(ms);
const shot = (page: Page, name: string) => page.screenshot({ path: `docs/screenshots/${name}.png`, fullPage: true });

async function typeSlowly(page: Page, label: string, text: string) {
  await page.getByLabel(label).click();
  await page.getByLabel(label).pressSequentially(text, { delay: 45 });
}

async function saveVideo(page: Page, name: string) {
  const video = page.video();
  await page.context().close();
  if (video) copyFileSync(await video.path(), `${OUT}/${name}.webm`);
}

test('1 — happy path, reload shows the saved booking, cancel releases the slot', async ({ page, request }) => {
  await resetDb(request);
  const [, second] = await slotsApi(request);

  await page.goto('/book');
  await pause(page, 1500);
  await shot(page, 'phone-01-services');
  await page.mouse.wheel(0, 300);
  await pause(page);
  await chooseService(page, 'phone-diagnosis');
  await pause(page, 1200);
  await shot(page, 'phone-02-times');
  await chooseSlot(page, second.id);
  await pause(page);
  await typeSlowly(page, 'Your name', 'Asha Verma');
  await typeSlowly(page, 'Email', 'asha.verma@example.test');
  await page.getByLabel('Email').blur();
  await pause(page);
  await shot(page, 'phone-03-details');
  await page.getByTestId('confirm-booking').click();
  await expect(page.getByTestId('booking-status')).toContainText('Booking confirmed');
  await pause(page, 1800);
  await shot(page, 'phone-04-confirmed');
  await page.mouse.wheel(0, 700);
  await pause(page, 1500);

  // Persisted state: reload the private link.
  await page.reload();
  await expect(page.getByTestId('booking-status')).toContainText('Booking confirmed');
  await pause(page, 1500);
  await page.mouse.wheel(0, 1400);
  await pause(page);
  await page.getByTestId('cancel-booking').click();
  await pause(page, 1200);
  await shot(page, 'phone-05-cancel-dialog');
  await page.getByTestId('confirm-cancel').click();
  await expect(page.getByTestId('booking-status')).toContainText('Booking cancelled');
  await pause(page, 1500);
  await shot(page, 'phone-06-cancelled');
  await page.reload();
  await expect(page.getByTestId('booking-status')).toContainText('Booking cancelled');
  await pause(page, 1200);
  await page.getByRole('button', { name: 'Book a new time' }).click();
  await chooseService(page, 'phone-diagnosis');
  await expect(page.getByTestId(`slot-${second.id}`)).toBeEnabled(); // released for others
  await pause(page, 1500);
  await saveVideo(page, '1-happy-path-and-persistence');
});

test('2 — error and recovery: final slot taken mid-booking, then a dropped connection', async ({ page, request }) => {
  await resetDb(request);
  const slots = await slotsApi(request);
  // Leave just two open appointments so the customer is going for one of the last ones.
  for (const s of slots.slice(0, 4)) await bookViaApi(request, s.id, 'Earlier Customer');
  const target = slots[4];

  await page.goto('/book');
  await pause(page, 1200);
  await chooseService(page, 'laptop-diagnosis');
  await pause(page, 1200);
  await chooseSlot(page, target.id);
  await typeSlowly(page, 'Your name', 'Ravi Kumar');
  await typeSlowly(page, 'Email', 'ravi@gmial.com');
  await page.getByLabel('Email').blur();
  await pause(page, 1200);
  await shot(page, 'phone-07-email-suggestion');
  await page.getByRole('button', { name: /Did you mean/ }).click();
  await pause(page);

  // Another customer books the same appointment first.
  await bookViaApi(request, target.id, 'Faster Customer');
  await page.getByTestId('confirm-booking').click();
  await expect(page.getByText('was just booked by someone else')).toBeVisible();
  await pause(page, 2200);
  await shot(page, 'phone-08-conflict');

  // The alternative booking hits a dropped connection once — retry is safe.
  let dropped = false;
  await page.route('**/api/bookings', async (route) => {
    if (!dropped && route.request().method() === 'POST') {
      dropped = true;
      await route.fetch();
      await route.abort('connectionreset');
      return;
    }
    await route.continue();
  });
  await page.getByRole('button', { name: /^Book .* instead$/ }).first().click();
  await expect(page.getByText('didn’t go through yet')).toBeVisible();
  await pause(page, 2200);
  await shot(page, 'phone-09-retry');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('booking-status')).toContainText('Booking confirmed');
  await pause(page, 2000);
  await saveVideo(page, '2-conflict-and-retry-recovery');
});

test('3 — desktop screenshots', async ({ browser, request }) => {
  await resetDb(request);
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, timezoneId: 'Asia/Kolkata', baseURL: 'http://localhost:4173' });
  const page = await ctx.newPage();
  const [first] = await slotsApi(request);
  await page.goto('/book');
  await page.getByTestId('service-phone-diagnosis').waitFor();
  await pause(page, 600);
  await page.screenshot({ path: 'docs/screenshots/desktop-01-start.png' });
  await chooseService(page, 'phone-diagnosis');
  await chooseSlot(page, first.id);
  await page.getByLabel('Your name').fill('Asha Verma');
  await page.getByLabel('Email').fill('asha.verma@example.test');
  await pause(page, 600);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: 'docs/screenshots/desktop-02-details.png', fullPage: true });
  await page.getByTestId('confirm-booking').click();
  await expect(page.getByTestId('booking-status')).toContainText('Booking confirmed');
  await pause(page, 900);
  await page.screenshot({ path: 'docs/screenshots/desktop-03-confirmed.png', fullPage: true });
  await ctx.close();
});
