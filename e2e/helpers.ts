import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

export async function resetDb(request: APIRequestContext) {
  const res = await request.post('/api/__test__/reset');
  expect(res.ok()).toBeTruthy();
}

export async function stats(request: APIRequestContext): Promise<{ bookings: number; confirmed: number }> {
  return (await request.get('/api/__test__/stats')).json();
}

export async function slotsApi(request: APIRequestContext) {
  const body = await (await request.get('/api/slots')).json();
  return body.slots as Array<{ id: number; startsAt: string; available: boolean }>;
}

/** Books a slot directly through the API (as "another customer"). */
export async function bookViaApi(request: APIRequestContext, slotId: number, who = 'Other Customer') {
  const res = await request.post('/api/bookings', {
    headers: { 'Idempotency-Key': randomUUID() },
    data: { serviceId: 'laptop-diagnosis', slotId, name: who, email: 'other@example.test' },
  });
  return res;
}

export async function chooseService(page: Page, id: 'phone-diagnosis' | 'laptop-diagnosis' = 'phone-diagnosis') {
  await page.getByTestId(`service-${id}`).click();
  await expect(page.getByRole('heading', { name: /Pick a time/ })).toBeFocused();
}

export async function chooseSlot(page: Page, slotId: number) {
  await page.getByTestId(`slot-${slotId}`).click();
  await expect(page.getByRole('heading', { name: /Your details/ })).toBeFocused();
}

export async function fillDetails(page: Page, name = 'Asha Verma', email = 'asha.verma@example.test') {
  await page.getByLabel('Your name').fill(name);
  await page.getByLabel('Email').fill(email);
}
