import { contract } from '@stellar/stellar-sdk';
import type { Account } from './account.ts';
import type { Deployment } from './network.ts';

// These types mirror contracts/class-dismissed/src. Amounts are bigints with 7 decimals, times are
// unix seconds, and in every mask bit `w` stands for week `w`, counted from 0.

export interface Term {
  teacher: string;
  token: string;
  name: string;
  fee: bigint;
  weeks: number;
  makeup_weeks: number;
  week_seconds: bigint;
  start: bigint;
  quorum_percent: number;
}

export interface Family {
  parent: string;
  student: string;
}

export interface Progress {
  opened: bigint;
  passed: bigint;
  attendance: bigint[];
  released_weeks: number;
  dismissed: boolean;
  owed: bigint;
}

export interface View {
  term: Term;
  families: Family[];
  progress: Progress;
  needed: number;
  refund_at: bigint;
  now: bigint;
}

/** A contract method: takes named arguments and gives back a transaction, already simulated. */
type Method<Args, Out> = (args: Args) => Promise<contract.AssembledTransaction<Out>>;
type Getter<Out> = () => Promise<contract.AssembledTransaction<Out>>;
type Result<T> = contract.Result<T>;

export interface ClassDismissed {
  create_term: Method<{ term: Term }, Result<number>>;
  join: Method<{ id: number; parent: string; student: string }, Result<number>>;
  open_class: Method<{ id: number }, Result<number>>;
  check_in: Method<{ id: number; family: number }, Result<boolean>>;
  release: Method<{ id: number }, Result<bigint>>;
  dismiss: Method<{ id: number }, Result<bigint>>;
  claim: Method<{ id: number; family: number }, Result<bigint>>;
  view: Method<{ id: number }, Result<View>>;
  term_count: Getter<number>;
}

export interface FaucetMock {
  drip: Method<{ to: string }, null>;
}

export interface Token {
  balance: Method<{ id: string }, bigint>;
}

export interface Contracts {
  terms: ClassDismissed;
  faucet: FaucetMock;
  dollar: Token;
}

/**
 * Connects to the deployment's contracts. The descriptions of their methods are read from the
 * network, so they always match what is deployed. Without an account you can only read.
 */
export async function connect(deployment: Deployment, account?: Account): Promise<Contracts> {
  const { rpcUrl, passphrase } = deployment.network;
  const at = async <T>(contractId: string): Promise<T> =>
    (await contract.Client.from<T>({
      contractId,
      rpcUrl,
      networkPassphrase: passphrase,
      allowHttp: rpcUrl.startsWith('http://'),
      ...(account && { publicKey: account.address, signTransaction: account.signTransaction }),
    })) as T;
  const [terms, faucet, dollar] = await Promise.all([
    at<ClassDismissed>(deployment.classDismissed),
    at<FaucetMock>(deployment.faucetMock),
    at<Token>(deployment.testDollar),
  ]);
  return { terms, faucet, dollar };
}
