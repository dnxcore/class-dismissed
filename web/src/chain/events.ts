import { nativeToScVal, xdr } from '@stellar/stellar-sdk';
import { server } from './account.ts';
import type { Deployment } from './network.ts';

/** How far back to look, at most. The public network servers keep about a week of events. */
const LEDGERS_BACK = 100_000;
/** A server searches this many ledgers per request at most, and hands back a place to go on from. */
const PAGES = 12;

/** The transaction that dismissed a term, if it was recent enough for the network to remember. */
export async function findDismissal(
  deployment: Deployment,
  term: number,
): Promise<string | undefined> {
  const rpcServer = server(deployment.network);
  const { latestLedger, oldestLedger } = await rpcServer.getHealth();
  const topics = [
    xdr.ScVal.scvSymbol('dismissed').toXDR('base64'),
    nativeToScVal(term, { type: 'u32' }).toXDR('base64'),
  ];
  const filters = [
    { type: 'contract' as const, contractIds: [deployment.classDismissed], topics: [topics] },
  ];
  // A little after the oldest ledger kept, which moves on while we ask.
  const startLedger = Math.max(1, oldestLedger + 20, latestLedger - LEDGERS_BACK);
  let page = await rpcServer.getEvents({ startLedger, filters, limit: 1 });
  for (let pages = 1; ; pages++) {
    const found = page.events[0];
    if (found) return found.txHash;
    // A cursor starts with the ledger it has reached, in the top 32 bits.
    const reached = Number(BigInt(page.cursor.split('-')[0]!) >> 32n);
    if (pages === PAGES || reached >= latestLedger) return undefined;
    page = await rpcServer.getEvents({ cursor: page.cursor, filters, limit: 1 });
  }
}
