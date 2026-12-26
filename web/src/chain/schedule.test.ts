import { describe, expect, it } from 'vitest';
import { dollars } from './amount.ts';
import {
  countdowns,
  duration,
  paidToTeacher,
  phase,
  pot,
  refundPerFamily,
  weekLength,
  weekState,
} from './schedule.ts';
import type { View } from './term.ts';

const START = 1_800_000_000;
const WEEK = 60;

/** Eight weeks of a minute each, thirty families, fifteen needed. Mirrors the contract's tests. */
function view(progress: Partial<View['progress']> = {}, extra: Partial<View> = {}): View {
  const opened = progress.opened ?? 0n;
  let lastOpened = 0;
  for (let w = 0; w < 64; w++) if ((opened >> BigInt(w)) & 1n) lastOpened = w + 1;
  return {
    term: {
      teacher: 'T',
      token: 'C',
      name: 'Maths',
      fee: dollars(80),
      weeks: 8,
      makeup_weeks: 0,
      week_seconds: BigInt(WEEK),
      start: BigInt(START),
      quorum_percent: 50,
    },
    families: Array.from({ length: 30 }, (_, i) => ({ parent: `P${i}`, student: `S${i}` })),
    progress: {
      opened: 0n,
      passed: 0n,
      attendance: [],
      released_weeks: 0,
      dismissed: false,
      owed: 0n,
      ...progress,
    },
    needed: 15,
    refund_at: BigInt(START + Math.min(8, lastOpened + 2) * WEEK),
    now: BigInt(START),
    ...extra,
  };
}

const states = (v: View, now: number) => Array.from({ length: 8 }, (_, w) => weekState(v, w, now));

describe('a term as it goes', () => {
  it('takes families until the first week begins', () => {
    expect(phase(view(), START - 1)).toBe('enrolling');
    expect(countdowns(view(), START - 30)).toEqual([{ until: 'start', seconds: 30 }]);
    expect(states(view(), START - 1).every((s) => s === 'upcoming')).toBe(true);
  });

  it('shows the week that is on, and the two countdowns', () => {
    const v = view({ opened: 0b01n, passed: 0b01n });
    expect(phase(v, START + 90)).toBe('running');
    expect(states(v, START + 90).slice(0, 3)).toEqual(['paid', 'due', 'upcoming']);
    expect(countdowns(v, START + 90)).toEqual([
      { until: 'week-ends', seconds: 30 },
      { until: 'refund', seconds: 90 },
    ]);
    const on = view({ opened: 0b11n, passed: 0b01n });
    expect(weekState(on, 1, START + 90)).toBe('open');
  });

  it("keeps counting to zero until the ledger's own clock gets there", () => {
    const v = view({ opened: 0b01n, passed: 0b01n });
    // The estimate is past the refund time, the ledger is not: nothing may be offered yet.
    expect(countdowns(v, START + 183, START + 178)).toEqual([
      { until: 'week-ends', seconds: -3 },
      { until: 'refund', seconds: -3 },
    ]);
    expect(phase(v, START + 178)).toBe('running');
    expect(duration(-3)).toBe('0:00');
  });

  it('shows six green weeks and two grey ones once the refund is open', () => {
    const v = view({ opened: 0b111111n, passed: 0b111111n, released_weeks: 6 });
    const now = START + 8 * WEEK;
    expect(phase(v, now)).toBe('refundable');
    expect(states(v, now)).toEqual([...Array(6).fill('paid'), 'missed', 'missed']);
    expect(pot(v)).toBe(dollars(30 * 20));
    expect(paidToTeacher(v)).toBe(dollars(30 * 60));
    expect(refundPerFamily(v)).toBe(dollars(20));
  });

  it('empties the pot when the term is dismissed, except for what could not be delivered', () => {
    const done = { opened: 0b111111n, passed: 0b111111n, released_weeks: 6, dismissed: true };
    expect(pot(view(done))).toBe(0n);
    expect(pot(view({ ...done, owed: 0b101n }))).toBe(dollars(40));
    expect(phase(view(done), START)).toBe('dismissed');
  });

  it('marks a week with too few students as held, and counts its money as still in the pot', () => {
    const v = view({ opened: 0b11n, passed: 0b01n, released_weeks: 1 });
    expect(weekState(v, 1, START + 130)).toBe('held');
    expect(pot(v)).toBe(dollars(30 * 70));
  });

  it('is complete once every paid week is earned', () => {
    expect(phase(view({ opened: 0xffn, passed: 0xffn }), START + 8 * WEEK)).toBe('complete');
  });
});

describe('words for time', () => {
  it('counts down', () => {
    expect(duration(0)).toBe('0:00');
    expect(duration(75)).toBe('1:15');
    expect(duration(7_260)).toBe('2 h 1 min');
    expect(duration(90_000)).toBe('1 day 1 h');
  });

  it('names a week length', () => {
    expect([60, 90, 120, 86_400, 604_800].map(weekLength)).toEqual([
      '1 minute',
      '90 seconds',
      '2 minutes',
      '1 day',
      '7 days',
    ]);
  });
});
