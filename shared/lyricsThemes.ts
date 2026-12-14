/**
 * Built-in lyrics themes. Each is a layout with its own look and a few styles, built from the shared lyrics
 * building blocks (lyricsEngine.ts) plus a few options of its own:
 *
 * - Classic scroll: the original lyrics overlay. Its Focus style enlarges the active line and blurs the rest.
 * - Karaoke: lines fill from gray to color, in two KTV rows.
 * - Caption box: lines on a translucent panel, like subtitles.
 * - Card pop: each line arrives on its own card and the old card leaves.
 *
 * A design stores `layoutId` and `styleId` at the top of its config. Designs made before themes existed have
 * neither and are Classic scroll with its default style, exactly as before; older builds ignore both.
 */

import { createDefaultLyricsConfig, type LyricsOverlayTemplateConfig } from './overlayTemplates';
import type { LyricsEngineFields } from './lyricsEngine';

export const LYRICS_LAYOUT_IDS = ['classic_scroll', 'karaoke', 'caption_box', 'card_pop'] as const;
export type LyricsLayoutId = typeof LYRICS_LAYOUT_IDS[number];
export const LYRICS_CLASSIC_LAYOUT: LyricsLayoutId = 'classic_scroll';
export const LYRICS_DEFAULT_STYLE_ID = 'default';

/** Options that belong to one lyrics theme. All optional: a design without them draws as before. */
export interface LyricsThemeFields {
  layoutId?: LyricsLayoutId;
  styleId?: string;
  /** Karaoke: One line (the next small beneath) or Two (KTV rows). */
  karaokeLines?: number;
  /** Caption box and Card pop: the panel behind the text. */
  panelColor?: string;
  panelOpacity?: number;
  panelRadius?: number;
  panelBlur?: boolean;
  /** Classic scroll: blur on the lines around the active one (the Focus style). */
  inactiveBlur?: number;
}

/** The top-level fields that only some themes use, with their ranges (for loading and the inspector). */
export const LYRICS_THEME_FIELDS = ['karaokeLines', 'panelColor', 'panelOpacity', 'panelRadius', 'panelBlur', 'inactiveBlur'] as const;

type Values = Partial<LyricsOverlayTemplateConfig>;

interface LyricsStyleDef {
  id: string;
  label: string;
  values: Values;
}

interface LyricsLayoutDef {
  id: LyricsLayoutId;
  label: string;
  /** What every style of this layout starts from. */
  defaults: Values;
  styles: LyricsStyleDef[];
  /** Building blocks that make no sense for this layout and are not shown. */
  hiddenBlocks: readonly (keyof LyricsEngineFields | 'lineCount' | 'lineMode' | 'animation')[];
}

const KARAOKE_DEFAULTS: Values = {
  estimatedFill: true,
  longLines: 'shrink',
  countdownDots: true,
  karaokeLines: 2,
  // Both rows are full lines in KTV, so the waiting row is as large as the one being sung.
  activeFontSize: 60,
  inactiveFontSize: 60,
  lineGap: 14,
  strokeWidth: 3,
  glowStrength: 0,
  furiganaPolicy: 'follow_app',
  romajiPolicy: 'hide',
};

