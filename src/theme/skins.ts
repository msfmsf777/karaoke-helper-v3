/**
 * App skins. A skin only recolors the KHelper window: overlays, the phone page and what the audience sees keep
 * their own designs. Classic is the original look and writes no overrides at all.
 *
 * Every grey in the app is a neutral step `--n-<hex>` (src/theme/palette.css). A skin recolors each step with the
 * same OKLab lightness plus a tint of its hue, stronger on dark steps and fading out towards white, so contrast and
 * hierarchy stay as designed and text stays readable.
 */
import { NEUTRAL_STEPS } from './neutrals';
import { seasonDay, seasonLookOn } from '../../shared/season';
import { SEASON_LOOKS } from './seasons';

export const SKIN_IDS = ['classic', 'midnight', 'sakura', 'graphite', 'custom'] as const;
export type SkinId = typeof SKIN_IDS[number];
export const MOTION_PREFS = ['system', 'full', 'reduced', 'off'] as const;
export type MotionPref = typeof MOTION_PREFS[number];

export interface SkinColors {
    /** Background tint hue, 0-360 (OKLCH). */
    hue: number;
    /** Tint strength, 0 (neutral grey) to 1. */
    tint: number;
    /** Accent color, #rrggbb. */
    accent: string;
    /** Lifts the dark steps towards a lighter, softer look, 0 (none) to 1. Presets only. */
    lift?: number;
}

export interface AppearanceSettings {
    skin: SkinId;
    /** Colors of the Custom skin; kept when another skin is picked, so switching back restores them. */
    custom?: SkinColors;
    motion: MotionPref;
    /** Seasons whose look the user turned off, e.g. "christmas-2026". Missing: every seasonal look shows in its season. */
    seasonOff?: string[];
}

export const DEFAULT_APPEARANCE: AppearanceSettings = { skin: 'classic', motion: 'system' };
export const DEFAULT_CUSTOM_COLORS: SkinColors = { hue: 200, tint: 0.5, accent: '#3fb8c9' };

export const SKIN_PRESETS: Record<Exclude<SkinId, 'classic' | 'custom'>, SkinColors> = {
    midnight: { hue: 275, tint: 0.85, accent: '#8187f7' },
    sakura: { hue: 352, tint: 0.5, accent: '#f5a3c7', lift: 0.15 },
    graphite: { hue: 250, tint: 0.18, accent: '#93a6c0' },
};

/** The Christmas look's colors (src/theme/seasons.ts). */
export const CHRISTMAS_COLORS: SkinColors = SEASON_LOOKS.christmas.colors;

const CLASSIC_ACCENT = '#1db954';

const isHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Reads saved appearance settings; anything unknown or broken falls back to the defaults (Classic, follow Windows). */
export function normalizeAppearance(value: unknown): AppearanceSettings {
    const raw = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
    const skin = (SKIN_IDS as readonly unknown[]).includes(raw.skin) ? raw.skin as SkinId : 'classic';
    const motion = (MOTION_PREFS as readonly unknown[]).includes(raw.motion) ? raw.motion as MotionPref : 'system';
    const out: AppearanceSettings = { skin, motion };
    const c = raw.custom as Record<string, unknown> | undefined;
    if (c && typeof c === 'object' && typeof c.hue === 'number' && typeof c.tint === 'number' && isHex(c.accent)) {
        out.custom = { hue: ((c.hue % 360) + 360) % 360, tint: clamp(c.tint, 0, 1), accent: c.accent.toLowerCase() };
    }
    if (Array.isArray(raw.seasonOff)) {
        const keys = raw.seasonOff.filter((k): k is string => typeof k === 'string' && /^[a-z]+-\d{4}$/.test(k));
        if (keys.length) out.seasonOff = [...new Set(keys)].slice(-20);
    }
    return out;
}

/** The season whose look this window shows, or null: in its window and not turned off, and with a look defined. */
function shownSeasonAt(appearance: AppearanceSettings, now: Date): string | null {
    const season = seasonLookOn(now, appearance.seasonOff);
    return season && SEASON_LOOKS[season.id] ? season.id : null;
}

