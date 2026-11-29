import { usePath } from './router.ts';
import { Footer, Topbar } from './components/Chrome.tsx';
import { BookPage } from './pages/BookPage.tsx';
import { ManagePage } from './pages/ManagePage.tsx';

export function App() {
  const path = usePath();
  const manage = path.match(/^\/b\/([^/]+)\/?$/);

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <Topbar />
      {manage ? <ManagePage key={manage[1]} token={decodeURIComponent(manage[1])} /> : <BookPage key="book" />}
      <Footer />
      <div id="live-region" className="sr-only" aria-live="polite" aria-atomic="true" />
    </>
  );
}
