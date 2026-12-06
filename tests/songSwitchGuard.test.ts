import { describe, it, expect, vi } from 'vitest';
import { runGuardedSwitch, type SongSwitchGuard } from '../src/contexts/songSwitchGuard';

describe('runGuardedSwitch', () => {
    it('runs the switch immediately and returns its result when no guard is set', () => {
        const run = vi.fn(() => 'switched');
        expect(runGuardedSwitch(null, run)).toBe('switched');
        expect(run).toHaveBeenCalledTimes(1);
    });

    it('holds the switch until the guard lets it through', () => {
        let proceed: (() => void) | null = null;
        const guard: SongSwitchGuard = { confirm: (p) => { proceed = p; }, blocked: vi.fn() };
        const run = vi.fn();

        expect(runGuardedSwitch(guard, run)).toBeUndefined();
        expect(run).not.toHaveBeenCalled();

        proceed!();
        expect(run).toHaveBeenCalledTimes(1);
    });

    it('never runs the switch when the guard cancels', () => {
        const guard: SongSwitchGuard = { confirm: vi.fn(), blocked: vi.fn() };
        const run = vi.fn();

        runGuardedSwitch(guard, run);
        expect(guard.confirm).toHaveBeenCalledTimes(1);
        expect(run).not.toHaveBeenCalled();
        expect(guard.blocked).not.toHaveBeenCalled();
    });
});