const LAYOUTS: Record<LyricsLayoutId, LyricsLayoutDef> = {
  classic_scroll: {
    id: 'classic_scroll',
    label: 'overlays.layouts.classic_scroll',
    defaults: {},
    styles: [
      { id: 'default', label: 'overlays.themes.lyricsDefault', values: {} },
      { id: 'focus', label: 'overlays.lyricsThemes.style_focus', values: { activeFontSize: 60, inactiveFontSize: 30, inactiveBlur: 3, lineGap: 22, glowStrength: 0.3 } },
    ],
    hiddenBlocks: [],
  },
  karaoke: {
    id: 'karaoke',
    label: 'overlays.layouts.karaoke',
    defaults: KARAOKE_DEFAULTS,
    styles: [
      { id: 'white', label: 'overlays.lyricsThemes.style_white', values: { inactiveColor: '#8f98a3', activeColor: '#ffffff', passedColor: '#ffffff', strokeColor: '#000000' } },
      { id: 'gold', label: 'overlays.lyricsThemes.style_gold', values: { inactiveColor: '#f5f5f5', activeColor: '#ffc533', passedColor: '#ffc533', strokeColor: '#2e1f00' } },
      { id: 'sakura', label: 'overlays.lyricsThemes.style_sakura', values: { inactiveColor: '#ffffff', activeColor: '#ff7eb3', passedColor: '#ff7eb3', strokeColor: '#4a1229' } },
      { id: 'stage_blue', label: 'overlays.lyricsThemes.style_stage_blue', values: { inactiveColor: '#ffffff', activeColor: '#3fa9ff', passedColor: '#3fa9ff', strokeColor: '#031a33' } },
    ],
    hiddenBlocks: ['displayMode', 'pageLines', 'pageReveal', 'lineOffset', 'lineCount', 'lineMode', 'animation'],
  },
  caption_box: {
    id: 'caption_box',
    label: 'overlays.layouts.caption_box',
    defaults: {
      displayMode: 'pages',
      pageLines: 2,
      pageReveal: 'together',
      longLines: 'wrap',
      activeFontSize: 40,
      inactiveFontSize: 40,
      lineGap: 6,
      strokeWidth: 0,
      glowStrength: 0,
      romajiPolicy: 'hide',
      entrance: 'fade',
      motionSpeed: 'fast',
    },
    styles: [
      { id: 'broadcast', label: 'overlays.lyricsThemes.style_broadcast', values: { panelColor: '#000000', panelOpacity: 0.72, panelRadius: 4, panelBlur: false, activeColor: '#ffffff', inactiveColor: '#d6d6d6', passedColor: '#d6d6d6' } },
      { id: 'glass', label: 'overlays.lyricsThemes.style_glass', values: { panelColor: '#141a24', panelOpacity: 0.45, panelRadius: 18, panelBlur: true, activeColor: '#ffffff', inactiveColor: '#dfe6f0', passedColor: '#dfe6f0' } },
      { id: 'pill', label: 'overlays.lyricsThemes.style_pill', values: { panelColor: '#1d1d28', panelOpacity: 0.82, panelRadius: 999, panelBlur: false, pageLines: 1, activeColor: '#ffe27a', inactiveColor: '#ffffff', passedColor: '#ffffff' } },
    ],
    hiddenBlocks: ['lineCount', 'lineMode', 'animation'],
  },
  card_pop: {
    id: 'card_pop',
    label: 'overlays.layouts.card_pop',
    defaults: {
      displayMode: 'pages',
      pageLines: 1,
      longLines: 'shrink',
      activeFontSize: 48,
      inactiveFontSize: 48,
      strokeWidth: 0,
      glowStrength: 0,
      romajiPolicy: 'hide',
      entrance: 'pop',
      motionSpeed: 'normal',
      idleMotion: 'float',
      idleStrength: 'subtle',
      panelOpacity: 1,
      panelBlur: false,
    },
    styles: [
      { id: 'candy', label: 'overlays.lyricsThemes.style_candy', values: { panelColor: '#ff5fa2', panelRadius: 28, activeColor: '#ffffff', inactiveColor: '#ffffff', passedColor: '#ffffff' } },
      { id: 'night', label: 'overlays.lyricsThemes.style_night', values: { panelColor: '#151b2c', panelOpacity: 0.92, panelRadius: 22, activeColor: '#ffd35c', inactiveColor: '#e8ecff', passedColor: '#e8ecff' } },
      { id: 'clear', label: 'overlays.lyricsThemes.style_clear', values: { panelColor: '#ffffff', panelOpacity: 0.94, panelRadius: 26, activeColor: '#1b1b1f', inactiveColor: '#1b1b1f', passedColor: '#1b1b1f' } },
    ],
    hiddenBlocks: ['displayMode', 'pageLines', 'pageReveal', 'direction', 'lineOffset', 'lineCount', 'lineMode', 'animation'],
  },
};

export const isLyricsLayoutId = (value: unknown): value is LyricsLayoutId => (LYRICS_LAYOUT_IDS as readonly unknown[]).includes(value);

