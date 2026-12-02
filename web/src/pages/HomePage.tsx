import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ArrowRight, BadgeCheck, BatteryLow, BookmarkCheck, CalendarCheck, CalendarClock, ChevronDown, Clock, Droplets,
  FileText, Keyboard, Laptop, PlugZap, Power, RefreshCw, ShieldCheck, Smartphone, Snail, Sparkles, Thermometer,
  Trash2, Undo2, Wallet, Wrench, Zap,
} from 'lucide-react';
import { ApiError, api, type Booking, type Service, type Slot } from '../api.ts';
import { SHOP, dayKey, fmtDay, fmtDayLong, fmtDayRel, fmtRange, fmtTime, fmtWhenShort, formatINR, relativeDay } from '../format.ts';
import { navigate } from '../router.ts';
import { announce, prefersReducedMotion } from '../announce.ts';
import { forgetBooking, useSaved, type SavedBooking } from '../saved.ts';
import { Link } from '../components/Chrome.tsx';
import { ICON, Skeleton } from '../components/ui.tsx';
import type { Load } from './BookPage.tsx';

type ServiceId = 'phone-diagnosis' | 'laptop-diagnosis';

/** Plain-language problems, each mapped to the diagnosis that covers it. */
const SYMPTOMS: Array<{ label: string; hint: string; service: ServiceId; icon: typeof Smartphone; hue: string }> = [
  { label: 'Cracked screen', hint: 'Phone', service: 'phone-diagnosis', icon: Smartphone, hue: 'crimson' },
  { label: 'Won’t charge', hint: 'Phone', service: 'phone-diagnosis', icon: PlugZap, hue: 'amber' },
  { label: 'Battery drains fast', hint: 'Phone', service: 'phone-diagnosis', icon: BatteryLow, hue: 'lime' },
  { label: 'Water damage', hint: 'Phone', service: 'phone-diagnosis', icon: Droplets, hue: 'sky' },
  { label: 'Slow or freezing', hint: 'Laptop', service: 'laptop-diagnosis', icon: Snail, hue: 'violet' },
  { label: 'Overheating', hint: 'Laptop', service: 'laptop-diagnosis', icon: Thermometer, hue: 'orange' },
  { label: 'Won’t turn on', hint: 'Laptop', service: 'laptop-diagnosis', icon: Power, hue: 'teal' },
  { label: 'Keyboard or hinge', hint: 'Laptop', service: 'laptop-diagnosis', icon: Keyboard, hue: 'indigo' },
];

const FAQ: Array<{ q: string; a: string }> = [
  {
    q: 'What does the diagnosis fee cover?',
    a: 'A 30-minute check by our technician: hardware and software tests for your device, and a written quote for the repair. The fee is fixed — ₹299 for phones, ₹499 for laptops — and it is not the repair price.',
  },
  {
    q: 'Do I pay anything now?',
    a: 'No. Booking is free and takes under a minute. You pay the diagnosis fee at the shop after the check, and nothing is repaired without your OK.',
  },
  {
    q: 'How do I cancel or change my booking?',
    a: 'Open your private booking link and tap Cancel booking — free, any time before it starts. The time is released straight away, and you can book a new one whenever you like.',
  },
  {
    q: 'What if someone books my time while I’m filling in my details?',
    a: 'Only one person can ever hold a time. If it goes while you’re booking, we tell you straight away, keep your name and email, and offer the nearest open times in one tap.',
  },
  {
    q: 'Do I need an account?',
    a: 'No account and no password. After booking you get a private link — that link is your booking. You can add it to your calendar or save it on this device.',
  },
  {
    q: 'What should I bring?',
    a: 'Your device, its charger, and your passcode so we can run the tests. Back up what you can beforehand.',
  },
];

