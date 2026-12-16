/**
 * Limited-time looks ("seasons"). Each runs in a fixed window of the year by the computer's own clock. Nothing is
 * claimed or kept: a season's look sits on top of the user's own skin and overlay designs, and once its window ends
 * they show as before. A new season is one more entry in SEASONS (plus its look in src/theme/seasons.ts).
 */

export interface SeasonWindow {
    /** One key per year's season, e.g. "christmas-2026" for Dec 1 2026 to Jan 6 2027. */
    key: string;
    /** The moment the season ends (local midnight after its last day). */
    endsAt: Date;
}

export interface SeasonDef {
    /** Lower-case letters only: used in keys ("christmas-2026") and in html[data-season]. */
    id: string;
    /** This season's window that `now` falls in, or null outside it. */
    window: (now: Date) => SeasonWindow | null;
    /** Special days inside the season, by id (lower-case letters): shown as html[data-season-day]. */
    days?: Record<string, (now: Date) => boolean>;
}

/** Months count from 0 (11 = December). */
const christmas: SeasonDef = {
    id: 'christmas',
    window: (now) => {
        const year = now.getFullYear();
        const month = now.getMonth();
        if (month === 11) return { key: `christmas-${year}`, endsAt: new Date(year + 1, 0, 7) };
        if (month === 0 && now.getDate() <= 6) return { key: `christmas-${year - 1}`, endsAt: new Date(year, 0, 7) };
        return null;
    },
    days: {
        christmasday: (now) => now.getMonth() === 11 && (now.getDate() === 24 || now.getDate() === 25),
    },
};

/** Every season, in priority order. Windows should not overlap; if they do, the first one wins. */
export const SEASONS: readonly SeasonDef[] = [christmas];

export interface ActiveSeason extends SeasonWindow {
    id: string;
}

/** The season `now` falls in, or null. */
export function activeSeason(now: Date, seasons: readonly SeasonDef[] = SEASONS): ActiveSeason | null {
    for (const season of seasons) {
        const window = season.window(now);
        if (window) return { id: season.id, ...window };
    }
    return null;
}

/** The season whose look shows at `now`: on by default in its window, unless the user turned it off this season. */
export function seasonLookOn(now: Date, seasonOff: readonly string[] | undefined, seasons: readonly SeasonDef[] = SEASONS): ActiveSeason | null {
    const season = activeSeason(now, seasons);
    return season && !(seasonOff ?? []).includes(season.key) ? season : null;
}

/** The special day of the season `now` falls in (e.g. "christmasday"), or null. */
export function seasonDay(now: Date, seasons: readonly SeasonDef[] = SEASONS): string | null {
    const season = activeSeason(now, seasons);
    const days = season ? seasons.find((s) => s.id === season.id)?.days : undefined;
    if (!days) return null;
    return Object.keys(days).find((day) => days[day](now)) ?? null;
}

/** The Christmas season `now` falls in, or null. */
export function christmasSeason(now: Date): SeasonWindow | null {
    return christmas.window(now);
}

/** Whether the Christmas look shows: it is on by default during the season, unless the user turned it off this season. */
export function christmasLookOn(now: Date, seasonOff: readonly string[] | undefined): boolean {
    return seasonLookOn(now, seasonOff)?.id === 'christmas';
}

/** The season's last day, for "Until Jan 6", in the user's language. */
export function seasonLastDayLabel(season: SeasonWindow, language: string): string {
    const lastDay = new Date(season.endsAt.getTime() - 12 * 60 * 60 * 1000);
    try {
        return lastDay.toLocaleDateString(language, { month: 'short', day: 'numeric' });
    } catch {
        return lastDay.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    }
}

/** seasonOff after the user turns this season's look on or off. Other seasons' entries are kept. */
export function withSeasonOff(seasonOff: readonly string[] | undefined, key: string, off: boolean): string[] | undefined {
    const rest = (seasonOff ?? []).filter((k) => k !== key);
    const next = off ? [...rest, key] : rest;
    return next.length ? next : undefined;
}
