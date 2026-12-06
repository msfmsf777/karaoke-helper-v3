/**
 * Lets one view hold user-initiated song switches, e.g. the Lyric Editor while it has unsaved edits.
 * confirm() asks the user and calls proceed() to let the switch through.
 * blocked() explains a skip that was ignored (mini player, global hotkey).
 */
export interface SongSwitchGuard {
    confirm: (proceed: () => void) => void;
    blocked: () => void;
}

/**
 * Runs a song switch, asking the guard first when one is set.
 * Without a guard the switch runs immediately and its result is returned, exactly as before.
 */
export function runGuardedSwitch<R>(guard: SongSwitchGuard | null, run: () => R): R | undefined {
    if (!guard) return run();
    guard.confirm(() => { run(); });
    return undefined;
}
