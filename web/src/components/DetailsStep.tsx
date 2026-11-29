import { forwardRef, useState } from 'react';
import { ArrowRight, CircleAlert, IndianRupee, RefreshCw, ShieldCheck, Undo2, Wand2 } from 'lucide-react';
import type { Service, Slot } from '../api.ts';
import { fmtTime, fmtWhenShort, formatINR } from '../format.ts';
import { suggestEmail, type FieldErrors } from '../validation.ts';
import { Alert, ICON, Spinner } from './ui.tsx';

export type Conflict = { code: string; slot?: Slot; alternatives: Slot[] };
export type SubmitError = { kind: 'retryable' | 'other'; message: string } | null;

type Props = {
  service: Service;
  slot: Slot;
  name: string;
  email: string;
  onName: (v: string) => void;
  onEmail: (v: string) => void;
  errors: FieldErrors;
  onBlurValidate: (field: 'name' | 'email') => void;
  submitting: boolean;
  submitError: SubmitError;
  conflict: Conflict | null;
  onSubmit: () => void;
  onBookAlternative: (slotId: number) => void;
  onSeeAllTimes: () => void;
};

export const DetailsStep = forwardRef<HTMLDivElement, Props>(function DetailsStep(p, alertRef) {
  const [suggestDismissed, setSuggestDismissed] = useState<string | null>(null);
  const suggestion = suggestEmail(p.email);
  const showSuggestion = suggestion && suggestion !== suggestDismissed && !p.errors.email;

  return (
    <form
      className="form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        p.onSubmit();
      }}
      aria-describedby="details-intro"
    >
      <p id="details-intro" className="sr-only">
        Booking {p.service.name} on {fmtWhenShort(p.slot.startsAt)}. Two fields, both required.
      </p>

      {p.conflict && <ConflictPanel ref={alertRef} {...p} conflict={p.conflict} />}

      {p.submitError && (
        <Alert
          ref={alertRef}
          tone="error"
          title={p.submitError.kind === 'retryable' ? 'Your booking didn’t go through yet' : 'We couldn’t book that'}
          actions={
            p.submitError.kind === 'retryable' && (
              <button type="submit" className="btn btn--primary" aria-disabled={p.submitting}>
                {p.submitting ? <Spinner /> : <RefreshCw {...ICON} aria-hidden="true" />}
                Try again
              </button>
            )
          }
        >
          {p.submitError.kind === 'retryable' ? (
            <>
              {p.submitError.message} Your details are still here. Trying again is safe —{' '}
              <strong>you can’t be booked twice</strong>.
            </>
          ) : (
            p.submitError.message
          )}
        </Alert>
      )}

      <div className="fields">
        <div className="field">
          <label className="field__label" htmlFor="name">Your name</label>
          <input
            id="name"
            className="input"
            type="text"
            name="name"
            autoComplete="name"
            autoCapitalize="words"
            enterKeyHint="next"
            maxLength={80}
            value={p.name}
            onChange={(e) => p.onName(e.target.value)}
            onBlur={() => p.onBlurValidate('name')}
            aria-invalid={!!p.errors.name}
            aria-describedby={p.errors.name ? 'name-error' : 'name-hint'}
            required
          />
          {p.errors.name ? (
            <p className="field__error" id="name-error"><CircleAlert size={16} strokeWidth={2} aria-hidden="true" />{p.errors.name}</p>
          ) : (
            <p className="field__hint" id="name-hint">So the technician knows who to expect.</p>
          )}
        </div>

        <div className="field">
          <label className="field__label" htmlFor="email">Email</label>
          <input
            id="email"
            className="input"
            type="email"
            name="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="done"
            maxLength={254}
            value={p.email}
            onChange={(e) => p.onEmail(e.target.value)}
            onBlur={() => p.onBlurValidate('email')}
            aria-invalid={!!p.errors.email}
            aria-describedby={[p.errors.email ? 'email-error' : 'email-hint', showSuggestion ? 'email-suggest' : ''].filter(Boolean).join(' ')}
            required
          />
          {p.errors.email ? (
            <p className="field__error" id="email-error"><CircleAlert size={16} strokeWidth={2} aria-hidden="true" />{p.errors.email}</p>
          ) : (
            <p className="field__hint" id="email-hint">Only used about this booking. No marketing, no account.</p>
          )}
          {showSuggestion && (
            <button
              type="button"
              className="suggest"
              id="email-suggest"
              onClick={() => {
                p.onEmail(suggestion);
                setSuggestDismissed(suggestion);
              }}
            >
              <Wand2 size={15} strokeWidth={2} aria-hidden="true" />
              Did you mean <strong>{suggestion}</strong>?
            </button>
          )}
        </div>
      </div>

      {/* While the chosen time is unavailable, the only actions are the recovery ones in the panel above. */}
      {!p.conflict && <div className="submit-row">
        <button
          type="submit"
          className="btn btn--primary btn--lg btn--block"
          aria-disabled={p.submitting}
          data-testid="confirm-booking"
        >
          {p.submitting ? (
            <><Spinner /> Confirming your booking…</>
          ) : (
            <>Confirm booking · {fmtTime(p.slot.startsAt)}<ArrowRight size={18} strokeWidth={2.25} aria-hidden="true" /></>
          )}
        </button>
        <p className="fineprint">
          <span><IndianRupee size={14} strokeWidth={2} aria-hidden="true" />No payment now — {formatINR(p.service.pricePaise)} at the shop</span>
          <span><Undo2 size={14} strokeWidth={2} aria-hidden="true" />Free cancellation until it starts</span>
          <span><ShieldCheck size={14} strokeWidth={2} aria-hidden="true" />Private link to manage it</span>
        </p>
      </div>}
    </form>
  );
});

const ConflictPanel = forwardRef<HTMLDivElement, Props & { conflict: Conflict }>(function ConflictPanel(
  { conflict, onBookAlternative, onSeeAllTimes, submitting },
  ref,
) {
  const takenLabel = conflict.slot ? fmtWhenShort(conflict.slot.startsAt) : 'That time';
  const title =
    conflict.code === 'slot_in_past'
      ? `${takenLabel} has already started`
      : `${takenLabel} was just booked by someone else`;
  return (
    <Alert
      ref={ref}
      tone="warning"
      title={title}
      actions={
        <>
          {conflict.alternatives.map((alt) => (
            <button
              key={alt.id}
              type="button"
              className="btn btn--primary"
              onClick={() => onBookAlternative(alt.id)}
              aria-disabled={submitting}
              data-testid={`alt-${alt.id}`}
            >
              Book {fmtWhenShort(alt.startsAt)} instead
            </button>
          ))}
          <button type="button" className="btn btn--outline" onClick={onSeeAllTimes}>
            See all times
          </button>
        </>
      }
    >
      {conflict.alternatives.length > 0 ? (
        <>Nothing was booked for you. Your name and email are saved — pick one of the nearest open times and we’ll book it straight away.</>
      ) : (
        <>Nothing was booked for you, and every other time is now taken. Your details are saved — check all times again shortly; cancellations free up slots.</>
      )}
    </Alert>
  );
});
