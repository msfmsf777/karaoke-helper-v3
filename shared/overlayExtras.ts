import { cssAssetIds, isOverlayAssetId } from './overlayCss';

/**
 * "Your own look" fields of a design, kept at the top of its config next to the layout settings:
 * - media: background image or video, a frame drawn on top, a marker for the current song, a font file;
 * - customCss: Advanced CSS (cleaned before use, see overlayCss.ts);
 * - themeOptions: values for options an imported theme offers.
 * Older builds don't know these fields; they keep them untouched and simply don't draw them.
 */

export type OverlayAssetKind = 'image' | 'video' | 'font';

export const OVERLAY_ASSET_EXTENSIONS: Record<string, OverlayAssetKind> = {
  png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image',
  webm: 'video', mp4: 'video',
  woff2: 'font', woff: 'font', ttf: 'font', otf: 'font',
};

export const OVERLAY_ASSET_MAX_BYTES = 20 * 1024 * 1024;

export const assetKindOf = (id: string): OverlayAssetKind | null => OVERLAY_ASSET_EXTENSIONS[id.split('.').pop()?.toLowerCase() ?? ''] ?? null;

export interface OverlayMediaRef {
  /** Content hash + extension, e.g. `3f2a…9c.png`. */
  id: string;
  /** The original file name, shown in the editor. */
  name?: string;
}

export type MediaSlot = 'background' | 'frame' | 'marker' | 'font';
export const MEDIA_SLOTS: MediaSlot[] = ['background', 'frame', 'marker', 'font'];
export const MEDIA_SLOT_KINDS: Record<MediaSlot, OverlayAssetKind[]> = {
  background: ['image', 'video'],
  frame: ['image'],
  marker: ['image'],
  font: ['font'],
};

export interface OverlayMedia {
  background?: OverlayMediaRef;
  backgroundFit?: 'cover' | 'contain';
  backgroundOpacity?: number;
  frame?: OverlayMediaRef;
  marker?: OverlayMediaRef;
  font?: OverlayMediaRef;
}

export type ThemeOptionValue = string | number | boolean;

export interface OverlayDesignExtras {
  media?: OverlayMedia;
  customCss?: string;
  themeOptions?: Record<string, ThemeOptionValue>;
}

export const EXTRA_FIELDS = ['media', 'customCss', 'themeOptions'] as const;

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

const cleanRef = (value: unknown, slot: MediaSlot): OverlayMediaRef | undefined => {
  if (!isRecord(value) || !isOverlayAssetId(value.id)) return undefined;
  const kind = assetKindOf(value.id);
  if (!kind || !MEDIA_SLOT_KINDS[slot].includes(kind)) return undefined;
  return { id: value.id, ...(typeof value.name === 'string' ? { name: value.name.slice(0, 200) } : {}) };
};

/** The design's extras, checked. Null when it has none (the overlay renders exactly as before). */
export function getDesignExtras(config: object): OverlayDesignExtras | null {
  const raw = config as Record<string, unknown>;
  const extras: OverlayDesignExtras = {};
  if (isRecord(raw.media)) {
    const media: OverlayMedia = {};
    for (const slot of MEDIA_SLOTS) {
      const ref = cleanRef(raw.media[slot], slot);
      if (ref) media[slot] = ref;
    }
    if (raw.media.backgroundFit === 'contain' || raw.media.backgroundFit === 'cover') media.backgroundFit = raw.media.backgroundFit;
    if (typeof raw.media.backgroundOpacity === 'number' && Number.isFinite(raw.media.backgroundOpacity)) {
      media.backgroundOpacity = Math.max(0, Math.min(1, raw.media.backgroundOpacity));
    }
    if (media.background || media.frame || media.marker || media.font) extras.media = media;
  }
  if (typeof raw.customCss === 'string' && raw.customCss.trim()) extras.customCss = raw.customCss;
  if (isRecord(raw.themeOptions)) {
    const options: Record<string, ThemeOptionValue> = {};
    for (const [key, value] of Object.entries(raw.themeOptions)) {
      if (/^[a-z][a-zA-Z0-9-]{0,40}$/.test(key) && ['string', 'number', 'boolean'].includes(typeof value)) {
        options[key] = typeof value === 'string' ? value.slice(0, 200) : value as ThemeOptionValue;
      }
    }
    if (Object.keys(options).length) extras.themeOptions = options;
  }
  return extras.media || extras.customCss || extras.themeOptions ? extras : null;
}

