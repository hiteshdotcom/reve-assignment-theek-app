import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, Bookmark, BookmarkCheck, CalendarPlus, CircleCheck, CircleX, Clock3, Copy, Check, LinkIcon, Lock, RefreshCw,
  SearchX, TriangleAlert,
} from 'lucide-react';
import { forgetBooking, saveBooking, useSaved } from '../saved.ts';
import { ApiError, api, type Booking } from '../api.ts';
import { SHOP, fmtDayLong, fmtRange, fmtTime, formatINR, localTimeHint, relativeDay } from '../format.ts';
import { navigate } from '../router.ts';
import { announce } from '../announce.ts';
import { downloadIcs } from '../calendar.ts';
import { Alert, ICON, Skeleton, Spinner, StateBlock } from '../components/ui.tsx';

type View =
  | { state: 'loading' }
  | { state: 'not_found' }
  | { state: 'error' }
  | { state: 'ready'; booking: Booking };

export function ManagePage({ token }: { token: string }) {
  const nav = (window.history.state ?? {}) as { justBooked?: boolean; booking?: Booking };
  const [justBooked] = useState(() => !!nav.justBooked);
  const [view, setView] = useState<View>(() => (nav.booking ? { state: 'ready', booking: nav.booking } : { state: 'loading' }));
  const headingRef = useRef<HTMLHeadingElement>(null);

  const load = useCallback(() => {
    setView((v) => (v.state === 'ready' ? v : { state: 'loading' }));
    api.booking(token).then(
      (r) => setView({ state: 'ready', booking: r.booking }),
      (e) => setView(e instanceof ApiError && e.status === 404 ? { state: 'not_found' } : { state: 'error' }),
    );
  }, [token]);

  useEffect(() => {
    load();
    // A reload should read as "your booking", not "you just booked" — drop the one-time flag.
    if (nav.justBooked) window.history.replaceState(null, '');
    headingRef.current?.focus();
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (view.state === 'ready' && justBooked) {
      announce(`Booking confirmed for ${fmtDayLong(view.booking.slot.startsAt)} at ${fmtTime(view.booking.slot.startsAt)}.`);
    }
  }, [view.state]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (view.state !== 'ready') return;
    const b = view.booking;
    document.title = `${b.status === 'cancelled' ? 'Cancelled' : 'Booked'}: ${fmtDayLong(b.slot.startsAt)} · Theek`;
    return () => {
      document.title = 'Book a repair · Theek Repair Studio';
    };
  }, [view]);

  return (
    <main id="main" className="page page--narrow manage">
      <p style={{ marginBottom: 16 }}>
        <a
          className="btn btn--text"
          href="/book"
          style={{ paddingLeft: 0 }}
          onClick={(e) => {
            e.preventDefault();
            navigate('/book');
          }}
        >
          <ArrowLeft size={16} strokeWidth={2} aria-hidden="true" /> Book another repair
        </a>
      </p>
      {view.state === 'loading' && (
        <div className="card" aria-busy="true" aria-label="Loading your booking">
          <h1 className="sr-only" ref={headingRef} tabIndex={-1}>Loading your booking</h1>
          <Skeleton height={48} style={{ borderRadius: '16px 16px 0 0' }} />
          <div className="ticket__main">
            <Skeleton height={18} width={140} style={{ marginBottom: 12 }} />
            <Skeleton height={40} width="80%" style={{ marginBottom: 12 }} />
            <Skeleton height={20} width="50%" style={{ marginBottom: 32 }} />
            <Skeleton height={140} />
          </div>
        </div>
      )}
      {view.state === 'not_found' && (
        <StateBlock
          icon={<SearchX size={26} />}
          title="This link doesn’t match a booking"
          body={
            <>
              Private links are long and case-sensitive, so a missing character breaks them. Open the link exactly as
              you saved it, or check the calendar entry you added. If you can’t find it, you can book again.
            </>
          }
          action={<button type="button" className="btn btn--primary" onClick={() => navigate('/book')}>Book a repair</button>}
        />
      )}
      {view.state === 'error' && (
        <StateBlock
          tone="error"
          icon={<TriangleAlert size={26} />}
          title="We couldn’t load your booking"
          body="This is usually a brief connection problem. Your booking itself is not affected."
          action={<button type="button" className="btn btn--outline" onClick={load}><RefreshCw {...ICON} aria-hidden="true" />Try again</button>}
        />
      )}
      {view.state === 'ready' && (
        <BookingDetails
          booking={view.booking}
          token={token}
          justBooked={justBooked}
          headingRef={headingRef}
          onChange={(b) => setView({ state: 'ready', booking: b })}
        />
      )}
    </main>
  );
}

