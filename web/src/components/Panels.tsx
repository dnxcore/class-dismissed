import { Keypair } from '@stellar/stellar-sdk';
import { useEffect, useState } from 'react';
import { server } from '../chain/account.ts';
import * as actions from '../chain/actions.ts';
import { format } from '../chain/amount.ts';
import {
  awaitingTeacher,
  currentWeek,
  has,
  phase,
  popcount,
  refundPerFamily,
  weeklyFee,
} from '../chain/schedule.ts';
import type { View } from '../chain/term.ts';
import { browserKey, deployment } from '../session.ts';
import { TaskStatus } from '../ui/TaskStatus.tsx';
import { useTask } from '../ui/useTask.ts';
import type { Actor, Picked } from './Who.tsx';

interface Props {
  id: number;
  view: View;
  now: number;
  refresh: () => Promise<void>;
}

export function TeacherPanel({ id, view, now, refresh, actor, picker }: Props & Picked) {
  const task = useTask();
  const teaches = actor.account.address === view.term.teacher;
  const week = currentWeek(view, now);
  const at = phase(view, now);
  const open = week !== null && has(view.progress.opened, week);
  const present =
    week === null ? 0 : view.progress.attendance.filter((mask) => has(mask, week)).length;
  const waiting = awaitingTeacher(view);

  return (
    <section className="card panel" aria-label="Teacher view">
      <h2>Teacher</h2>
      {picker}
      {!teaches ? (
        <p>
          This key does not teach this term. <a href="#/new">Create your own term</a> to teach one.
        </p>
      ) : (
        <>
          <p>
            {open
              ? present < view.needed
                ? `Week ${week + 1}: ${present} of the ${view.needed} students needed have checked in.`
                : `Week ${week + 1}: ${present} checked in, enough for the week to be paid (${view.needed} needed).`
              : at === 'running'
                ? `Open this week's class so students can check in.`
                : at === 'enrolling'
                  ? 'Families are still joining.'
                  : 'There are no more classes to open.'}
          </p>
          <div className="actions">
            <button
              className="primary"
              disabled={at !== 'running' || week === null || open || !!task.busy}
              onClick={() =>
                task.run("Opening this week's class", async () => {
                  const sent = await actions.openClass(deployment, id, actor.account);
                  await refresh();
                  return { text: `Week ${sent.value + 1} is open.`, hash: sent.hash };
                })
              }
            >
              {week === null ? 'Open class' : `Open week ${week + 1}'s class`}
            </button>
            {waiting > 0n && (
              <button
                disabled={!!task.busy}
                onClick={() =>
                  task.run('Collecting your earned fees', async () => {
                    const sent = await actions.release(deployment, id, actor.account);
                    await refresh();
                    return { text: `${format(sent.value)} collected.`, hash: sent.hash };
                  })
                }
              >
                Collect {format(waiting)} earned
              </button>
            )}
          </div>
        </>
      )}
      <TaskStatus task={task} />
    </section>
  );
}

/** The red button. */
export function DismissButton({
  id,
  view,
  now,
  refresh,
  actor,
  onDismissed,
}: Props & { actor: Actor; onDismissed: (hash: string) => void }) {
  const task = useTask();
  if (phase(view, now) !== 'refundable' && !task.busy && !task.error) return null;
  const back = refundPerFamily(view);
  return (
    <div className="dismiss">
      <button
        className="bell"
        disabled={!!task.busy}
        onClick={() =>
          task.run(`Sending ${view.families.length} families their money back`, async () => {
            const sent = await actions.dismiss(deployment, id, actor.account);
            onDismissed(sent.hash);
            await refresh();
            return { text: `${format(sent.value)} sent back in one transaction.`, hash: sent.hash };
          })
        }
      >
        Class dismissed
      </button>
      <p>
        One press sends {format(back)} back to each of {view.families.length} families, in one
        transaction.
      </p>
      <TaskStatus task={task} />
    </div>
  );
}

