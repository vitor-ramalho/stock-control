import { backoffSeconds } from './wallet-outbox.worker';

it('outbox backoff doubles from 30 s and caps at 6 h', () => {
  expect([1, 2, 3, 4].map(backoffSeconds)).toEqual([30, 60, 120, 240]);
  expect(backoffSeconds(20)).toBe(6 * 3600);
});
