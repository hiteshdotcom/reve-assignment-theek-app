import { usePath } from './router.ts';
import { Footer, Topbar } from './components/Chrome.tsx';
import { BookPage } from './pages/BookPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { ManagePage } from './pages/ManagePage.tsx';

export function App() {
  const path = usePath();
  const manage = path.match(/^\/b\/([^/]+)\/?$/);
  const isBook = /^\/book\/?$/.test(path);

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <Topbar showBookCta={!isBook} />
      {manage ? (
        <ManagePage key={manage[1]} token={decodeURIComponent(manage[1])} />
      ) : isBook ? (
        <BookPage key="book" />
      ) : (
        <HomePage key="home" />
      )}
      <Footer />
      <div id="live-region" className="sr-only" aria-live="polite" aria-atomic="true" />
    </>
  );
}
