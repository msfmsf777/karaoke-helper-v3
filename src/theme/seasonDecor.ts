import type React from 'react';
import { useShownSeason } from './useShownSeason';
import { ChristmasApp, MiniPlayerSnow, OrnamentArt, PlayerBarSnow, SeekSparkle, TopBarLights } from '../components/ChristmasDecor';

/**
 * The places a season can decorate in the app. The shell renders each slot once (SeasonSlot, or useSeasonDecor for
 * the slots that take props), so a new season only adds an entry below: no edits to the shell.
 * None of the slots show in Stream Mode's main window; overlays never use them.
 */
export interface SeasonDecorSet {
    /** Inside the top bar (position: relative, 64 px high). */
    topBar?: React.FC;
    /** Fixed above the player bar. */
    playerBar?: React.FC;
    /** Window-wide pieces of the main window: click effects, notices, greetings. */
    app?: React.FC<{ playing?: boolean }>;
    /** Inside the mini player's control pill. */
    miniPlayer?: React.FC;
    /** Album art for a song without any. */
    artwork?: React.FC<{ size: number }>;
    /** Effects on the player bar's seek slider. */
    seek?: React.FC<{ input: HTMLInputElement | null; playing: boolean }>;
}

export const SEASON_DECOR: Record<string, SeasonDecorSet> = {
    christmas: {
        topBar: TopBarLights,
        playerBar: PlayerBarSnow,
        app: ChristmasApp,
        miniPlayer: MiniPlayerSnow,
        artwork: OrnamentArt,
        seek: SeekSparkle,
    },
};

/** The shown season's decoration for a slot, or null. */
export function useSeasonDecor<K extends keyof SeasonDecorSet>(slot: K): NonNullable<SeasonDecorSet[K]> | null {
    const season = useShownSeason();
    return (season && SEASON_DECOR[season]?.[slot]) || null;
}
