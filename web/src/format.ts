export const SHOP_TZ = 'Asia/Kolkata';
export const SHOP = {
  name: 'Theek Repair Studio',
  // Fictional address for a fictional business.
  address: '2nd floor, 14 Example Lane, Indiranagar, Bengaluru',
  hours: 'Open daily 10 AM – 7 PM',
};

const dayShort = new Intl.DateTimeFormat('en-IN', { timeZone: SHOP_TZ, weekday: 'short', day: 'numeric', month: 'short' });
const dayLong = new Intl.DateTimeFormat('en-IN', { timeZone: SHOP_TZ, weekday: 'long', day: 'numeric', month: 'long' });
const time = new Intl.DateTimeFormat('en-US', { timeZone: SHOP_TZ, hour: 'numeric', minute: '2-digit' });
const keyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: SHOP_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

export const fmtDay = (iso: string) => dayShort.format(new Date(iso)); // "Sat, 29 Nov"
export const fmtDayLong = (iso: string) => dayLong.format(new Date(iso)); // "Saturday, 29 November"
export const fmtTime = (iso: string) => time.format(new Date(iso)); // "10:00 AM"
export const dayKey = (iso: string | Date) => keyFmt.format(typeof iso === 'string' ? new Date(iso) : iso);

/** "10:00 – 10:30 AM" (drops the repeated meridiem when both ends share it). */
export function fmtRange(startIso: string, endIso: string): string {
  const a = fmtTime(startIso);
  const b = fmtTime(endIso);
  const [aTime, aMer] = a.split(' ');
  const [, bMer] = b.split(' ');
  return aMer === bMer ? `${aTime} – ${b}` : `${a} – ${b}`;
}

/** "Today" / "Tomorrow" relative to the shop's calendar, else null. */
export function relativeDay(iso: string, now = new Date()): string | null {
  const target = dayKey(iso);
  if (target === dayKey(now)) return 'Today';
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  if (target === dayKey(tomorrow)) return 'Tomorrow';
  return null;
}

const dayMonth = new Intl.DateTimeFormat('en-IN', { timeZone: SHOP_TZ, day: 'numeric', month: 'short' });

/** "Tomorrow, 29 Nov" or "Mon, 30 Nov" — never "Tomorrow, Sun, 29 Nov". */
export function fmtDayRel(iso: string, now = new Date()): string {
  const rel = relativeDay(iso, now);
  return rel ? `${rel}, ${dayMonth.format(new Date(iso))}` : fmtDay(iso);
}

/** "Tomorrow, 10:00 AM" or "Mon 30 Nov, 10:00 AM" */
export function fmtWhenShort(iso: string): string {
  return `${relativeDay(iso) ?? fmtDay(iso).replace(',', '')}, ${fmtTime(iso)}`;
}

export function formatINR(paise: number): string {
  const rupees = paise / 100;
  return `₹${rupees.toLocaleString('en-IN', { maximumFractionDigits: rupees % 1 === 0 ? 0 : 2 })}`;
}

/**
 * If the visitor's device is not on India time, describe the appointment in their local time
 * too — removes the "is that my time or theirs?" doubt. Returns null when the clocks match.
 */
export function localTimeHint(iso: string): string | null {
  const userTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (!userTz || userTz === SHOP_TZ || userTz === 'Asia/Calcutta') return null;
  const d = new Date(iso);
  const sameClock =
    new Intl.DateTimeFormat('en-US', { timeZone: userTz, hour: 'numeric', minute: '2-digit', day: 'numeric' }).format(d) ===
    new Intl.DateTimeFormat('en-US', { timeZone: SHOP_TZ, hour: 'numeric', minute: '2-digit', day: 'numeric' }).format(d);
  if (sameClock) return null;
  const local = new Intl.DateTimeFormat('en-US', {
    timeZone: userTz, weekday: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(d);
  return local;
}