export function HomePage() {
  const [services, setServices] = useState<Load<Service[]>>({ state: 'loading' });
  const [slots, setSlots] = useState<Load<Slot[]>>({ state: 'loading' });

  const loadServices = useCallback(() => {
    setServices({ state: 'loading' });
    api.services().then((r) => setServices({ state: 'ready', data: r.services }), () => setServices({ state: 'error' }));
  }, []);
  const loadSlots = useCallback(() => {
    setSlots((s) => (s.state === 'ready' ? s : { state: 'loading' }));
    api.slots().then((r) => setSlots({ state: 'ready', data: r.slots }), () => setSlots((s) => (s.state === 'ready' ? s : { state: 'error' })));
  }, []);

  useEffect(() => {
    loadServices();
    loadSlots();
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadSlots();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadServices, loadSlots]);

  useEffect(() => {
    document.title = 'Theek Repair Studio · Phone & laptop repair, booked in a minute';
    return () => {
      document.title = 'Book a repair · Theek Repair Studio';
    };
  }, []);

  const open = slots.state === 'ready' ? slots.data.filter((s) => s.available) : [];
  const rootRef = useReveal();

  return (
    <main id="main" className="home" ref={rootRef}>
      <div className="scroll-progress" aria-hidden="true" />
      <Hero slots={slots} open={open} />
      <div className="home__body">
        <SavedBookings />
        <Symptoms />
        <Services services={services} onRetry={loadServices} />
        <Availability slots={slots} onRetry={loadSlots} />
        <HowItWorks />
        <Promises />
        <Faq />
        <FinalCta open={open} />
      </div>
    </main>
  );
}

/* ---------------------------------------------------------------- Scroll reveal */

/**
 * Fades sections up as they scroll into view (once). Anything marked `data-reveal` takes part;
 * `--i` on an element staggers it. Content stays fully visible when JS is slow, when
 * IntersectionObserver is missing, or when the visitor prefers reduced motion.
 */
function useReveal() {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || !('IntersectionObserver' in window) || prefersReducedMotion()) return;
    root.classList.add('home--reveal');
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add('is-in');
          io.unobserve(e.target);
        }
      },
      { rootMargin: '0px 0px -6% 0px', threshold: 0.1 },
    );
    const observe = () => root.querySelectorAll('[data-reveal]:not(.is-in)').forEach((el) => io.observe(el));
    observe();
    // Sections that render after data arrives (services, times, saved bookings) join in too.
    const mo = new MutationObserver(observe);
    mo.observe(root, { childList: true, subtree: true });
    return () => {
      io.disconnect();
      mo.disconnect();
      root.classList.remove('home--reveal');
    };
  }, []);
  return ref;
}

const stagger = (i: number) => ({ '--i': i }) as CSSProperties;

/* ---------------------------------------------------------------- Hero */

const ROTATING = ['Broken phone?', 'Cracked screen?', 'Dead battery?', 'Slow laptop?', 'Won’t charge?'];

