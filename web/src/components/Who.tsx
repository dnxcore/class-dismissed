import { Keypair } from '@stellar/stellar-sdk';
import { useState } from 'react';
import { testAccount, type Account } from '../chain/account.ts';
import type { DemoStatus } from '../chain/api.ts';
import { connectWallet } from '../chain/wallet.ts';
import { browserKey, deployment } from '../session.ts';
import { AccountLink } from '../ui/Links.tsx';
import { explain } from '../ui/explain.ts';

export type Role = 'teacher' | 'parent' | 'student';

export interface Actor {
  account: Account;
  keypair: Keypair | undefined;
  /** 'browser', 'wallet', or 'demo'. */
  source: string;
}

export interface Picked {
  actor: Actor;
  picker: React.ReactNode;
}

/**
 * Who this person is acting as: a key of this browser's own, a wallet, or, in the demo class, one
 * of the labelled test people.
 */
export function useActor(role: Role, demo: DemoStatus | undefined, isDemo: boolean): Picked {
  const [chosen, setChosen] = useState<string>();
  const [family, setFamily] = useState(0);
  const [wallet, setWallet] = useState<Account>();
  const [problem, setProblem] = useState<string>();

  const keys = isDemo ? demo?.keys : undefined;
  const source = chosen ?? (keys ? 'demo' : 'browser');

  let keypair: Keypair | undefined;
  if (source === 'demo' && keys) {
    const secret =
      role === 'teacher'
        ? keys.teacher
        : role === 'parent'
          ? keys.parents[family]!
          : keys.students[family]!;
    keypair = Keypair.fromSecret(secret);
  } else if (source !== 'wallet' || !wallet) {
    keypair = browserKey(role === 'student' ? 'student' : 'me');
  }
  const account =
    source === 'wallet' && wallet ? wallet : testAccount(keypair!, deployment.network);

  const choose = async (value: string) => {
    setProblem(undefined);
    if (value === 'wallet' && !wallet) {
      try {
        setWallet(await connectWallet(deployment.network));
      } catch (cause) {
        setProblem(explain(cause));
        return;
      }
    }
    setChosen(value);
  };

  const picker = (
    <div className="who">
      <label>
        Acting as
        <select value={source} onChange={(e) => void choose(e.target.value)}>
          {keys && <option value="demo">a demo {role} (test account)</option>}
          <option value="browser">this browser's own test key</option>
          <option value="wallet">my Freighter wallet</option>
        </select>
      </label>
      {source === 'demo' && role !== 'teacher' && (
        <label>
          Family
          <select value={family} onChange={(e) => setFamily(Number(e.target.value))}>
            {keys!.parents.map((_, f) => (
              <option key={f} value={f}>
                {f + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      <span className="address">
        <AccountLink address={account.address} />
      </span>
      {problem && <p className="error">{problem}</p>}
    </div>
  );
  return { actor: { account, keypair, source }, picker };
}
