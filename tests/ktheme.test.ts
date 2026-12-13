import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { createDefaultLyricsConfig, mergeOverlayTemplatesConfig, createDefaultOverlayTemplatesConfig } from '../shared/overlayTemplates';
import {
  compareVersions,
  isSafeArchivePath,
  manifestFromDesign,
  readKtheme,
  writeKtheme,
  type KthemeManifest,
} from '../shared/ktheme';
import {
  applyImportedLyricsTheme,
  applyImportedSetlistTheme,
  createSetlistThemeConfig,
  getThemeRef,
  isEditedFromValues,
} from '../shared/overlayThemes';

const APP = '3.6.0';
const manifest = (overrides: Partial<KthemeManifest> = {}): KthemeManifest => ({
  format: 'ktheme',
  schemaVersion: 1,
  type: 'setlist',
  id: 'sakura-setlist',
  version: '1.0.0',
  name: { en: 'Sakura', ja: 'さくら' },
  author: { name: 'Mika' },
  layout: { kind: 'builtin', id: 'cassette_deck' },
  values: { accentColor: '#ffb7c5', textColor: '#ffffff', templateOptions: { cassetteDepth: 0.8 } },
  ...overrides,
});
const zip = (files: Record<string, string | Uint8Array>) => zipSync(Object.fromEntries(
  Object.entries(files).map(([name, data]) => [name, typeof data === 'string' ? strToU8(data) : data]),
));

describe('reading .ktheme files', () => {
  it('reads a valid theme', () => {
    const result = readKtheme(writeKtheme(manifest(), { 'theme.css': strToU8('.kh-song{}') }), APP);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.id).toBe('sakura-setlist');
    expect(Object.keys(result.files)).toEqual(['theme.css']);
  });

  it('refuses files that are not themes', () => {
    expect(readKtheme(strToU8('hello'), APP)).toMatchObject({ ok: false, code: 'not_ktheme' });
    expect(readKtheme(zip({ 'readme.txt': 'x' }), APP)).toMatchObject({ ok: false, code: 'not_ktheme' });
    expect(readKtheme(zip({ 'manifest.json': '{"format":"other"}' }), APP)).toMatchObject({ ok: false, code: 'not_ktheme' });
  });

  it('asks for a newer app when the theme needs one', () => {
    const result = readKtheme(writeKtheme(manifest({ minAppVersion: '9.0.0' })), APP);
    expect(result).toMatchObject({ ok: false, code: 'needs_newer_app', minAppVersion: '9.0.0' });
    expect(readKtheme(writeKtheme(manifest({ schemaVersion: 2 })), APP)).toMatchObject({ ok: false, code: 'needs_newer_app' });
  });

  it('refuses scripts, SVG and unsafe paths', () => {
    const m = JSON.stringify(manifest());
    expect(readKtheme(zip({ 'manifest.json': m, 'evil.js': 'x' }), APP)).toMatchObject({ ok: false, code: 'blocked_files' });
    expect(readKtheme(zip({ 'manifest.json': m, 'art.svg': '<svg/>' }), APP)).toMatchObject({ ok: false, code: 'blocked_files' });
    expect(readKtheme(zip({ 'manifest.json': m, '../escape.css': 'x' }), APP)).toMatchObject({ ok: false, code: 'blocked_files' });
    expect(isSafeArchivePath('C:/x.css')).toBe(false);
    expect(isSafeArchivePath('/abs.css')).toBe(false);
    expect(isSafeArchivePath('media/bg.png')).toBe(true);
  });

  it('refuses archives that unpack too large', () => {
    const big = new Uint8Array(21 * 1024 * 1024); // compresses tiny, unpacks past the per-file cap
    expect(readKtheme(zip({ 'manifest.json': JSON.stringify(manifest()), 'media/big.png': big }), APP)).toMatchObject({ ok: false, code: 'too_large' });
  });

  it('refuses unknown layouts and bad manifests', () => {
    expect(readKtheme(writeKtheme(manifest({ layout: { kind: 'builtin', id: 'nope' } })), APP)).toMatchObject({ ok: false, code: 'unknown_layout' });
    expect(readKtheme(writeKtheme(manifest({ type: 'lyrics' })), APP)).toMatchObject({ ok: false, code: 'unknown_layout' });
    expect(readKtheme(writeKtheme(manifest({ id: '../x' })), APP)).toMatchObject({ ok: false, code: 'invalid_manifest' });
    expect(readKtheme(writeKtheme(manifest({ version: 'one' })), APP)).toMatchObject({ ok: false, code: 'invalid_manifest' });
  });

  it('ignores value keys it does not know, and keeps other manifest fields', () => {
    const result = readKtheme(writeKtheme(manifest({ values: { accentColor: '#fff', glitter: 3 }, priceId: 'later' })), APP);
    expect(result.ok && result.ignoredValues).toEqual(['glitter']);
    expect(result.ok && result.manifest.priceId).toBe('later');
  });

  it('compares versions numerically', () => {
    expect(compareVersions('1.10.0', '1.9.9')).toBe(1);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('0.9.0', '1.0.0')).toBe(-1);
  });
});

