import {
  SETLIST_TEMPLATE_LABELS,
  SETLIST_TEMPLATE_PRESETS,
  createDefaultSetlistConfig,
  getSetlistTemplatePreset,
  type OverlayKind,
  type SetlistOverlayTemplateConfig,
  type SetlistTemplateId,
  type SetlistTemplateOptions,
} from './overlayTemplates';

/**
 * Themes, as the user sees them: a Layout (structure) plus a Theme (look).
 * In this version every theme is built in: today's setlist presets, and a single
 * default look for the one lyrics layout. Imported themes join this list later.
 */

export const LYRICS_LAYOUT_ID = 'classic_scroll';
export const LYRICS_DEFAULT_THEME_ID = 'default';

export interface OverlayLayoutInfo {
  kind: OverlayKind;
  id: string;
  /** Raw label as stored today; the UI translates it. */
  label: string;
}

export interface OverlayThemeInfo {
  kind: OverlayKind;
  layoutId: string;
  id: string;
  label: string;
  builtIn: true;
}

export const SETLIST_LAYOUT_IDS = Object.keys(SETLIST_TEMPLATE_LABELS) as SetlistTemplateId[];

export function listOverlayLayouts(kind: OverlayKind): OverlayLayoutInfo[] {
  if (kind === 'lyrics') {
    return [{ kind, id: LYRICS_LAYOUT_ID, label: 'overlays.layouts.classic_scroll' }];
  }
  return SETLIST_LAYOUT_IDS.map((id) => ({ kind, id, label: SETLIST_TEMPLATE_LABELS[id] }));
}

export function listOverlayThemes(kind: OverlayKind, layoutId: string): OverlayThemeInfo[] {
  if (kind === 'lyrics') {
    return layoutId === LYRICS_LAYOUT_ID
      ? [{ kind, layoutId, id: LYRICS_DEFAULT_THEME_ID, label: 'overlays.themes.lyricsDefault', builtIn: true }]
      : [];
  }
  const presets = SETLIST_TEMPLATE_PRESETS[layoutId as SetlistTemplateId] ?? [];
  return presets.map((preset) => ({ kind, layoutId, id: preset.id, label: preset.label, builtIn: true }));
}

/** Fields the user's own choice always wins for when a theme is applied (same as v3.5's preset switch). */
const ALWAYS_KEPT_FIELDS = [
  'currentLabel',
  'upcomingLabel',
  'historyLabel',
  'showCurrent',
  'showUpcoming',
  'showHistory',
] as const satisfies readonly (keyof SetlistOverlayTemplateConfig)[];

/**
 * Apply a built-in theme (preset) to a config on the same layout.
 * Kept identical to the v3.5 editor's preset switch so existing behavior doesn't change.
 */
export function applySetlistPreset(
  current: SetlistOverlayTemplateConfig,
  presetId: string,
): SetlistOverlayTemplateConfig {
  const preset = getSetlistTemplatePreset(current.templateId, presetId);
  const { templateOptions: presetTemplateOptions, ...presetDefaults } = preset.defaults;
  const kept = Object.fromEntries(ALWAYS_KEPT_FIELDS.map((key) => [key, current[key]]));
  return {
    ...current,
    ...presetDefaults,
    templateId: current.templateId,
    presetId: preset.id,
    templateOptions: {
      ...current.templateOptions,
      ...presetTemplateOptions,
    },
    ...kept,
  };
}

/** What a fresh design with this layout and theme looks like. */
export function createSetlistThemeConfig(layoutId: SetlistTemplateId, presetId?: string | null): SetlistOverlayTemplateConfig {
  const base = createDefaultSetlistConfig(layoutId);
  return applySetlistPreset(base, presetId ?? base.presetId);
}

const STRUCTURAL_FIELDS = new Set(['templateId', 'presetId', 'templateOptions']);

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type FieldMap = Record<string, unknown>;
const fields = (config: object) => config as FieldMap;

