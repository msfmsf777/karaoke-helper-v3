import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { createDefaultLyricsConfig } from '../shared/overlayTemplates';
import type { KthemeManifest } from '../shared/ktheme';
import type { StoredThemeInfo } from '../shared/overlayThemeApi';
import {
  applyImportedLyricsTheme,
  applyImportedSetlistTheme,
  createSetlistThemeConfig,
  getThemeRef,
  resetLyricsToDefaultTheme,
  switchSetlistTheme,
} from '../shared/overlayThemes';
import { designThemeStatus } from '../src/utils/overlayThemeLibrary';
import { applyThemeChoice, currentThemeChoice } from '../src/components/overlayTemplates/themeLibraryHelpers';
import { OverlayThemeStore } from '../electron/overlayThemeStore';

const setlistTheme = (version = '1.0.0', values: Record<string, unknown> = { accentColor: '#ffb7c5', fontFamily: '"Sakura", sans-serif' }): KthemeManifest => ({
  format: 'ktheme',
  schemaVersion: 1,
  type: 'setlist',
  id: 'sakura-setlist',
  version,
  name: 'Sakura',
  layout: { kind: 'builtin', id: 'classic_list' },
  values,
});
const lyricsTheme: KthemeManifest = {
  format: 'ktheme',
  schemaVersion: 1,
  type: 'lyrics',
  id: 'moon-lyrics',
  version: '1.0.0',
  name: 'Moon',
  layout: { kind: 'builtin', id: 'classic_scroll' },
  values: { activeColor: '#aaccff', strokeWidth: 6 },
};
const stored = (...manifests: KthemeManifest[]): StoredThemeInfo => {
  const sorted = [...manifests].sort((a, b) => b.version.localeCompare(a.version));
  return {
    id: sorted[0].id,
    manifest: sorted[0],
    versions: sorted.map((m) => m.version),
    manifests: Object.fromEntries(sorted.map((m) => [m.version, m])),
  };
};

describe('leaving an imported theme', () => {
  const ref = { id: 'sakura-setlist', version: '1.0.0' };
  const onSakura = () => applyImportedSetlistTheme(createSetlistThemeConfig('classic_list'), { layoutId: 'classic_list', values: setlistTheme().values, ref }).config;

  it('goes back to the built-in theme on the same layout without leftovers', () => {
    const current = { ...onSakura(), currentLabel: 'NOW', waitingText: 'Soon' };
    const result = switchSetlistTheme(current, 'classic_list', createSetlistThemeConfig('classic_list').presetId, setlistTheme().values);
    const fresh = createSetlistThemeConfig('classic_list');
    expect(getThemeRef(result.config)).toBeNull();
    expect(result.config.fontFamily).toBe(fresh.fontFamily);
    expect(result.config.currentLabel).toBe('NOW');
    expect(result.config.waitingText).toBe('Soon');
  });

  it('keeps v3.5 behaviour when the design has no imported theme', () => {
    const plain = createSetlistThemeConfig('classic_list');
    const preset = createSetlistThemeConfig('classic_list').presetId;
    expect(switchSetlistTheme(plain, 'classic_list', preset, setlistTheme().values)).toEqual(switchSetlistTheme(plain, 'classic_list', preset));
  });

  it('resets a lyrics design to the default theme but keeps the person’s changes', () => {
    const applied = applyImportedLyricsTheme(createDefaultLyricsConfig(), { values: lyricsTheme.values, ref: { id: 'moon-lyrics', version: '1.0.0' } }).config;
    const tweaked = { ...applied, strokeWidth: 9 };
    const result = resetLyricsToDefaultTheme(tweaked, lyricsTheme.values);
    const defaults = createDefaultLyricsConfig();
    expect(getThemeRef(result.config)).toBeNull();
    expect(result.config.activeColor).toBe(defaults.activeColor);
    expect(result.config.strokeWidth).toBe(9);
    expect(result.keptFields).toEqual(['strokeWidth']);
  });
});

describe('theme choices in the picker', () => {
  const library = [stored(setlistTheme()), stored(lyricsTheme)];

  it('makes a new design from an imported theme, remembering it', () => {
    const result = applyThemeChoice('setlist', { layoutId: 'classic_list', themeId: '@sakura-setlist' }, null, library)!;
    expect(result.config).toMatchObject({ accentColor: '#ffb7c5', templateId: 'classic_list', themeRef: { id: 'sakura-setlist', version: '1.0.0' } });
    expect(currentThemeChoice('setlist', result.config)).toEqual({ layoutId: 'classic_list', themeId: '@sakura-setlist' });
  });

  it('makes a new lyrics design from an imported theme', () => {
    const result = applyThemeChoice('lyrics', { layoutId: 'classic_scroll', themeId: '@moon-lyrics' }, null, library)!;
    expect(result.config).toMatchObject({ activeColor: '#aaccff', themeRef: { id: 'moon-lyrics' } });
    expect(currentThemeChoice('lyrics', createDefaultLyricsConfig())).toEqual({ layoutId: 'classic_scroll', themeId: 'default' });
  });

  it('refuses a theme that is no longer in the library', () => {
    expect(applyThemeChoice('setlist', { layoutId: 'classic_list', themeId: '@gone' }, null, library)).toBeNull();
  });

  it('built-in choices behave exactly as before', () => {
    const current = createSetlistThemeConfig('classic_list');
    const target = createSetlistThemeConfig('cassette_deck').presetId;
    const before = switchSetlistTheme(current, 'cassette_deck', target);
    const result = applyThemeChoice('setlist', { layoutId: 'cassette_deck', themeId: target }, current, library)!;
    expect(result.config).toEqual(before.config);
  });
});