describe('export and re-import', () => {
  it('round-trips a setlist design look', () => {
    const config = { ...createSetlistThemeConfig('spinning_disk_list', 'lavender_disks'), accentColor: '#123456' };
    const m = manifestFromDesign('setlist', config, { id: 'my-look', version: '1.0.0', name: 'My look', appVersion: APP });
    const back = readKtheme(writeKtheme(m), APP);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    const applied = applyImportedSetlistTheme(createSetlistThemeConfig('classic_list', 'neon_cyan'), {
      layoutId: 'spinning_disk_list', values: back.manifest.values, ref: { id: 'my-look', version: '1.0.0' },
    }).config;
    const { themeRef, ...rest } = applied as typeof applied & { themeRef?: unknown };
    expect(themeRef).toEqual({ id: 'my-look', version: '1.0.0' });
    expect({ ...rest, presetId: config.presetId }).toEqual(config);
  });

  it('round-trips a lyrics design look', () => {
    const config = { ...createDefaultLyricsConfig(), activeColor: '#ff00aa', lineCount: 5 };
    const m = manifestFromDesign('lyrics', config, { id: 'pink', version: '1.0.0', name: 'Pink', appVersion: APP });
    const back = readKtheme(writeKtheme(m), APP);
    expect(back.ok && back.manifest.layout.id).toBe('classic_scroll');
    if (!back.ok) return;
    const applied = applyImportedLyricsTheme(createDefaultLyricsConfig(), { values: back.manifest.values, ref: { id: 'pink', version: '1.0.0' } });
    expect(applied.config.activeColor).toBe('#ff00aa');
    expect(applied.config.lineCount).toBe(5);
    expect(getThemeRef(applied.config)).toEqual({ id: 'pink', version: '1.0.0' });
  });
});

describe('applying an imported theme to an existing design', () => {
  it('keeps labels and reports what the theme replaces and what resets', () => {
    const base = createSetlistThemeConfig('spinning_disk_list', 'lavender_disks');
    const current = {
      ...base,
      currentLabel: 'うたってる',
      accentColor: '#000001',
      templateOptions: { ...base.templateOptions, diskSpinSpeed: base.templateOptions.diskSpinSpeed + 2 },
    };
    const result = applyImportedSetlistTheme(current, { layoutId: 'cassette_deck', values: manifest().values, ref: { id: 'sakura-setlist', version: '1.0.0' } });
    expect(result.config.currentLabel).toBe('うたってる');
    expect(result.config.accentColor).toBe('#ffb7c5');
    expect(result.replacedFields).toEqual(['accentColor']);
    expect(result.resetLayoutOptions).toContain('diskSpinSpeed');
    expect(result.layoutChanged).toBe(true);
  });

  it('survives settings load and save with the theme reference', () => {
    const result = applyImportedSetlistTheme(createSetlistThemeConfig('classic_list', 'neon_cyan'), {
      layoutId: 'cassette_deck', values: manifest().values, ref: { id: 'sakura-setlist', version: '1.0.0' },
    });
    const base = createDefaultOverlayTemplatesConfig();
    const design = { id: 'setlist-x', name: 'X', config: result.config };
    const merged = mergeOverlayTemplatesConfig({ ...base, setlistDesigns: [...base.setlistDesigns, design] });
    expect(merged.setlistDesigns[1]).toEqual(design);
    expect(isEditedFromValues(merged.setlistDesigns[1].config, manifest().values)).toBe(false);
    expect(isEditedFromValues({ ...merged.setlistDesigns[1].config, accentColor: '#000000' }, manifest().values)).toBe(true);
  });
});

describe('theme styles and author rules', () => {
  const styles = [
    { id: 'pink', name: { en: 'Pink' }, values: { accentColor: '#ffb7c5', unknownKey: 1 } },
    { id: 'night', name: 'Night', values: { accentColor: '#223344' } },
  ];

  it('reads styles, keeping only values the app understands', () => {
    const result = readKtheme(writeKtheme(manifest({ styles } as Partial<KthemeManifest>)), APP);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.styles?.map((style) => style.id)).toEqual(['pink', 'night']);
    expect(result.manifest.styles?.[0].values).toEqual({ accentColor: '#ffb7c5' });
    expect(result.ignoredValues).toContain('pink.unknownKey');
  });

  it('refuses duplicate or invalid style ids', () => {
    expect(readKtheme(writeKtheme(manifest({ styles: [styles[1], styles[1]] } as Partial<KthemeManifest>)), APP)).toMatchObject({ ok: false, code: 'invalid_manifest' });
    expect(readKtheme(writeKtheme(manifest({ styles: [{ ...styles[1], id: '../x' }] } as Partial<KthemeManifest>)), APP)).toMatchObject({ ok: false, code: 'invalid_manifest' });
  });

  it('keeps hidden settings and ranges for known keys only', () => {
    const params = {
      hidden: ['fontFamily', 'templateOptions.cassetteDepth', 'notAKey'],
      ranges: { autoScrollSpeed: { min: 1, max: 4 }, 'templateOptions.cassetteDepth': { min: 5, max: 1 }, nope: { min: 0 } },
    };
    const result = readKtheme(writeKtheme(manifest({ params } as Partial<KthemeManifest>)), APP);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.params?.hidden).toEqual(['fontFamily', 'templateOptions.cassetteDepth']);
    expect(Object.keys(result.manifest.params?.ranges ?? {})).toEqual(['autoScrollSpeed']);
  });

  it('reads a theme without styles or rules as before', () => {
    const result = readKtheme(writeKtheme(manifest()), APP);
    expect(result.ok && result.manifest.styles).toBeUndefined();
    expect(result.ok && result.manifest.params).toBeUndefined();
  });
});