function BookingDetails({
  booking: b, token, justBooked, headingRef, onChange,
}: {
  booking: Booking;
  token: string;
  justBooked: boolean;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onChange: (b: Booking) => void;
}) {
  const manageUrl = `${window.location.origin}/b/${token}`;
  const cancelled = b.status === 'cancelled';
  const past = !cancelled && b.isPast;
  const rel = relativeDay(b.slot.startsAt);
  const local = localTimeHint(b.slot.startsAt);

  const band = cancelled
    ? { cls: 'cancelled', icon: <CircleX size={20} strokeWidth={2.25} aria-hidden="true" />, text: 'Booking cancelled' }
    : past
      ? { cls: 'past', icon: <Clock3 size={20} strokeWidth={2.25} aria-hidden="true" />, text: 'This appointment has passed' }
      : {
          cls: 'confirmed',
          icon: justBooked ? <AnimatedCheck /> : <CircleCheck size={20} strokeWidth={2.25} aria-hidden="true" />,
          text: 'Booking confirmed',
        };

  const kicker = cancelled ? 'You don’t need to come in.' : past ? 'Thanks for visiting.' : justBooked ? 'You’re booked. See you soon.' : 'Your appointment';

  return (
    <>
      {justBooked && !cancelled && !past && <Confetti />}
      <article className="card ticket" aria-labelledby="booking-heading">
        <div className={`ticket__band ticket__band--${band.cls}`} data-testid="booking-status">
          {band.icon}
          <span>{band.text}</span>
          <span className="ref" aria-label={`Booking reference ${b.reference.split('').join(' ')}`}>{b.reference}</span>
        </div>
        <div className="ticket__main">
          <p className="ticket__kicker">{kicker}</p>
          <h1 id="booking-heading" ref={headingRef} tabIndex={-1} className={`ticket__when ${cancelled ? 'ticket__when--struck' : ''}`}>
            {fmtDayLong(b.slot.startsAt)}
          </h1>
          <p className="ticket__time tnum">
            {fmtRange(b.slot.startsAt, b.slot.endsAt)} <span style={{ fontWeight: 600 }}>IST</span>
            {rel && !cancelled && <span className="chip" style={{ marginLeft: 10, verticalAlign: 'middle' }}>{rel}</span>}
          </p>
          {!cancelled && local && <p className="ticket__lede ticket__lede--local">That’s {local} on your device.</p>}
          <p className="ticket__lede">
            {cancelled
              ? `Cancelled — this time has been released for other customers. Nothing to pay.`
              : `${b.service.name} with our technician · ${b.durationMin} minutes`}
          </p>

          <div className="ticket__perf" aria-hidden="true" />

          <dl className="details">
            <div><dt>Service</dt><dd>{b.service.name}</dd></div>
            <div>
              <dt>Fee</dt>
              <dd>
                {formatINR(b.pricePaise)} diagnosis fee
                <small>{cancelled ? 'Not charged — booking cancelled.' : 'Paid at the shop. The repair itself is quoted separately, before any work.'}</small>
              </dd>
            </div>
            <div><dt>Where</dt><dd>{SHOP.name}<small>{SHOP.address}</small></dd></div>
            <div><dt>Name</dt><dd>{b.customer.name}</dd></div>
            <div><dt>Email</dt><dd>{b.customer.email}</dd></div>
          </dl>
        </div>
      </article>

      {!cancelled && !past && (
        <>
          <section className="card section" aria-labelledby="next-heading">
            <h2 className="section__title" id="next-heading">What happens next</h2>
            <ol className="next-steps">
              <li><span><strong>Save this page — it’s your booking.</strong>Copy the link or add it to your calendar below. It’s the only way back here, since there’s no account.</span></li>
              <li><span><strong>Bring your device and its charger.</strong>Back up what you can, and have your passcode ready so we can run the tests.</span></li>
              <li><span><strong>Get a written quote.</strong>After the {b.durationMin}-minute check, you pay the {formatINR(b.pricePaise)} fee and decide on the repair. Nothing is fixed without your OK.</span></li>
            </ol>
          </section>
          <KeepLink booking={b} manageUrl={manageUrl} token={token} />
          <CancelZone booking={b} token={token} onCancelled={onChange} headingRef={headingRef} />
        </>
      )}

      {cancelled && (
        <section className="card section" aria-labelledby="rebook-heading">
          <h2 className="section__title" id="rebook-heading">Still need a repair?</h2>
          <p style={{ color: 'var(--dd-graphite-2)', marginBottom: 16 }}>Book a new time whenever you’re ready — it takes under a minute.</p>
          <button type="button" className="btn btn--primary" onClick={() => navigate('/book')}>Book a new time</button>
        </section>
      )}
    </>
  );
}

