import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarCheck, Check, ShieldCheck, Undo2 } from 'lucide-react';
import { ApiError, api, newIdempotencyKey, type Service, type Slot } from '../api.ts';
import { fmtDayRel, fmtRange, formatINR } from '../format.ts';
import { navigate } from '../router.ts';
import { clearDraft, loadDraft, saveDraft } from '../storage.ts';
import { validateEmail, validateName, type FieldErrors } from '../validation.ts';
import { announce, focusAndReveal } from '../announce.ts';
import { StepSection, type StepState } from '../components/StepSection.tsx';
import { ServiceStep } from '../components/ServiceStep.tsx';
import { TimeStep } from '../components/TimeStep.tsx';
import { DetailsStep, type Conflict, type SubmitError } from '../components/DetailsStep.tsx';
import { Summary } from '../components/Summary.tsx';

export type Load<T> = { state: 'loading' } | { state: 'error' } | { state: 'ready'; data: T };
type Step = 'service' | 'time' | 'details';
const ORDER: Step[] = ['service', 'time', 'details'];

function nearestOpen(slots: Slot[], pivot: Slot | undefined, excludeId?: number, limit = 3): Slot[] {
  const t = pivot ? Date.parse(pivot.startsAt) : Date.now();
  return slots
    .filter((s) => s.available && s.id !== excludeId)
    .sort((a, b) => Math.abs(Date.parse(a.startsAt) - t) - Math.abs(Date.parse(b.startsAt) - t))
    .slice(0, limit)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

/** Deep links from the home page: /book?service=phone-diagnosis and/or /book?slot=3 pre-fill the draft. */
function readDeepLink(): { serviceId?: string; slotId?: number } | null {
  const q = new URLSearchParams(window.location.search);
  const serviceId = q.get('service') ?? undefined;
  const slotNum = Number(q.get('slot'));
  const slotId = Number.isInteger(slotNum) && slotNum > 0 ? slotNum : undefined;
  return serviceId || slotId ? { serviceId, slotId } : null;
}

export function BookPage() {
  const deepLink = useMemo(readDeepLink, []);
  const draft = useMemo(() => {
    const d = loadDraft();
    if (!deepLink) return d;
    // A fresh choice on the home page wins over an older draft; typed name and email are kept.
    return { ...d, serviceId: deepLink.serviceId ?? d.serviceId, slotId: deepLink.slotId ?? d.slotId };
  }, [deepLink]);
  const [services, setServices] = useState<Load<Service[]>>({ state: 'loading' });
  const [slots, setSlots] = useState<Load<Slot[]>>({ state: 'loading' });
  const [refreshing, setRefreshing] = useState(false);

  const [serviceId, setServiceId] = useState<string | undefined>(draft.serviceId);
  const [slotId, setSlotId] = useState<number | undefined>(draft.slotId);
  const [name, setName] = useState(draft.name ?? '');
  const [email, setEmail] = useState(draft.email ?? '');
  const [step, setStep] = useState<Step>(() => (!draft.serviceId ? 'service' : !draft.slotId ? 'time' : 'details'));

  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<SubmitError>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [flashId, setFlashId] = useState<number>();

  const headingRefs = { service: useRef<HTMLHeadingElement>(null), time: useRef<HTMLHeadingElement>(null), details: useRef<HTMLHeadingElement>(null) };
  const alertRef = useRef<HTMLDivElement>(null);
  const inFlight = useRef(false);
  const idem = useRef<{ key: string; fingerprint: string } | null>(null);

  // ---- Data ----
  const loadServices = useCallback(() => {
    setServices({ state: 'loading' });
    api.services().then((r) => setServices({ state: 'ready', data: r.services }), () => setServices({ state: 'error' }));
  }, []);

  const loadSlots = useCallback(() => {
    setRefreshing(true);
    return api
      .slots()
      .then((r) => setSlots({ state: 'ready', data: r.slots }))
      // Keep showing the last good list if a background refresh fails.
      .catch(() => setSlots((prev) => (prev.state === 'ready' ? prev : { state: 'error' })))
      .finally(() => setRefreshing(false));
  }, []);

  useEffect(() => {
    loadServices();
    loadSlots();
  }, [loadServices, loadSlots]);

  // Fresh availability whenever the customer comes back to the tab — avoids picking a time that's gone.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadSlots();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadSlots]);

  // A restored draft may point at a time that no longer exists (it started, or was reseeded).
  useEffect(() => {
    if (slots.state !== 'ready' || slotId === undefined) return;
    if (!slots.data.some((s) => s.id === slotId)) {
      setSlotId(undefined);
      if (step === 'details') setStep('time');
    }
  }, [slots]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tidy the address bar once the deep link is applied, and bring the customer to the step they're on.
  useEffect(() => {
    if (!deepLink) return;
    window.history.replaceState(window.history.state, '', '/book');
    const id = requestAnimationFrame(() => focusAndReveal(headingRefs[step].current));
    return () => cancelAnimationFrame(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A deep link may name a service that doesn't exist — fall back to choosing one.
  useEffect(() => {
    if (services.state !== 'ready' || serviceId === undefined) return;
    if (!services.data.some((s) => s.id === serviceId)) {
      setServiceId(undefined);
      setStep('service');
    }
  }, [services]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    saveDraft({ serviceId, slotId, name, email });
  }, [serviceId, slotId, name, email]);

  // ---- Focus management: move focus to the step that just opened ----
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    focusAndReveal(headingRefs[step].current);
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (conflict || submitError) alertRef.current?.focus();
  }, [conflict, submitError]);

  const service = services.state === 'ready' ? services.data.find((s) => s.id === serviceId) : undefined;
  const slotList = slots.state === 'ready' ? slots.data : [];
  const slot = slotList.find((s) => s.id === slotId);

  // If a background refresh shows the chosen time was taken, warn before they hit submit.
  const effectiveConflict: Conflict | null =
    conflict ??
    (step === 'details' && slot && !slot.available
      ? { code: 'slot_unavailable', slot, alternatives: nearestOpen(slotList, slot, slot.id) }
      : null);

  // ---- Step transitions ----
  function chooseService(id: string) {
    setServiceId(id);
    const s = services.state === 'ready' ? services.data.find((x) => x.id === id) : undefined;
    announce(`${s?.name ?? 'Service'} selected.`);
    setStep(slot && slot.available ? 'details' : 'time');
  }

  function chooseSlot(id: number) {
    setSlotId(id);
    setConflict(null);
    setSubmitError(null);
    setStep('details');
    const s = slotList.find((x) => x.id === id);
    if (s) announce(`${fmtDayRel(s.startsAt)}, ${fmtRange(s.startsAt, s.endsAt)} selected.`);
  }

  function openStep(s: Step) {
    setStep(s);
    if (s === 'time') loadSlots();
  }

  // ---- Submit ----
  async function book(slotOverride?: number) {
    if (inFlight.current) return; // swallow double-clicks; the server's idempotency is the real guarantee
    const targetSlotId = slotOverride ?? slotId;
    if (!service || !targetSlotId) return;

    const fieldErrors: FieldErrors = {};
    const nameErr = validateName(name);
    const emailErr = validateEmail(email);
    if (nameErr) fieldErrors.name = nameErr;
    if (emailErr) fieldErrors.email = emailErr;
    setErrors(fieldErrors);
    if (nameErr || emailErr) {
      document.getElementById(nameErr ? 'name' : 'email')?.focus();
      announce(`Please fix ${nameErr && emailErr ? 'two fields' : 'one field'} before booking.`);
      return;
    }

    const payload = { serviceId: service.id, slotId: targetSlotId, name: name.trim(), email: email.trim() };
    // Same payload => same key, so "Try again" after a dropped connection can never double-book.
    const fingerprint = JSON.stringify(payload);
    if (!idem.current || idem.current.fingerprint !== fingerprint) {
      idem.current = { key: newIdempotencyKey(), fingerprint };
    }

    inFlight.current = true;
    setSubmitting(true);
    setSubmitError(null);
    setConflict(null);
    if (slotOverride) setSlotId(slotOverride);

    try {
      const res = await api.createBooking(payload, idem.current.key);
      clearDraft();
      idem.current = null;
      navigate(`/b/${res.token}`, { justBooked: true, booking: res.booking });
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(0, 'network', 'We couldn’t reach the shop’s booking system.');
      const wanted = slotList.find((s) => s.id === targetSlotId);
      if (err.code === 'slot_unavailable' || err.code === 'slot_in_past' || err.code === 'slot_not_found') {
        const alternatives: Slot[] = err.body.alternatives ?? nearestOpen(slotList, wanted, targetSlotId);
        setConflict({ code: err.code, slot: wanted, alternatives });
        setFlashId(targetSlotId);
        loadSlots();
        announce('That time is no longer available. Nothing was booked. Your details are saved.');
      } else if (err.code === 'validation_failed') {
        const f = (err.body.fields ?? {}) as Record<string, string>;
        if (f.serviceId) setStep('service');
        else if (f.slotId) setStep('time');
        setErrors({ name: f.name, email: f.email });
      } else if (err.retryable) {
        setSubmitError({
          kind: 'retryable',
          message: err.status === 0 ? 'The connection dropped before the shop could confirm.' : 'Something went wrong on our side.',
        });
      } else {
        setSubmitError({ kind: 'other', message: err.message });
      }
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  const stateOf = (s: Step): StepState => {
    const cur = ORDER.indexOf(step);
    const i = ORDER.indexOf(s);
    if (i === cur) return 'active';
    if (i < cur) return 'done';
    if (s === 'time' && slot && serviceId) return 'done';
    return 'upcoming';
  };

  return (
    <main id="main" className="flow">
      <div className="flow-hero">
        <div className="flow-hero__bg" aria-hidden="true"><span /><span /></div>
        <div className="flow-hero__inner">
          <div className="hero">
            <span className="eyebrow">Phone &amp; laptop repair</span>
            <h1 className="hero__title">Book a repair check in under a minute.</h1>
            <p className="hero__lede">
              Pick what needs fixing, see the times that are actually open, then leave just your name and email. No account,
              no payment now.
            </p>
            <ul className="assurances" aria-label="Booking promises">
              <li><CalendarCheck size={17} strokeWidth={2} aria-hidden="true" />Instant confirmation</li>
              <li><Undo2 size={17} strokeWidth={2} aria-hidden="true" />Free cancellation</li>
              <li><ShieldCheck size={17} strokeWidth={2} aria-hidden="true" />Fixed diagnosis fee</li>
            </ul>
          </div>
          <Progress states={ORDER.map(stateOf)} />
        </div>
      </div>

      <div className="page flow__body">
      <div className="layout">
        <div className="card">
          <StepSection
            n={1}
            title="What needs a check?"
            state={stateOf('service')}
            ref={headingRefs.service}
            onChange={() => openStep('service')}
            changeLabel="Change repair service"
            summary={service && (
              <><strong>{service.name}</strong> · {formatINR(service.pricePaise)} diagnosis fee · {service.durationMin} min</>
            )}
          >
            <ServiceStep services={services} selectedId={serviceId} onSelect={chooseService} onRetry={loadServices} />
          </StepSection>

          <StepSection
            n={2}
            title="Pick a time"
            state={stateOf('time')}
            ref={headingRefs.time}
            upcomingHint="Open times for the next three days appear here."
            onChange={() => openStep('time')}
            changeLabel="Change appointment time"
            summary={slot && (
              <>
                <strong>{fmtDayRel(slot.startsAt)}</strong>
                {' · '}<span className="tnum nowrap">{fmtRange(slot.startsAt, slot.endsAt)} IST</span>
                {effectiveConflict && <strong style={{ color: 'var(--dd-error)' }}> — no longer available</strong>}
              </>
            )}
          >
            <TimeStep
              slots={slots}
              refreshing={refreshing}
              selectedId={slotId}
              flashId={flashId}
              onSelect={chooseSlot}
              onRetry={loadSlots}
            />
          </StepSection>

          <StepSection
            n={3}
            title="Your details"
            state={stateOf('details')}
            ref={headingRefs.details}
            upcomingHint="Just a name and email — asked only after you’ve found a time that works."
          >
            {service && slot && (
              <DetailsStep
                ref={alertRef}
                service={service}
                slot={slot}
                name={name}
                email={email}
                onName={(v) => {
                  setName(v);
                  if (errors.name && !validateName(v)) setErrors((e) => ({ ...e, name: undefined }));
                }}
                onEmail={(v) => {
                  setEmail(v);
                  if (errors.email && !validateEmail(v)) setErrors((e) => ({ ...e, email: undefined }));
                }}
                errors={errors}
                onBlurValidate={(field) => {
                  // Validate on blur only once something was typed — no errors for merely tabbing past.
                  const value = field === 'name' ? name : email;
                  if (!value.trim()) return;
                  const msg = field === 'name' ? validateName(value) : validateEmail(value);
                  setErrors((e) => ({ ...e, [field]: msg }));
                }}
                submitting={submitting}
                submitError={submitError}
                conflict={effectiveConflict}
                onSubmit={() => book()}
                onBookAlternative={(id) => book(id)}
                onSeeAllTimes={() => {
                  setConflict(null);
                  openStep('time');
                }}
              />
            )}
          </StepSection>
        </div>

        <Summary service={service} slot={slot} />
      </div>
      </div>
    </main>
  );
}

const STEP_LABELS = ['Repair', 'Time', 'Details'];

/**
 * Visual progress tracker in the header. Purely decorative for assistive tech (aria-hidden):
 * each step heading already announces "Step n of 3" and its done state.
 */
function Progress({ states }: { states: StepState[] }) {
  const current = Math.max(0, states.indexOf('active'));
  const done = states.filter((s) => s === 'done').length;
  const pct = Math.min(100, (done / (states.length - 1)) * 100);
  return (
    <div className="progress-x" aria-hidden="true" data-testid="progress">
      <p className="progress-x__text">
        Step {current + 1} of {states.length} <span>· {STEP_LABELS[current]}</span>
      </p>
      <div className="progress-x__track">
        <span className="progress-x__fill" style={{ "--p": pct } as React.CSSProperties} />
        <ol className="progress-x__steps">
          {states.map((s, i) => (
            <li key={STEP_LABELS[i]} className={`progress-x__step progress-x__step--${s}`}>
              <span className="progress-x__dot">{s === 'done' ? <Check size={14} strokeWidth={3} /> : i + 1}</span>
              <span className="progress-x__label">{STEP_LABELS[i]}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
