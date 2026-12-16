import { createContext, useContext, useEffect, useState } from 'react';
import { activeChristmasOverlay, type ChristmasOverlayEffects } from '../../../shared/overlaySeason';

/** The saved overlaySeason setting, as the OBS page or the editor received it. */
export const OverlaySeasonContext = createContext<unknown>(undefined);

/** The Christmas effects to draw now, or null. Looks again every few minutes, so they stop by themselves after Jan 6. */
export function useChristmasOverlay(): ChristmasOverlayEffects | null {
  const setting = useContext(OverlaySeasonContext);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (setting === undefined) return;
    const timer = window.setInterval(() => setTick((n) => n + 1), 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [setting]);
  return setting === undefined ? null : activeChristmasOverlay(setting);
}

/** Attributes for the overlay root that switch on the fill styles below. */
export const christmasRootProps = (effects: ChristmasOverlayEffects | null): Record<string, string> =>
  (effects && effects.fill !== 'none' ? { 'data-kh-xmas-fill': effects.fill } : {});
