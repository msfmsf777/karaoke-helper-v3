import { christmasSeason } from './season';

/**
 * Christmas effects for overlays: one switch for every design, saved beside the designs (settings.overlaySeason),
 * never inside them, so designs, exported themes and OBS links stay exactly as they are. Off unless the streamer turns
 * it on, and drawn only during the Christmas season (Dec 1 to Jan 6) by the clock of the computer showing the overlay.
 */

export const CHRISTMAS_FILLS = ['gold', 'candy', 'frost', 'none'] as const;
export type ChristmasFill = typeof CHRISTMAS_FILLS[number];
export const CHRISTMAS_DECORATIONS = ['tree', 'lights', 'none'] as const;
export type ChristmasDecoration = typeof CHRISTMAS_DECORATIONS[number];

export interface ChristmasOverlayEffects {
  on: boolean;
  /** Light snow over the setlist card. Lyrics get only the fill, so nothing covers the words. */
  snow: boolean;
  /** The fill of the current song's title and the active lyric line. */
  fill: ChristmasFill;
  /** A small tree on a free corner of the setlist, or lights along its top edge. Setlists only. */
  decoration: ChristmasDecoration;
}

export interface OverlaySeasonSettings {
  christmas?: ChristmasOverlayEffects;
}

export const DEFAULT_CHRISTMAS_OVERLAY: ChristmasOverlayEffects = { on: false, snow: true, fill: 'gold', decoration: 'tree' };

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  (allowed as readonly unknown[]).includes(value) ? value as T : fallback;

/** Reads the saved setting; anything missing or broken means the defaults (off). */
export function normalizeOverlaySeason(value: unknown): OverlaySeasonSettings {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>).christmas : undefined;
  if (!raw || typeof raw !== 'object') return {};
  const c = raw as Record<string, unknown>;
  return {
    christmas: {
      on: c.on === true,
      snow: c.snow !== false,
      fill: pick(c.fill, CHRISTMAS_FILLS, DEFAULT_CHRISTMAS_OVERLAY.fill),
      decoration: pick(c.decoration, CHRISTMAS_DECORATIONS, DEFAULT_CHRISTMAS_OVERLAY.decoration),
    },
  };
}

/** The Christmas effects to draw at `now`, or null when they are off or out of season. */
export function activeChristmasOverlay(value: unknown, now: Date = new Date()): ChristmasOverlayEffects | null {
  const effects = normalizeOverlaySeason(value).christmas;
  return effects?.on && christmasSeason(now) ? effects : null;
}
