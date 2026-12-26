// Everything on your own machine: a private Stellar network in Docker, the contracts and the page.
// Needs Docker, Rust and the Stellar CLI. The browser tests run against this in CI.
//
//   npm run demo:local
//   npm run demo:local -- --no-page    stops after deploying (used by the tests)

import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { Keypair } from '@stellar/stellar-sdk';
import { fundAccount, server } from '../web/src/chain/account.ts';
import { NETWORKS } from '../web/src/chain/network.ts';

// Protocol 30, the version testnet runs. Pinned so that it can't change under the demo.
const IMAGE =
  'stellar/quickstart:testing@sha256:ba6e77efbf5fff3496a3498d27ac0008a0bba62b8d6de49c7d9a2b0cc7a669e5';
const CONTAINER = 'class-dismissed-network';
const network = NETWORKS.local;

need('docker', ['info'], 'Start Docker first. It runs the private Stellar network.');
need('stellar', ['--version'], 'Install the Stellar CLI first.');

if (!(await isUp())) {
  console.log('Starting a private Stellar network');
  spawnSync('docker', ['rm', '--force', CONTAINER], { stdio: 'ignore' });
  const options = ['--detach', '--name', CONTAINER, '--publish', '127.0.0.1:8000:8000'];
  // Testnet's limits, so that what fits here fits there.
  run('docker', ['run', ...options, IMAGE, '--local', '--limits', 'testnet']);
  await until(isUp, 'The network did not start within 4 minutes. Is port 8000 free?');
}
run('stellar', ['contract', 'build']);
run(process.execPath, ['scripts/deploy.ts', 'local']);
if (!process.argv.includes('--no-page')) {
  run('npx', ['vite', '--open', '--port', '5212'], { VITE_NETWORK: 'local' });
}

/** Up means more than answering: it can also create accounts, which starts last. */
async function isUp(): Promise<boolean> {
  try {
    if ((await server(network).getHealth()).status !== 'healthy') return false;
    await fundAccount(Keypair.random().publicKey(), network);
    return true;
  } catch {
    return false;
  }
}

async function until(ready: () => Promise<boolean>, problem: string): Promise<void> {
  for (let tries = 0; tries < 120; tries++) {
    if (await ready()) return;
    await sleep(2000);
  }
  stop(problem);
}

function need(command: string, args: string[], problem: string): void {
  if (spawnSync(command, args, { stdio: 'ignore' }).status !== 0) stop(problem);
}

function run(command: string, args: string[], env: Record<string, string> = {}): void {
  const shell = process.platform === 'win32' && command === 'npx'; // npx is a script on Windows
  const { status } = spawnSync(command, args, {
    stdio: 'inherit',
    shell,
    env: { ...process.env, ...env },
  });
  if (status !== 0) stop(`"${command} ${args.join(' ')}" failed.`);
}

function stop(problem: string): never {
  console.error(problem);
  process.exit(1);
}