/** The colors shown: a season's look during its window (unless turned off), otherwise the user's own skin. */
export function skinColors(appearance: AppearanceSettings, now: Date = new Date()): SkinColors | null {
    const season = shownSeasonAt(appearance, now);
    if (season) return SEASON_LOOKS[season].colors;
    if (appearance.skin === 'classic') return null;
    if (appearance.skin === 'custom') return appearance.custom ?? DEFAULT_CUSTOM_COLORS;
    return SKIN_PRESETS[appearance.skin];
}

// --- OKLab (Björn Ottosson's public-domain formulas) ---
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

function oklabOf(hex: string): [number, number, number] {
    const [r, g, b] = rgbOf(hex).map(toLinear);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
}

function hexOfOklab(L: number, a: number, b: number): string {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
    return '#' + rgb.map((c) => Math.round(clamp(fromLinear(clamp(c, 0, 1)), 0, 1) * 255).toString(16).padStart(2, '0')).join('');
}

/** A neutral step recolored: same lightness, tinted with the skin hue (fading out towards white). */
export function tintNeutral(hex: string, colors: SkinColors): string {
    const [L0] = oklabOf(hex);
    const darkness = clamp((1 - L0) / 0.85, 0, 1);
    // Lift raises dark steps most and leaves text greys and white almost where they are.
    const L = L0 + (colors.lift ?? 0) * (1 - L0) * darkness;
    const chroma = colors.tint * 0.06 * darkness;
    const h = (colors.hue * Math.PI) / 180;
    return hexOfOklab(L, chroma * Math.cos(h), chroma * Math.sin(h));
}

/**
 * The accent, kept in the lightness band of the Classic green so white and black text on accent buttons stay as
 * readable as they are today.
 */
export function usableAccent(hex: string): string {
    const [L, a, b] = oklabOf(hex);
    const [classicL] = oklabOf(CLASSIC_ACCENT);
    const target = clamp(L, classicL - 0.06, classicL + 0.1);
    return target === L ? hex.toLowerCase() : hexOfOklab(target, a, b);
}

function mixWithWhite(hex: string, amount: number): string {
    return '#' + rgbOf(hex).map((c) => Math.round((c + (1 - c) * amount) * 255).toString(16).padStart(2, '0')).join('');
}

/** The CSS variables a skin overrides, as one :root rule. Classic: an empty string. */
export function skinCss(appearance: AppearanceSettings, now: Date = new Date()): string {
    const colors = skinColors(appearance, now);
    if (!colors) return '';
    const accent = usableAccent(colors.accent);
    const decls = NEUTRAL_STEPS.map((step) => `--n-${step}:${tintNeutral(`#${step}`, colors)};`);
    // The older named variables in index.css, recolored the same way.
    const named: Record<string, string> = {
        '--bg-main': '#1e1e1e',
        '--bg-sidebar': '#121212',
        '--bg-player': '#181818',
        '--text-primary': '#ffffff',
        '--text-secondary': '#b3b3b3',
        '--border-color': '#282828',
    };
    for (const [name, hex] of Object.entries(named)) decls.push(`${name}:${tintNeutral(hex, colors)};`);
    decls.push(`--accent-color:${accent};`);
    decls.push(`--accent-color-rgb:${rgbOf(accent).map((c) => Math.round(c * 255)).join(', ')};`);
    decls.push(`--accent-hover:${mixWithWhite(accent, 0.12)};`);
    return `:root{${decls.join('')}}`;
}

/** Whether animations are cut down: the user's choice, or Windows' "Animation effects" setting under "system". */
export function effectiveMotion(pref: MotionPref): 'full' | 'reduced' | 'off' {
    if (pref !== 'system') return pref;
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full';
}

const STORAGE_KEY = 'khelper_appearance';
const STYLE_ID = 'khelper-skin';
let motionPref: MotionPref = 'system';
let watchingSystemMotion = false;

/** Under "system", follow Windows' animation setting live, without a restart. */
function watchSystemMotion(): void {
    if (watchingSystemMotion || typeof window === 'undefined' || !window.matchMedia) return;
    watchingSystemMotion = true;
    window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => {
        if (motionPref === 'system') document.documentElement.dataset.motion = effectiveMotion('system');
    });
}

