// The server searches a limited stretch per request, so an empty page does not mean "not there".

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findDismissal } from './events.ts';
import type { Deployment } from './network.ts';

const getEvents = vi.fn();
vi.mock('./account.ts', () => ({
  server: () => ({
    getHealth: async () => ({ latestLedger: 50_000, oldestLedger: 1 }),
    getEvents,
  }),
}));

const deployment = {
  network: {},
  classDismissed: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM',
} as unknown as Deployment;

const cursorAt = (ledger: number) => `${BigInt(ledger) << 32n}-0`;

describe('finding the refund transaction', () => {
  beforeEach(() => getEvents.mockReset());

  it('goes on past empty pages until it finds it', async () => {
    getEvents
      .mockResolvedValueOnce({ events: [], cursor: cursorAt(10_000) })
      .mockResolvedValueOnce({ events: [], cursor: cursorAt(20_000) })
      .mockResolvedValueOnce({ events: [{ txHash: 'abc' }], cursor: cursorAt(20_001) });
    expect(await findDismissal(deployment, 3)).toBe('abc');
    expect(getEvents).toHaveBeenCalledTimes(3);
  });

  it('stops at the newest ledger', async () => {
    getEvents
      .mockResolvedValueOnce({ events: [], cursor: cursorAt(40_000) })
      .mockResolvedValueOnce({ events: [], cursor: cursorAt(50_000) });
    expect(await findDismissal(deployment, 3)).toBeUndefined();
    expect(getEvents).toHaveBeenCalledTimes(2);
  });
});
