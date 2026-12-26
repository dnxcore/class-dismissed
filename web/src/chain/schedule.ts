// What a term's numbers mean, worked out the same way the contract works them out. Pure functions,
// so that the page and its tests agree with each other.

import type { View } from './term.ts';

export type WeekState =
  /** Enough students were in: the teacher has earned this week's fees. */
  | 'paid'
  /** A class was opened but too few checked in: the money stays in the contract. */
  | 'held'
  /** No class. */
  | 'missed'
  /** This week, class is open and collecting check-ins. */
  | 'open'
  /** This week, the teacher has not opened a class yet. */
  | 'due'
  | 'upcoming';

export type Phase = 'enrolling' | 'running' | 'refundable' | 'complete' | 'dismissed';

export function popcount(mask: bigint): number {
  let count = 0;
  for (let rest = mask; rest > 0n; rest >>= 1n) count += Number(rest & 1n);
  return count;
}

export function has(mask: bigint, bit: number): boolean {
  return (mask >> BigInt(bit)) & 1n ? true : false;
}

export function totalWeeks({ term }: View): number {
  return term.weeks + term.makeup_weeks;
}

/** The week the clock is in, counted from 0, or null before the start and after the end. */
export function currentWeek(view: View, now: number): number | null {
  const start = Number(view.term.start);
  if (now < start) return null;
  const week = Math.floor((now - start) / Number(view.term.week_seconds));
  return week < totalWeeks(view) ? week : null;
}

export function phase(view: View, now: number): Phase {
  if (view.progress.dismissed) return 'dismissed';
  if (popcount(view.progress.passed) >= view.term.weeks) return 'complete';
  if (now >= Number(view.refund_at)) return 'refundable';
  return now < Number(view.term.start) ? 'enrolling' : 'running';
}

export function weekState(view: View, week: number, now: number): WeekState {
  const { opened, passed } = view.progress;
  if (has(passed, week)) return 'paid';
  const at = phase(view, now);
  const current = currentWeek(view, now);
  if (at === 'running' && current !== null) {
    if (week === current) return has(opened, week) ? 'open' : 'due';
    if (week > current) return 'upcoming';
  }
  if (at === 'enrolling') return 'upcoming';
  return has(opened, week) ? 'held' : 'missed';
}

export function weeklyFee({ term }: View): bigint {
  return term.fee / BigInt(term.weeks);
}

/** What each family gets back if the unearned fees are sent now. */
export function refundPerFamily(view: View): bigint {
  return weeklyFee(view) * BigInt(view.term.weeks - popcount(view.progress.passed));
}

export function paidToTeacher(view: View): bigint {
  return weeklyFee(view) * BigInt(view.progress.released_weeks) * BigInt(view.families.length);
}

/** Earned by the teacher and not yet sent. */
export function awaitingTeacher(view: View): bigint {
  const weeks = popcount(view.progress.passed) - view.progress.released_weeks;
  return weeklyFee(view) * BigInt(weeks) * BigInt(view.families.length);
}

/** The families' fees still in the contract. */
export function pot(view: View): bigint {
  const families = BigInt(view.families.length);
  const left = view.term.fee * families - paidToTeacher(view);
  if (!view.progress.dismissed) return left;
  const delivered = families - BigInt(popcount(view.progress.owed));
  return left - refundPerFamily(view) * delivered;
}

export interface Countdown {
  /** What happens when the clock reaches zero. */
  until: 'start' | 'week-ends' | 'refund';
  seconds: number;
}

/**
 * What the page counts down to. Which clocks are running is decided by the ledger's time, the only
 * one the contract knows. `now`, an estimate carried forward between reads, only moves the digits.
 */
export function countdowns(view: View, now: number, ledger = now): Countdown[] {
  const at = phase(view, ledger);
  if (at === 'enrolling') return [{ until: 'start', seconds: Number(view.term.start) - now }];
  if (at !== 'running') return [];
  const week = currentWeek(view, ledger)!;
  const weekEnds = Number(view.term.start) + (week + 1) * Number(view.term.week_seconds);
  return [
    { until: 'week-ends', seconds: weekEnds - now },
    { until: 'refund', seconds: Number(view.refund_at) - now },
  ];
}

export function duration(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  if (s < 3600) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  const days = Math.floor(s / 86_400);
  return `${days} ${days === 1 ? 'day' : 'days'} ${Math.floor((s % 86_400) / 3600)} h`;
}

/** How long a week lasts, in words. */
export function weekLength(seconds: number): string {
  if (seconds === 604_800) return '7 days';
  if (seconds % 86_400 === 0) return seconds === 86_400 ? '1 day' : `${seconds / 86_400} days`;
  if (seconds % 60 === 0) return seconds === 60 ? '1 minute' : `${seconds / 60} minutes`;
  return `${seconds} seconds`;
}
