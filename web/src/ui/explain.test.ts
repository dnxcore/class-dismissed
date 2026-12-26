import { describe, expect, it } from 'vitest';
import { explain } from './explain.ts';

describe('refusals', () => {
  it("turns the contract's and the token's codes into sentences", () => {
    expect(explain(new Error('HostError: Error(Contract, #112)\nlog'))).toBe(
      'This student already checked in this week.',
    );
    expect(explain(new Error('Error(Contract, #10)'))).toMatch(/enough test dollars/);
  });

  it('reads errors that are thrown as plain objects', () => {
    expect(explain({ code: -32_001, message: 'request timed out' })).toBe('request timed out');
    expect(explain('something odd')).toBe('something odd');
  });
});
