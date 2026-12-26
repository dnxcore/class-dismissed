import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { NETWORKS, type Deployment, type Network } from '../web/src/chain/network.ts';

/** `testnet` unless the first argument says `local`. */
export function chosenNetwork(): Network {
  const name = process.argv[2] ?? 'testnet';
  if (name !== 'testnet' && name !== 'local') throw new Error(`Unknown network: ${name}`);
  return NETWORKS[name];
}

const folder = new URL('../deployments/', import.meta.url);

export function saveJson(name: string, value: unknown): void {
  mkdirSync(folder, { recursive: true });
  const text = JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? String(v) : v), 2);
  writeFileSync(new URL(name, folder), `${text}\n`);
}

export function loadJson<T>(name: string): T {
  return JSON.parse(readFileSync(new URL(name, folder), 'utf8')) as T;
}

export function loadDeployment(network: Network): Deployment {
  return loadJson<Deployment>(`${network.name}.json`);
}
