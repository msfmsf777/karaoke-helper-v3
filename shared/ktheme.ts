import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  createDefaultLyricsConfig,
  createDefaultSetlistConfig,
  type LyricsOverlayTemplateConfig,
  type OverlayKind,
  type SetlistOverlayTemplateConfig,
  type SetlistTemplateId,
} from './overlayTemplates';
import { SETLIST_LAYOUT_IDS } from './overlayThemes';
import { LYRICS_ENGINE_DEFAULTS } from './lyricsEngine';
import { LYRICS_LAYOUT_IDS, LYRICS_THEME_FIELDS, lyricsLayoutOf } from './lyricsThemes';
import { EXTRA_FIELDS } from './overlayExtras';

/**
 * The `.ktheme` file: a zip with `manifest.json` at its root.
 * Version 1 themes pick a built-in layout and give it values. CSS, media and fonts are
 * carried in the file and kept, and are applied once the overlay supports them.
 */

export const KTHEME_EXTENSION = '.ktheme';
export const KTHEME_SCHEMA_VERSION = 1;

export const KTHEME_LIMITS = {
  maxFiles: 200,
  maxFileBytes: 20 * 1024 * 1024,
  maxTotalBytes: 50 * 1024 * 1024,
  maxArchiveBytes: 60 * 1024 * 1024,
  maxManifestBytes: 256 * 1024,
};

/** File types a theme may carry. No scripts, no SVG (it can hold scripts), no HTML in v1. */
const ALLOWED_EXTENSIONS = new Set([
  '.json', '.css', '.txt', '.md',
  '.png', '.jpg', '.jpeg', '.webp', '.gif',
  '.webm', '.mp4',
  '.woff2', '.woff', '.ttf', '.otf',
]);

export type LocalizedText = string | Record<string, string>;

export interface KthemeManifest {
  format: 'ktheme';
  schemaVersion: number;
  type: OverlayKind;
  id: string;
  version: string;
  name: LocalizedText;
  description?: LocalizedText;
  author?: { name: string; url?: string };
  links?: { shop?: string; support?: string };
  license?: { id?: string; text?: string; redistributable?: boolean };
  minAppVersion?: string;
  layout: { kind: 'builtin'; id: string };
  /** Shared by every style. */
  values: Record<string, unknown>;
  /** The theme's styles; the first is the default. A theme without styles has one, made from `values`. */
  styles?: KthemeStyle[];
  /** The author's rules for the standard settings. */
  params?: KthemeParams;
  css?: string[];
  previews?: string[];
  /** Anything else is kept as-is, so newer files survive older readers. */
  [key: string]: unknown;
}

export interface KthemeStyle {
  id: string;
  name: LocalizedText;
  values: Record<string, unknown>;
}

/** Authors can hide a standard setting or narrow its range; they can't lock one. */
export interface KthemeParams {
  /** Setting keys (`fontFamily`, `templateOptions.textureOpacity` …) hidden from the person. */
  hidden?: string[];
  ranges?: Record<string, { min?: number; max?: number }>;
}

export type KthemeErrorCode =
  | 'not_ktheme'
  | 'too_large'
  | 'blocked_files'
  | 'invalid_manifest'
  | 'needs_newer_app'
  | 'unknown_layout';

export interface KthemeError {
  ok: false;
  code: KthemeErrorCode;
  detail?: string;
  /** For needs_newer_app: the version the theme asks for. */
  minAppVersion?: string;
}

export interface KthemePackage {
  ok: true;
  manifest: KthemeManifest;
  files: Record<string, Uint8Array>;
  /** Value keys this app doesn't know; they are ignored. */
  ignoredValues: string[];
}

const fail = (code: KthemeErrorCode, detail?: string, extra: Partial<KthemeError> = {}): KthemeError => ({ ok: false, code, detail, ...extra });

const extensionOf = (path: string) => {
  const dot = path.lastIndexOf('.');
  return dot >= 0 ? path.slice(dot).toLowerCase() : '';
};

/** True for a plain relative path inside the archive. */
export const isSafeArchivePath = (path: string) => {
  if (!path || path.length > 240) return false;
  if (path.startsWith('/') || path.startsWith('\\')) return false;
  if (/^[a-zA-Z]:/.test(path)) return false;
  if (path.includes('\\') || path.includes('\0')) return false;
  return path.split('/').every((segment) => segment !== '..' && segment !== '.');
};

