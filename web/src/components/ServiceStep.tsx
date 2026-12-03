import { Check, Clock, Info, Laptop, RefreshCw, Smartphone, TriangleAlert } from 'lucide-react';
import type { Service } from '../api.ts';
import { formatINR } from '../format.ts';
import { ICON, Skeleton, StateBlock } from './ui.tsx';
import type { Load } from '../pages/BookPage.tsx';

const ICONS: Record<string, typeof Smartphone> = { 'phone-diagnosis': Smartphone, 'laptop-diagnosis': Laptop };

export function ServiceStep({
  services, selectedId, onSelect, onRetry,
}: { services: Load<Service[]>; selectedId?: string; onSelect: (id: string) => void; onRetry: () => void }) {
  if (services.state === 'loading') {
    return (
      <div className="services" aria-busy="true" aria-label="Loading repair options">
        <Skeleton height={248} style={{ borderRadius: 12 }} />
        <Skeleton height={248} style={{ borderRadius: 12 }} />
      </div>
    );
  }
  if (services.state === 'error') {
    return (
      <StateBlock
        tone="error"
        icon={<TriangleAlert size={26} />}
        title="We couldn’t load the repair options"
        body="This is usually a brief connection problem. Nothing has been booked."
        action={<button type="button" className="btn btn--outline" onClick={onRetry}><RefreshCw {...ICON} aria-hidden="true" />Try again</button>}
      />
    );
  }

  return (
    <>
      <div className="services" role="group" aria-label="Repair services">
        {services.data.map((s) => {
          const Icon = ICONS[s.id] ?? Smartphone;
          const selected = s.id === selectedId;
          return (
            <button
              key={s.id}
              type="button"
              className={`service service--${s.id}`}
              aria-pressed={selected}
              onClick={() => onSelect(s.id)}
              data-testid={`service-${s.id}`}
            >
              <span className="service__top">
                <span className="service__icon" aria-hidden="true"><Icon size={22} strokeWidth={1.75} /></span>
                <span className="service__check" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>
              </span>
              <span>
                <span className="service__name">{s.name}</span>
                <span className="service__price">
                  <span className="service__amount">{formatINR(s.pricePaise)}</span>
                  <span className="service__per">diagnosis fee</span>
                  <span className="chip"><Clock size={13} strokeWidth={2} aria-hidden="true" />{s.durationMin} min</span>
                </span>
              </span>
              <span className="service__summary">{s.summary}</span>
              <span className="service__includes">
                {s.includes.map((item) => (
                  <span key={item}><Check size={15} strokeWidth={2.5} aria-hidden="true" />{item}</span>
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <p className="note">
        <Info size={18} strokeWidth={1.75} aria-hidden="true" />
        <span>
          <strong>This is a fixed fee for finding the fault, not the repair price.</strong> After the check you get a
          written quote, and nothing is repaired without your OK. You pay at the shop — no payment now.
        </span>
      </p>
    </>
  );
}
