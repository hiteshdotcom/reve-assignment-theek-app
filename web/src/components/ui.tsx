import { forwardRef, type ReactNode } from 'react';
import { CircleAlert, Info, LoaderCircle, TriangleAlert } from 'lucide-react';

// Icons: Lucide (the design system's documented substitute for its in-house set), 1.75px stroke.
export const ICON = { size: 18, strokeWidth: 1.75 } as const;

export function Spinner({ size = 18 }: { size?: number }) {
  return <LoaderCircle size={size} strokeWidth={2} className="spin" aria-hidden="true" />;
}

type AlertProps = {
  tone: 'warning' | 'error' | 'info';
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  id?: string;
};
export const Alert = forwardRef<HTMLDivElement, AlertProps>(function Alert({ tone, title, children, actions, id }, ref) {
  const Icon = tone === 'error' ? CircleAlert : tone === 'warning' ? TriangleAlert : Info;
  return (
    <div ref={ref} id={id} className={`alert alert--${tone}`} role={tone === 'info' ? 'status' : 'alert'} tabIndex={-1}>
      <Icon size={20} strokeWidth={2} aria-hidden="true" />
      <div>
        <p className="alert__title">{title}</p>
        {children && <div className="alert__body">{children}</div>}
        {actions && <div className="alert__actions">{actions}</div>}
      </div>
    </div>
  );
});

export function StateBlock({
  icon, title, body, action, tone = 'neutral',
}: { icon: ReactNode; title: string; body: ReactNode; action?: ReactNode; tone?: 'neutral' | 'error' }) {
  return (
    <div className={`state ${tone === 'error' ? 'state--error' : ''}`} role={tone === 'error' ? 'alert' : 'status'}>
      <div className="state__icon" aria-hidden="true">{icon}</div>
      <p className="state__title">{title}</p>
      <p className="state__body">{body}</p>
      {action}
    </div>
  );
}

export function Skeleton({ height, width = '100%', style }: { height: number; width?: number | string; style?: React.CSSProperties }) {
  return <div className="skeleton" style={{ height, width, ...style }} aria-hidden="true" />;
}
