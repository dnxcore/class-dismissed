import { useEffect, useState } from 'react';
import { api } from '../chain/api.ts';
import { format } from '../chain/amount.ts';
import { findDismissal } from '../chain/events.ts';
import { phase, weekLength } from '../chain/schedule.ts';
import { Clock, Families, Legend, Stats, Weeks } from '../components/Board.tsx';
import {
  CheckInButton,
  DismissButton,
  ParentPanel,
  StudentPanel,
  TeacherPanel,
} from '../components/Panels.tsx';
import { useActor } from '../components/Who.tsx';
import { deployment, load, save } from '../session.ts';
import { AccountLink, TxLink } from '../ui/Links.tsx';
import { useTerm, type Live } from '../ui/useTerm.ts';
import { PHASE_NAMES } from './Home.tsx';

const TABS = ['class', 'teacher', 'parent', 'student'] as const;

export function ClassPage({ id, tab }: { id: number; tab: string }) {
  const live = useTerm(id);
  const { view, now: estimate, error, demo, refresh } = live;
  const isDemo = demo?.termId === id && demo.keys !== undefined;
  const teacher = useActor('teacher', demo, isDemo);
  const parent = useActor('parent', demo, isDemo);
  const student = useActor('student', demo, isDemo);
  const [dismissal, setDismissal] = useState(() => load(`dismissed-${id}`));

  const dismissed = view?.progress.dismissed ?? false;
  useEffect(() => {
    if (!dismissed || dismissal) return;
    // The button may report its own transaction while this search is running. Never undo that.
    findDismissal(deployment, id).then(
      (found) => setDismissal((known) => known ?? found),
      () => {},
    );
  }, [dismissed, dismissal, id]);
  const onDismissed = (hash: string) => {
    save(`dismissed-${id}`, hash);
    setDismissal(hash);
  };

  if (!view) {
    return <p className={error ? 'error' : 'busy'}>{error ?? 'Reading the term…'}</p>;
  }
  const { term } = view;
  // What may be done is decided by the ledger's clock, as the contract will decide it. The estimate
  // runs ahead between ledgers, and a button offered early would only be refused.
  const now = Number(view.now);
  const at = phase(view, now);
  const shown = TABS.find((name) => name === tab) ?? 'class';
  const common = { id, view, now, refresh };
  const speed = Number(term.week_seconds);
  const yours =
    shown === 'student'
      ? view.families.findIndex((f) => f.student === student.actor.account.address)
      : view.families.findIndex((f) => f.parent === parent.actor.account.address);

  return (
    <>
      <div className="title">
        <div>
          <h1>{term.name}</h1>
          <p>
            Term {id} · teacher <AccountLink address={term.teacher} /> · {format(term.fee)} test
            dollars per family · a week is paid when {term.quorum_percent}% of students check in
          </p>
          <p className={speed < 86_400 ? 'speed demo' : 'speed'}>
            A week lasts {weekLength(speed)}
            {speed < 86_400 &&
              ' here, so the whole term can be watched. Real terms use real weeks.'}
          </p>
        </div>
        <span className={`badge ${at}`} data-testid="phase">
          {PHASE_NAMES[at]}
        </span>
      </div>

      <nav className="tabs" aria-label="Views">
        {TABS.map((name) => (
          <a
            key={name}
            href={`#/term/${id}/${name}`}
            aria-current={name === shown ? 'page' : undefined}
          >
            {name === 'class' ? 'Class page' : `${name[0]!.toUpperCase()}${name.slice(1)}`}
          </a>
        ))}
      </nav>

      {shown === 'teacher' && <TeacherPanel {...common} {...teacher} />}
      {shown === 'parent' && <ParentPanel {...common} {...parent} />}
      {shown === 'student' && <StudentPanel {...common} {...student} />}

      <section className="card board" aria-label="Class">
        <Stats view={view} />
        <Weeks view={view} now={now} />
        <Clock view={view} now={estimate} />
        {dismissal && dismissed && (
          <p className="proof">
            Every share went back in one <TxLink hash={dismissal} />.
          </p>
        )}
        <div className="board-actions">
          {shown === 'class' && at === 'running' && (
            <CheckInButton {...common} actor={student.actor} />
          )}
          <DismissButton {...common} actor={parent.actor} onDismissed={onDismissed} />
        </div>
        <Families view={view} now={now} yours={yours >= 0 ? yours : undefined} />
        <Legend />
      </section>

      {isDemo && <DemoLog live={live} />}
    </>
  );
}

function DemoLog({ live: { demo, refresh } }: { live: Live }) {
  if (!demo) return null;
  const entries = [...demo.log].reverse().slice(0, 8);
  return (
    <section className="card log" aria-label="Demo activity">
      <h2>What the demo class is doing</h2>
      <p>
        The test teacher and students act by themselves, with real testnet transactions, each signed
        with that person's own test key. Family 1's student is left for you: check in from the class
        page while a class is on.
      </p>
      {demo.state === 'teaching' && (
        <button onClick={() => void api.stopDemo().then(refresh)}>Stop the teacher now</button>
      )}
      {demo.state === 'failed' && <p className="error">The demo stopped: {demo.error}</p>}
      <ol>
        {entries.map((entry) => (
          <li key={entry.at + entry.text}>
            <time>{new Date(entry.at).toLocaleTimeString()}</time> {entry.text}{' '}
            {entry.hash && <TxLink hash={entry.hash} />}
          </li>
        ))}
      </ol>
    </section>
  );
}