export interface SetlistThemeSwitchResult {
  config: SetlistOverlayTemplateConfig;
  /** Top-level settings the user had changed that were carried over. */
  keptFields: string[];
  /** Top-level settings the user had changed that the new theme replaces on purpose. */
  replacedFields: string[];
  /** Layout options the user had changed that do not carry over to another layout. */
  resetLayoutOptions: (keyof SetlistTemplateOptions)[];
  layoutChanged: boolean;
}

/**
 * Switch a design to another layout and/or theme while keeping the user's own tweaks.
 *
 * - Same layout: exactly the v3.5 preset switch.
 * - Other layout: start from the new layout + theme, then carry over every top-level
 *   setting the user had changed from their old layout + theme defaults, unless the new
 *   theme sets that setting on purpose. Labels and section toggles always carry over.
 *   Layout options (templateOptions) belong to a layout and reset.
 */
export function switchSetlistTheme(
  current: SetlistOverlayTemplateConfig,
  layoutId: SetlistTemplateId,
  presetId: string,
): SetlistThemeSwitchResult {
  if (layoutId === current.templateId) {
    const config = applySetlistPreset(current, presetId);
    const preset = getSetlistTemplatePreset(layoutId, presetId);
    const replacedFields = Object.keys(preset.defaults)
      .filter((key) => key !== 'templateOptions')
      .filter((key) => !(ALWAYS_KEPT_FIELDS as readonly string[]).includes(key))
      .filter((key) => !sameValue(fields(current)[key], fields(config)[key]));
    return { config, keptFields: [], replacedFields, resetLayoutOptions: [], layoutChanged: false };
  }

  const reference = createSetlistThemeConfig(current.templateId, current.presetId);
  const next = createSetlistThemeConfig(layoutId, presetId);
  const newPreset = getSetlistTemplatePreset(layoutId, presetId);
  const themeSets = new Set(Object.keys(newPreset.defaults));
  const keptFields: string[] = [];
  const replacedFields: string[] = [];

  const nextFields = fields(next);
  const referenceFields = fields(reference);
  for (const [key, value] of Object.entries(fields(current))) {
    if (STRUCTURAL_FIELDS.has(key)) continue;
    if (!(key in referenceFields)) {
      // Unknown field from a newer build: never drop it.
      nextFields[key] = value;
      continue;
    }
    if (sameValue(value, referenceFields[key])) continue; // not a tweak
    const alwaysKept = (ALWAYS_KEPT_FIELDS as readonly string[]).includes(key);
    if (!alwaysKept && themeSets.has(key)) {
      if (!sameValue(value, nextFields[key])) replacedFields.push(key);
      continue;
    }
    nextFields[key] = value;
    keptFields.push(key);
  }

  const resetLayoutOptions = (Object.keys(current.templateOptions) as (keyof SetlistTemplateOptions)[])
    .filter((key) => !sameValue(current.templateOptions[key], reference.templateOptions[key]))
    .filter((key) => !sameValue(current.templateOptions[key], next.templateOptions[key]));

  return { config: next, keptFields, replacedFields, resetLayoutOptions, layoutChanged: true };
}

/** True when the design differs from its theme's look (the card shows "edited"). */
export function isSetlistThemeEdited(config: SetlistOverlayTemplateConfig): boolean {
  const reference = createSetlistThemeConfig(config.templateId, config.presetId);
  const preset = getSetlistTemplatePreset(config.templateId, config.presetId);
  const { templateOptions: presetOptions, ...presetDefaults } = preset.defaults;
  const fieldChanged = Object.keys(presetDefaults)
    .filter((key) => !(ALWAYS_KEPT_FIELDS as readonly string[]).includes(key))
    .some((key) => !sameValue(fields(config)[key], fields(reference)[key]));
  const optionChanged = Object.keys(presetOptions ?? {})
    .some((key) => !sameValue(fields(config.templateOptions)[key], fields(reference.templateOptions)[key]));
  return fieldChanged || optionChanged;
}
