import React from 'react';
import { useSeasonDecor } from '../theme/seasonDecor';

/** Renders the shown season's decoration for a slot without props of its own (see src/theme/seasonDecor.ts). */
export const SeasonSlot: React.FC<{ slot: 'topBar' | 'playerBar' | 'app' | 'miniPlayer'; playing?: boolean }> = ({ slot, playing }) => {
    const Decor = useSeasonDecor(slot) as React.FC<{ playing?: boolean }> | null;
    return Decor ? <Decor playing={playing} /> : null;
};
