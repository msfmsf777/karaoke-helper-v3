/**
 * The box a design draws in: OBS creates a browser source of this size, and the overlay page fills it.
 * Stored as `box` at the top of a design's config. A design without a box draws on the full 1920×1080
 * canvas, as every design did before boxes existed; older builds ignore the field and keep doing that.
 */

import type { OverlayKind } from './overlayTemplates';

export interface OverlayBox {
  width: number;
  height: number;
}

export type StageOrientation = 'landscape' | 'portrait';

export const FULL_CANVAS: OverlayBox = { width: 1920, height: 1080 };

export const STAGE_SIZES: Record<StageOrientation, OverlayBox> = {
  landscape: { width: 1920, height: 1080 },
  portrait: { width: 1080, height: 1920 },
};

/** The largest box: a 4K canvas, either way round. */
const MAX_SIDE = 3840;

interface LayoutBoxes {
  landscape: OverlayBox;
  portrait: OverlayBox;
  /** Smaller than this, the layout no longer fits its content. */
  min: OverlayBox;
}

const LAYOUT_BOXES: Record<string, LayoutBoxes> = {
  // Lyrics
  classic_scroll: { landscape: { width: 1200, height: 600 }, portrait: { width: 960, height: 900 }, min: { width: 360, height: 160 } },
  karaoke: { landscape: { width: 1600, height: 260 }, portrait: { width: 1000, height: 300 }, min: { width: 480, height: 140 } },
  karaoke_one: { landscape: { width: 1600, height: 220 }, portrait: { width: 1000, height: 240 }, min: { width: 480, height: 120 } },
  caption_box: { landscape: { width: 1400, height: 180 }, portrait: { width: 1000, height: 220 }, min: { width: 360, height: 90 } },
  caption_box_tall: { landscape: { width: 220, height: 900 }, portrait: { width: 220, height: 1100 }, min: { width: 100, height: 300 } },
  card_pop: { landscape: { width: 1200, height: 240 }, portrait: { width: 960, height: 260 }, min: { width: 360, height: 120 } },
  // Setlist
  classic_list: { landscape: { width: 520, height: 760 }, portrait: { width: 760, height: 1000 }, min: { width: 280, height: 260 } },
  record_card: { landscape: { width: 560, height: 680 }, portrait: { width: 760, height: 960 }, min: { width: 300, height: 300 } },
  compact_strip: { landscape: { width: 1600, height: 132 }, portrait: { width: 1000, height: 150 }, min: { width: 520, height: 96 } },
  compact_strip_bar: { landscape: { width: 1600, height: 96 }, portrait: { width: 1000, height: 96 }, min: { width: 480, height: 56 } },
  neon_signboard: { landscape: { width: 620, height: 760 }, portrait: { width: 760, height: 1000 }, min: { width: 320, height: 320 } },
  countdown_counter: { landscape: { width: 620, height: 520 }, portrait: { width: 760, height: 760 }, min: { width: 320, height: 280 } },
  index_grid: { landscape: { width: 1400, height: 720 }, portrait: { width: 1000, height: 1300 }, min: { width: 560, height: 320 } },
  pager_console: { landscape: { width: 820, height: 360 }, portrait: { width: 900, height: 400 }, min: { width: 460, height: 220 } },
  cassette_deck: { landscape: { width: 960, height: 560 }, portrait: { width: 960, height: 600 }, min: { width: 560, height: 340 } },
  stage_marquee: { landscape: { width: 1280, height: 520 }, portrait: { width: 1000, height: 640 }, min: { width: 560, height: 260 } },
  photo_stack: { landscape: { width: 980, height: 620 }, portrait: { width: 960, height: 760 }, min: { width: 520, height: 360 } },
  vertical_column: { landscape: { width: 600, height: 1000 }, portrait: { width: 760, height: 1400 }, min: { width: 280, height: 400 } },
  spinning_disk_list: { landscape: { width: 600, height: 760 }, portrait: { width: 760, height: 1000 }, min: { width: 300, height: 300 } },
  phone_player: { landscape: { width: 540, height: 960 }, portrait: { width: 540, height: 960 }, min: { width: 300, height: 520 } },
};

const FALLBACK_BOXES: LayoutBoxes = { landscape: { width: 960, height: 540 }, portrait: { width: 900, height: 900 }, min: { width: 240, height: 120 } };

const boxesFor = (layoutId: string) => LAYOUT_BOXES[layoutId] ?? FALLBACK_BOXES;

/**
 * The layout a design uses, for its box sizes: its setlist template, or its lyrics layout. A lyrics layout
 * with two shapes names the shape: Karaoke with one line, or Caption box written vertically.
 */
