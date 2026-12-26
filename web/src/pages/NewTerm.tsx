import { useState, type FormEvent } from 'react';
import { testAccount, type Account } from '../chain/account.ts';
import { createTerm } from '../chain/actions.ts';
import { format, parse } from '../chain/amount.ts';
import { connectWallet } from '../chain/wallet.ts';
import { browserKey, deployment } from '../session.ts';
import { TaskStatus } from '../ui/TaskStatus.tsx';
import { useTask } from '../ui/useTask.ts';

const WEEK_LENGTHS = [
  { label: '30 seconds (quick test)', seconds: 30 },
  { label: '1 minute (demo speed)', seconds: 60 },
  { label: '1 day', seconds: 86_400 },
  { label: '1 week', seconds: 604_800 },
];

export function NewTerm() {
  const task = useTask();
  const [name, setName] = useState('Evening maths batch');
  const [fee, setFee] = useState('80');
  const [weeks, setWeeks] = useState(8);
  const [makeup, setMakeup] = useState(2);
  const [weekSeconds, setWeekSeconds] = useState(604_800);
  const [startsIn, setStartsIn] = useState(10);
  const [quorum, setQuorum] = useState(50);
  const [wallet, setWallet] = useState<Account>();

  const amount = parse(fee);
  const divides = amount !== null && weeks > 0 && amount % BigInt(weeks) === 0n;

  const create = (event: FormEvent) => {
    event.preventDefault();
    void task.run('Creating the term', async (say) => {
      const teacher = wallet ?? testAccount(browserKey('me'), deployment.network);
      const { value } = await createTerm(
        deployment,
        teacher,
        {
          name: name.trim(),
          fee: amount!,
          weeks,
          makeup_weeks: makeup,
          week_seconds: BigInt(weekSeconds),
          start: BigInt(Math.floor(Date.now() / 1000) + startsIn * 60),
          quorum_percent: quorum,
        },
        say,
      );
      window.location.hash = `#/term/${value}/teacher`;
    });
  };

  return (
    <section className="card form-card">
      <h1>New term</h1>
      <p>
        For the teacher. Parents see these figures before they pay, and nobody can change them
        afterwards.
      </p>
      <form onSubmit={create}>
        <label>
          Name
          <input value={name} maxLength={64} required onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Fee per family (test dollars)
          <input
            value={fee}
            inputMode="decimal"
            required
            onChange={(e) => setFee(e.target.value)}
          />
        </label>
        <label>
          Weeks the fee pays for
          <input
            type="number"
            min={1}
            max={52}
            value={weeks}
            onChange={(e) => setWeeks(Number(e.target.value))}
          />
        </label>
        <label>
          Make-up weeks after those
          <input
            type="number"
            min={0}
            max={8}
            value={makeup}
            onChange={(e) => setMakeup(Number(e.target.value))}
          />
        </label>
        <label>
          A week lasts
          <select value={weekSeconds} onChange={(e) => setWeekSeconds(Number(e.target.value))}>
            {WEEK_LENGTHS.map((w) => (
              <option key={w.seconds} value={w.seconds}>
                {w.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          First week starts in (minutes)
          <input
            type="number"
            min={1}
            value={startsIn}
            onChange={(e) => setStartsIn(Number(e.target.value))}
          />
        </label>
        <label>
          Students who must check in for a week to be paid (%)
          <input
            type="number"
            min={1}
            max={100}
            value={quorum}
            onChange={(e) => setQuorum(Number(e.target.value))}
          />
        </label>
        <p className="hint">
          {divides
            ? `Each week is worth ${format(amount / BigInt(weeks))} per family. Families join until week 1 starts.`
            : 'The fee has to divide evenly by the number of weeks.'}
        </p>
        <div className="actions">
          <button className="primary" disabled={!divides || !!task.busy}>
            Create term
          </button>
          <button
            type="button"
            onClick={() =>
              task.run('Connecting your wallet', async () => {
                setWallet(await connectWallet(deployment.network));
              })
            }
          >
            {wallet ? 'Freighter connected' : 'Use Freighter instead'}
          </button>
        </div>
      </form>
      <TaskStatus task={task} />
    </section>
  );
}