export const compareVersions = (a: string, b: string) => {
  const pa = a.split('.').map((part) => parseInt(part, 10) || 0);
  const pb = b.split('.').map((part) => parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
};

export const localizedText = (value: LocalizedText | undefined, language: string, fallback = '') => {
  if (!value) return fallback;
  if (typeof value === 'string') return value;
  const base = language.split('-')[0];
  return value[language] ?? value[base] ?? value.en ?? Object.values(value)[0] ?? fallback;
};

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const isLocalizedText = (value: unknown): value is LocalizedText => typeof value === 'string'
  || (isRecord(value) && Object.values(value).every((item) => typeof item === 'string'));

const THEME_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/;
const VERSION_PATTERN = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

/** Value keys a theme may set for each type. */
export function allowedValueKeys(type: OverlayKind): { top: Set<string>; templateOptions: Set<string> } {
  if (type === 'lyrics') {
    return { top: new Set([...Object.keys(createDefaultLyricsConfig()), ...Object.keys(LYRICS_ENGINE_DEFAULTS), ...LYRICS_THEME_FIELDS, ...EXTRA_FIELDS]), templateOptions: new Set() };
  }
  const base = createDefaultSetlistConfig();
  const top = new Set([...Object.keys(base).filter((key) => key !== 'templateId' && key !== 'presetId'), ...EXTRA_FIELDS]);
  return { top, templateOptions: new Set(Object.keys(base.templateOptions)) };
}

/** Keep only the values this app understands for the theme's type. */
export function filterThemeValues(type: OverlayKind, values: Record<string, unknown>) {
  const allowed = allowedValueKeys(type);
  const kept: Record<string, unknown> = {};
  const ignored: string[] = [];
  for (const [key, value] of Object.entries(values)) {
    if (key === 'templateOptions' && type === 'setlist' && isRecord(value)) {
      const options: Record<string, unknown> = {};
      for (const [optionKey, optionValue] of Object.entries(value)) {
        if (allowed.templateOptions.has(optionKey)) options[optionKey] = optionValue;
        else ignored.push(`templateOptions.${optionKey}`);
      }
      if (Object.keys(options).length) kept.templateOptions = options;
    } else if (allowed.top.has(key)) {
      kept[key] = value;
    } else {
      ignored.push(key);
    }
  }
  return { values: kept, ignored };
}

export function validateManifest(raw: unknown, appVersion: string): { ok: true; manifest: KthemeManifest; ignoredValues: string[] } | KthemeError {
  if (!isRecord(raw) || raw.format !== 'ktheme') return fail('not_ktheme');
  const schemaVersion = Number(raw.schemaVersion);
  if (!Number.isInteger(schemaVersion) || schemaVersion < 1) return fail('invalid_manifest', 'schemaVersion');
  if (typeof raw.minAppVersion === 'string' && VERSION_PATTERN.test(raw.minAppVersion) && compareVersions(raw.minAppVersion, appVersion) > 0) {
    return fail('needs_newer_app', undefined, { minAppVersion: raw.minAppVersion });
  }
  if (schemaVersion > KTHEME_SCHEMA_VERSION) return fail('needs_newer_app', 'schemaVersion');
  if (raw.type !== 'lyrics' && raw.type !== 'setlist') return fail('invalid_manifest', 'type');
  if (typeof raw.id !== 'string' || !THEME_ID_PATTERN.test(raw.id)) return fail('invalid_manifest', 'id');
  if (typeof raw.version !== 'string' || !VERSION_PATTERN.test(raw.version)) return fail('invalid_manifest', 'version');
  if (!isLocalizedText(raw.name) || !localizedText(raw.name, 'en').trim()) return fail('invalid_manifest', 'name');
  if (raw.description !== undefined && !isLocalizedText(raw.description)) return fail('invalid_manifest', 'description');
  if (raw.author !== undefined && !(isRecord(raw.author) && typeof raw.author.name === 'string')) return fail('invalid_manifest', 'author');
  if (!isRecord(raw.layout) || raw.layout.kind !== 'builtin' || typeof raw.layout.id !== 'string') {
    return isRecord(raw.layout) && raw.layout.kind === 'custom'
      ? fail('needs_newer_app', 'layout.kind')
      : fail('invalid_manifest', 'layout');
  }
  const layoutId = raw.layout.id;
  const knownLayout = raw.type === 'lyrics'
    ? (LYRICS_LAYOUT_IDS as readonly string[]).includes(layoutId)
    : (SETLIST_LAYOUT_IDS as string[]).includes(layoutId);
  if (!knownLayout) return fail('unknown_layout', layoutId);
  const values = isRecord(raw.values) ? raw.values : {};
  const filtered = filterThemeValues(raw.type, values);
  const ignored = [...filtered.ignored];
  const manifest = { ...raw, schemaVersion, values: filtered.values } as KthemeManifest;
  delete manifest.styles;
  delete manifest.params;
  if (raw.styles !== undefined) {
    if (!Array.isArray(raw.styles) || !raw.styles.length || raw.styles.length > MAX_STYLES) return fail('invalid_manifest', 'styles');
    const styles: KthemeStyle[] = [];
    for (const style of raw.styles) {
      if (!isRecord(style) || typeof style.id !== 'string' || !THEME_ID_PATTERN.test(style.id)) return fail('invalid_manifest', 'styles.id');
      if (styles.some((item) => item.id === style.id)) return fail('invalid_manifest', 'styles.id');
      if (!isLocalizedText(style.name) || !localizedText(style.name, 'en').trim()) return fail('invalid_manifest', 'styles.name');
      const styleValues = filterThemeValues(raw.type, isRecord(style.values) ? style.values : {});
      ignored.push(...styleValues.ignored.map((key) => `${style.id}.${key}`));
      styles.push({ id: style.id, name: style.name, values: styleValues.values });
    }
    manifest.styles = styles;
  }
  const params = parseThemeParams(raw.type, raw.params);
  if (params) manifest.params = params;
  return { ok: true, manifest, ignoredValues: ignored };
}

const MAX_STYLES = 40;

/** Keeps only the rules that name a setting this app knows. */
export function parseThemeParams(type: OverlayKind, raw: unknown): KthemeParams | null {
  if (!isRecord(raw)) return null;
  const allowed = allowedValueKeys(type);
  const known = (key: string) => (key.startsWith('templateOptions.')
    ? allowed.templateOptions.has(key.slice('templateOptions.'.length))
    : allowed.top.has(key));
  const params: KthemeParams = {};
  if (Array.isArray(raw.hidden)) {
    const hidden = raw.hidden.filter((key): key is string => typeof key === 'string' && known(key));
    if (hidden.length) params.hidden = [...new Set(hidden)];
  }
  if (isRecord(raw.ranges)) {
    const ranges: NonNullable<KthemeParams['ranges']> = {};
    for (const [key, range] of Object.entries(raw.ranges)) {
      if (!known(key) || !isRecord(range)) continue;
      const min = typeof range.min === 'number' && Number.isFinite(range.min) ? range.min : undefined;
      const max = typeof range.max === 'number' && Number.isFinite(range.max) ? range.max : undefined;
      if (min === undefined && max === undefined) continue;
      if (min !== undefined && max !== undefined && min > max) continue;
      ranges[key] = { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) };
    }
    if (Object.keys(ranges).length) params.ranges = ranges;
  }
  return params.hidden || params.ranges ? params : null;
}