/** Every asset a design uses (media slots and Advanced CSS). */
export function designAssetIds(config: object): string[] {
  const extras = getDesignExtras(config);
  if (!extras) return [];
  const ids = new Set<string>();
  for (const slot of MEDIA_SLOTS) {
    const ref = extras.media?.[slot];
    if (ref) ids.add(ref.id);
  }
  cssAssetIds(extras.customCss).forEach((id) => ids.add(id));
  return [...ids];
}

// ---------------------------------------------------------------------------------------------
// Theme options: an imported theme can offer a few simple settings. Each becomes a CSS variable
// `--kh-opt-<id>` on the overlay (and `data-kh-opt-<id>` for toggles and choices), which the
// theme's CSS uses.

export type LocalizedLabel = string | Record<string, string>;

export interface ThemeOptionDef {
  id: string;
  type: 'color' | 'number' | 'toggle' | 'choice';
  label: LocalizedLabel;
  default: ThemeOptionValue;
  min?: number;
  max?: number;
  step?: number;
  choices?: { value: string; label: LocalizedLabel }[];
}

const isLabel = (value: unknown): value is LocalizedLabel =>
  typeof value === 'string' || (isRecord(value) && Object.values(value).every((item) => typeof item === 'string'));

export function parseThemeOptions(raw: unknown): ThemeOptionDef[] {
  if (!Array.isArray(raw)) return [];
  const out: ThemeOptionDef[] = [];
  for (const item of raw.slice(0, 40)) {
    if (!isRecord(item) || typeof item.id !== 'string' || !/^[a-z][a-zA-Z0-9-]{0,40}$/.test(item.id) || !isLabel(item.label)) continue;
    if (item.type === 'color' && typeof item.default === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(item.default)) {
      out.push({ id: item.id, type: 'color', label: item.label, default: item.default });
    } else if (item.type === 'number' && typeof item.default === 'number') {
      out.push({
        id: item.id, type: 'number', label: item.label, default: item.default,
        min: typeof item.min === 'number' ? item.min : 0,
        max: typeof item.max === 'number' ? item.max : 100,
        step: typeof item.step === 'number' ? item.step : 1,
      });
    } else if (item.type === 'toggle' && typeof item.default === 'boolean') {
      out.push({ id: item.id, type: 'toggle', label: item.label, default: item.default });
    } else if (item.type === 'choice' && Array.isArray(item.choices) && typeof item.default === 'string') {
      const choices = item.choices
        .filter((choice): choice is { value: string; label: LocalizedLabel } => isRecord(choice) && typeof choice.value === 'string' && /^[\w-]{1,40}$/.test(choice.value) && isLabel(choice.label));
      if (choices.some((choice) => choice.value === item.default)) out.push({ id: item.id, type: 'choice', label: item.label, default: item.default, choices });
    }
  }
  return out;
}

const SAFE_CSS_VALUE = /^[#\w.%\s-]{0,60}$/;

/** CSS variables and data attributes for theme option values. */
export function themeOptionAttributes(values: Record<string, ThemeOptionValue> | undefined): { style: Record<string, string>; data: Record<string, string> } {
  const style: Record<string, string> = {};
  const data: Record<string, string> = {};
  for (const [key, value] of Object.entries(values ?? {})) {
    if (typeof value === 'boolean') {
      style[`--kh-opt-${key}`] = value ? '1' : '0';
      data[`data-kh-opt-${key}`] = value ? 'on' : 'off';
    } else if (typeof value === 'number') {
      style[`--kh-opt-${key}`] = String(value);
    } else if (SAFE_CSS_VALUE.test(value)) {
      style[`--kh-opt-${key}`] = value;
      data[`data-kh-opt-${key}`] = value;
    }
  }
  return { style, data };
}
