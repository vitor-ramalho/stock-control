import { createRateLimiter } from './rate-limit';

describe('createRateLimiter', () => {
  it('limits the call after the cap and resets with the window', () => {
    const limited = createRateLimiter(30);
    for (let i = 0; i < 30; i++) expect(limited('k', 1000)).toBe(false);
    expect(limited('k', 1000)).toBe(true);
    expect(limited('other', 1000)).toBe(false);
    expect(limited('k', 1000 + 60_000)).toBe(false);
  });

  it('keeps the map bounded: expired keys are pruned once it grows', () => {
    const limited = createRateLimiter(1);
    for (let i = 0; i < 1000; i++) limited(`k${i}`, 0);
    // a new key after the windows ended triggers pruning; old keys start fresh (not limited)
    expect(limited('new', 61_000)).toBe(false);
    expect(limited('k0', 61_000)).toBe(false);
    expect(limited('k0', 61_000)).toBe(true);
  });
});