function Hero({ slots, open }: { slots: Load<Slot[]>; open: Slot[] }) {
  const next = open[0];
  return (
    <section className="hero-x" aria-labelledby="home-title">
      <div className="hero-x__bg" aria-hidden="true">
        <span className="blob blob--1" />
        <span className="blob blob--2" />
        <span className="blob blob--3" />
        <span className="hero-x__grid" />
        <span className="floaty floaty--1"><Smartphone size={34} strokeWidth={1.5} /></span>
        <span className="floaty floaty--2"><Laptop size={40} strokeWidth={1.5} /></span>
        <span className="floaty floaty--3"><Wrench size={28} strokeWidth={1.5} /></span>
        <span className="floaty floaty--4"><BatteryLow size={30} strokeWidth={1.5} /></span>
        <span className="floaty floaty--5"><Sparkles size={24} strokeWidth={1.5} /></span>
      </div>
      <div className="hero-x__inner">
        <div className="hero-x__copy">
          <p className="live-pill" data-testid="next-open" role="status">
            <span className={`live-pill__dot ${slots.state === 'ready' && next ? 'live-pill__dot--on' : ''}`} aria-hidden="true" />
            {slots.state === 'loading' && 'Checking today’s open times…'}
            {slots.state === 'error' && 'Live times are unavailable right now'}
            {slots.state === 'ready' && (next ? <>Next open: <strong>{fmtWhenShort(next.startsAt)} IST</strong></> : 'Fully booked for the next three days')}
          </p>
          <h1 id="home-title" className="hero-x__title">
            <span className="sr-only">Broken phone or laptop? </span>
            <span className="rotator" aria-hidden="true">
              {ROTATING.map((w, i) => <span key={w} style={stagger(i)}>{w}</span>)}
            </span>{' '}
            <span className="hero-x__accent">Booked in a minute.</span>
          </h1>
          <p className="hero-x__lede">
            Tell us what’s wrong, pick a time that’s actually free, and leave just your name and email. A fixed-fee
            check by a real technician — no account, nothing to pay now.
          </p>
          <div className="hero-x__ctas">
            <Link to="/book" className="btn btn--glow btn--lg" testId="hero-book">
              Book a diagnosis <ArrowRight size={20} strokeWidth={2.25} aria-hidden="true" />
            </Link>
            <a href="#availability" className="btn btn--glass btn--lg">
              <CalendarClock size={20} strokeWidth={2} aria-hidden="true" /> See open times
            </a>
          </div>
          <ul className="hero-x__facts" aria-label="At a glance">
            <li><strong>₹299</strong><span>phone check</span></li>
            <li><strong>30 min</strong><span>per diagnosis</span></li>
            <li><strong>₹0</strong><span>to cancel</span></li>
          </ul>
        </div>

        <QuickPick slots={slots} open={open} />
      </div>
    </section>
  );
}

