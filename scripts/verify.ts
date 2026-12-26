// Checks the testnet evidence in deployments/ against the network itself. Needs no key, sends
// nothing and costs nothing.
//
//   npm run verify

import { connect } from '../web/src/chain/term.ts';
import { read } from '../web/src/chain/send.ts';
import { chosenNetwork, loadDeployment, loadJson } from './files.ts';
import { balanceKey, contractKeys, daysLeft, KEEP_DAYS, termKeys } from './keep-alive.ts';

interface Proof {
  term: {
    id: number;
    families: number;
    weeksTaught: number;
    refund: { hash: string; perFamily: string };
    studentWithNoMoney: { account: string };
    transactions: { what: string; hash: string }[];
    checkIns: { hash: string }[];
  };
  sizeLimit: { id: number; families: number; refund: { hash: string } };
}

const network = chosenNetwork();
const deployment = loadDeployment(network);
const proof = loadJson<Proof>(`${network.name}-proof.json`);
const horizon = 'https://horizon-testnet.stellar.org';
let failures = 0;

function check(what: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}${detail ? `  ${detail}` : ''}`);
  if (!ok) failures += 1;
}

async function get<T>(path: string): Promise<T | undefined> {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const response = await fetch(`${horizon}/${path}`);
    if (response.ok) return (await response.json()) as T;
    if (response.status !== 429) return undefined;
    await new Promise((done) => setTimeout(done, 2000 * attempt));
  }
  return undefined;
}

// 1. Every recorded transaction is there and succeeded.
const hashes = [
  ...proof.term.transactions.map((t) => t.hash),
  ...proof.term.checkIns.map((t) => t.hash),
  proof.term.refund.hash,
  proof.sizeLimit.refund.hash,
];
let good = 0;
for (const hash of new Set(hashes)) {
  if ((await get<{ successful: boolean }>(`transactions/${hash}`))?.successful) good += 1;
  else console.log(`      missing or failed: ${hash}`);
}
check(
  `${good} of ${new Set(hashes).size} recorded transactions succeeded`,
  good === new Set(hashes).size,
);

// 2. The contract still says what happened.
const { terms } = await connect(deployment);
for (const [id, families] of [
  [proof.term.id, proof.term.families],
  [proof.sizeLimit.id, proof.sizeLimit.families],
] as const) {
  const view = await read(terms.view({ id }));
  check(
    `term ${id}: ${families} families, dismissed, nothing left owing`,
    view.families.length === families && view.progress.dismissed && view.progress.owed === 0n,
  );
}

// 3. The refund of the main term was one transaction that paid every family.
const effects = await get<{ _embedded: { records: { type: string; amount?: string }[] } }>(
  `transactions/${proof.term.refund.hash}/operations?include_failed=false`,
);
check('the refund is a single operation', effects?._embedded.records.length === 1);
const changes = (
  effects?._embedded.records[0] as { asset_balance_changes?: { to: string; amount: string }[] }
)?.asset_balance_changes;
const refund = Number(proof.term.refund.perFamily) / 1e7;
check(
  `it moved ${refund} test dollars to each of ${proof.term.families} families`,
  changes?.length === proof.term.families && changes.every((c) => Number(c.amount) === refund),
);

// 4. The student who checked in holds no money.
const student = await get<{ balances: { asset_type: string; balance: string }[] }>(
  `accounts/${proof.term.studentWithNoMoney.account}`,
);
const xlm = student?.balances.find((b) => b.asset_type === 'native')?.balance;
check("a student's account holds no XLM", Number(xlm) === 0, `${xlm} XLM`);

// 5. The entries will outlive the judging.
const keys = [
  ...(await contractKeys(network, deployment.classDismissed)),
  ...(await contractKeys(network, deployment.faucetMock)),
  ...(await contractKeys(network, deployment.testDollar)),
  ...termKeys(deployment.classDismissed, proof.term.id),
  ...termKeys(deployment.classDismissed, proof.sizeLimit.id),
  balanceKey(deployment.testDollar, deployment.classDismissed),
];
const least = Math.floor(Math.min(...(await daysLeft(network, keys))));
// Rent runs down a day per day; what matters is that it was paid at least this far ahead.
check(
  `${keys.length} storage entries are paid up`,
  least > 0,
  `${least} days left (paid for ${KEEP_DAYS}+)`,
);

process.exit(failures ? 1 : 0);