let lastApplied: AppearanceSettings | null = null;
let watchingSeason = false;
const SEASON_EVENT = 'khelper-season-change';

/** The seasonal look shown in this window right now (a season id such as "christmas"), or null. */
export const shownSeason = (): string | null => (typeof document === 'undefined' ? null : document.documentElement.dataset.season ?? null);

/** Calls back when the seasonal look starts or stops showing; returns the unsubscribe. */
export function onSeasonChange(callback: () => void): () => void {
    window.addEventListener(SEASON_EVENT, callback);
    return () => window.removeEventListener(SEASON_EVENT, callback);
}

/** The special day of the shown season (html[data-season-day], e.g. "christmasday"), or null. */
export const shownSeasonDay = (): string | null => (typeof document === 'undefined' ? null : document.documentElement.dataset.seasonDay ?? null);

/** Sets html[data-season] and html[data-season-day]; tells listeners when either changes. */
function showSeason(appearance: AppearanceSettings, now: Date): void {
    const root = document.documentElement;
    const season = shownSeasonAt(appearance, now);
    const day = season ? seasonDay(now) : null;
    if ((root.dataset.season ?? null) === season && (root.dataset.seasonDay ?? null) === day) return;
    if (season) root.dataset.season = season;
    else delete root.dataset.season;
    if (day) root.dataset.seasonDay = day;
    else delete root.dataset.seasonDay;
    window.dispatchEvent(new Event(SEASON_EVENT));
}

/** Seasons and their special days start and end while the app may be open: look again every few minutes. */
function watchSeason(): void {
    if (watchingSeason || typeof window === 'undefined') return;
    watchingSeason = true;
    window.setInterval(() => {
        if (!lastApplied) return;
        const before = shownSeason();
        showSeason(lastApplied, new Date());
        if (shownSeason() !== before) applyAppearance(lastApplied, { remember: lastRemember });
    }, 5 * 60 * 1000);
}

let lastRemember = true;

/**
 * Applies a skin and the animation setting to this window. The main window also remembers them so the next start
 * opens in them; other windows (the mini player) pass remember: false and follow the main window instead.
 */
export function applyAppearance(appearance: AppearanceSettings, { remember = true }: { remember?: boolean } = {}): void {
    lastApplied = appearance;
    lastRemember = remember;
    showSeason(appearance, new Date());
    // The look shown: a season's, else the user's skin. Lets CSS restyle fixed colors only away from Classic.
    document.documentElement.dataset.skin = shownSeason() ?? appearance.skin;
    watchSeason();
    let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    const css = skinCss(appearance);
    if (css && !style) {
        style = document.createElement('style');
        style.id = STYLE_ID;
        document.head.appendChild(style);
    }
    if (style) style.textContent = css;
    motionPref = appearance.motion;
    document.documentElement.dataset.motion = effectiveMotion(appearance.motion);
    watchSystemMotion();
    if (!remember) return;
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(appearance));
    } catch {
        // Storage full or blocked: the skin is applied anyway, settings.json keeps the choice.
    }
}

/** At start-up, before settings load: the last applied appearance, so the window doesn't flash Classic first. */
export function applyCachedAppearance(options?: { remember?: boolean }): void {
    try {
        const cached = localStorage.getItem(STORAGE_KEY);
        if (cached) applyAppearance(normalizeAppearance(JSON.parse(cached)), options);
    } catch {
        // Ignore a broken cache; settings.json is applied once it loads.
    }
}

/**
 * For windows without settings of their own (the mini player): open in the main window's last appearance and follow
 * its changes live. Both windows share localStorage, and a write there reaches the other window as a storage event.
 */
export function followMainWindowAppearance(): void {
    applyCachedAppearance({ remember: false });
    window.addEventListener('storage', (event) => {
        if (event.key === STORAGE_KEY) applyCachedAppearance({ remember: false });
    });
}
