// Pays for students' check-ins. It is not a general fee payer: it sends exactly one kind of call,
// to exactly one contract, signed by exactly the student that call belongs to, and nothing else.

import {
  Address,
  BASE_FEE,
  Operation,
  scValToNative,
  TransactionBuilder,
  xdr,
  type Keypair,
} from '@stellar/stellar-sdk';
import { server } from '../web/src/chain/account.ts';
import type { SignedCheckIn } from '../web/src/chain/checkin.ts';
import type { Deployment } from '../web/src/chain/network.ts';
import { connect } from '../web/src/chain/term.ts';
import { patiently, read, send } from '../web/src/chain/send.ts';
import { testAccount } from '../web/src/chain/account.ts';
import { settle } from './submit.ts';

/** The most a check-in may cost the server, in stroops. A real one costs a small part of this. */
export const MAX_FEE = 5_000_000;

export class Refused extends Error {}

/**
 * Checks that a signed check-in is exactly what it claims to be, before the server spends anything
 * on it. Returns the parsed call and signature.
 */
export function inspect(
  signed: SignedCheckIn,
  contractId: string,
  student: string,
): { func: xdr.HostFunction; auth: xdr.SorobanAuthorizationEntry } {
  let func: xdr.HostFunction;
  let auth: xdr.SorobanAuthorizationEntry;
  try {
    func = xdr.HostFunction.fromXdr(signed.func, 'base64');
    auth = xdr.SorobanAuthorizationEntry.fromXdr(signed.auth, 'base64');
  } catch {
    throw new Refused('That is not a signed check-in.');
  }

  const isTheCall = (call: xdr.InvokeContractArgs): boolean =>
    Address.fromScAddress(call.contractAddress).toString() === contractId &&
    String(call.functionName) === 'check_in' &&
    call.args.length === 2 &&
    call.args.map((arg) => scValToNative(arg) as unknown).join() ===
      `${signed.term},${signed.family}`;

  if (func.type !== 'hostFunctionTypeInvokeContract' || !isTheCall(func.invokeContract)) {
    throw new Refused('This server only pays for check-ins.');
  }
  const { credentials, rootInvocation } = auth;
  if (
    credentials.type !== 'sorobanCredentialsAddress' &&
    credentials.type !== 'sorobanCredentialsAddressV2'
  ) {
    throw new Refused('The check-in has to be signed by the student.');
  }
  const signer =
    credentials.type === 'sorobanCredentialsAddress' ? credentials.address : credentials.addressV2;
  if (Address.fromScAddress(signer.address).toString() !== student) {
    throw new Refused('The check-in has to be signed by the student.');
  }
  const permitted = rootInvocation.function;
  if (
    permitted.type !== 'sorobanAuthorizedFunctionTypeContractFn' ||
    !isTheCall(permitted.contractFn) ||
    rootInvocation.subInvocations.length > 0
  ) {
    throw new Refused('The signature allows something other than this check-in.');
  }
  return { func, auth };
}

export interface CheckedIn {
  hash: string;
  /** True once enough students are in for the teacher to be paid for this week. */
  weekPassed: boolean;
  /** Set if this check-in also released the week's money to the teacher. */
  paidTeacher?: { hash: string; amount: string };
}

export class Relay {
  private readonly deployment: Deployment;
  private readonly idle: Keypair[];
  private readonly waiting: ((channel: Keypair) => void)[] = [];

  constructor(deployment: Deployment, channels: Keypair[]) {
    this.deployment = deployment;
    this.idle = [...channels];
  }

  async checkIn(signed: SignedCheckIn): Promise<CheckedIn> {
    const { terms } = await connect(this.deployment);
    const view = await patiently(() => read(terms.view({ id: signed.term })));
    const student = view.families[signed.family]?.student;
    if (!student) throw new Refused('There is no family with that number.');
    const { func, auth } = inspect(signed, this.deployment.classDismissed, student);

    return this.withChannel(async (channel) => {
      const network = this.deployment.network;
      const rpcServer = server(network);
      const draft = new TransactionBuilder(await rpcServer.getAccount(channel.publicKey()), {
        fee: BASE_FEE,
        networkPassphrase: network.passphrase,
      })
        .addOperation(Operation.invokeHostFunction({ func, auth: [auth] }))
        .setTimeout(60)
        .build();
      // Fails here, costing nothing, if the contract would refuse it.
      const transaction = await patiently(() => rpcServer.prepareTransaction(draft));
      if (Number(transaction.fee) > MAX_FEE)
        throw new Refused('This check-in would cost too much.');
      transaction.sign(channel);
      const { hash, returnValue } = await settle(network, transaction);
      const weekPassed = returnValue ? scValToNative(returnValue) === true : false;
      return {
        hash,
        weekPassed,
        ...(weekPassed && { paidTeacher: await this.release(signed.term, channel) }),
      };
    });
  }

  /** Passes the week's money on to the teacher, if it has not been yet. Anyone may do this. */
  private async release(term: number, channel: Keypair) {
    const { terms } = await connect(this.deployment, testAccount(channel, this.deployment.network));
    try {
      const sent = await send(() => terms.release({ id: term }));
      return { hash: sent.hash, amount: String(sent.value) };
    } catch {
      return undefined; // already paid by an earlier check-in, or it will be by a later one
    }
  }

  private async withChannel<T>(work: (channel: Keypair) => Promise<T>): Promise<T> {
    const channel =
      this.idle.pop() ?? (await new Promise<Keypair>((free) => this.waiting.push(free)));
    try {
      return await work(channel);
    } finally {
      const next = this.waiting.shift();
      if (next) next(channel);
      else this.idle.push(channel);
    }
  }
}
