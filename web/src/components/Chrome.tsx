import type { ReactNode } from 'react';
import { ArrowRight, Check, MapPin } from 'lucide-react';
import { SHOP } from '../format.ts';
import { navigate } from '../router.ts';

/** In-app link: a real <a href> (so it can open in a new tab) that navigates without a reload. */
export function Link({
  to, className, children, testId, ...rest
}: { to: string; className?: string; children: ReactNode; testId?: string; 'aria-label'?: string }) {
  return (
    <a
      href={to}
      className={className}
      data-testid={testId}
      aria-label={rest['aria-label']}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

export function Topbar({ showBookCta = true }: { showBookCta?: boolean }) {
  return (
    <header className="topbar">
      <div className="topbar__inner">
        <Link className="brand" to="/">
          <span className="brand__mark" aria-hidden="true">
            <Check size={18} strokeWidth={3} />
          </span>
          <span aria-hidden="true">
            <span className="brand__name">Theek</span>
            <span className="brand__sub">Repair Studio</span>
          </span>
          <span className="sr-only">Theek Repair Studio, home</span>
        </Link>
        <div className="topbar__end">
          <p className="topbar__meta">
            <MapPin size={16} strokeWidth={1.75} aria-hidden="true" />
            Indiranagar, Bengaluru · {SHOP.hours}
          </p>
          {showBookCta && (
            <Link className="btn btn--primary btn--sm" to="/book" testId="topbar-book">
              Book a repair <ArrowRight size={16} strokeWidth={2.25} aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      Theek Repair Studio is a fictional business created for a design exercise. Prices and times are test data.
    </footer>
  );
}
