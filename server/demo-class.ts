// The demo class: a teacher and thirty families, all labelled test accounts made for this run.
// It is played out with real transactions on the test network. Each student's check-in is signed
// with that student's own key and goes through the same relay a person's check-in does.

import { setTimeout as sleep } from 'node:timers/promises';
import { Asset, Contract, Keypair, nativeToScVal, Operation } from '@stellar/stellar-sdk';
import { fundAccount, testAccount } from '../web/src/chain/account.ts';
import { dollars } from '../web/src/chain/amount.ts';
import { signCheckIn } from '../web/src/chain/checkin.ts';
import type { Deployment } from '../web/src/chain/network.ts';
import { messageOf } from '../web/src/ui/explain.ts';
import { send } from '../web/src/chain/send.ts';
import { connect } from '../web/src/chain/term.ts';
import type { ServerKeys } from './keys.ts';
import type { Relay } from './relay.ts';
import { createStudents } from './sponsor.ts';
import { submit, submitWithRoom } from './submit.ts';

export interface ClassPlan {
  name: string;
  families: number;
  weeks: number;
  /** Weeks the teacher turns up for before going silent. */
  taught: number;
  weekSeconds: number;
  /** Time left for families to join before week 1. */
  enrolSeconds: number;
  /** A family whose student never checks in by themself, so that a person can. */
  leaveForYou?: number;
}

export const DEMO_PLAN: ClassPlan = {
  name: 'Demo class: Grade 10 maths',
  families: 30,
  weeks: 8,
  taught: 6,
  weekSeconds: 60,
  enrolSeconds: 60,
};

const FEE = dollars(80);
const QUORUM_PERCENT = 50;
/** The ledger's clock trails this computer's by up to about one ledger. */
const LEDGER_LAG_SECONDS = 6;

export interface DemoClass {
  plan: ClassPlan;
  termId: number;
  start: number;
  teacher: Keypair;
  parents: Keypair[];
  students: Keypair[];
}

export type Say = (text: string, hash?: string) => void;

function testDollarAsset({ asset }: Deployment): Asset {
  return new Asset(asset.code, asset.issuer);
}

/** Creates the accounts and the term, and has every family pay its fee. */
export async function setUpClass(
  deployment: Deployment,
  keys: ServerKeys,
  plan: ClassPlan,
  say: Say,
): Promise<DemoClass> {
  const { network } = deployment;
  const teacher = Keypair.random();
  const parents = Array.from({ length: plan.families }, () => Keypair.random());
  const students = Array.from({ length: plan.families }, () => Keypair.random());

  say(`Creating test accounts for a teacher and ${plan.families} families`);
  await fundAccount(teacher.publicKey(), network);
  // The teacher opts in to the test dollar, as anyone must before they can receive one.
  await submit(network, teacher, [Operation.changeTrust({ asset: testDollarAsset(deployment) })]);
  await submit(
    network,
    keys.sponsor,
    parents.map((parent) =>
      Operation.createAccount({ destination: parent.publicKey(), startingBalance: '5' }),
    ),
  );
  await createStudents(network, keys.sponsor, students);
  say('Students have accounts with no money in them; the server carries the reserve');

  const start = Math.floor(Date.now() / 1000) + plan.enrolSeconds;
  const teacherAccount = testAccount(teacher, network);
  const { terms } = await connect(deployment, teacherAccount);
  const created = await send(() =>
    terms.create_term({
      term: {
        teacher: teacher.publicKey(),
        token: deployment.testDollar,
        name: plan.name,
        fee: FEE,
        weeks: plan.weeks,
        makeup_weeks: 0,
        week_seconds: BigInt(plan.weekSeconds),
        start: BigInt(start),
        quorum_percent: QUORUM_PERCENT,
      },
    }),
  );
  const termId = created.value;
  say(`Teacher created term ${termId}`, created.hash);

  say('Each parent takes test dollars and pays the fee into the contract');
  const faucet = new Contract(deployment.faucetMock);
  const contract = new Contract(deployment.classDismissed);
  await Promise.all(
    parents.map(async (parent, i) => {
      const address = nativeToScVal(parent.publicKey(), { type: 'address' });
      await submit(network, parent, [faucet.call('drip', address)]);
      await submitWithRoom(
        network,
        parent,
        contract.call(
          'join',
          nativeToScVal(termId, { type: 'u32' }),
          address,
          nativeToScVal(students[i]!.publicKey(), { type: 'address' }),
        ),
      );
    }),
  );

  // The roster is in the order the joins landed. Line the keys up with it.
  const view = (await terms.view({ id: termId })).result.unwrap();
  const bySeat = view.families.map((family) => ({
    parent: parents.find((key) => key.publicKey() === family.parent)!,
    student: students.find((key) => key.publicKey() === family.student)!,
  }));
  say(`${bySeat.length} families joined and paid`);
  return {
    plan,
    termId,
    start,
    teacher,
    parents: bySeat.map((family) => family.parent),
    students: bySeat.map((family) => family.student),
  };
}

/** Which students miss which class, the same every run: about one in eleven. */
export function isAbsent(family: number, week: number): boolean {
  return (family * 7 + week * 3) % 11 === 5;
}

export interface Watch {
  /** Aborting it makes the teacher stop coming at once. */
  signal?: AbortSignal;
  onWeek?: (week: number) => void;
  onCheckIn?: (week: number, family: number, hash: string) => void;
}

/** Teaches the weeks the plan says, one by one as the clock reaches them, then goes silent. */
export async function teach(
  deployment: Deployment,
  demo: DemoClass,
  relay: Relay,
  say: Say,
  { signal, onWeek, onCheckIn }: Watch = {},
): Promise<void> {
  const { network } = deployment;
  const { terms } = await connect(deployment, testAccount(demo.teacher, network));
  for (let week = 0; week < demo.plan.taught; week++) {
    const opensAt = (demo.start + week * demo.plan.weekSeconds + LEDGER_LAG_SECONDS) * 1000;
    await sleep(Math.max(0, opensAt - Date.now()), undefined, { signal }).catch(() => {});
    if (signal?.aborted) break;
    onWeek?.(week);
    const opened = await send(() => terms.open_class({ id: demo.termId }));
    say(`Week ${week + 1}: the teacher opens class`, opened.hash);

    const present = demo.students.flatMap((key, family) =>
      family === demo.plan.leaveForYou || isAbsent(family, week) ? [] : [{ key, family }],
    );
    const results = await Promise.allSettled(
      present.map(async ({ key, family }) => {
        const signed = await signCheckIn(
          deployment,
          demo.termId,
          family,
          testAccount(key, network),
        );
        const done = await relay.checkIn(signed);
        onCheckIn?.(week, family, done.hash);
        if (done.paidTeacher) {
          say(
            `Week ${week + 1}: enough students are in, so the week's fees go to the teacher`,
            done.paidTeacher.hash,
          );
        }
      }),
    );
    const failed = results.filter((result) => result.status === 'rejected');
    say(`Week ${week + 1}: ${present.length - failed.length} students checked in`);
    if (failed.length) console.warn(`Week ${week + 1}: ${messageOf(failed[0]!.reason)}`);
  }
  say('The teacher has stopped coming. Two weeks without a class opens the refund.');
}
