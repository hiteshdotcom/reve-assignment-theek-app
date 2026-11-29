import { forwardRef, type ReactNode } from 'react';
import { Check } from 'lucide-react';

export type StepState = 'active' | 'done' | 'upcoming';

type Props = {
  n: number;
  title: string;
  state: StepState;
  summary?: ReactNode;
  upcomingHint?: string;
  onChange?: () => void;
  changeLabel?: string;
  children?: ReactNode;
};

/**
 * One step of the booking. Completed steps collapse to a one-line summary with a
 * "Change" button, so the whole decision stays visible without scrolling back.
 */
export const StepSection = forwardRef<HTMLHeadingElement, Props>(function StepSection(
  { n, title, state, summary, upcomingHint, onChange, changeLabel, children },
  headingRef,
) {
  const id = `step-${n}`;
  return (
    <section className={`step step--${state}`} aria-labelledby={`${id}-title`}>
      <div className="step__head">
        <span className="step__num" aria-hidden="true">
          {state === 'done' ? <Check size={16} strokeWidth={3} /> : n}
        </span>
        <h2 className="step__title" id={`${id}-title`} ref={headingRef} tabIndex={-1}>
          <span className="sr-only">Step {n} of 3: </span>
          {title}
          {state === 'done' && <span className="sr-only"> (done)</span>}
        </h2>
        {state === 'done' && onChange && (
          <button type="button" className="btn btn--text" onClick={onChange} aria-label={changeLabel}>
            Change
          </button>
        )}
      </div>
      {state === 'done' && summary && <div className="step__summary">{summary}</div>}
      {state === 'upcoming' && upcomingHint && <p className="step__summary step__hint">{upcomingHint}</p>}
      {state === 'active' && <div className="step__body reveal">{children}</div>}
    </section>
  );
});
