import { inflateSync } from 'zlib';
import { stampPng } from './stamp-image';
import { isStampCard, stampFilled } from './loyalty-view';

describe('stamp card', () => {
  it('per_visit up to 12 only; filled is capped at the goal', () => {
    expect(isStampCard({ ruleType: 'per_visit', goal: 12 })).toBe(true);
    expect(isStampCard({ ruleType: 'per_visit', goal: 13 })).toBe(false);
    expect(isStampCard({ ruleType: 'per_amount', goal: 7 })).toBe(false);
    expect(stampFilled(3, 7)).toBe(3);
    expect(stampFilled(11, 7)).toBe(7);
  });

  it('renders a valid 1032x336 PNG, deterministic and different per state', () => {
    const png = stampPng(7, 3, 'aa3300');
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(png.toString('ascii', 12, 16)).toBe('IHDR');
    expect(png.readUInt32BE(16)).toBe(1032);
    expect(png.readUInt32BE(20)).toBe(336);
    const idatLength = png.readUInt32BE(33);
    expect(png.toString('ascii', 37, 41)).toBe('IDAT');
    const raw = inflateSync(png.subarray(41, 41 + idatLength));
    expect(raw).toHaveLength(336 * (1 + 1032 * 3));
    expect([...raw.subarray(1, 4)]).toEqual([0xaa, 0x33, 0x00]); // background corner
    expect(stampPng(7, 3, 'aa3300').equals(png)).toBe(true);
    expect(stampPng(7, 4, 'aa3300').equals(png)).toBe(false);
  });
});
