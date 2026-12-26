import {
  BASE_FEE,
  Keypair,
  rpc,
  TransactionBuilder,
  type Transaction,
  type xdr,
} from '@stellar/stellar-sdk';
import { server } from '../web/src/chain/account.ts';
import type { Network } from '../web/src/chain/network.ts';
import { patiently } from '../web/src/chain/send.ts';

export interface Settled {
  hash: string;
  returnValue: xdr.ScVal | undefined;
}

/** What a transaction offers to be included. Above the minimum, so a burst of joins is not starved. */
const INCLUSION_FEE = String(Number(BASE_FEE) * 100);
const VALID_SECONDS = 60;
const ATTEMPTS = 3;

/** The transaction ran out of time without reaching a ledger, so it can never take effect. */
export class Expired extends Error {}

/** Sends a signed transaction and waits for the network to settle it. */
export async function settle(network: Network, transaction: Transaction): Promise<Settled> {
  const rpcServer = server(network);
  let sent = await rpcServer.sendTransaction(transaction);
  // Turned away unread. The same signed bytes can be offered again.
  for (let tried = 1; sent.status === 'TRY_AGAIN_LATER' && tried < 5; tried++) {
    await new Promise((done) => setTimeout(done, 1000 * tried));
    sent = await rpcServer.sendTransaction(transaction);
  }
  if (sent.status !== 'PENDING') {
    const reason = sent.errorResult?.result.type ?? sent.status;
    throw new Error(`The network refused the transaction: ${reason}`);
  }
  // Give up only after the network itself would no longer accept it.
  const expiresAt = Number(transaction.timeBounds?.maxTime ?? 0);
  const attempts = Math.max(60, Math.ceil(expiresAt - Date.now() / 1000) + 15);
  const done = await rpcServer.pollTransaction(sent.hash, { attempts });
  if (done.status === rpc.Api.GetTransactionStatus.NOT_FOUND && expiresAt > 0) {
    throw new Expired(`Transaction ${sent.hash} expired without reaching a ledger`);
  }
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new Error(`Transaction ${sent.hash} ended as ${done.status}`);
  }
  return { hash: sent.hash, returnValue: done.returnValue };
}

/** Builds and settles again when the last try expired. Safe, because an expired one cannot land. */
async function untilIncluded(attempt: () => Promise<Settled>): Promise<Settled> {
  for (let tried = 1; ; tried++) {
    try {
      return await attempt();
    } catch (cause) {
      if (!(cause instanceof Expired) || tried === ATTEMPTS) throw cause;
    }
  }
}

/**
 * Builds a transaction from `source`, signs it with `source` and any `others`, and settles it. A
 * contract call is tried out first so the network knows what it will touch.
 */
export async function submit(
  network: Network,
  source: Keypair,
  operations: xdr.Operation[],
  others: Keypair[] = [],
): Promise<Settled> {
  const rpcServer = server(network);
  return untilIncluded(async () => {
    const builder = new TransactionBuilder(await rpcServer.getAccount(source.publicKey()), {
      fee: INCLUSION_FEE,
      networkPassphrase: network.passphrase,
    });
    for (const operation of operations) builder.addOperation(operation);
    let transaction = builder.setTimeout(VALID_SECONDS).build();
    if (operations[0]?.body.type === 'invokeHostFunction') {
      const draft = transaction;
      transaction = await patiently(() => rpcServer.prepareTransaction(draft));
    }
    transaction.sign(source, ...others);
    return settle(network, transaction);
  });
}

/**
 * Like `submit` for one contract call, but leaves room for the state to have grown by the time the
 * call runs. Needed when many families join at once: each join makes the roster longer than it was
 * when the next one was tried out.
 */
export async function submitWithRoom(
  network: Network,
  source: Keypair,
  operation: xdr.Operation,
): Promise<Settled> {
  const rpcServer = server(network);
  return untilIncluded(async () => {
    const draft = new TransactionBuilder(await rpcServer.getAccount(source.publicKey()), {
      fee: INCLUSION_FEE,
      networkPassphrase: network.passphrase,
    })
      .addOperation(operation)
      .setTimeout(VALID_SECONDS)
      .build();
    const trial = await patiently(() => rpcServer.simulateTransaction(draft));
    if (!rpc.Api.isSimulationSuccess(trial)) throw new Error(trial.error);
    const data = trial.transactionData.build();
    const { instructions, diskReadBytes, writeBytes } = data.resources;
    trial.transactionData
      .setResources(instructions + 5_000_000, diskReadBytes + 8_000, writeBytes + 8_000)
      .setResourceFee(data.resourceFee + 2_000_000n);
    trial.minResourceFee = String(BigInt(trial.minResourceFee) + 2_000_000n);
    const transaction = rpc.assembleTransaction(draft, trial).build();
    transaction.sign(source);
    return settle(network, transaction);
  });
}
