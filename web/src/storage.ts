// Per-tab draft so a refresh mid-booking doesn't lose the service, time or typed details.
// sessionStorage (not localStorage): the draft disappears with the tab, which suits a shared device.
export type Draft = { serviceId?: string; slotId?: number; name?: string; email?: string };
const KEY = 'theek.draft.v1';

export function loadDraft(): Draft {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Draft) : {};
  } catch {
    return {};
  }
}

export function saveDraft(d: Draft) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* storage unavailable — the flow still works, it just won't survive a refresh */
  }
}

export function clearDraft() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
