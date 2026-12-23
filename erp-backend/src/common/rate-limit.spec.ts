import { createRateLimiter } from './rate-limit';

describe('createRateLimiter', () => {
  it('limits the call after the cap and resets with the window', () => {
    const limited = createRateLimiter(30);
    for (let i = 0; i < 30; i++) expect(limited('k', 1000)).toBe(false);
    expect(limited('k', 1000)).toBe(true);
    expect(limited('other', 1000)).toBe(false);
    expect(limited('k', 1000 + 60_000)).toBe(false);
  });
});
