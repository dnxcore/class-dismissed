import { useEffect, useState } from 'react';
import { ClassPage } from './pages/ClassPage.tsx';
import { Home } from './pages/Home.tsx';
import { NewTerm } from './pages/NewTerm.tsx';
import { AccountLink } from './ui/Links.tsx';
import { deployment } from './session.ts';

function useRoute(): string[] {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const changed = () => {
      setHash(window.location.hash);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);
  return hash.replace(/^#\/?/, '').split('/');
}

export function App() {
  const [page, id, tab] = useRoute();
  return (
    <>
      <header className="masthead">
        <a className="brand" href="#/">
          Class Dismissed
        </a>
        <nav>
          <a href="#/new">New term</a>
          <span className="pill">Stellar {deployment.network.name} · test money only</span>
        </nav>
      </header>
      <main>
        {page === 'term' && id !== undefined ? (
          <ClassPage key={id} id={Number(id)} tab={tab ?? 'class'} />
        ) : page === 'new' ? (
          <NewTerm />
        ) : (
          <Home follow={page === 'demo'} />
        )}
      </main>
      <footer>
        Term contract <AccountLink address={deployment.classDismissed} /> · test dollar{' '}
        <AccountLink address={deployment.testDollar} /> · a demo: no real schools, students or money
      </footer>
    </>
  );
}