/** One-off celebratory burst on a fresh confirmation. Decorative only; off under reduced motion. */
const CONFETTI_COLOURS = ["#e30047", "#7c3aed", "#f59e0b", "#0d9488", "#0284c7", "#65a30d"];
function Confetti() {
  const [show, setShow] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setShow(false), 3600);
    return () => clearTimeout(t);
  }, []);
  if (!show) return null;
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: 36 }, (_, i) => {
        const x = ((i * 37) % 100) - 50; // spread across -50..50 vw-ish units
        const style = {
          "--x": `${x * 1.1}vw`,
          "--r": `${(i * 47) % 360}deg`,
          "--d": `${(i % 9) * 70}ms`,
          "--h": `${55 + ((i * 13) % 35)}vh`,
          "--c": CONFETTI_COLOURS[i % CONFETTI_COLOURS.length],
        } as React.CSSProperties;
        return <span key={i} className={i % 3 === 0 ? "confetti__dot" : undefined} style={style} />;
      })}
    </div>
  );
}

function AnimatedCheck() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="check-draw">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2.25" />
      <path d="M7.5 12.5l3 3 6-6.5" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The one small interaction: make the private link impossible to lose. */
function KeepLink({ booking, manageUrl, token }: { booking: Booking; manageUrl: string; token: string }) {
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [added, setAdded] = useState(false);
  const isSaved = useSaved().some((s) => s.token === token);

  async function copy() {
    try {
      await navigator.clipboard.writeText(manageUrl);
      setCopied('copied');
      announce('Private link copied.');
    } catch {
      setCopied('failed');
    }
    setTimeout(() => setCopied('idle'), 2500);
  }

  return (
    <section className="card section" aria-labelledby="keep-heading">
      <h2 className="section__title" id="keep-heading">Keep this link</h2>
      <div className="keeper">
        <p className="keeper__text">
          <Lock size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>
            <strong>This page is your private booking link.</strong> Anyone who has it can see these details and cancel the
            booking, so share it only with people you trust.
          </span>
        </p>
        <div className="actions">
          <button type="button" className="btn btn--outline" onClick={copy} data-testid="copy-link">
            {copied === 'copied' ? <Check {...ICON} className="copied" aria-hidden="true" /> : <Copy {...ICON} aria-hidden="true" />}
            <span className={copied === 'copied' ? 'copied' : ''}>{copied === 'copied' ? 'Link copied' : 'Copy private link'}</span>
          </button>
          <button
            type="button"
            className="btn btn--outline"
            onClick={() => {
              downloadIcs(booking, manageUrl);
              setAdded(true);
              announce('Calendar file downloaded.');
            }}
          >
            {added ? <Check {...ICON} className="copied" aria-hidden="true" /> : <CalendarPlus {...ICON} aria-hidden="true" />}
            {added ? 'Calendar file saved' : 'Add to calendar'}
          </button>
          {!isSaved && (
            <button
              type="button"
              className="btn btn--outline"
              data-testid="save-device"
              onClick={() => {
                saveBooking(token, booking);
                announce('Saved on this device. You’ll find it on the home page.');
              }}
            >
              <Bookmark {...ICON} aria-hidden="true" /> Save on this device
            </button>
          )}
        </div>
        {isSaved ? (
          <p className="saved-note" data-testid="saved-note">
            <BookmarkCheck size={18} strokeWidth={2} aria-hidden="true" />
            <span><strong>Saved on this device.</strong> It’s listed on the home page of this browser.</span>
            <button
              type="button"
              className="btn btn--text btn--sm"
              aria-label="Remove from this device"
              onClick={() => {
                forgetBooking(token);
                announce('Removed from this device. The booking itself is unchanged.');
              }}
            >
              Remove
            </button>
          </p>
        ) : (
          <p className="field__hint keeper__note">
            Saving lists this booking on the home page of this browser. Skip it on a shared computer.
          </p>
        )}
        {copied === 'failed' && (
          <p className="field__hint" role="status">
            <LinkIcon size={14} aria-hidden="true" /> Couldn’t copy automatically — bookmark this page or copy the address bar.
          </p>
        )}
      </div>
    </section>
  );
}

