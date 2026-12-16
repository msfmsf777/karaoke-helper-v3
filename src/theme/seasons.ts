import type { SkinColors } from './skins';

/**
 * How each season (shared/season.ts) looks in the app window. Colors live here; the decorations each season mounts
 * are in src/components/SeasonDecor.tsx, and season CSS is scoped by html[data-season=<id>] (and data-season-day).
 */
export interface SeasonLook {
    /** Shown instead of the user's skin while the season's look is on. */
    colors: SkinColors;
}

export const SEASON_LOOKS: Record<string, SeasonLook> = {
    /** Dark pine with a warm gold accent. Crimson is used only for decorations, never for buttons. */
    christmas: { colors: { hue: 155, tint: 0.6, accent: '#e8b84a' } },
};
