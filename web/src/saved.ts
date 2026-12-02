// Opt-in "Save on this device": keeps private links in localStorage so the home page can
// list the customer's bookings. Off by default — the private link grants access, so the
// customer chooses this explicitly (and is told to skip it on a shared computer).
import { useEffect, useState } from 'react';
import type { Booking } from './api.ts';

export type SavedBooking = {
  token: string;
  reference: string;
  serviceName: string;
  startsAt: string;
  endsAt: string;
  savedAt: string;
};

const KEY = 'theek.saved.v1';
const EVENT = 'theek:saved-change';

export function listSaved(): SavedBooking[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as SavedBooking[]) : [];
    return Array.isArray(list) ? list.filter((b) => b && typeof b.token === 'string') : [];
  } catch {
    return [];
  }
}

function write(list: SavedBooking[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable — saving is a convenience, the private link still works */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function saveBooking(token: string, b: Booking) {
  const entry: SavedBooking = {
    token,
    reference: b.reference,
    serviceName: b.service.name,
    startsAt: b.slot.startsAt,
    endsAt: b.slot.endsAt,
    savedAt: new Date().toISOString(),
  };
  write([entry, ...listSaved().filter((s) => s.token !== token)].slice(0, 10));
}

export function forgetBooking(token: string) {
  write(listSaved().filter((s) => s.token !== token));
}

/** Live list that updates when this tab (or another tab) saves or forgets a booking. */
export function useSaved(): SavedBooking[] {
  const [list, setList] = useState(listSaved);
  useEffect(() => {
    const refresh = () => setList(listSaved());
    window.addEventListener(EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);
  return list;
}
