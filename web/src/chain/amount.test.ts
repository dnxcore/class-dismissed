import { describe, expect, it } from 'vitest';
import { dollars, format, parse } from './amount.ts';

describe('amounts', () => {
  it('writes them the way people do', () => {
    expect(format(dollars(2400))).toBe('2,400');
    expect(format(125_000_000n)).toBe('12.50');
    expect(format(1n)).toBe('0.0000001');
    expect(format(0n)).toBe('0');
    expect(format(-dollars(3))).toBe('-3');
  });

  it('reads what was typed, and nothing else', () => {
    expect(parse(' 80 ')).toBe(dollars(80));
    expect(parse('12.5')).toBe(125_000_000n);
    for (const bad of ['', '0', '-1', '1e3', '1,5', '0.00000001']) expect(parse(bad)).toBeNull();
  });
});