/** The style id a theme without `styles` uses. */
export const DEFAULT_STYLE_ID = 'default';

/** A theme's styles; a theme without any has one, named after the theme. */
export const themeStyles = (manifest: KthemeManifest): KthemeStyle[] => (manifest.styles?.length
  ? manifest.styles
  : [{ id: DEFAULT_STYLE_ID, name: manifest.name, values: {} }]);

/** The style with this id, or the theme's first style. */
export const findThemeStyle = (manifest: KthemeManifest, styleId?: string | null): KthemeStyle => {
  const styles = themeStyles(manifest);
  return styles.find((style) => style.id === styleId) ?? styles[0];
};

const MERGED_VALUE_FIELDS = ['templateOptions', 'media', 'themeOptions'];

/** What a style looks like: the theme's shared values with the style's own values on top. */
export function styleValues(manifest: KthemeManifest, styleId?: string | null): Record<string, unknown> {
  const own = findThemeStyle(manifest, styleId).values;
  const merged: Record<string, unknown> = { ...manifest.values, ...own };
  for (const key of MERGED_VALUE_FIELDS) {
    if (isRecord(manifest.values[key]) && isRecord(own[key])) merged[key] = { ...manifest.values[key], ...own[key] };
  }
  return merged;
}

/** Reads a `.ktheme` file. Nothing is written anywhere; the caller stores the result. */
export function readKtheme(data: Uint8Array, appVersion: string): KthemePackage | KthemeError {
  if (data.byteLength > KTHEME_LIMITS.maxArchiveBytes) return fail('too_large');
  // A zip starts with "PK".
  if (data.byteLength < 4 || data[0] !== 0x50 || data[1] !== 0x4b) return fail('not_ktheme');

  const blocked: string[] = [];
  let count = 0;
  let total = 0;
  let tooLarge = false;
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(data, {
      filter: (file) => {
        if (file.name.endsWith('/')) return false; // folders
        count += 1;
        total += file.originalSize;
        if (count > KTHEME_LIMITS.maxFiles || file.originalSize > KTHEME_LIMITS.maxFileBytes || total > KTHEME_LIMITS.maxTotalBytes) {
          tooLarge = true;
          return false;
        }
        if (!isSafeArchivePath(file.name) || !ALLOWED_EXTENSIONS.has(extensionOf(file.name))) {
          blocked.push(file.name);
          return false;
        }
        return true;
      },
    });
  } catch {
    return fail('not_ktheme');
  }
  if (tooLarge) return fail('too_large');
  if (blocked.length) return fail('blocked_files', blocked.slice(0, 10).join(', '));
  const actualTotal = Object.values(entries).reduce((sum, bytes) => sum + bytes.byteLength, 0);
  if (actualTotal > KTHEME_LIMITS.maxTotalBytes) return fail('too_large');

  const manifestBytes = entries['manifest.json'];
  if (!manifestBytes) return fail('not_ktheme');
  if (manifestBytes.byteLength > KTHEME_LIMITS.maxManifestBytes) return fail('too_large');
  let raw: unknown;
  try {
    raw = JSON.parse(strFromU8(manifestBytes));
  } catch {
    return fail('invalid_manifest', 'json');
  }
  const checked = validateManifest(raw, appVersion);
  if (!checked.ok) return checked;
  const files = { ...entries };
  delete files['manifest.json'];
  return { ok: true, manifest: checked.manifest, files, ignoredValues: checked.ignoredValues };
}

