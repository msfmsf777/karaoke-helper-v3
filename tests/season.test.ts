import { describe, expect, it } from 'vitest';
import { christmasLookOn, christmasSeason } from '../shared/season';
import { CHRISTMAS_COLORS, normalizeAppearance, skinColors, skinCss, SKIN_PRESETS } from '../src/theme/skins';

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);

describe('Christmas season window', () => {
    it('runs from Dec 1 to the end of Jan 6, across New Year', () => {
        expect(christmasSeason(at(2026, 11, 30, 23))).toBeNull();
        expect(christmasSeason(at(2026, 12, 1, 0))?.key).toBe('christmas-2026');
        expect(christmasSeason(at(2026, 12, 31, 23))?.key).toBe('christmas-2026');
        expect(christmasSeason(at(2027, 1, 1, 0))?.key).toBe('christmas-2026');
        expect(christmasSeason(at(2027, 1, 6, 23))?.key).toBe('christmas-2026');
        expect(christmasSeason(at(2027, 1, 7, 0))).toBeNull();
        expect(christmasSeason(at(2027, 7, 1))).toBeNull();
        expect(christmasSeason(at(2026, 12, 15))?.endsAt.getTime()).toBe(new Date(2027, 0, 7).getTime());
    });

    it('is on by default in season, and off only for the season the user turned it off', () => {
        expect(christmasLookOn(at(2026, 12, 15), undefined)).toBe(true);
        expect(christmasLookOn(at(2026, 12, 15), ['christmas-2026'])).toBe(false);
        expect(christmasLookOn(at(2027, 1, 3), ['christmas-2026'])).toBe(false);
        expect(christmasLookOn(at(2027, 12, 1), ['christmas-2026'])).toBe(true);
        expect(christmasLookOn(at(2027, 1, 7), undefined)).toBe(false);
    });
});

describe('Christmas look over the user skin', () => {
    it('shows Christmas colors in season and the user skin outside it, without changing the saved skin', () => {
        const appearance = normalizeAppearance({ skin: 'sakura', motion: 'system' });
        expect(skinColors(appearance, at(2026, 12, 20))).toBe(CHRISTMAS_COLORS);
        expect(skinColors(appearance, at(2027, 1, 7))).toBe(SKIN_PRESETS.sakura);
        expect(appearance.skin).toBe('sakura');
    });

    it('Classic outside the season still writes no overrides', () => {
        expect(skinCss(normalizeAppearance({}), at(2027, 3, 1))).toBe('');
        expect(skinCss(normalizeAppearance({}), at(2026, 12, 2))).toContain('--accent-color:#');
    });

    it('keeps seasonOff through a load, and drops broken entries', () => {
        expect(normalizeAppearance({ skin: 'classic', seasonOff: ['christmas-2026', 'christmas-2026', 5, '../x'] }).seasonOff).toEqual(['christmas-2026']);
        expect(normalizeAppearance({ skin: 'classic' }).seasonOff).toBeUndefined();
    });
});