export function ParentPanel({ id, view, now, refresh, actor, picker }: Props & Picked) {
  const task = useTask();
  const [child, setChild] = useState<'here' | 'elsewhere'>('here');
  const [address, setAddress] = useState('');
  const family = view.families.findIndex((f) => f.parent === actor.account.address);
  const at = phase(view, now);
  const taught = popcount(view.progress.passed);

  return (
    <section className="card panel" aria-label="Parent view">
      <h2>Parent</h2>
      {picker}
      {family >= 0 ? (
        <>
          <p>
            You are Family {family + 1}. You paid {format(view.term.fee)}; {taught} of{' '}
            {view.term.weeks} weeks have been earned by the teacher, at {format(weeklyFee(view))}{' '}
            each.{' '}
            {view.progress.dismissed
              ? `${format(refundPerFamily(view))} came back to you.`
              : `If the classes stopped now, ${format(refundPerFamily(view))} would come back.`}
          </p>
          {has(view.progress.owed, family) && (
            <button
              className="primary"
              disabled={!!task.busy}
              onClick={() =>
                task.run('Claiming your refund', async () => {
                  const sent = await actions.claim(deployment, id, family, actor.account);
                  await refresh();
                  return { text: `${format(sent.value)} received.`, hash: sent.hash };
                })
              }
            >
              Claim {format(refundPerFamily(view))}
            </button>
          )}
        </>
      ) : at !== 'enrolling' ? (
        <p>This key has no child in this term, and families join before week 1 begins.</p>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void task.run('Joining', async (say) => {
              const student = child === 'here' ? browserKey('student') : address;
              const joined = await actions.join(
                deployment,
                id,
                view,
                { parent: actor.account, student },
                say,
              );
              await refresh();
              return { text: `Joined as Family ${joined.family + 1}.`, hash: joined.hash };
            });
          }}
        >
          <p>
            Pay {format(view.term.fee)} test dollars into the contract. Your child checks in with
            their own key. New test accounts and test dollars are free and made for you.
          </p>
          <label>
            Your child's check-in key
            <select value={child} onChange={(e) => setChild(e.target.value as 'here')}>
              <option value="here">make one on this device</option>
              <option value="elsewhere">they have one: I'll paste its address</option>
            </select>
          </label>
          {child === 'elsewhere' && (
            <label>
              Student address
              <input
                value={address}
                required
                placeholder="G…"
                onChange={(e) => setAddress(e.target.value)}
              />
            </label>
          )}
          <button className="primary" disabled={!!task.busy}>
            Join and pay {format(view.term.fee)}
          </button>
        </form>
      )}
      <TaskStatus task={task} />
    </section>
  );
}

/** Check in, for free. Used by the student's view and by the class page. */
export function CheckInButton({ id, view, now, refresh, actor }: Props & { actor: Actor }) {
  const task = useTask();
  const family = view.families.findIndex((f) => f.student === actor.account.address);
  const week = currentWeek(view, now);
  if (family < 0) return null;
  const attended = week !== null && has(view.progress.attendance[family]!, week);
  const open = week !== null && has(view.progress.opened, week) && phase(view, now) === 'running';

  return (
    <div className="check-in">
      <button
        className="primary"
        disabled={!open || attended || !!task.busy}
        onClick={() =>
          task.run('Signing your check-in; the server pays the fee', async () => {
            const receipt = await actions.checkIn(deployment, id, family, actor.account);
            await refresh();
            return { text: 'You are checked in, and it cost you nothing.', hash: receipt.hash };
          })
        }
      >
        {attended
          ? `Family ${family + 1}: checked in for week ${week! + 1}`
          : open
            ? `Check in Family ${family + 1}'s student (free)`
            : `Family ${family + 1}'s student: no class to check in to`}
      </button>
      <TaskStatus task={task} />
    </div>
  );
}

function useXlm(address: string, refreshKey: unknown): string | undefined {
  const [xlm, setXlm] = useState<string>();
  useEffect(() => {
    let stale = false;
    server(deployment.network)
      .getAccountEntry(address)
      .then((account) => {
        if (!stale) setXlm(format(account.balance));
      })
      .catch(() => {
        if (!stale) setXlm(undefined);
      });
    return () => {
      stale = true;
    };
  }, [address, refreshKey]);
  return xlm;
}

export function StudentPanel({ id, view, now, refresh, actor, picker }: Props & Picked) {
  const task = useTask();
  const xlm = useXlm(actor.account.address, task.done);
  const family = view.families.findIndex((f) => f.student === actor.account.address);

  return (
    <section className="card panel" aria-label="Student view">
      <h2>Student</h2>
      {picker}
      {xlm !== undefined && (
        <p data-testid="student-xlm">
          This account holds <strong>{xlm} XLM</strong>. Checking in costs you nothing: you sign,
          the app's server pays the network fee.
        </p>
      )}
      {family >= 0 ? (
        <CheckInButton id={id} view={view} now={now} refresh={refresh} actor={actor} />
      ) : (
        <>
          <p>This key is not enrolled. Give your parent this address when they join:</p>
          <p>
            <code className="wide">{actor.account.address}</code>
          </p>
          {actor.keypair && xlm === undefined && (
            <button
              disabled={!!task.busy}
              onClick={() =>
                task.run('Creating your account', async () => {
                  const hash = await actions.createStudentAccount(
                    deployment,
                    actor.keypair as Keypair,
                  );
                  return { text: 'Your account is ready, and it holds no money.', hash };
                })
              }
            >
              Create my check-in account (free)
            </button>
          )}
        </>
      )}
      <TaskStatus task={task} />
    </section>
  );
}
