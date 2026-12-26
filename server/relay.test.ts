// The server pays fees with its own money, so what it agrees to pay for is tested closely.

import { Address, Keypair, nativeToScVal, StrKey, xdr } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import { isLocal } from './plugin.ts';
import { inspect, Refused } from './relay.ts';

const CONTRACT = StrKey.encodeContract(new Uint8Array(32).fill(7));
const OTHER = StrKey.encodeContract(new Uint8Array(32).fill(8));
const student = Keypair.random().publicKey();

const u32 = (n: number) => nativeToScVal(n, { type: 'u32' });

const call = (contract = CONTRACT, fn = 'check_in', args = [u32(3), u32(4)]) =>
  new xdr.InvokeContractArgs({
    contractAddress: new Address(contract).toScAddress(),
    functionName: fn,
    args,
  });

function signed({
  func = call(),
  permitted = func,
  signer = student,
  extra = [] as xdr.SorobanAuthorizedInvocation[],
  credentials = undefined as xdr.SorobanCredentials | undefined,
}: {
  func?: xdr.InvokeContractArgs;
  permitted?: xdr.InvokeContractArgs;
  signer?: string;
  extra?: xdr.SorobanAuthorizedInvocation[];
  credentials?: xdr.SorobanCredentials | undefined;
} = {}) {
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials:
      credentials ??
      xdr.SorobanCredentials.sorobanCredentialsAddress(
        new xdr.SorobanAddressCredentials({
          address: new Address(signer).toScAddress(),
          nonce: 1n,
          signatureExpirationLedger: 100,
          signature: xdr.ScVal.scvVoid(),
        }),
      ),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(permitted),
      subInvocations: extra,
    }),
  });
  return {
    term: 3,
    family: 4,
    func: xdr.HostFunction.hostFunctionTypeInvokeContract(func).toXdr('base64'),
    auth: entry.toXdr('base64'),
  };
}

describe('what the server will pay for', () => {
  it('refuses bytes that are not a check-in at all', () => {
    const nonsense = { term: 3, family: 4, func: 'AAAA', auth: 'AAAA' };
    expect(() => inspect(nonsense, CONTRACT, student)).toThrow(Refused);
  });

  it("accepts the student's own check-in", () => {
    expect(() => inspect(signed(), CONTRACT, student)).not.toThrow();
  });

  it('refuses everything else', () => {
    const anotherCall = new xdr.SorobanAuthorizedInvocation({
      function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
        call(OTHER, 'transfer'),
      ),
      subInvocations: [],
    });
    const refused = {
      'another function': signed({ func: call(CONTRACT, 'dismiss', [u32(3)]) }),
      'another contract': signed({ func: call(OTHER) }),
      'another family than it says': signed({ func: call(CONTRACT, 'check_in', [u32(3), u32(5)]) }),
      'someone else’s signature': signed({ signer: Keypair.random().publicKey() }),
      'a signature for something else': signed({ permitted: call(OTHER, 'check_in') }),
      'a signature that allows more': signed({ extra: [anotherCall] }),
      'the server signing as itself': signed({
        credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
      }),
    };
    for (const [what, input] of Object.entries(refused)) {
      expect(() => inspect(input, CONTRACT, student), what).toThrow(Refused);
    }
    expect(() => inspect({ ...signed(), func: 'nonsense' }, CONTRACT, student)).toThrow();
  });
});

describe('who may talk to the server', () => {
  const from = (remoteAddress: string, origin?: string) => ({
    headers: { host: 'localhost:5212', ...(origin && { origin }) },
    socket: { remoteAddress },
  });

  it('only this computer, and only its own page', () => {
    expect(isLocal(from('127.0.0.1'))).toBe(true);
    expect(isLocal(from('::1', 'http://localhost:5212'))).toBe(true);
    expect(isLocal(from('::ffff:127.0.0.1'))).toBe(true);
    expect(isLocal(from('192.168.1.20'))).toBe(false);
    expect(isLocal(from('127.0.0.1', 'https://elsewhere.example'))).toBe(false);
  });
});
