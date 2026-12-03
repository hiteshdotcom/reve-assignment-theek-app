import { CalendarClock, Check, MapPin, Wrench } from 'lucide-react';
import type { Service, Slot } from '../api.ts';
import { SHOP, fmtDayLong, fmtRange, formatINR, relativeDay } from '../format.ts';

/** Desktop-only running summary, so the customer always sees what they're about to book. */
export function Summary({ service, slot }: { service?: Service; slot?: Slot }) {
  return (
    <aside className="card summary" aria-label="Your appointment so far">
      <div className="summary__glow" aria-hidden="true" />
      <p className="summary__title">Your appointment</p>
      <div className="summary__rows">
        <div className="summary__row">
          <span className="summary__icon" aria-hidden="true"><Wrench size={18} strokeWidth={1.75} /></span>
          <div>
            <p className="summary__label">Repair</p>
            <p key={service?.id ?? "none"} className={`summary__value ${service ? "summary__value--set" : "summary__value--empty"}`}>{service ? service.name : 'Not chosen yet'}</p>
          </div>
        </div>
        <div className="summary__row">
          <span className="summary__icon" aria-hidden="true"><CalendarClock size={18} strokeWidth={1.75} /></span>
          <div>
            <p className="summary__label">When{slot && relativeDay(slot.startsAt) ? ` · ${relativeDay(slot.startsAt)}` : ''}</p>
            {slot ? (
              <p key={slot.id} className="summary__value summary__value--set">
                {fmtDayLong(slot.startsAt)}
                <br />
                <span className="tnum nowrap">{fmtRange(slot.startsAt, slot.endsAt)} IST</span>
              </p>
            ) : (
              <p className="summary__value summary__value--empty">Not chosen yet</p>
            )}
          </div>
        </div>
        <div className="summary__row">
          <span className="summary__icon" aria-hidden="true"><MapPin size={18} strokeWidth={1.75} /></span>
          <div>
            <p className="summary__label">Where</p>
            <p className="summary__value" style={{ fontWeight: 600 }}>{SHOP.address}</p>
          </div>
        </div>
      </div>
      <div className="summary__total">
        <span>Diagnosis fee</span>
        <span key={service?.id ?? "none"} className={service ? "summary__fee" : undefined}>{service ? formatINR(service.pricePaise) : "—"}</span>
      </div>
      <ul className="summary__promise">
        <li><Check size={15} strokeWidth={2.5} aria-hidden="true" />No payment now — pay at the shop</li>
        <li><Check size={15} strokeWidth={2.5} aria-hidden="true" />Written repair quote before any work</li>
        <li><Check size={15} strokeWidth={2.5} aria-hidden="true" />Cancel free, any time before it starts</li>
      </ul>
    </aside>
  );
}
