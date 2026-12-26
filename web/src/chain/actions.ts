// The things a person can do, each as one function. Used by the page.

import { Asset, BASE_FEE, Keypair, Operation, rpc, TransactionBuilder } from '@stellar/stellar-sdk';
import { exists, fundAccount, server, type Account } from './account.ts';
import { api, type CheckInReceipt } from './api.ts';
import { signCheckIn } from './checkin.ts';
import type { Deployment } from './network.ts';
import { send } from './send.ts';
import { connect, type Term, type View } from './term.ts';

export type Say = (label: string) => void;

export async function checkIn(
  deployment: Deployment,
  term: number,
  family: number,
  student: Account,
): Promise<CheckInReceipt> {
  return api.checkIn(await signCheckIn(deployment, term, family, student));
}

/** Creates the student's account, with no money in it, if it does not exist yet. */
export async function createStudentAccount(
  deployment: Deployment,
  student: Keypair,
): Promise<string | undefined> {
  const { transaction } = await api.studentAccount(student.publicKey());
  if (!transaction) return undefined;
  const signed = TransactionBuilder.fromXDR(transaction, deployment.network.passphrase);
  signed.sign(student);
  const rpcServer = server(deployment.network);
  const sent = await rpcServer.sendTransaction(signed);
  const settled =
    sent.status === 'PENDING'
      ? await rpcServer.pollTransaction(sent.hash, { attempts: 60 })
      : undefined;
  if (settled?.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new Error('The student account could not be created. Try again.');
  }
  return sent.hash;
}

export interface Joining {
  parent: Account;
  /** A key on this device, or the address of one that already has an account. */
  student: Keypair | string;
}

/** Everything between "I want to pay" and a seat in the term. */
export async function join(
  deployment: Deployment,
  term: number,
  view: View,
  { parent, student }: Joining,
  say: Say,
): Promise<{ hash: string; family: number }> {
  const address = typeof student === 'string' ? student.trim() : student.publicKey();
  say('Getting your test account ready');
  await fundAccount(parent.address, deployment.network);
  if (typeof student !== 'string') {
    say("Creating the student's account (free)");
    await createStudentAccount(deployment, student);
  } else if (!(await exists(address, deployment.network))) {
    throw new Error(
      "That student key has no account yet. Create it from the student's page first.",
    );
  }

  const { terms, faucet, dollar } = await connect(deployment, parent);
  let balance = await dollar
    .balance({ id: parent.address })
    .then((held) => held.result)
    .catch(() => 0n);
  for (let drips = 0; balance < view.term.fee && drips < 5; drips++) {
    say('Getting test dollars from the faucet');
    await send(() => faucet.drip({ to: parent.address }));
    balance = (await dollar.balance({ id: parent.address })).result;
  }

  say('Paying the fee into the contract');
  const { hash, value } = await send(() =>
    terms.join({ id: term, parent: parent.address, student: address }),
  );
  return { hash, family: value };
}

/** Opts an account in to the test dollar, as anyone must before they can receive one. */
async function trustTestDollar(deployment: Deployment, account: Account): Promise<void> {
  const { dollar } = await connect(deployment);
  // Reading `result` is what throws for an account that has no trustline yet.
  const trusted = await dollar
    .balance({ id: account.address })
    .then((held) => held.result >= 0n)
    .catch(() => false);
  if (trusted) return;
  const rpcServer = server(deployment.network);
  const { passphrase } = deployment.network;
  const draft = new TransactionBuilder(await rpcServer.getAccount(account.address), {
    fee: BASE_FEE,
    networkPassphrase: passphrase,
  })
    .addOperation(
      Operation.changeTrust({
        asset: new Asset(deployment.asset.code, deployment.asset.issuer),
      }),
    )
    .setTimeout(90)
    .build();
  const { signedTxXdr } = await account.signTransaction(draft.toXDR(), {
    networkPassphrase: passphrase,
  });
  const sent = await rpcServer.sendTransaction(TransactionBuilder.fromXDR(signedTxXdr, passphrase));
  const settled = await rpcServer.pollTransaction(sent.hash, { attempts: 60 });
  if (settled.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    throw new Error("Your account couldn't be set up to receive test dollars. Try again.");
  }
}

export type NewTerm = Omit<Term, 'teacher' | 'token'>;

export async function createTerm(
  deployment: Deployment,
  teacher: Account,
  plan: NewTerm,
  say: Say,
) {
  say('Making sure your test account has XLM for the fee');
  await fundAccount(teacher.address, deployment.network);
  say('Setting your account up to receive test dollars');
  await trustTestDollar(deployment, teacher);
  say('Creating the term');
  const { terms } = await connect(deployment, teacher);
  return send(() =>
    terms.create_term({
      term: { ...plan, teacher: teacher.address, token: deployment.testDollar },
    }),
  );
}

export async function openClass(deployment: Deployment, term: number, teacher: Account) {
  await fundAccount(teacher.address, deployment.network);
  const { terms } = await connect(deployment, teacher);
  return send(() => terms.open_class({ id: term }));
}

export async function release(deployment: Deployment, term: number, anyone: Account) {
  await fundAccount(anyone.address, deployment.network);
  const { terms } = await connect(deployment, anyone);
  return send(() => terms.release({ id: term }));
}

/** Class dismissed. */
export async function dismiss(deployment: Deployment, term: number, presser: Account) {
  await fundAccount(presser.address, deployment.network);
  const { terms } = await connect(deployment, presser);
  return send(() => terms.dismiss({ id: term }));
}

export async function claim(deployment: Deployment, term: number, family: number, anyone: Account) {
  await fundAccount(anyone.address, deployment.network);
  const { terms } = await connect(deployment, anyone);
  return send(() => terms.claim({ id: term, family }));
}
