import { format } from '../chain/amount.ts';
import {
  countdowns,
  duration,
  has,
  paidToTeacher,
  phase,
  pot,
  refundPerFamily,
  totalWeeks,
  weekState,
  type WeekState,
} from '../chain/schedule.ts';
import type { View } from '../chain/term.ts';

const WEEK_WORDS: Record<WeekState, string> = {
  paid: 'class held, teacher paid',
  held: 'class held, too few checked in, money kept',
  missed: 'no class',
  open: 'class is on now',
  due: 'no class yet this week',
  upcoming: 'not yet',
};

export function Stats({ view }: { view: View }) {
  const dismissed = view.progress.dismissed;
  return (
    <dl className="stats">
      <div className="pot">
        <dt>Left in the pot</dt>
        <dd data-testid="pot">{format(pot(view))}</dd>
      </div>
      <div>
        <dt>Paid to the teacher</dt>
        <dd data-testid="paid">{format(paidToTeacher(view))}</dd>
      </div>
      <div>
        <dt>Families</dt>
        <dd data-testid="families">{view.families.length}</dd>
      </div>
      <div>
        <dt>{dismissed ? 'Back to each family' : 'Each family back if it stopped now'}</dt>
        <dd data-testid="refund">{format(refundPerFamily(view))}</dd>
      </div>
    </dl>
  );
}

export function Weeks({ view, now }: { view: View; now: number }) {
  const weeks = Array.from({ length: totalWeeks(view) }, (_, w) => w);
  return (
    <ol className="weeks" aria-label="Weeks of the term">
      {weeks.map((week) => {
        const state = weekState(view, week, now);
        const makeup = week >= view.term.weeks;
        return (
          <li key={week} className={makeup ? 'makeup' : undefined}>
            <span
              className={`dot big ${state}`}
              data-state={state}
              title={`Week ${week + 1}: ${WEEK_WORDS[state]}`}
              aria-label={`Week ${week + 1}: ${WEEK_WORDS[state]}`}
            />
            <small>{makeup ? `make-up ${week + 1 - view.term.weeks}` : `week ${week + 1}`}</small>
          </li>
        );
      })}
    </ol>
  );
}

export function Clock({ view, now }: { view: View; now: number }) {
  const at = phase(view, Number(view.now));
  if (at === 'refundable') {
    return (
      <p className="clock open" role="status">
        The refund is open. Any parent can send every family its unused share.
      </p>
    );
  }
  if (at === 'dismissed') return <p className="clock">This term was dismissed.</p>;
  if (at === 'complete') return <p className="clock">Every week the fees pay for was taught.</p>;
  const words = {
    start: 'Week 1 starts in',
    'week-ends': 'This week ends in',
    refund: 'With no more classes, the refund opens in',
  };
  return (
    <p className="clock">
      {countdowns(view, now, Number(view.now)).map((c) => (
        <span key={c.until}>
          {words[c.until]} <strong>{duration(c.seconds)}</strong>
        </span>
      ))}
    </p>
  );
}

export function Families({
  view,
  now,
  yours,
}: {
  view: View;
  now: number;
  yours: number | undefined;
}) {
  if (view.families.length === 0) return <p className="empty">No family has joined yet.</p>;
  const weeks = Array.from({ length: totalWeeks(view) }, (_, w) => w);
  const back = refundPerFamily(view);
  return (
    <ul className="families">
      {view.families.map((family, f) => {
        const attended = view.progress.attendance[f] ?? 0n;
        const owed = has(view.progress.owed, f);
        return (
          <li
            key={family.parent + family.student}
            className={`family${f === yours ? ' yours' : ''}${view.progress.dismissed ? ' over' : ''}`}
            data-testid="family"
          >
            <h3>
              Family {f + 1}
              {f === yours && <em>you</em>}
            </h3>
            <div className="dots">
              {weeks.map((week) => {
                const state = weekState(view, week, now);
                const present = has(attended, week);
                const words = `Week ${week + 1}: ${WEEK_WORDS[state]}${present ? ', checked in' : ''}`;
                return (
                  <span
                    key={week}
                    className={`dot ${state}${present ? ' present' : ''}`}
                    title={words}
                    aria-label={words}
                  />
                );
              })}
            </div>
            <p className="money">
              {view.progress.dismissed ? (
                owed ? (
                  <span className="waiting">{format(back)} waiting to be claimed</span>
                ) : (
                  <span className="back">{format(back)} back</span>
                )
              ) : (
                <span>paid {format(view.term.fee)}</span>
              )}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

export function Legend() {
  return (
    <ul className="legend">
      <li>
        <span className="dot paid present" /> taught, student was there
      </li>
      <li>
        <span className="dot paid" /> taught, student was away
      </li>
      <li>
        <span className="dot held" /> too few checked in: money held
      </li>
      <li>
        <span className="dot missed" /> no class
      </li>
      <li>
        <span className="dot upcoming" /> to come
      </li>
    </ul>
  );
}
