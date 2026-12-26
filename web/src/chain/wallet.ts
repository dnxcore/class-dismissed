import freighter from '@stellar/freighter-api';
import type { Account } from './account.ts';
import type { Network } from './network.ts';

const GET_FREIGHTER = 'No Freighter wallet found in this browser. The test keys work without one.';

/** Asks the person's Freighter browser wallet for their address, and signs with it from then on. */
export async function connectWallet(network: Network): Promise<Account> {
  const { isConnected } = await freighter.isConnected();
  if (!isConnected) throw new Error(GET_FREIGHTER);
  const { address } = check(await freighter.requestAccess());
  const { networkPassphrase } = check(await freighter.getNetworkDetails());
  if (networkPassphrase !== network.passphrase) {
    throw new Error(
      `Your wallet is on another network. Switch it to ${network.name} and try again.`,
    );
  }
  const options = { networkPassphrase: network.passphrase, address };
  return {
    address,
    signTransaction: async (transaction) =>
      check(await freighter.signTransaction(transaction, options)),
    // Signs permission for one call. Somebody else sends it and pays.
    authSigner: async (preimage) => {
      const { signedAuthEntry } = check(
        await freighter.signAuthEntry(preimage.toXdr('base64'), options),
      );
      if (!signedAuthEntry) throw new Error('Your wallet did not sign.');
      const bytes = Uint8Array.from(atob(signedAuthEntry), (c) => c.charCodeAt(0));
      return { signature: bytes, publicKey: address };
    },
  };
}

function check<T extends { error?: { message: string } }>(answer: T): T {
  if (answer.error) throw new Error(`Your wallet said: ${answer.error.message}`);
  return answer;
}
