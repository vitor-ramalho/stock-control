import { brMobileE164 } from './phone';

describe('brMobileE164', () => {
  it.each([
    ['(31) 99999-0000', '+5531999990000'],
    ['+55 31 99999-0000', '+5531999990000'],
    ['5531999990000', '+5531999990000'],
    ['31999990000', '+5531999990000'],
  ])('%s → %s', (raw, out) => expect(brMobileE164(raw)).toBe(out));

  it.each([
    '3133334444',
    '(31) 3333-4444',
    '1234',
    '',
    null,
    '+1 415 555 0100',
    '01999990000',
  ])('rejects %s', (raw) => expect(brMobileE164(raw)).toBeNull());
});
