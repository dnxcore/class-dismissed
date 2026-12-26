// Stellar charges rent for storage. This pays it far enough ahead that the testnet entries judges
// will look at stay readable for at least 120 days, and reports what each entry then has left.
//
//   npm run verify   checks the result

import {
  Address,
  BASE_FEE,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  xdr,
  type Keypair,
} from '@stellar/stellar-sdk';
import { server } from '../web/src/chain/account.ts';
import type { Network } from '../web/src/chain/network.ts';
import { settle } from '../server/submit.ts';

const DAY = 17_280; // ledgers, at 5 seconds each
export const KEEP_DAYS = 120;
const EXTEND_TO = 130 * DAY;

export function persistentKey(contractId: string, key: xdr.ScVal): xdr.LedgerKey {
  return xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(contractId).toScAddress(),
      key,
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
}

/** The contract's own entry and, for a wasm contract, the entry holding its code. */
export async function contractKeys(network: Network, contractId: string): Promise<xdr.LedgerKey[]> {
  const instance = persistentKey(contractId, xdr.ScVal.scvLedgerKeyContractInstance());
  const { entries } = await server(network).getLedgerEntries(instance);
  const data = entries[0]?.val;
  if (data?.type !== 'contractData' || data.contractData.val.type !== 'scvContractInstance') {
    throw new Error(`No contract at ${contractId}`);
  }
  const { executable } = data.contractData.val.instance;
  if (executable.type !== 'contractExecutableWasm') return [instance];
  const code = xdr.LedgerKey.contractCode(
    new xdr.LedgerKeyContractCode({ hash: executable.wasmHash }),
  );
  return [instance, code];
}

/** The three entries a term lives in. */
export function termKeys(contractId: string, term: number): xdr.LedgerKey[] {
  return ['Term', 'Roster', 'Progress'].map((name) =>
    persistentKey(
      contractId,
      xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), xdr.ScVal.scvU32(term)]),
    ),
  );
}

/** Where a token contract keeps another contract's balance. */
export function balanceKey(token: string, holder: string): xdr.LedgerKey {
  return persistentKey(
    token,
    xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Balance'), new Address(holder).toScVal()]),
  );
}

/** Ledgers each entry has left, in days. */
export async function daysLeft(network: Network, keys: xdr.LedgerKey[]): Promise<number[]> {
  const { entries, latestLedger } = await server(network).getLedgerEntries(...keys);
  if (entries.length !== keys.length) {
    throw new Error(`Only ${entries.length} of ${keys.length} entries are there`);
  }
  return entries.map((entry) => ((entry.liveUntilLedgerSeq ?? 0) - latestLedger) / DAY);
}

export async function keepAlive(
  network: Network,
  payer: Keypair,
  keys: xdr.LedgerKey[],
): Promise<void> {
  const rpcServer = server(network);
  const draft = new TransactionBuilder(await rpcServer.getAccount(payer.publicKey()), {
    fee: BASE_FEE,
    networkPassphrase: network.passphrase,
  })
    .addOperation(Operation.extendFootprintTtl({ extendTo: EXTEND_TO }))
    .setSorobanData(new SorobanDataBuilder().setReadOnly(keys).build())
    .setTimeout(90)
    .build();
  const transaction = await rpcServer.prepareTransaction(draft);
  transaction.sign(payer);
  await settle(network, transaction);
  const least = Math.floor(Math.min(...(await daysLeft(network, keys))));
  console.log(`Storage rent paid: ${keys.length} entries live for at least ${least} more days`);
}
