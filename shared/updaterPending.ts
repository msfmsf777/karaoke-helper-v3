// Decides whether an installer left in the updater's pending folder (e.g. "KHelperV3-Setup-3.5.0.exe") is stale:
// its version is already installed or older. Unclear cases are kept, so a needed download is never removed.

type ParsedVersion = { core: [number, number, number]; prerelease: string };

function parseVersion(text: string): ParsedVersion | null {
    const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(text);
    if (!match) return null;
    return { core: [Number(match[1]), Number(match[2]), Number(match[3])], prerelease: match[4] ?? '' };
}

export function pendingInstallerVersion(fileName: string): string | null {
    const match = /-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\.exe$/i.exec(fileName);
    return match ? match[1] : null;
}

export function isStalePendingInstaller(fileName: string, currentVersion: string): boolean {
    const pendingText = pendingInstallerVersion(fileName);
    const pending = pendingText ? parseVersion(pendingText) : null;
    const current = parseVersion(currentVersion);
    if (!pending || !current) return false;
    for (let i = 0; i < 3; i++) {
        if (pending.core[i] !== current.core[i]) return pending.core[i] < current.core[i];
    }
    if (pending.prerelease === current.prerelease) return true;
    // Same x.y.z: a pre-release is older than the release; two different pre-releases are left alone.
    return pending.prerelease !== '' && current.prerelease === '';
}
