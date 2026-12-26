// What the page asks its own server for. The server only ever does three things with its money:
// pays for a student's check-in, carries a student account's reserve, and runs the demo class.

import type { SignedCheckIn } from './checkin.ts';

export interface DemoStatus {
  state: 'idle' | 'setting-up' | 'teaching' | 'silent' | 'failed';
  termId?: number;
  log: { at: number; text: string; hash?: string }[];
  error?: string;
  /** Secret keys of the demo's labelled test accounts. Only sent to this computer. */
  keys?: { teacher: string; parents: string[]; students: string[] };
}

export interface CheckInReceipt {
  hash: string;
  weekPassed: boolean;
  paidTeacher?: { hash: string; amount: string };
}

export async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`./api/${path}`, {
    ...(body !== undefined && {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  const text = await response.text();
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    throw new Error('This page has no server behind it. Start it with npm run dev.');
  }
  if (!response.ok) throw new Error((answer as { error: string }).error);
  return answer as T;
}

export const api = {
  checkIn: (signed: SignedCheckIn) => request<CheckInReceipt>('check-in', signed),
  studentAccount: (address: string) =>
    request<{ transaction: string | null }>('student-account', { address }),
  demo: () => request<DemoStatus>('demo'),
  startDemo: (weekSeconds?: number) => request<DemoStatus>('demo', { weekSeconds }),
  stopDemo: () => request<DemoStatus>('demo/stop', {}),
};
