import { Check, MapPin } from 'lucide-react';
import { SHOP } from '../format.ts';
import { navigate } from '../router.ts';

export function Topbar() {
  return (
    <header className="topbar">
      <div className="topbar__inner">
        <a
          className="brand"
          href="/"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey) return;
            e.preventDefault();
            navigate('/');
          }}
        >
          <span className="brand__mark" aria-hidden="true">
            <Check size={18} strokeWidth={3} />
          </span>
          <span>
            <span className="brand__name">Theek</span>
            <span className="brand__sub">Repair Studio</span>
          </span>
        </a>
        <p className="topbar__meta">
          <MapPin size={16} strokeWidth={1.75} aria-hidden="true" />
          Indiranagar, Bengaluru · {SHOP.hours}
        </p>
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
