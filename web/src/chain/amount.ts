/** The test dollar, like every classic Stellar asset, counts in ten-millionths. */
export const ONE = 10_000_000n;

export function dollars(whole: number): bigint {
  return BigInt(whole) * ONE;
}

/** "2,400" or "12.50": no trailing zeros for whole amounts, at least two places otherwise. */
export function format(amount: bigint): string {
  const sign = amount < 0n ? '-' : '';
  const size = amount < 0n ? -amount : amount;
  const whole = (size / ONE).toLocaleString('en-US');
  const rest = (size % ONE).toString().padStart(7, '0').replace(/0+$/, '');
  return sign + (rest ? `${whole}.${rest.padEnd(2, '0')}` : whole);
}

/** Reads what a person typed. Returns null unless it is a positive amount of at most 7 places. */
export function parse(text: string): bigint | null {
  const match = /^\s*(\d{1,12})(?:\.(\d{1,7}))?\s*$/.exec(text);
  if (!match) return null;
  const amount = BigInt(match[1]!) * ONE + BigInt((match[2] ?? '').padEnd(7, '0'));
  return amount > 0n ? amount : null;
}
