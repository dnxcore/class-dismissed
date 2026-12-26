// Students hold no money. So that their keys can still sign a check-in, their accounts have to
// exist on the network, and the sponsor creates them with a balance of zero and carries the
// network's reserve for them.

import { BASE_FEE, Keypair, Operation, TransactionBuilder, type xdr } from '@stellar/stellar-sdk';
import { exists, server } from '../web/src/chain/account.ts';
import type { Network } from '../web/src/chain/network.ts';
import { submit } from './submit.ts';

/** A transaction holds at most 20 signatures: the sponsor's and these. */
const PER_TRANSACTION = 19;

function sponsored(student: string): xdr.Operation[] {
  return [
    Operation.beginSponsoringFutureReserves({ sponsoredId: student }),
    Operation.createAccount({ destination: student, startingBalance: '0' }),
    Operation.endSponsoringFutureReserves({ source: student }),
  ];
}

/** Creates many students' accounts, when this program holds their keys. */
export async function createStudents(
  network: Network,
  sponsor: Keypair,
  students: Keypair[],
): Promise<string[]> {
  const hashes: string[] = [];
  for (let from = 0; from < students.length; from += PER_TRANSACTION) {
    const batch = students.slice(from, from + PER_TRANSACTION);
    const operations = batch.flatMap((student) => sponsored(student.publicKey()));
    hashes.push((await submit(network, sponsor, operations, batch)).hash);
  }
  return hashes;
}

/**
 * For a student whose key is in a browser or a wallet: the account-creating transaction, signed by
 * the sponsor, waiting for the student's signature. Returns null if the account already exists.
 */
export async function studentAccountTransaction(
  network: Network,
  sponsor: Keypair,
  student: string,
): Promise<string | null> {
  Keypair.fromPublicKey(student); // throws on anything that is not an account address
  if (await exists(student, network)) return null;
  const builder = new TransactionBuilder(await server(network).getAccount(sponsor.publicKey()), {
    fee: String(Number(BASE_FEE) * 10),
    networkPassphrase: network.passphrase,
  });
  for (const operation of sponsored(student)) builder.addOperation(operation);
  const transaction = builder.setTimeout(120).build();
  transaction.sign(sponsor);
  return transaction.toXDR();
}
