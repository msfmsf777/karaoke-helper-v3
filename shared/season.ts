/**
 * Limited-time looks. Christmas runs from Dec 1 to Jan 6 by the computer's own clock. Nothing is claimed or kept:
 * the look sits on top of the user's own skin and overlay designs, and once the window ends they show as before.
 */

export interface SeasonWindow {
    /** One key per year's season, e.g. "christmas-2026" for Dec 1 2026 to Jan 6 2027. */
    key: string;
    /** The moment the season ends (local midnight after Jan 6). */
    endsAt: Date;
}

/** The Christmas season `now` falls in, or null outside it. Months count from 0 (11 = December). */
export function christmasSeason(now: Date): SeasonWindow | null {
    const year = now.getFullYear();
    const month = now.getMonth();
    if (month === 11) return { key: `christmas-${year}`, endsAt: new Date(year + 1, 0, 7) };
    if (month === 0 && now.getDate() <= 6) return { key: `christmas-${year - 1}`, endsAt: new Date(year, 0, 7) };
    return null;
}

/** Whether the Christmas look shows: it is on by default during the season, unless the user turned it off this season. */
export function christmasLookOn(now: Date, seasonOff: readonly string[] | undefined): boolean {
    const season = christmasSeason(now);
    return !!season && !(seasonOff ?? []).includes(season.key);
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
