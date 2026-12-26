import { useEffect, useRef, useState } from 'react';
import { api, type DemoStatus } from '../chain/api.ts';
import { format } from '../chain/amount.ts';
import { read } from '../chain/send.ts';
import { phase, pot, weekLength, type Phase } from '../chain/schedule.ts';
import { connect, type View } from '../chain/term.ts';
import { deployment } from '../session.ts';
import { TaskStatus } from '../ui/TaskStatus.tsx';
import { useTask } from '../ui/useTask.ts';

const SHOWN = 6;

export const PHASE_NAMES: Record<Phase, string> = {
  enrolling: 'Enrolling',
  running: 'In term',
  refundable: 'Refund open',
  complete: 'All weeks taught',
  dismissed: 'Dismissed',
};

/** `follow` goes straight into the demo class: what `npm run demo` opens. */
export function Home({ follow }: { follow: boolean }) {
  return (
    <>
      <section className="hero">
        <h1>Prepaid course fees that refund themselves when the classes stop.</h1>
        <p>
          Parents pay a term up front. A Stellar contract holds it and pays the teacher one week at
          a time, only when class is held and students turn up. After two weeks with no class, one
          press sends every family its unused share back.
        </p>
      </section>
      <DemoStarter follow={follow} />
      <Terms />
    </>
  );
}

function DemoStarter({ follow }: { follow: boolean }) {
  const task = useTask();
  const [demo, setDemo] = useState<DemoStatus>();
  const followed = useRef(false);
  useEffect(() => {
    api.demo().then(setDemo, () => {});
  }, []);
  const running = demo?.state === 'setting-up' || demo?.state === 'teaching';

  const start = () =>
    task.run('Making 30 test families and having each pay its fee (about a minute)', async () => {
      let status = await api.startDemo();
      while (status.state === 'setting-up') {
        await new Promise((done) => setTimeout(done, 2000));
        status = await api.demo();
      }
      if (status.state === 'failed') throw new Error(status.error);
      window.location.hash = `#/term/${status.termId}`;
    });

  useEffect(() => {
    if (!follow || followed.current) return;
    followed.current = true;
    void start();
  });

  return (
    <section className="card demo-card">
      <div>
        <h2>Watch it happen</h2>
        <p>
          Starts a new term on testnet with 30 labelled test families. A week lasts one minute. The
          teacher turns up for six weeks, then stops, and you press the button.
        </p>
      </div>
      <div className="actions">
        <button className="primary" onClick={start} disabled={!!task.busy}>
          {running ? 'Join the running demo' : 'Start the demo class'}
        </button>
        {demo?.termId !== undefined && !running && (
          <a className="button" href={`#/term/${demo.termId}`}>
            Open the last one
          </a>
        )}
      </div>
      <TaskStatus task={task} />
    </section>
  );
}

function Terms() {
  const [terms, setTerms] = useState<{ id: number; view: View }[]>();
  const [shown, setShown] = useState(SHOWN);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState(false);

  useEffect(() => {
    void (async () => {
      const { terms: contract } = await connect(deployment);
      const count = (await contract.term_count()).result;
      const ids = Array.from({ length: Math.min(count, shown) }, (_, i) => count - 1 - i);
      setTotal(count);
      setTerms(
        await Promise.all(ids.map(async (id) => ({ id, view: await read(contract.view({ id })) }))),
      );
    })().catch(() => setError(true));
  }, [shown]);

  return (
    <section>
      <h2>Terms on this contract</h2>
      {error && <p className="error">Could not read the contract. Check your connection.</p>}
      {!terms && !error && <p className="busy">Reading the contract…</p>}
      {terms?.length === 0 && <p>None yet.</p>}
      <ul className="term-list">
        {terms?.map(({ id, view }) => {
          const at = phase(view, Number(view.now));
          return (
            <li key={id}>
              <a href={`#/term/${id}`}>
                <strong>{view.term.name}</strong>
                <span>
                  Term {id} · {view.families.length} families · week of{' '}
                  {weekLength(Number(view.term.week_seconds))} · {format(pot(view))} in the pot
                </span>
                <span className={`badge ${at}`}>{PHASE_NAMES[at]}</span>
              </a>
            </li>
          );
        })}
      </ul>
      {total > shown && <button onClick={() => setShown(shown + SHOWN)}>Show older terms</button>}
    </section>
  );
}