export const lyricsLayoutOf = (config: object): LyricsLayoutId => {
  const id = (config as LyricsThemeFields).layoutId;
  return isLyricsLayoutId(id) ? id : LYRICS_CLASSIC_LAYOUT;
};

export const lyricsLayoutLabel = (layoutId: LyricsLayoutId) => LAYOUTS[layoutId].label;

export const lyricsStyles = (layoutId: string) => (isLyricsLayoutId(layoutId) ? LAYOUTS[layoutId].styles : []);

/** The style a design is on: its own, else its layout's first. */
export const lyricsStyleOf = (config: object): string => {
  const layout = LAYOUTS[lyricsLayoutOf(config)];
  const id = (config as LyricsThemeFields).styleId;
  return layout.styles.some((style) => style.id === id) ? id! : layout.styles[0].id;
};

const findStyle = (layoutId: LyricsLayoutId, styleId?: string | null) => {
  const layout = LAYOUTS[layoutId];
  return layout.styles.find((style) => style.id === styleId) ?? layout.styles[0];
};

/**
 * The fields a theme switch replaces: a new layout sets its own defaults and its style's values;
 * a new style on the same layout sets only the style's values.
 */
export const lyricsThemeSets = (layoutId: LyricsLayoutId, styleId: string | null | undefined, sameLayout: boolean) =>
  new Set([...(sameLayout ? [] : Object.keys(LAYOUTS[layoutId].defaults)), ...Object.keys(findStyle(layoutId, styleId).values)]);

/** What a fresh design with this lyrics layout and style looks like. */
export function createLyricsThemeConfig(layoutId: string = LYRICS_CLASSIC_LAYOUT, styleId?: string | null): LyricsOverlayTemplateConfig {
  const layout = isLyricsLayoutId(layoutId) ? layoutId : LYRICS_CLASSIC_LAYOUT;
  const style = findStyle(layout, styleId);
  return { ...createDefaultLyricsConfig(), ...LAYOUTS[layout].defaults, ...style.values, layoutId: layout, styleId: style.id };
}

export const lyricsHiddenBlocks = (layoutId: LyricsLayoutId): readonly string[] => LAYOUTS[layoutId].hiddenBlocks;

/** The settings a layout always uses, whatever the design says (Card pop is always one card at a time). */
export function lyricsLayoutEngine<T extends LyricsEngineFields>(layoutId: LyricsLayoutId, engine: T): T {
  if (layoutId === 'card_pop') return { ...engine, displayMode: 'pages', pageLines: 1, direction: 'horizontal', lineOffset: 0 };
  return engine;
}

/** Repairs a design's theme options (unreadable values are dropped, so the theme's own values apply). */
export function normalizeLyricsThemeFields(config: Record<string, unknown>): Record<string, unknown> {
  const next = { ...config };
  if (next.layoutId !== undefined && !isLyricsLayoutId(next.layoutId)) delete next.layoutId;
  if (next.styleId !== undefined && typeof next.styleId !== 'string') delete next.styleId;
  const number = (key: string, min: number, max: number) => {
    if (next[key] === undefined) return;
    const value = Number(next[key]);
    if (Number.isFinite(value)) next[key] = Math.max(min, Math.min(max, value));
    else delete next[key];
  };
  if (next.karaokeLines !== undefined) next.karaokeLines = Number(next.karaokeLines) === 1 ? 1 : 2;
  number('panelOpacity', 0, 1);
  number('panelRadius', 0, 999);
  number('inactiveBlur', 0, 8);
  if (next.panelColor !== undefined && (typeof next.panelColor !== 'string' || !(/^#[0-9a-f]{6}$/i.test(next.panelColor) || next.panelColor === 'transparent'))) delete next.panelColor;
  if (next.panelBlur !== undefined) next.panelBlur = next.panelBlur === true;
  return next;
}

/** The panel behind Caption box text or a Card pop line. */
export function panelBackground(config: LyricsThemeFields): string {
  if (config.panelColor === 'transparent') return 'transparent';
  const hex = /^#[0-9a-f]{6}$/i.test(config.panelColor ?? '') ? config.panelColor! : '#000000';
  const alpha = Math.max(0, Math.min(1, Number(config.panelOpacity ?? 0.7)));
  const value = parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}
