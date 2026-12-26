import { rpc, type contract } from '@stellar/stellar-sdk';

export type Pending<T> = Promise<contract.AssembledTransaction<contract.Result<T> | T>>;

export interface Sent<T> {
  hash: string;
  value: T;
}

const ATTEMPTS = 3;

/** What a network server says when it is too busy to take a request just now. */
const BUSY = /retry later|queue full|try_again_later/i;
/** Enough for thirty families asking at once of a server that takes only a few. */
const BUSY_ATTEMPTS = 10;

/**
 * Asks again when the server says it is busy. Only for requests that are safe to repeat: ones that
 * try a transaction out or read, not ones that may already have sent something.
 */
export async function patiently<T>(work: () => Promise<T>, pause = 1000): Promise<T> {
  for (let tried = 1; ; tried++) {
    try {
      return await work();
    } catch (error) {
      const said = error instanceof Error ? error.message : JSON.stringify(error);
      if (tried === BUSY_ATTEMPTS || !BUSY.test(said)) throw error;
      // Spread out, so that the ones turned away together don't all come back together.
      await new Promise((done) => setTimeout(done, pause * tried * (0.25 + Math.random() / 2)));
    }
  }
}

/**
 * Tries a transaction out, signs it, sends it, waits until the network has settled it, and returns
 * its hash and result. Throws if the contract refuses.
 *
 * A transaction lists in advance what it will touch. If something changes in between, say another
 * week's money is paid out, the network undoes it. That changes nothing, so it is prepared again
 * from the new state, which either works or says why it can't.
 */
export async function send<T>(prepare: () => Pending<T>): Promise<Sent<T>> {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const transaction = await patiently(async () => {
      const tried = await prepare();
      unwrap(tried.result); // a refusal shows up here, before anything is signed
      return tried;
    });
    const sent = await transaction.signAndSend();
    const hash = sent.sendTransactionResponse?.hash;
    const status = sent.getTransactionResponse?.status;
    if (hash && status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return { hash, value: unwrap(sent.result) };
    }
  }
  throw new Error('The network undid the transaction each time. Try again in a minute.');
}

/** Reads from a contract. Nothing is signed or sent. */
export async function read<T>(pending: Pending<T>): Promise<T> {
  return unwrap((await pending).result);
}

function unwrap<T>(result: contract.Result<T> | T): T {
  return isResult(result) ? result.unwrap() : result;
}

function isResult<T>(value: contract.Result<T> | T): value is contract.Result<T> {
  return typeof value === 'object' && value !== null && 'unwrap' in value && 'isErr' in value;
}