export function layoutIdOf(kind: OverlayKind, config: object): string {
  const raw = config as { templateId?: unknown; layoutId?: unknown; karaokeLines?: unknown; direction?: unknown };
  if (kind === 'setlist') {
    const template = typeof raw.templateId === 'string' ? raw.templateId : 'classic_list';
    const options = (config as { templateOptions?: { stripArrangement?: unknown } }).templateOptions;
    return template === 'compact_strip' && options?.stripArrangement === 'strip' ? 'compact_strip_bar' : template;
  }
  const layout = typeof raw.layoutId === 'string' ? raw.layoutId : 'classic_scroll';
  if (layout === 'karaoke' && Number(raw.karaokeLines) === 1) return 'karaoke_one';
  if (layout === 'caption_box' && raw.direction === 'vertical') return 'caption_box_tall';
  return layout;
}

export const defaultBox = (layoutId: string, orientation: StageOrientation = 'landscape'): OverlayBox => ({ ...boxesFor(layoutId)[orientation] });

export const minBox = (layoutId: string): OverlayBox => ({ ...boxesFor(layoutId).min });

/** A box kept within the layout's minimum and the largest canvas, in whole pixels. */
export function clampBox(layoutId: string, box: OverlayBox): OverlayBox {
  const min = boxesFor(layoutId).min;
  const side = (value: number, low: number) => Math.round(Math.max(low, Math.min(MAX_SIDE, Number.isFinite(value) ? value : low)));
  return { width: side(box.width, min.width), height: side(box.height, min.height) };
}

/** The design's box, or null when it draws on the full canvas. Anything unreadable counts as no box. */
export function getDesignBox(config: object): OverlayBox | null {
  const raw = (config as { box?: unknown }).box as Partial<OverlayBox> | undefined;
  if (!raw || typeof raw !== 'object') return null;
  const width = Number(raw.width);
  const height = Number(raw.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) return null;
  return { width: Math.round(Math.min(MAX_SIDE, width)), height: Math.round(Math.min(MAX_SIDE, height)) };
}

/** The size the OBS browser source should have. */
export const obsSourceSize = (config: object): OverlayBox => getDesignBox(config) ?? { ...FULL_CANVAS };

/** The config with this box, or without one (full canvas) for null. */
export function withBox<T extends object>(config: T, box: OverlayBox | null): T {
  const next = { ...config } as T & { box?: OverlayBox };
  if (box) next.box = { width: box.width, height: box.height };
  else delete next.box;
  return next;
}

/**
 * After a theme change: a design with a box keeps it on the same layout, and gets the new layout's
 * default box on another one (a strip's box makes no sense for a list). A full-canvas design stays full canvas.
 */
export function boxAfterThemeChange(kind: OverlayKind, before: object, after: object): OverlayBox | null {
  const box = getDesignBox(before);
  if (!box) return null;
  const from = layoutIdOf(kind, before);
  const to = layoutIdOf(kind, after);
  return from === to ? box : defaultBox(to);
}

/**
 * After a setting that changes the layout's shape (Karaoke lines, Caption box direction, Compact strip arrangement): a box still at the old
 * shape's default size takes the new shape's default; a box the person sized themselves stays.
 */
/**
 * Scales a box by k, keeping its proportions, within the minimum size and the stage.
 * Used when the proportion lock is on (corner drags and typed sizes).
 */
export function scaleBox(box: OverlayBox, k: number, min: OverlayBox, stage: OverlayBox): OverlayBox {
  const low = Math.max(min.width / box.width, min.height / box.height);
  const high = Math.min(stage.width / box.width, stage.height / box.height);
  const safe = Math.max(low, Math.min(Math.max(low, high), k));
  return { width: Math.round(box.width * safe), height: Math.round(box.height * safe) };
}

export function boxAfterShapeChange(kind: OverlayKind, before: object, after: object): OverlayBox | null {
  const box = getDesignBox(before);
  if (!box) return null;
  const from = layoutIdOf(kind, before);
  const to = layoutIdOf(kind, after);
  if (from === to) return box;
  for (const orientation of ['landscape', 'portrait'] as const) {
    const old = defaultBox(from, orientation);
    if (old.width === box.width && old.height === box.height) return defaultBox(to, orientation);
  }
  return box;
}

/**
 * The OBS link for a design. OBS 25 and later read `layer-name`, `layer-width` and `layer-height` when the
 * link is dropped on it and create a browser source with that name and size; the overlay page ignores them.
 */
export function obsLink(kind: OverlayKind, designId: string, options: { port?: number; name?: string; size?: OverlayBox } = {}): string {
  const params = new URLSearchParams({ design: designId });
  if (options.name) params.set('layer-name', options.name);
  if (options.size) {
    params.set('layer-width', String(options.size.width));
    params.set('layer-height', String(options.size.height));
  }
  return `http://localhost:${options.port ?? 10001}/obs/${kind}?${params.toString()}`;
}