/** Glassy card with the next few open times — one tap opens the booking with that time chosen. */
function QuickPick({ slots, open }: { slots: Load<Slot[]>; open: Slot[] }) {
  return (
    <aside className="quick" aria-labelledby="quick-title">
      <div className="quick__head">
        <span className="quick__icon" aria-hidden="true"><Zap size={18} strokeWidth={2.25} /></span>
        <div>
          <h2 id="quick-title" className="quick__title">Soonest open times</h2>
          <p className="quick__sub">Times in IST · tap one to start</p>
        </div>
      </div>
      {slots.state === 'loading' && (
        <div className="quick__list" aria-busy="true" aria-label="Loading open times">
          {[0, 1, 2].map((i) => <Skeleton key={i} height={56} style={{ borderRadius: 12, opacity: 0.35 }} />)}
        </div>
      )}
      {slots.state === 'error' && <p className="quick__empty">We couldn’t load times. You can still start a booking.</p>}
      {slots.state === 'ready' && open.length === 0 && (
        <p className="quick__empty">Every time is taken for now. Cancellations free up times — check back soon.</p>
      )}
      {slots.state === 'ready' && open.length > 0 && (
        <ul className="quick__list">
          {open.slice(0, 3).map((s) => (
            <li key={s.id}>
              <Link to={`/book?slot=${s.id}`} className="quick__slot" testId={`quick-slot-${s.id}`}>
                <span className="sr-only">Book </span>
                <span className="quick__day">{relativeDay(s.startsAt) ?? fmtDay(s.startsAt).split(',')[0]}<small>{fmtDay(s.startsAt).split(', ')[1]}</small></span>
                <span className="quick__time tnum">{fmtTime(s.startsAt)}</span><span className="sr-only"> IST</span>
                <ArrowRight size={18} strokeWidth={2.25} aria-hidden="true" className="quick__go" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="quick__foot">
        <BadgeCheck size={16} strokeWidth={2} aria-hidden="true" /> {slots.state === 'ready' ? `${open.length} of ${slots.data.length} times still open` : 'One technician · one booking per time'}
      </p>
    </aside>
  );
}

/* ---------------------------------------------------------------- Saved bookings (opt-in) */

type SavedState = { state: 'loading' } | { state: 'ready'; booking: Booking } | { state: 'missing' } | { state: 'error' };

function SavedBookings() {
  const saved = useSaved();
  if (saved.length === 0) return null;
  const sorted = [...saved].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return (
    <section className="h-section saved" aria-labelledby="saved-title" data-testid="saved-bookings">
      <div className="h-section__head h-section__head--left" data-reveal>
        <span className="kicker kicker--green"><BookmarkCheck size={16} strokeWidth={2.25} aria-hidden="true" /> Saved on this device</span>
        <h2 id="saved-title" className="h-section__title">Your bookings</h2>
      </div>
      <ul className="saved__list">
        {sorted.map((s) => <SavedCard key={s.token} saved={s} />)}
      </ul>
    </section>
  );
}

function SavedCard({ saved }: { saved: SavedBooking }) {
  const [view, setView] = useState<SavedState>({ state: 'loading' });
  useEffect(() => {
    let live = true;
    api.booking(saved.token).then(
      (r) => live && setView({ state: 'ready', booking: r.booking }),
      (e) => live && setView(e instanceof ApiError && e.status === 404 ? { state: 'missing' } : { state: 'error' }),
    );
    return () => {
      live = false;
    };
  }, [saved.token]);

  const b = view.state === 'ready' ? view.booking : null;
  const status = !b
    ? view.state === 'missing' ? { cls: 'gone', text: 'Link no longer works' } : view.state === 'error' ? { cls: 'muted', text: 'Status unavailable' } : { cls: 'muted', text: 'Checking…' }
    : b.status === 'cancelled' ? { cls: 'cancelled', text: 'Cancelled' } : b.isPast ? { cls: 'muted', text: 'Passed' } : { cls: 'confirmed', text: 'Confirmed' };

  return (
    <li className={`saved__card saved__card--${status.cls}`} data-reveal data-testid={`saved-${saved.reference}`}>
      <div className="saved__date" aria-hidden="true">
        <span>{fmtDay(saved.startsAt).split(', ')[0]}</span>
        <strong>{fmtDay(saved.startsAt).split(', ')[1]?.split(' ')[0]}</strong>
        <span>{fmtDay(saved.startsAt).split(' ').pop()}</span>
      </div>
      <div className="saved__main">
        <p className="saved__title">{saved.serviceName}</p>
        <p className={`saved__when tnum ${b?.status === 'cancelled' ? 'saved__when--struck' : ''}`}>
          {fmtDayRel(saved.startsAt)} · {fmtRange(saved.startsAt, saved.endsAt)} IST
        </p>
        <p className="saved__meta">
          <span className={`status-pill status-pill--${status.cls}`} data-testid="saved-status">{status.text}</span>
          <span className="saved__ref">Ref {saved.reference}</span>
        </p>
      </div>
      <div className="saved__actions">
        {view.state !== 'missing' && (
          <Link to={`/b/${saved.token}`} className="btn btn--outline btn--sm" aria-label={`Open booking ${saved.reference}`}>
            Open <ArrowRight size={16} strokeWidth={2.25} aria-hidden="true" />
          </Link>
        )}
        <button
          type="button"
          className="btn btn--text btn--sm"
          aria-label={`Remove booking ${saved.reference} from this device`}
          onClick={() => {
            forgetBooking(saved.token);
            announce(`Booking ${saved.reference} removed from this device. The booking itself is unchanged.`);
          }}
        >
          <Trash2 size={16} strokeWidth={2} aria-hidden="true" /> Remove
        </button>
      </div>
    </li>
  );
}

/* ---------------------------------------------------------------- Symptoms */

function Symptoms() {
  return (
    <section className="h-section" aria-labelledby="symptoms-title">
      <div className="h-section__head" data-reveal>
        <span className="kicker kicker--crimson"><Sparkles size={16} strokeWidth={2.25} aria-hidden="true" /> Start here</span>
        <h2 id="symptoms-title" className="h-section__title">What’s going wrong?</h2>
        <p className="h-section__lede">Tap the problem that sounds closest — we’ll pick the right check for you.</p>
      </div>
      <ul className="symptoms">
        {SYMPTOMS.map(({ label, hint, service, icon: Icon, hue }, i) => (
          <li key={label} data-reveal style={stagger(i)}>
            <Link to={`/book?service=${service}`} className={`symptom symptom--${hue}`} testId={`symptom-${label}`}>
              <span className="symptom__icon" aria-hidden="true"><Icon size={22} strokeWidth={2} /></span>
              <span className="symptom__label">{label}</span>
              <span className="symptom__hint">{hint}<span className="sr-only"> diagnosis</span> <ArrowRight size={14} strokeWidth={2.5} aria-hidden="true" /></span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ---------------------------------------------------------------- Services */

const SERVICE_LOOK: Record<string, { icon: typeof Smartphone; cls: string; tag: string }> = {
  'phone-diagnosis': { icon: Smartphone, cls: 'svc--phone', tag: 'Screen · battery · charging' },
  'laptop-diagnosis': { icon: Laptop, cls: 'svc--laptop', tag: 'Speed · heat · power' },
};

function Services({ services, onRetry }: { services: Load<Service[]>; onRetry: () => void }) {
  return (
    <section className="h-section" aria-labelledby="services-title" id="services">
      <div className="h-section__head" data-reveal>
        <span className="kicker kicker--violet"><Wallet size={16} strokeWidth={2.25} aria-hidden="true" /> Fixed, upfront prices</span>
        <h2 id="services-title" className="h-section__title">Two checks. One honest price each.</h2>
        <p className="h-section__lede">The fee pays for finding the fault. You get a written quote and decide on the repair after.</p>
      </div>
      {services.state === 'loading' && (
        <div className="svcs" aria-busy="true" aria-label="Loading services">
          <Skeleton height={320} style={{ borderRadius: 24 }} />
          <Skeleton height={320} style={{ borderRadius: 24 }} />
        </div>
      )}
      {services.state === 'error' && (
        <div className="h-error" role="alert">
          <p>We couldn’t load the services just now.</p>
          <button type="button" className="btn btn--outline" onClick={onRetry}><RefreshCw {...ICON} aria-hidden="true" />Try again</button>
        </div>
      )}
      {services.state === 'ready' && (
        <div className="svcs">
          {services.data.map((s, i) => {
            const look = SERVICE_LOOK[s.id] ?? SERVICE_LOOK['phone-diagnosis'];
            const Icon = look.icon;
            return (
              <article key={s.id} className={`svc ${look.cls}`} data-reveal style={stagger(i)} aria-labelledby={`svc-${s.id}`} data-testid={`home-service-${s.id}`}>
                <div className="svc__top">
                  <span className="svc__icon" aria-hidden="true"><Icon size={28} strokeWidth={1.75} /></span>
                  <span className="svc__tag">{look.tag}</span>
                </div>
                <h3 id={`svc-${s.id}`} className="svc__name">{s.name}</h3>
                <p className="svc__price">
                  <span className="svc__amount">{formatINR(s.pricePaise)}</span>
                  <span className="svc__per">diagnosis fee · <Clock size={14} strokeWidth={2.25} aria-hidden="true" /> {s.durationMin} min</span>
                </p>
                <p className="svc__summary">{s.summary}</p>
                <ul className="svc__includes">
                  {s.includes.map((i) => <li key={i}><BadgeCheck size={17} strokeWidth={2} aria-hidden="true" />{i}</li>)}
                </ul>
                <Link to={`/book?service=${s.id}`} className="btn btn--white btn--block" testId={`home-book-${s.id}`}>
                  Book {s.name.toLowerCase()} <ArrowRight size={18} strokeWidth={2.25} aria-hidden="true" />
                </Link>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- Availability */

function Availability({ slots, onRetry }: { slots: Load<Slot[]>; onRetry: () => void }) {
  const days = useMemo(() => {
    if (slots.state !== 'ready') return [];
    const map = new Map<string, Slot[]>();
    for (const s of slots.data) {
      const k = dayKey(s.startsAt);
      map.set(k, [...(map.get(k) ?? []), s]);
    }
    return [...map.values()];
  }, [slots]);

  return (
    <section className="h-section avail" aria-labelledby="availability-title" id="availability">
      <div className="h-section__head" data-reveal>
        <span className="kicker kicker--teal"><CalendarClock size={16} strokeWidth={2.25} aria-hidden="true" /> Live availability</span>
        <h2 id="availability-title" className="h-section__title">Open times for the next three days</h2>
        <p className="h-section__lede">Real availability, straight from the shop’s calendar. All times are India time (IST).</p>
      </div>
      {slots.state === 'loading' && (
        <div className="avail__days" aria-busy="true" aria-label="Loading open times">
          {[0, 1, 2].map((i) => <Skeleton key={i} height={232} style={{ borderRadius: 24 }} />)}
        </div>
      )}
      {slots.state === 'error' && (
        <div className="h-error" role="alert">
          <p>We couldn’t load the open times.</p>
          <button type="button" className="btn btn--outline" onClick={onRetry}><RefreshCw {...ICON} aria-hidden="true" />Try again</button>
        </div>
      )}
      {slots.state === 'ready' && days.length === 0 && (
        <div className="h-error" role="status">
          <p>No appointments are scheduled right now. Please check back soon.</p>
        </div>
      )}
      {slots.state === 'ready' && days.length > 0 && (
        <div className="avail__days">
          {days.map((list, i) => {
            const openCount = list.filter((s) => s.available).length;
            const first = list[0].startsAt;
            const [weekday, dateRest = ''] = fmtDay(first).split(', ');
            const [dayNum, month] = dateRest.split(' ');
            const rel = relativeDay(first);
            return (
              <div key={list[0].id} className={`aday aday--${i % 3} ${openCount === 0 ? 'aday--full' : ''}`} data-reveal style={stagger(i)}>
                <div className="aday__head">
                  <span className="aday__badge" aria-hidden="true">
                    <small>{weekday}</small>
                    <strong>{dayNum}</strong>
                    <small>{month}</small>
                  </span>
                  <div className="aday__titles">
                    <h3 className="aday__label">{rel ?? fmtDayLong(first).split(',')[0]}<span className="sr-only">, {dateRest}</span></h3>
                    <p className="aday__count">
                      <span className={`aday__dot ${openCount > 0 ? 'aday__dot--on' : ''}`} aria-hidden="true" />
                      {openCount === 0 ? 'Fully booked' : `${openCount} of ${list.length} open`}
                    </p>
                  </div>
                </div>
                <ul className="aday__slots">
                  {list.map((s, j) => (
                    <li key={s.id} style={stagger(j)}>
                      {s.available ? (
                        <Link to={`/book?slot=${s.id}`} className="atime" testId={`home-slot-${s.id}`}>
                          <span className="sr-only">Book {fmtDayRel(s.startsAt)}, </span>
                          <span className="atime__time tnum">{fmtTime(s.startsAt)}</span>
                          <span className="sr-only"> IST</span>
                          <span className="atime__len" aria-hidden="true"><Clock size={13} strokeWidth={2.25} />30 min</span>
                          <span className="atime__go" aria-hidden="true"><ArrowRight size={16} strokeWidth={2.5} /></span>
                        </Link>
                      ) : (
                        <span className="atime atime--taken" data-testid={`home-slot-${s.id}`}>
                          <span className="atime__time tnum">{fmtTime(s.startsAt)}</span>
                          <span className="atime__tag">Booked</span>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- How it works / promises */

function HowItWorks() {
  const steps = [
    { icon: Sparkles, title: 'Tell us what’s wrong', body: 'Pick phone or laptop. See the fixed fee and what the check includes before anything else.' },
    { icon: CalendarCheck, title: 'Pick a free time', body: 'Only real, open times are shown. Your name and email come last — two fields.' },
    { icon: BadgeCheck, title: 'Get a clear answer', body: 'Instant confirmation with a private link. Bring your device; leave with a written quote.' },
  ];
  return (
    <section className="h-section" aria-labelledby="how-title">
      <div className="h-section__head" data-reveal>
        <span className="kicker kicker--amber"><Clock size={16} strokeWidth={2.25} aria-hidden="true" /> Under a minute</span>
        <h2 id="how-title" className="h-section__title">How booking works</h2>
      </div>
      <ol className="how">
        {steps.map(({ icon: Icon, title, body }, i) => (
          <li key={title} className={`how__step how__step--${i}`} data-reveal style={stagger(i)}>
            <span className="how__n" aria-hidden="true">{i + 1}</span>
            <span className="how__icon" aria-hidden="true"><Icon size={24} strokeWidth={2} /></span>
            <h3 className="how__title">{title}</h3>
            <p className="how__body">{body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Promises() {
  const items = [
    { icon: Wallet, title: 'Nothing to pay now', body: 'Pay the fixed fee at the shop, after the check.', hue: 'violet' },
    { icon: Undo2, title: 'Free cancellation', body: 'Cancel any time before it starts, in one tap.', hue: 'teal' },
    { icon: FileText, title: 'Written quote', body: 'Know the repair price before any work begins.', hue: 'amber' },
    { icon: ShieldCheck, title: 'Never double-booked', body: 'One technician, one booking per time — guaranteed.', hue: 'crimson' },
  ];
  return (
    <section className="h-section" aria-labelledby="promises-title">
      <h2 id="promises-title" className="sr-only">Our promises</h2>
      <ul className="promises">
        {items.map(({ icon: Icon, title, body, hue }, i) => (
          <li key={title} className={`promise promise--${hue}`} data-reveal style={stagger(i)}>
            <span className="promise__icon" aria-hidden="true"><Icon size={22} strokeWidth={2} /></span>
            <p className="promise__title">{title}</p>
            <p className="promise__body">{body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ---------------------------------------------------------------- FAQ + final CTA */

function Faq() {
  return (
    <section className="h-section" aria-labelledby="faq-title" id="faq">
      <div className="h-section__head" data-reveal>
        <span className="kicker kicker--sky">Good to know</span>
        <h2 id="faq-title" className="h-section__title">Questions, answered</h2>
      </div>
      <div className="faq">
        {FAQ.map(({ q, a }, i) => (
          <details key={q} className="faq__item" data-reveal style={stagger(i)}>
            <summary className="faq__q">
              <span>{q}</span>
              <ChevronDown size={20} strokeWidth={2.25} aria-hidden="true" className="faq__chev" />
            </summary>
            <p className="faq__a">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function FinalCta({ open }: { open: Slot[] }) {
  return (
    <section className="cta-band" aria-labelledby="cta-title" data-reveal>
      <div className="cta-band__glow" aria-hidden="true" />
      <h2 id="cta-title" className="cta-band__title">Get it checked. Get it <span>theek</span>.</h2>
      <p className="cta-band__lede">
        {open.length > 0
          ? `${open.length} ${open.length === 1 ? 'time is' : 'times are'} open right now at ${SHOP.name}.`
          : `${SHOP.name}, ${SHOP.hours.toLowerCase()}.`}
      </p>
      <button type="button" className="btn btn--white btn--lg" onClick={() => navigate('/book')} data-testid="cta-book">
        Book a diagnosis <ArrowRight size={20} strokeWidth={2.25} aria-hidden="true" />
      </button>
    </section>
  );
}
