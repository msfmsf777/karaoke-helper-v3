import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { sanitizeOverlayCss, scopeSelector, cssAssetIds } from '../shared/overlayCss';
import { designAssetIds, getDesignExtras, parseThemeOptions, themeOptionAttributes } from '../shared/overlayExtras';
import { createDefaultLyricsConfig, createDefaultOverlayTemplatesConfig, mergeOverlayTemplatesConfig } from '../shared/overlayTemplates';
import { createSetlistThemeConfig, switchSetlistTheme, applyImportedSetlistTheme, resetLyricsToDefaultTheme, applyImportedLyricsTheme } from '../shared/overlayThemes';
import { manifestFromDesign, type KthemeManifest } from '../shared/ktheme';
import { OverlayAssetStore } from '../electron/overlayAssetStore';
import { OverlayThemeStore } from '../electron/overlayThemeStore';

const S = '[data-kh-scope="a"]';
const ID = 'a'.repeat(32) + '.png';

describe('Advanced CSS cleaning', () => {
  it('scopes selectors and makes declarations win', () => {
    const out = sanitizeOverlayCss('.kh-song-title { color: red; letter-spacing: 2px !important }\n.kh-overlay.kh-setlist, body { padding: 4px }', { scope: S });
    expect(out.removed).toEqual([]);
    expect(out.css).toContain(`${S} .kh-song-title { color: red !important; letter-spacing: 2px !important }`);
    expect(out.css).toContain(`${S}.kh-setlist, ${S} { padding: 4px !important }`);
  });

  it('removes anything that loads from elsewhere or runs code, and says so', () => {
    const out = sanitizeOverlayCss(`@import url(https://evil.example/x.css);
      @font-face { font-family: x; src: url(https://evil.example/f.woff2) }
      .a { background: url(https://evil.example/p.png); color: blue }
      .b { width: expression(alert(1)) }
      .c { background-image: url("asset:${ID}") }`, { scope: S, resolveAsset: (id) => `/obs-assets/${id}` });
    expect(out.css).not.toMatch(/evil|expression|@import|@font-face/);
    expect(out.css).toContain(`${S} .a { color: blue !important }`);
    expect(out.css).toContain(`url("/obs-assets/${ID}")`);
    expect(out.removed.length).toBe(4);
  });

  it('keeps keyframes and media queries, scoping their rules', () => {
    const out = sanitizeOverlayCss('@keyframes pulse { from { opacity: 0 } to { opacity: 1 } } @media (max-width: 800px) { .x { display: none } }', { scope: S });
    expect(out.css.replace(/\s+/g, ' ')).toContain('@keyframes pulse { from { opacity: 0 } to { opacity: 1 } }');
    expect(out.css).toContain(`@media (max-width: 800px) { ${S} .x { display: none !important } }`);
  });

  it('can’t break out of its style tag', () => {
    expect(sanitizeOverlayCss('.a { color: red } </style><script>alert(1)</script>', { scope: S }).css).not.toMatch(/<\/?style|<script/i);
  });

  it('maps root selectors to the overlay root', () => {
    expect(scopeSelector(':root', S)).toBe(S);
    expect(scopeSelector('.kh-overlay[data-waiting="true"] .kh-label', S)).toBe(`${S}[data-waiting="true"] .kh-label`);
    expect(cssAssetIds(`.x { background: url('asset:${ID}') }`)).toEqual([ID]);
  });
});

describe('design extras', () => {
  it('a design without extras has none (overlays render as before)', () => {
    expect(getDesignExtras(createDefaultLyricsConfig())).toBeNull();
    expect(getDesignExtras(createSetlistThemeConfig('classic_list'))).toBeNull();
  });

  it('drops bad media references', () => {
    const extras = getDesignExtras({ media: { background: { id: '../../etc/passwd' }, frame: { id: ID }, font: { id: ID } }, customCss: '  ' });
    expect(extras).toEqual({ media: { frame: { id: ID } } });
  });

  it('turns theme options into CSS variables', () => {
    const defs = parseThemeOptions([
      { id: 'glow', type: 'toggle', label: 'Glow', default: true },
      { id: 'tint', type: 'color', label: { en: 'Tint' }, default: '#ff00aa' },
      { id: 'bad id', type: 'toggle', label: 'x', default: true },
    ]);
    expect(defs.map((def) => def.id)).toEqual(['glow', 'tint']);
    expect(themeOptionAttributes({ glow: false, tint: '#ff00aa', evil: 'red; background: url(x)' })).toEqual({
      style: { '--kh-opt-glow': '0', '--kh-opt-tint': '#ff00aa' },
      data: { 'data-kh-opt-glow': 'off', 'data-kh-opt-tint': '#ff00aa' },
    });
  });

  it('survive settings load and save', () => {
    const base = createDefaultOverlayTemplatesConfig();
    const config = { ...createSetlistThemeConfig('classic_list'), media: { frame: { id: ID, name: 'frame.png' } }, customCss: '.a{color:red}', themeOptions: { glow: true } };
    const design = { id: 'setlist-x', name: 'X', config };
    const merged = mergeOverlayTemplatesConfig({ ...base, setlistDesigns: [...base.setlistDesigns, design] });
    expect(merged.setlistDesigns[1]).toEqual(design);
    expect(designAssetIds(config)).toEqual([ID]);
  });

  it('keeps the person’s own images when switching built-in themes', () => {
    const current = { ...createSetlistThemeConfig('classic_list'), media: { frame: { id: ID } } };
    const next = switchSetlistTheme(current, 'cassette_deck', createSetlistThemeConfig('cassette_deck').presetId);
    expect((next.config as unknown as { media: unknown }).media).toEqual({ frame: { id: ID } });
  });

  it('a theme with its own background replaces the person’s background, and leaving it removes the theme’s', () => {
    const current = { ...createSetlistThemeConfig('classic_list'), media: { frame: { id: ID } } };
    const themeMedia = { background: { id: 'b'.repeat(32) + '.png' } };
    const applied = applyImportedSetlistTheme(current, { layoutId: 'classic_list', values: { media: themeMedia }, ref: { id: 't', version: '1.0.0' } });
    expect((applied.config as unknown as { media: unknown }).media).toEqual(themeMedia);
    expect(applied.replacedFields).toContain('media');
    const lyrics = applyImportedLyricsTheme(createDefaultLyricsConfig(), { values: { media: themeMedia, customCss: '.a{}' }, ref: { id: 't', version: '1.0.0' } }).config;
    const back = resetLyricsToDefaultTheme(lyrics, { media: themeMedia, customCss: '.a{}' }).config as unknown as Record<string, unknown>;
    expect(back.media).toBeUndefined();
    expect(back.customCss).toBeUndefined();
  });
});

