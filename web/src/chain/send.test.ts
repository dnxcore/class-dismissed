import { describe, expect, it, vi } from 'vitest';
import { patiently } from './send.ts';

describe('asking a busy server again', () => {
  it('repeats until the server takes the request', async () => {
    const work = vi
      .fn()
      .mockRejectedValueOnce(new Error('preflight queue full; retry later'))
      .mockResolvedValueOnce('ok');
    expect(await patiently(work, 0)).toBe('ok');
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('does not repeat a refusal', async () => {
    const work = vi.fn().mockRejectedValue(new Error('Error(Contract, #115)'));
    await expect(patiently(work, 0)).rejects.toThrow('#115');
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('understands the plain object the server library throws', async () => {
    const work = vi
      .fn()
      .mockRejectedValueOnce({ code: -32004, message: 'preflight queue full; retry later' })
      .mockResolvedValueOnce('ok');
    expect(await patiently(work, 0)).toBe('ok');
  });

  it('gives up after ten tries', async () => {
    const work = vi.fn().mockRejectedValue(new Error('TRY_AGAIN_LATER'));
    await expect(patiently(work, 0)).rejects.toThrow();
    expect(work).toHaveBeenCalledTimes(10);
  });
});
