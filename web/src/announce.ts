/** Polite screen-reader announcements through one shared live region (rendered in App). */
export function announce(message: string) {
  const region = document.getElementById('live-region');
  if (!region) return;
  region.textContent = '';
  // Next frame so repeated identical messages are still announced.
  requestAnimationFrame(() => {
    region.textContent = message;
  });
}

export function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** Moves focus to an element (e.g. a step heading) and brings it into view without a jarring jump. */
export function focusAndReveal(el: HTMLElement | null) {
  if (!el) return;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
}
