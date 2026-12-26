import { contract, Keypair, rpc, type authorizeEntry } from '@stellar/stellar-sdk';
import type { Network } from './network.ts';

/** Anyone who can sign: a test key held by this program, or a person's own wallet. */
export interface Account {
  address: string;
  /** Signs a whole transaction, which the account also pays for. */
  signTransaction: contract.SignTransaction;
  /** Signs permission for one contract call that somebody else pays for. */
  authSigner: Parameters<typeof authorizeEntry>[1];
}

export function testAccount(keypair: Keypair, network: Network): Account {
  return {
    address: keypair.publicKey(),
    signTransaction: contract.basicNodeSigner(keypair, network.passphrase).signTransaction,
    authSigner: keypair,
  };
}

export function server(network: Network): rpc.Server {
  return new rpc.Server(network.rpcUrl, { allowHttp: network.rpcUrl.startsWith('http://') });
}

export async function exists(address: string, network: Network): Promise<boolean> {
  try {
    await server(network).getAccount(address);
    return true;
  } catch (error) {
    if (error instanceof Error && /not found/i.test(error.message)) return false;
    throw error;
  }
}

/** Creates the account on the test network, with XLM for fees. Does nothing if it already exists. */
export async function fundAccount(address: string, network: Network): Promise<void> {
  if (await exists(address, network)) return;
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(`${network.friendbotUrl}?addr=${address}`);
    if (response.ok) return;
    if (/already|op_already_exists/i.test(await response.text())) return;
    if (attempt === 4) {
      throw new Error(`The network's faucet refused to create an account (${response.status}).`);
    }
    await new Promise((done) => setTimeout(done, 1500 * attempt));
  }
}
