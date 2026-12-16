import { describe, expect, it } from 'vitest';
import { activeSeason, SEASONS, seasonDay, seasonLookOn, type SeasonDef } from '../shared/season';
import { SEASON_LOOKS } from '../src/theme/seasons';
import { addParticles, makeParticles, MAX_PARTICLES, particlesAllowed, registerParticleKind, stepParticles } from '../src/theme/particles';
import { normalizeAppearance, skinColors } from '../src/theme/skins';

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);

describe('seasons list', () => {
  it('every season has a valid id, a look, and lower-case day ids', () => {
    for (const season of SEASONS) {
      expect(season.id).toMatch(/^[a-z]+$/);
      expect(SEASON_LOOKS[season.id]?.colors.accent).toMatch(/^#[0-9a-f]{6}$/i);
      for (const day of Object.keys(season.days ?? {})) expect(day).toMatch(/^[a-z]+$/);
    }
  });

  it('finds the active season and its special day', () => {
    expect(activeSeason(at(2026, 12, 10))?.id).toBe('christmas');
    expect(activeSeason(at(2026, 11, 10))).toBeNull();
    expect(seasonDay(at(2026, 12, 23, 23))).toBeNull();
    expect(seasonDay(at(2026, 12, 24, 0))).toBe('christmasday');
    expect(seasonDay(at(2026, 12, 25, 23))).toBe('christmasday');
    expect(seasonDay(at(2026, 12, 26, 0))).toBeNull();
    expect(seasonDay(at(2026, 6, 24))).toBeNull();
  });

  it('turning a season off is per season and per year, for any season', () => {
    const spring: SeasonDef = { id: 'spring', window: (now) => (now.getMonth() === 3 ? { key: `spring-${now.getFullYear()}`, endsAt: new Date(now.getFullYear(), 4, 1) } : null) };
    const list = [...SEASONS, spring];
    expect(seasonLookOn(at(2027, 4, 10), undefined, list)?.id).toBe('spring');
    expect(seasonLookOn(at(2027, 4, 10), ['spring-2027'], list)).toBeNull();
    expect(seasonLookOn(at(2027, 4, 10), ['christmas-2026'], list)?.id).toBe('spring');
    expect(seasonLookOn(at(2026, 12, 10), ['spring-2027'], list)?.id).toBe('christmas');
  });

  it('a season without a look in the app keeps the user skin', () => {
    expect(skinColors(normalizeAppearance({ skin: 'classic' }), at(2026, 12, 10))).toBe(SEASON_LOOKS.christmas.colors);
  });
});

describe('particle layer', () => {
  registerParticleKind('test', {
    gravity: 100,
    init: (p) => { p.vx = 10; p.vy = 0; p.life = 500; },
    draw: () => {},
  });

  it('moves particles and drops them when their time is up', () => {
    let list = makeParticles('test', 0, 0, 3, () => 0.5);
    expect(list).toHaveLength(3);
    list = stepParticles(list, 100);
    expect(list).toHaveLength(3);
    expect(list[0].x).toBeGreaterThan(0);
    expect(list[0].vy).toBeGreaterThan(0);
    list = stepParticles(list, 450);
    expect(list).toHaveLength(0);
  });

  it('never keeps more than the cap, dropping the oldest', () => {
    const old = makeParticles('test', 1, 1, MAX_PARTICLES);
    const fresh = makeParticles('test', 2, 2, 5);
    const list = addParticles(old, fresh);
    expect(list).toHaveLength(MAX_PARTICLES);
    expect(list[list.length - 1].x).toBe(2);
  });

  it('makes nothing for an unknown kind, and the built-in kinds exist', () => {
    expect(makeParticles('nope', 0, 0, 4)).toHaveLength(0);
    expect(makeParticles('flake', 0, 0, 2)).toHaveLength(2);
    expect(makeParticles('spark', 0, 0, 2)).toHaveLength(2);
  });

  it('is never allowed without a page (and so never below Full)', () => {
    expect(particlesAllowed()).toBe(false);
  });
});
