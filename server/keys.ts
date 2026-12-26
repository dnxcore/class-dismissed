// The server's own test accounts. They are made on this computer the first time they are needed,
// funded by the test network's faucet, and kept in .data/, which git ignores.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Keypair } from '@stellar/stellar-sdk';
import { fundAccount } from '../web/src/chain/account.ts';
import type { Network } from '../web/src/chain/network.ts';

/** How many check-ins the server can have in flight at once: one per channel account. */
export const CHANNELS = 8;

export interface ServerKeys {
  /** Creates students' accounts and pays their reserves. */
  sponsor: Keypair;
  /** Pay the fees of check-ins. Several, because each can only send one transaction at a time. */
  channels: Keypair[];
}

let loading: Promise<ServerKeys> | undefined;

export function serverKeys(network: Network): Promise<ServerKeys> {
  loading ??= load(network).catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

async function load(network: Network): Promise<ServerKeys> {
  const folder = new URL('../.data/', import.meta.url);
  const file = new URL(`${network.name}.json`, folder);
  let secrets: string[] = [];
  try {
    secrets = JSON.parse(readFileSync(file, 'utf8')) as string[];
  } catch {
    // First run on this computer.
  }
  while (secrets.length < CHANNELS + 1) secrets.push(Keypair.random().secret());
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, JSON.stringify(secrets), { mode: 0o600 });

  const [sponsor, ...channels] = secrets.map((secret) => Keypair.fromSecret(secret));
  // One at a time: the faucet turns bursts away.
  for (const key of [sponsor!, ...channels]) await fundAccount(key.publicKey(), network);
  return { sponsor: sponsor!, channels };
}