function CancelZone({
  booking, token, onCancelled, headingRef,
}: {
  booking: Booking;
  token: string;
  onCancelled: (b: Booking) => void;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const keepRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open() {
    setError(null);
    dialogRef.current?.showModal();
    keepRef.current?.focus(); // the safe choice is the default
  }

  async function confirmCancel() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.cancel(token);
      dialogRef.current?.close();
      onCancelled(r.booking);
      announce(`Booking cancelled. The ${fmtTime(booking.slot.startsAt)} time is now free for someone else.`);
      requestAnimationFrame(() => headingRef.current?.focus());
    } catch (e) {
      const err = e instanceof ApiError ? e : null;
      if (err?.code === 'appointment_started') {
        setError('This appointment has already started, so it can’t be cancelled online.');
      } else {
        setError('We couldn’t cancel just now — your booking is unchanged. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  const when = `${relativeDay(booking.slot.startsAt) ?? fmtDayLong(booking.slot.startsAt)} at ${fmtTime(booking.slot.startsAt)}`;

  return (
    <section className="card section" aria-labelledby="cancel-heading">
      <h2 className="sr-only" id="cancel-heading">Cancel this booking</h2>
      <div className="cancel-zone">
        <p>
          <strong>Can’t make it?</strong>
          Cancel free, any time before it starts. The time opens up for someone else straight away.
        </p>
        <button type="button" className="btn btn--danger-outline" onClick={open} data-testid="cancel-booking">
          Cancel booking
        </button>
      </div>

      <dialog
        ref={dialogRef}
        className="dialog"
        aria-labelledby="cancel-title"
        aria-describedby="cancel-desc"
        onClose={() => setError(null)}
      >
        <div className="dialog__body">
          <h2 className="dialog__title" id="cancel-title">Cancel your {when} booking?</h2>
          <p className="dialog__text" id="cancel-desc">
            There’s no fee. The time is released immediately, so someone else may book it — you can always book a new time.
          </p>
          {error && <div style={{ marginTop: 16 }}><Alert tone="error" title={error} /></div>}
          <div className="dialog__actions">
            <button type="button" className="btn btn--outline" ref={keepRef} onClick={() => dialogRef.current?.close()}>
              Keep my booking
            </button>
            <button type="button" className="btn btn--danger" onClick={confirmCancel} aria-disabled={busy} data-testid="confirm-cancel">
              {busy ? <><Spinner /> Cancelling…</> : 'Yes, cancel it'}
            </button>
          </div>
        </div>
      </dialog>
    </section>
  );
}
