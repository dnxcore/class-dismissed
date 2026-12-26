import { Keypair } from '@stellar/stellar-sdk';
import type { Deployment } from './chain/network.ts';

const deployments = import.meta.glob<Deployment>('../../deployments/{testnet,local}.json', {
  eager: true,
  import: 'default',
});

/** The deployment this page talks to: testnet, unless it was started with VITE_NETWORK=local. */
export const deployment: Deployment =
  deployments[`../../deployments/${import.meta.env.VITE_NETWORK ?? 'testnet'}.json`]!;

// Saved per deployment, so a new deployment starts clean.
const storageKey = (name: string) =>
  `class-dismissed:${deployment.classDismissed.slice(0, 12)}:${name}`;

export function load(name: string): string | undefined {
  return localStorage.getItem(storageKey(name)) ?? undefined;
}

export function save(name: string, value: string): void {
  localStorage.setItem(storageKey(name), value);
}

/**
 * This browser's own test keys. `me` teaches or pays; `student` checks in. They live in this
 * browser only and hold nothing of value, which is what lets someone try everything without a
 * wallet.
 */
export function browserKey(name: 'me' | 'student'): Keypair {
  const saved = load(`key-${name}`);
  if (saved) return Keypair.fromSecret(saved);
  const fresh = Keypair.random();
  save(`key-${name}`, fresh.secret());
  return fresh;
}