describe('design status for imported themes', () => {
  const v1 = setlistTheme('1.0.0');
  const v2 = setlistTheme('1.1.0', { accentColor: '#ff0000', fontFamily: '"Sakura", sans-serif' });
  const design = applyThemeChoice('setlist', { layoutId: 'classic_list', themeId: '@sakura-setlist' }, null, [stored(v1)])!.config;

  it('offers an update and judges edits against the version in use', () => {
    const status = designThemeStatus([stored(v1, v2)], design)!;
    expect(status.updateAvailable).toBe(true);
    expect(status.edited).toBe(false);
    expect(status.manifest?.version).toBe('1.0.0');
  });

  it('updating keeps the person’s own changes', () => {
    const tweaked = { ...design, currentLabel: 'NOW', textColor: '#010101' };
    const result = applyThemeChoice('setlist', { layoutId: 'classic_list', themeId: '@sakura-setlist' }, tweaked, [stored(v1, v2)])!;
    expect(result.config).toMatchObject({ accentColor: '#ff0000', currentLabel: 'NOW', textColor: '#010101', themeRef: { version: '1.1.0' } });
  });

  it('marks a design whose theme was deleted, which keeps its look', () => {
    const status = designThemeStatus([], design)!;
    expect(status.stored).toBeNull();
    expect(status.edited).toBe(false);
    expect((design as { accentColor: string }).accentColor).toBe('#ffb7c5');
  });
});

describe('theme store', () => {
  let root: string;
  let source: string;
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'kh-themes-'));
    source = await fs.mkdtemp(path.join(os.tmpdir(), 'kh-src-'));
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(source, { recursive: true, force: true });
  });
  const writeTheme = async (name: string, manifest: KthemeManifest, extra: Record<string, Uint8Array> = {}) => {
    const file = path.join(source, name);
    await fs.writeFile(file, zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), ...extra }));
    return file;
  };

  it('keeps every version and lists their manifests', async () => {
    const store = new OverlayThemeStore(root, '3.6.0');
    expect((await store.importFile(await writeTheme('a.ktheme', setlistTheme('1.0.0')))).ok).toBe(true);
    const second = await store.importFile(await writeTheme('b.ktheme', setlistTheme('1.1.0')));
    expect(second).toMatchObject({ ok: true, status: 'updated' });
    const [theme] = await store.list();
    expect(theme.versions).toEqual(['1.1.0', '1.0.0']);
    expect(Object.keys(theme.manifests).sort()).toEqual(['1.0.0', '1.1.0']);
  });

  it('stores nothing when a theme of the other type is imported', async () => {
    const store = new OverlayThemeStore(root, '3.6.0');
    const result = await store.importFile(await writeTheme('l.ktheme', lyricsTheme), 'setlist');
    expect(result).toMatchObject({ ok: false, code: 'wrong_type', actualType: 'lyrics' });
    expect(await store.list()).toEqual([]);
  });

  it('exports with the base theme’s files and fills the app version', async () => {
    const store = new OverlayThemeStore(root, '3.6.0');
    await store.importFile(await writeTheme('a.ktheme', setlistTheme(), { 'images/bg.png': new Uint8Array([1, 2, 3]) }));
    const target = path.join(source, 'out.ktheme');
    const mine = { ...setlistTheme(), id: 'my-copy', name: 'Mine' };
    await store.writeExports([{ fileName: 'Mine', manifest: mine, filesFrom: { id: 'sakura-setlist', version: '1.0.0' } }], null, target);
    const files = unzipSync(new Uint8Array(await fs.readFile(target)));
    expect(Object.keys(files).sort()).toEqual(['images/bg.png', 'manifest.json']);
    const written = JSON.parse(new TextDecoder().decode(files['manifest.json']));
    expect(written.minAppVersion).toBe('3.6.0');
  });

  it('refuses to export a design built on a theme that can’t be shared', async () => {
    const store = new OverlayThemeStore(root, '3.6.0');
    await store.importFile(await writeTheme('p.ktheme', { ...setlistTheme(), license: { redistributable: false } }));
    await expect(store.writeExports(
      [{ fileName: 'x', manifest: { ...setlistTheme(), id: 'x-copy' }, filesFrom: { id: 'sakura-setlist', version: '1.0.0' } }],
      null,
      path.join(source, 'x.ktheme'),
    )).rejects.toThrow();
  });
});
