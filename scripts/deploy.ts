// Deploys the term contract, the mock faucet and the test dollar.
//
//   npm run deploy            Stellar testnet
//   npm run deploy local      the local network
//
// It creates throwaway accounts for the job, so it needs no key and saves none. That is safe
// because the term contract has no admin: once deployed, the deployer can do nothing with it.

import { readFileSync } from 'node:fs';
import { Asset, contract, hash, Keypair, Operation } from '@stellar/stellar-sdk';
import { fundAccount, testAccount } from '../web/src/chain/account.ts';
import type { Deployment } from '../web/src/chain/network.ts';
import { send } from '../web/src/chain/send.ts';
import { submit } from '../server/submit.ts';
import { chosenNetwork, saveJson } from './files.ts';
import { keepAlive, contractKeys } from './keep-alive.ts';

const network = chosenNetwork();
const wasm = (name: string) =>
  readFileSync(new URL(`../target/wasm32v1-none/release/${name}.wasm`, import.meta.url));

const deployer = Keypair.random();
const issuer = Keypair.random();
for (const key of [deployer, issuer]) await fundAccount(key.publicKey(), network);
console.log(`Deploying to ${network.name}`);

// The test dollar: a classic asset, like a real stablecoin, with its token contract.
const asset = new Asset('TESTUSD', issuer.publicKey());
await submit(network, deployer, [Operation.createStellarAssetContract({ asset })]);
const testDollar = asset.contractId(network.passphrase);
console.log(`  test dollar      ${testDollar}`);

const classDismissed = await deployWasm('class_dismissed', null); // no constructor
const faucetMock = await deployWasm('faucet_mock', { token: testDollar });

// From here on only the faucet contract can create test dollars.
const admin = await contract.Client.from<TokenAdmin>(options(testDollar, issuer));
await send(() => admin.set_admin({ new_admin: faucetMock }));

const deployment: Deployment = {
  network,
  classDismissed,
  faucetMock,
  testDollar,
  asset: { code: asset.getCode(), issuer: issuer.publicKey() },
};
saveJson(`${network.name}.json`, deployment);
console.log(`Saved deployments/${network.name}.json`);

// Rent only matters where judges will look. The local network is thrown away.
if (network.name === 'testnet') {
  await keepAlive(network, deployer, [
    ...(await contractKeys(network, classDismissed)),
    ...(await contractKeys(network, faucetMock)),
    ...(await contractKeys(network, testDollar)),
  ]);
}

interface TokenAdmin {
  set_admin: (args: { new_admin: string }) => Promise<contract.AssembledTransaction<null>>;
}

function options(contractId: string, signer: Keypair) {
  const account = testAccount(signer, network);
  return {
    contractId,
    rpcUrl: network.rpcUrl,
    networkPassphrase: network.passphrase,
    allowHttp: network.rpcUrl.startsWith('http://'),
    publicKey: account.address,
    signTransaction: account.signTransaction,
  };
}

async function deployWasm(name: string, args: Record<string, string> | null): Promise<string> {
  const code = wasm(name);
  await submit(network, deployer, [Operation.uploadContractWasm({ wasm: code })]);
  const { contractId: _, ...common } = options('', deployer);
  const transaction = await contract.Client.deploy(args, { ...common, wasmHash: hash(code) });
  const { result } = await transaction.signAndSend();
  const address = result.options.contractId;
  console.log(`  ${name.padEnd(16)} ${address}`);
  return address;
}
