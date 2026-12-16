import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { NEUTRAL_STEPS } from '../src/theme/neutrals';
import { DEFAULT_APPEARANCE, normalizeAppearance, skinCss, tintNeutral, usableAccent, SKIN_PRESETS } from '../src/theme/skins';

describe('palette', () => {
    it('palette.css defines exactly the neutral steps, each with its own Classic color', () => {
        const css = fs.readFileSync(path.join(__dirname, '../src/theme/palette.css'), 'utf8');
        const defined = [...css.matchAll(/--n-([0-9a-f]{6}):\s*#([0-9a-f]{6});/g)];
        expect(defined.map((m) => m[1])).toEqual([...NEUTRAL_STEPS]);
        for (const m of defined) expect(m[2]).toBe(m[1]);
    });

    it('every --n- step used in the app is defined', () => {
        const used = new Set<string>();
        const walk = (dir: string) => {
            for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
                const p = path.join(dir, e.name);
                if (e.isDirectory()) walk(p);
                else if (/\.(tsx?|css)$/.test(e.name)) for (const m of fs.readFileSync(p, 'utf8').matchAll(/var\(--n-([0-9a-f]{6})\)/g)) used.add(m[1]);
            }
        };
        walk(path.join(__dirname, '../src'));
        expect([...used].filter((step) => !NEUTRAL_STEPS.includes(step))).toEqual([]);
    });
});

// Outside the Christmas season, so the user's own skin shows.
const OUT_OF_SEASON = new Date(2026, 2, 1);

describe('skins', () => {
    it('Classic writes no overrides', () => {
        expect(skinCss(DEFAULT_APPEARANCE, OUT_OF_SEASON)).toBe('');
    });

    it('a skin overrides every neutral step and the accent', () => {
        const css = skinCss({ skin: 'midnight', motion: 'system' }, OUT_OF_SEASON);
        for (const step of NEUTRAL_STEPS) expect(css).toContain(`--n-${step}:#`);
        expect(css).toContain('--accent-color:#');
        expect(css).toMatch(/--accent-color-rgb:\d+, \d+, \d+;/);
    });

    it('tinting keeps white white and keeps the order of lightness', () => {
        const colors = SKIN_PRESETS.sakura;
        expect(tintNeutral('#ffffff', colors)).toBe('#ffffff');
        const lum = (hex: string) => [1, 3, 5].reduce((s, i) => s + parseInt(hex.slice(i, i + 2), 16), 0);
        const tinted = ['#121212', '#1e1e1e', '#2a2a2a', '#444444', '#888888', '#cccccc'].map((h) => tintNeutral(h, colors));
        for (let i = 1; i < tinted.length; i++) expect(lum(tinted[i])).toBeGreaterThan(lum(tinted[i - 1]));
    });

    it('a zero tint is plain grey', () => {
        expect(tintNeutral('#2a2a2a', { hue: 120, tint: 0, accent: '#ffffff' })).toBe('#2a2a2a');
    });

    it('keeps accents in a readable lightness band', () => {
        expect(usableAccent('#1db954')).toBe('#1db954');
        expect(usableAccent('#000080')).not.toBe('#000080');
        expect(usableAccent('#ffffff')).not.toBe('#ffffff');
    });

    it('reads unknown or broken saved values as the defaults', () => {
        expect(normalizeAppearance(undefined)).toEqual(DEFAULT_APPEARANCE);
        expect(normalizeAppearance({ skin: 'neon', motion: 'fast' })).toEqual(DEFAULT_APPEARANCE);
        expect(normalizeAppearance({ skin: 'custom', motion: 'off', custom: { hue: 400, tint: 2, accent: '#ABCDEF' } }))
            .toEqual({ skin: 'custom', motion: 'off', custom: { hue: 40, tint: 1, accent: '#abcdef' } });
        expect(normalizeAppearance({ skin: 'custom', motion: 'full', custom: { hue: 'x' } })).toEqual({ skin: 'custom', motion: 'full' });
    });
});
