import type { CSSProperties } from 'react';
import { CalendarX, Clock, Globe, RefreshCw, TriangleAlert } from 'lucide-react';
import type { Slot } from '../api.ts';
import { dayKey, fmtDay, fmtTime, localTimeHint, relativeDay } from '../format.ts';
import { ICON, Skeleton, Spinner, StateBlock } from './ui.tsx';
import type { Load } from '../pages/BookPage.tsx';

type Props = {
  slots: Load<Slot[]>;
  refreshing: boolean;
  selectedId?: number;
  flashId?: number;
  onSelect: (id: number) => void;
  onRetry: () => void;
};

export function TimeStep({ slots, refreshing, selectedId, flashId, onSelect, onRetry }: Props) {
  if (slots.state === 'loading') {
    return (
      <div className="days" aria-busy="true" aria-label="Loading open times">
        {[0, 1, 2].map((i) => (
          <div key={i}>
            <Skeleton height={20} width="60%" style={{ marginBottom: 10 }} />
            <div className="day__slots">
              <Skeleton height={56} />
              <Skeleton height={56} />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (slots.state === 'error') {
    return (
      <StateBlock
        tone="error"
        icon={<TriangleAlert size={26} />}
        title="We couldn’t load open times"
        body="Check your connection and try again. Nothing has been booked."
        action={<button type="button" className="btn btn--outline" onClick={onRetry}><RefreshCw {...ICON} aria-hidden="true" />Try again</button>}
      />
    );
  }

  const open = slots.data.filter((s) => s.available);
  if (open.length === 0) {
    return (
      <StateBlock
        icon={<CalendarX size={26} />}
        title="No open times right now"
        body={
          slots.data.length === 0
            ? 'There are no appointments in the next three days yet. New times are added daily.'
            : 'Every appointment in the next three days has been booked. Cancellations free up times — check again shortly.'
        }
        action={
          <button type="button" className="btn btn--outline" onClick={onRetry} aria-busy={refreshing}>
            {refreshing ? <Spinner /> : <RefreshCw {...ICON} aria-hidden="true" />}
            Check again
          </button>
        }
      />
    );
  }

  const days = new Map<string, Slot[]>();
  for (const s of slots.data) {
    const k = dayKey(s.startsAt);
    days.set(k, [...(days.get(k) ?? []), s]);
  }
  const tzHint = localTimeHint(slots.data[0].startsAt);

  return (
    <div>
      <div className="times__meta">
        <span><Clock size={16} strokeWidth={1.75} aria-hidden="true" />All times are shop time (IST) · 30 minutes each</span>
        <span aria-live="polite">
          {refreshing ? <><Spinner size={14} /> Checking latest availability…</> : `${open.length} of ${slots.data.length} times open`}
        </span>
      </div>
      {tzHint && (
        <p className="note" style={{ marginTop: 0, marginBottom: 16 }}>
          <Globe size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>
            Your device isn’t on India time. For example, {fmtTime(slots.data[0].startsAt)} IST is <strong>{tzHint}</strong> for you.
          </span>
        </p>
      )}
      <div className="days">
        {[...days.entries()].map(([key, daySlots], di) => {
          const rel = relativeDay(daySlots[0].startsAt);
          const labelId = `day-${key}`;
          return (
            <div key={key} role="group" aria-labelledby={labelId} className={`day day--${di % 3}`} style={{ "--i": di } as CSSProperties}>
              <p className="day__label" id={labelId}>
                <span className="day__rel">{rel ?? fmtDay(daySlots[0].startsAt).split(',')[0]}</span>
                <span className="day__date">{rel ? fmtDay(daySlots[0].startsAt) : fmtDay(daySlots[0].startsAt).split(', ')[1]}</span>
              </p>
              <div className="day__slots">
                {daySlots.map((s, j) => (
                  <button
                    key={s.id}
                    style={{ "--j": j } as CSSProperties}
                    type="button"
                    className={`slot ${flashId === s.id ? 'slot--flash' : ''}`}
                    aria-pressed={s.id === selectedId}
                    disabled={!s.available}
                    onClick={() => onSelect(s.id)}
                    data-testid={`slot-${s.id}`}
                  >
                    {/* Accessible name starts with the visible text (WCAG 2.5.3), the day is added after it for context */}
                    <span className="slot__time tnum">{fmtTime(s.startsAt)}</span>
                    <span className="slot__sub">{s.available ? `until ${fmtTime(s.endsAt)}` : 'Booked'}</span>
                    <span className="sr-only">, {rel ?? fmtDay(s.startsAt)}</span>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
