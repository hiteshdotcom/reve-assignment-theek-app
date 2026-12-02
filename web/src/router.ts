import { useEffect, useState } from 'react';

/** Three routes don’t need a router library: "/" (home), "/book" and "/b/:token". */
export function usePath(): string {
  const [path, setPath] = useState(() => window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  return path;
}

export function navigate(to: string, state: unknown = null) {
  window.history.pushState(state, '', to);
  window.dispatchEvent(new PopStateEvent('popstate', { state }));
  window.scrollTo({ top: 0 });
}
