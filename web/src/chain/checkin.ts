import {
  Account as SequenceAccount,
  authorizeEntry,
  BASE_FEE,
  Contract,
  Keypair,
  nativeToScVal,
  rpc,
  TransactionBuilder,
  type Operation,
} from '@stellar/stellar-sdk';
import { server, type Account } from './account.ts';
import type { Deployment } from './network.ts';
import { patiently } from './send.ts';

/**
 * A check-in that the student has signed and somebody else will pay for. `func` says which call,
 * `auth` is the student's signature for exactly that call, both as base64 XDR.
 */
export interface SignedCheckIn {
  term: number;
  family: number;
  func: string;
  auth: string;
}

/** How long a signed check-in stays usable, in ledgers of about 5 seconds. */
const GOOD_FOR_LEDGERS = 60;

/**
 * Has the student sign one check-in. Nothing is sent and nothing is paid: the student's account
 * needs no money at all.
 */
export async function signCheckIn(
  deployment: Deployment,
  term: number,
  family: number,
  student: Account,
): Promise<SignedCheckIn> {
  const rpcServer = server(deployment.network);
  // A trial run only. It is never sent, so any source account does.
  const source = new SequenceAccount(Keypair.random().publicKey(), '0');
  const call = new Contract(deployment.classDismissed).call(
    'check_in',
    nativeToScVal(term, { type: 'u32' }),
    nativeToScVal(family, { type: 'u32' }),
  );
  const draft = new TransactionBuilder(source, {
    fee: BASE_FEE,
    networkPassphrase: deployment.network.passphrase,
  })
    .addOperation(call)
    .setTimeout(60)
    .build();
  const trial = await patiently(() => rpcServer.simulateTransaction(draft));
  if (!rpc.Api.isSimulationSuccess(trial)) throw new Error(trial.error);
  const [entry] = trial.result?.auth ?? [];
  if (!entry) throw new Error('The contract asked for no signature, which should not happen.');

  const signed = await authorizeEntry(
    entry,
    student.authSigner,
    trial.latestLedger + GOOD_FOR_LEDGERS,
    deployment.network.passphrase,
  );
  const [operation] = draft.operations as [Operation.InvokeHostFunction];
  return {
    term,
    family,
    func: operation.func.toXdr('base64'),
    auth: signed.toXdr('base64'),
  };
}
