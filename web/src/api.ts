export type Service = {
  id: string;
  name: string;
  summary: string;
  includes: string[];
  pricePaise: number;
  durationMin: number;
};

export type Slot = { id: number; startsAt: string; endsAt: string; available: boolean };

export type Booking = {
  reference: string;
  status: 'confirmed' | 'cancelled';
  service: { id: string; name: string };
  slot: { startsAt: string; endsAt: string };
  timezone: string;
  pricePaise: number;
  durationMin: number;
  customer: { name: string; email: string };
  createdAt: string;
  cancelledAt: string | null;
  isPast: boolean;
  canCancel: boolean;
};

export type BookingInput = { serviceId: string; slotId: number; name: string; email: string };

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly body: Record<string, any>;
  constructor(status: number, code: string, message: string, body: Record<string, any> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.body = body;
  }
  /** True when the request may not have reached the server or the server failed — safe to retry. */
  get retryable() {
    return this.status === 0 || this.status >= 500;
  }
}

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = 12_000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      signal: controller.signal,
      headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
    });
  } catch {
    throw new ApiError(0, 'network', 'We couldn’t reach the shop’s booking system.');
  } finally {
    clearTimeout(timer);
  }
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON (e.g. a proxy error page) */
  }
  if (!res.ok) {
    throw new ApiError(res.status, body?.error ?? 'server_error', body?.message ?? 'Something went wrong on our side.', body ?? {});
  }
  return body as T;
}

export const api = {
  services: () => request<{ services: Service[] }>('/api/services'),
  slots: () => request<{ timezone: string; slots: Slot[] }>('/api/slots'),
  createBooking: (input: BookingInput, idempotencyKey: string) =>
    request<{ replayed: boolean; token: string; manageUrl: string; booking: Booking }>('/api/bookings', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(input),
    }),
  booking: (token: string) => request<{ booking: Booking }>(`/api/bookings/${encodeURIComponent(token)}`),
  cancel: (token: string) =>
    request<{ changed: boolean; booking: Booking }>(`/api/bookings/${encodeURIComponent(token)}/cancel`, { method: 'POST' }),
};

/** Random idempotency key. Falls back to getRandomValues where randomUUID is unavailable (non-secure origins). */
export function newIdempotencyKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
