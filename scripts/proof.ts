// The testnet evidence, produced with the product's own code: a term of 30 families that is taught
// for six weeks and then abandoned, and a refund at the size limit of 40 families. Writes
// deployments/testnet-proof.json. Takes about 12 minutes.
//
//   npm run proof

import { setTimeout as sleep } from 'node:timers/promises';
import { Contract, Keypair, nativeToScVal, rpc, TransactionBuilder } from '@stellar/stellar-sdk';
import { server } from '../web/src/chain/account.ts';
import { format } from '../web/src/chain/amount.ts';
import { connect } from '../web/src/chain/term.ts';
import { read } from '../web/src/chain/send.ts';
import {
  DEMO_PLAN,
  setUpClass,
  teach,
  type ClassPlan,
  type DemoClass,
} from '../server/demo-class.ts';
import { serverKeys } from '../server/keys.ts';
import { Relay } from '../server/relay.ts';
import { settle } from '../server/submit.ts';
import { chosenNetwork, loadDeployment, saveJson } from './files.ts';
import { balanceKey, daysLeft, keepAlive, termKeys } from './keep-alive.ts';

const network = chosenNetwork();
const deployment = loadDeployment(network);
const keys = await serverKeys(network);
const relay = new Relay(deployment, keys.channels);

const transactions: { what: string; hash: string }[] = [];
const say = (what: string, hash?: string) => {
  console.log(`${new Date().toISOString().slice(11, 19)}  ${what}${hash ? `  ${hash}` : ''}`);
  if (hash) transactions.push({ what, hash });
};

// --- 30 families, six weeks taught, then silence -------------------------------------------------

const demo = await setUpClass(deployment, keys, DEMO_PLAN, say);
const checkIns: { week: number; family: number; hash: string }[] = [];
await teach(deployment, demo, relay, say, {
  onCheckIn: (week, family, hash) => checkIns.push({ week: week + 1, family: family + 1, hash }),
});
const before = await state(demo);
say(`Before the button: ${format(before.pot)} test dollars in the pot`);
const main = await dismissWhenOpen(demo);
const after = await state(demo);
say(`After: ${format(after.pot)} in the pot, each family got ${format(main.perFamily)}`);

// --- the largest term the contract allows ---------------------------------------------------------

const limit: ClassPlan = {
  name: 'Size limit: 40 families',
  families: 40,
  weeks: 8,
  taught: 0,
  weekSeconds: 10,
  enrolSeconds: 90,
};
const full = await setUpClass(deployment, keys, limit, say);
const atLimit = await dismissWhenOpen(full);

// --- records ---------------------------------------------------------------------------------------

const student = demo.students[0]!.publicKey();
const account = (await (await fetch(`${horizon()}/accounts/${student}`)).json()) as {
  balances: { asset_type: string; balance: string }[];
  num_sponsored: number;
};

const entries = [
  ...termKeys(deployment.classDismissed, demo.termId),
  ...termKeys(deployment.classDismissed, full.termId),
  balanceKey(deployment.testDollar, deployment.classDismissed),
];
await keepAlive(network, keys.sponsor, entries);

saveJson(`${network.name}-proof.json`, {
  network: network.name,
  contract: deployment.classDismissed,
  term: {
    id: demo.termId,
    families: demo.parents.length,
    weeksTaught: demo.plan.taught,
    weeks: demo.plan.weeks,
    teacher: demo.teacher.publicKey(),
    potBeforeRefund: before.pot,
    potAfterRefund: after.pot,
    teacherReceived: after.teacher,
    refund: main,
    studentWithNoMoney: {
      account: student,
      xlm: account.balances.find((b) => b.asset_type === 'native')?.balance,
      reservesSponsored: account.num_sponsored,
    },
    transactions: transactions.filter((t) => !t.what.startsWith('Size limit')),
    checkIns,
  },
  sizeLimit: { id: full.termId, families: full.parents.length, refund: atLimit },
  storageDaysLeft: (await daysLeft(network, entries)).map(Math.floor),
});
console.log(`Saved deployments/${network.name}-proof.json`);

/** Waits until the refund is open, then has the first parent press the button. */
async function dismissWhenOpen(cls: DemoClass) {
  const parent: Keypair = cls.parents[0]!;
  const { terms } = await connect(deployment);
  const refundAt = Number((await read(terms.view({ id: cls.termId }))).refund_at);
  await sleep(Math.max(0, (refundAt + 7) * 1000 - Date.now()));

  const rpcServer = server(network);
  const call = new Contract(deployment.classDismissed).call(
    'dismiss',
    nativeToScVal(cls.termId, { type: 'u32' }),
  );
  const draft = new TransactionBuilder(await rpcServer.getAccount(parent.publicKey()), {
    fee: '100',
    networkPassphrase: network.passphrase,
  })
    .addOperation(call)
    .setTimeout(90)
    .build();
  const transaction = await rpcServer.prepareTransaction(draft);
  transaction.sign(parent);
  const { hash } = await settle(network, transaction);

  const done = await rpcServer.getTransaction(hash);
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error('Refund not found');
  const envelope = done.envelopeXdr;
  if (envelope.type !== 'envelopeTypeTx') throw new Error('Unexpected envelope');
  const data = envelope.v1.tx.ext;
  if (data.type !== 'sorobanData') throw new Error('No resource data');
  const { instructions, footprint, writeBytes } = data.sorobanData.resources;
  const eventBytes = (done.events.contractEventsXdr[0] ?? []).reduce(
    (sum, event) => sum + event.toXdr().length,
    0,
  );
  const view = await read(terms.view({ id: cls.termId }));
  const perFamily =
    (view.term.fee / BigInt(view.term.weeks)) *
    BigInt(view.term.weeks - popcount(view.progress.passed));
  say(`Parent 1 presses "Class dismissed" for ${view.families.length} families`, hash);
  return {
    hash,
    pressedBy: parent.publicKey(),
    perFamily,
    familiesRefunded: view.families.length - popcount(view.progress.owed),
    instructions,
    entriesRead: footprint.readOnly.length,
    entriesWritten: footprint.readWrite.length,
    bytesWritten: writeBytes,
    eventBytes,
  };
}

async function state(cls: DemoClass) {
  const { terms, dollar } = await connect(deployment);
  const view = await read(terms.view({ id: cls.termId }));
  const families = BigInt(view.families.length);
  const weekly = view.term.fee / BigInt(view.term.weeks);
  const unreleased = view.term.fee - weekly * BigInt(view.progress.released_weeks);
  const teacher = (await dollar.balance({ id: cls.teacher.publicKey() }).catch(() => null))?.result;
  return { pot: view.progress.dismissed ? 0n : unreleased * families, teacher: teacher ?? 0n };
}

function popcount(mask: bigint): number {
  return [...mask.toString(2)].filter((digit) => digit === '1').length;
}

function horizon(): string {
  return network.name === 'testnet'
    ? 'https://horizon-testnet.stellar.org'
    : 'http://localhost:8000';
}
