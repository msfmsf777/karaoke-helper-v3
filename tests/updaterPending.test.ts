import { describe, expect, it } from 'vitest';
import { isStalePendingInstaller, pendingInstallerVersion } from '../shared/updaterPending';

describe('pending installer cleanup', () => {
    it('reads the version from the installer name', () => {
        expect(pendingInstallerVersion('KHelperV3-Setup-3.5.0.exe')).toBe('3.5.0');
        expect(pendingInstallerVersion('KHelperV3-Setup-3.6.0-beta.2.exe')).toBe('3.6.0-beta.2');
        expect(pendingInstallerVersion('update-info.json')).toBeNull();
        expect(pendingInstallerVersion('temp-KHelperV3-Setup.exe')).toBeNull();
    });

    it('removes an installer for the installed or an older version', () => {
        expect(isStalePendingInstaller('KHelperV3-Setup-3.5.0.exe', '3.5.0')).toBe(true);
        expect(isStalePendingInstaller('KHelperV3-Setup-3.4.1.exe', '3.5.0')).toBe(true);
        expect(isStalePendingInstaller('KHelperV3-Setup-3.5.9.exe', '3.6.0')).toBe(true);
        expect(isStalePendingInstaller('KHelperV3-Setup-3.6.0-beta.1.exe', '3.6.0')).toBe(true);
    });

    it('keeps a newer installer and anything unclear', () => {
        expect(isStalePendingInstaller('KHelperV3-Setup-3.6.0.exe', '3.5.0')).toBe(false);
        expect(isStalePendingInstaller('KHelperV3-Setup-3.10.0.exe', '3.9.0')).toBe(false);
        expect(isStalePendingInstaller('KHelperV3-Setup-3.6.0.exe', '3.6.0-beta.1')).toBe(false);
        expect(isStalePendingInstaller('KHelperV3-Setup-3.6.0-beta.2.exe', '3.6.0-beta.1')).toBe(false);
        expect(isStalePendingInstaller('installer.exe', '3.5.0')).toBe(false);
        expect(isStalePendingInstaller('KHelperV3-Setup-3.5.0.exe', 'not-a-version')).toBe(false);
    });
});
