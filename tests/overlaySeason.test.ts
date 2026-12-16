import { describe, expect, it } from 'vitest';
import { activeChristmasOverlay, normalizeOverlaySeason } from '../shared/overlaySeason';

const inSeason = new Date(2026, 11, 20, 12);
const outOfSeason = new Date(2026, 2, 1, 12);

describe('overlay Christmas effects setting', () => {
  it('is off when missing or broken', () => {
    expect(normalizeOverlaySeason(undefined)).toEqual({});
    expect(normalizeOverlaySeason('x')).toEqual({});
    expect(activeChristmasOverlay(undefined, inSeason)).toBeNull();
    expect(activeChristmasOverlay({ christmas: { on: 'yes' } }, inSeason)).toBeNull();
  });

  it('fills in defaults and drops unknown values', () => {
    expect(normalizeOverlaySeason({ christmas: { on: true, fill: 'rainbow', decoration: 'lights', snow: false } })).toEqual({
      christmas: { on: true, snow: false, fill: 'gold', decoration: 'lights' },
    });
  });

  it('draws only in season', () => {
    const saved = { christmas: { on: true, snow: true, fill: 'candy', decoration: 'tree' } };
    expect(activeChristmasOverlay(saved, inSeason)?.fill).toBe('candy');
    expect(activeChristmasOverlay(saved, new Date(2027, 0, 6, 23))?.fill).toBe('candy');
    expect(activeChristmasOverlay(saved, new Date(2027, 0, 7, 0))).toBeNull();
    expect(activeChristmasOverlay(saved, outOfSeason)).toBeNull();
  });
});