export interface ThemeExportInfo {
  id: string;
  version: string;
  name: string;
  description?: string;
  author?: string;
  appVersion: string;
}

const LAYOUT_FIELDS = new Set(['templateId', 'presetId', 'themeRef', 'layoutId', 'styleId']);

/** Turns a design's look into a theme manifest. Song data and OBS links are never part of a design's config. */
export function manifestFromDesign(
  type: OverlayKind,
  config: LyricsOverlayTemplateConfig | SetlistOverlayTemplateConfig,
  info: ThemeExportInfo,
): KthemeManifest {
  const values: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (!LAYOUT_FIELDS.has(key)) values[key] = value;
  }
  const filtered = filterThemeValues(type, values);
  const layoutId = type === 'lyrics' ? lyricsLayoutOf(config) : (config as SetlistOverlayTemplateConfig).templateId;
  return {
    format: 'ktheme',
    schemaVersion: KTHEME_SCHEMA_VERSION,
    type,
    id: info.id,
    version: info.version,
    name: info.name,
    ...(info.description ? { description: info.description } : {}),
    ...(info.author ? { author: { name: info.author } } : {}),
    license: { id: 'personal', redistributable: true },
    minAppVersion: info.appVersion,
    layout: { kind: 'builtin', id: layoutId },
    values: filtered.values,
  };
}

export function writeKtheme(manifest: KthemeManifest, files: Record<string, Uint8Array> = {}): Uint8Array {
  const entries: Record<string, Uint8Array> = { 'manifest.json': strToU8(JSON.stringify(manifest, null, 2)) };
  for (const [path, bytes] of Object.entries(files)) {
    if (path !== 'manifest.json' && isSafeArchivePath(path)) entries[path] = bytes;
  }
  return zipSync(entries, { level: 6 });
}

/** A theme id for something made in this app: readable, unique enough, valid for the format. */
export const newThemeId = (name: string, now = Date.now()) => {
  const slug = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `${slug || 'theme'}-${now.toString(36)}`;
};

export const isSetlistLayout = (id: string): id is SetlistTemplateId => (SETLIST_LAYOUT_IDS as string[]).includes(id);