describe('theme files with images and fonts', () => {
  let dir: string;
  beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kh-look-')); });
  afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

  it('round-trips a design with a frame, a font and CSS images through a .ktheme file', async () => {
    const assets = new OverlayAssetStore(path.join(dir, 'assets'));
    const store = new OverlayThemeStore(path.join(dir, 'themes'), '3.6.0', assets);
    const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
    const font = new Uint8Array([0, 1, 0, 0, 9, 9]);
    const frame = await assets.addBytes(png, 'png', 'frame.png');
    const face = await assets.addBytes(font, 'woff2', 'Cute.woff2');
    if (!frame.ok || !face.ok) throw new Error('assets');
    const config = { ...createSetlistThemeConfig('classic_list'), media: { frame: { id: frame.id, name: 'frame.png' }, font: { id: face.id, name: 'Cute.woff2' } }, customCss: `.kh-song { background: url("asset:${frame.id}") }` };
    const manifest = manifestFromDesign('setlist', config, { id: 'cute', version: '1.0.0', name: 'Cute', appVersion: '' });
    const file = path.join(dir, 'cute.ktheme');
    await store.writeExports([{ fileName: 'Cute', manifest }], null, file);

    const zipped = unzipSync(new Uint8Array(await fs.readFile(file)));
    expect(Object.keys(zipped).sort()).toEqual(['manifest.json', `media/${face.id}`, `media/${frame.id}`].sort());
    const inFile = JSON.parse(new TextDecoder().decode(zipped['manifest.json'])) as KthemeManifest;
    expect(inFile.values.media).toEqual({ frame: { file: `media/${frame.id}`, name: 'frame.png' }, font: { file: `media/${face.id}`, name: 'Cute.woff2' } });
    expect(inFile.values.customCss).toContain(`url("media/${frame.id}")`);

    // Import on a "fresh" install: new asset folder.
    const assets2 = new OverlayAssetStore(path.join(dir, 'assets2'));
    const store2 = new OverlayThemeStore(path.join(dir, 'themes2'), '3.6.0', assets2);
    const result = await store2.importFile(file);
    if (!result.ok) throw new Error(result.code);
    expect(result.manifest.values.media).toEqual({ frame: { id: frame.id, name: 'frame.png' }, font: { id: face.id, name: 'Cute.woff2' } });
    expect(result.manifest.values.customCss).toContain(`url("asset:${frame.id}")`);
    expect(await assets2.read(frame.id)).toEqual(png);
  });

  it('folds a theme’s CSS files into its values, with relative images', async () => {
    const assets = new OverlayAssetStore(path.join(dir, 'assets'));
    const store = new OverlayThemeStore(path.join(dir, 'themes'), '3.6.0', assets);
    const manifest = {
      format: 'ktheme', schemaVersion: 1, type: 'lyrics', id: 'css-theme', version: '1.0.0', name: 'CSS', layout: { kind: 'builtin', id: 'classic_scroll' },
      values: {}, css: ['style.css'],
    };
    const file = path.join(dir, 'css.ktheme');
    await fs.writeFile(file, zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), 'style.css': strToU8('.kh-lyric-line { background: url(./img/star.png) }'), 'img/star.png': new Uint8Array([1, 2, 3]) }));
    const result = await store.importFile(file);
    if (!result.ok) throw new Error(result.code);
    expect(result.manifest.css).toBeUndefined();
    expect(result.manifest.values.customCss).toMatch(/url\("asset:[a-f0-9]{32}\.png"\)/);
  });

  it('refuses files that are not images, videos or fonts', async () => {
    const assets = new OverlayAssetStore(path.join(dir, 'assets'));
    expect(await assets.addBytes(new Uint8Array([1]), 'svg', 'x.svg')).toEqual({ ok: false, code: 'unsupported' });
    expect(assets.pathOf('../x.png')).toBeNull();
  });
});
