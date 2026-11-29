import type { Booking } from './api.ts';
import { SHOP, formatINR } from './format.ts';

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/**
 * Builds an .ics file for the appointment. The description carries the private link,
 * so the calendar entry doubles as the place the customer finds "how do I cancel?".
 */
export function buildIcs(b: Booking, manageUrl: string): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Theek Repair Studio//Booking//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${b.reference}@theek-repair.example`,
    `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(b.slot.startsAt)}`,
    `DTEND:${stamp(b.slot.endsAt)}`,
    `SUMMARY:${esc(`${b.service.name} at ${SHOP.name}`)}`,
    `LOCATION:${esc(`${SHOP.name}, ${SHOP.address}`)}`,
    `DESCRIPTION:${esc(
      `Booking ${b.reference}. ${formatINR(b.pricePaise)} diagnosis fee, paid at the shop. Bring your device and charger.\n\nView or cancel: ${manageUrl}`,
    )}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT1H',
    'ACTION:DISPLAY',
    `DESCRIPTION:${esc(`${b.service.name} in 1 hour`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}

export function downloadIcs(b: Booking, manageUrl: string) {
  const blob = new Blob([buildIcs(b, manageUrl)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `theek-${b.reference}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
