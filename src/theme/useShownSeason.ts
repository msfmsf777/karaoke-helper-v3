import { useSyncExternalStore } from 'react';
import { onSeasonChange, shownSeason, shownSeasonDay } from './skins';

/** The seasonal look this window shows right now ("christmas"), or null. Updates when the season starts or ends. */
export const useShownSeason = (): string | null => useSyncExternalStore(onSeasonChange, shownSeason, () => null);

const subscribeMotion = (callback: () => void) => {
    const observer = new MutationObserver(callback);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
    return () => observer.disconnect();
};
const currentMotion = () => document.documentElement.dataset.motion ?? 'full';

/** The animation level applied to this window (Full, Reduced or Off), following Settings and Windows live. */
export const useAppliedMotion = (): string => useSyncExternalStore(subscribeMotion, currentMotion, () => 'full');

/** The special day of the shown season (e.g. "christmasday"), or null. Updates when the day starts or ends. */
export const useShownSeasonDay = (): string | null => useSyncExternalStore(onSeasonChange, shownSeasonDay, () => null);
