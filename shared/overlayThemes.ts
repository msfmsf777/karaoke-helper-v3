import { EXTRA_FIELDS } from './overlayExtras';
import {
  SETLIST_TEMPLATE_LABELS,
  SETLIST_TEMPLATE_PRESETS,
  createDefaultLyricsConfig,
  createDefaultSetlistConfig,
  getSetlistTemplatePreset,
  type LyricsOverlayTemplateConfig,
  type OverlayKind,
  type SetlistOverlayTemplateConfig,
  type SetlistTemplateId,
  type SetlistTemplateOptions,
} from './overlayTemplates';
import {
  LYRICS_LAYOUT_IDS,
  createLyricsThemeConfig,
  lyricsLayoutLabel,
  lyricsLayoutOf,
  lyricsStyleOf,
  lyricsStyles,
  lyricsThemeSets,
} from './lyricsThemes';

/**
 * Themes, as the user sees them: a Layout (structure) plus a Theme (look).
 * In this version every theme is built in: today's setlist presets, and a single
 * default look for the one lyrics layout. Imported themes join this list later.
 */

export const LYRICS_LAYOUT_ID = 'classic_scroll';
export const LYRICS_DEFAULT_THEME_ID = 'default';

/** Stored at the top of a design's config when it uses an imported theme. */
export interface ThemeRef {
  id: string;
  version: string;
  /** The theme's name when it was applied, so the design can still say it after the theme is deleted. */
  name?: string | Record<string, string>;
  /** The style of the theme; missing means the theme's first style (designs made before styles existed). */
  style?: string;
}
export type ThemeRefField = { themeRef?: ThemeRef };

export const getThemeRef = (config: object): ThemeRef | null => {
  const ref = (config as ThemeRefField).themeRef;
  return ref && typeof ref.id === 'string' && typeof ref.version === 'string' ? ref : null;
};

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
    return LYRICS_LAYOUT_IDS.map((id) => ({ kind, id, label: lyricsLayoutLabel(id) }));
  }
  return SETLIST_LAYOUT_IDS.map((id) => ({ kind, id, label: SETLIST_TEMPLATE_LABELS[id] }));
}

export function listOverlayThemes(kind: OverlayKind, layoutId: string): OverlayThemeInfo[] {
  if (kind === 'lyrics') {
    return lyricsStyles(layoutId).map((style) => ({ kind, layoutId, id: style.id, label: style.label, builtIn: true }));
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
  const next: SetlistOverlayTemplateConfig = {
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
  // A built-in theme replaces an imported one.
  delete (next as SetlistOverlayTemplateConfig & ThemeRefField).themeRef;
  return next;
}

/** What a fresh design with this layout and theme looks like. */
export function createSetlistThemeConfig(layoutId: SetlistTemplateId, presetId?: string | null): SetlistOverlayTemplateConfig {
  const base = createDefaultSetlistConfig(layoutId);
  return applySetlistPreset(base, presetId ?? base.presetId);
}

const STRUCTURAL_FIELDS = new Set(['templateId', 'presetId', 'templateOptions', 'themeRef']);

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
  currentThemeValues?: Record<string, unknown> | null,
): SetlistThemeSwitchResult {
  if (currentThemeValues && getThemeRef(current)) {
    return switchFromImportedTheme(current, layoutId, presetId, currentThemeValues);
  }
  if (layoutId === current.templateId) {
    const config = applySetlistPreset(current, presetId);
    const preset = getSetlistTemplatePreset(layoutId, presetId);
    const replacedFields = Object.keys(preset.defaults)
      .filter((key) => key !== 'templateOptions')
      .filter((key) => !(ALWAYS_KEPT_FIELDS as readonly string[]).includes(key))
      .filter((key) => !sameValue(fields(current)[key], fields(config)[key]));
    return { config, keptFields: [], replacedFields, resetLayoutOptions: [], layoutChanged: false };
  }

  const next = createSetlistThemeConfig(layoutId, presetId);
  const newPreset = getSetlistTemplatePreset(layoutId, presetId);
  return carryTweaksToLayout(current, next, new Set(Object.keys(newPreset.defaults)));
}

/**
 * Leaving an imported theme for a built-in one: settings still at the imported theme's values go
 * back to the layout's own defaults first, so nothing of the old theme lingers; the user's own
 * changes are kept like in any other switch.
 */
function switchFromImportedTheme(
  current: SetlistOverlayTemplateConfig,
  layoutId: SetlistTemplateId,
  presetId: string,
  themeValues: Record<string, unknown>,
): SetlistThemeSwitchResult {
  const reference = setlistConfigFromValues(current.templateId, themeValues);
  const next = createSetlistThemeConfig(layoutId, presetId);
  const newPreset = getSetlistTemplatePreset(layoutId, presetId);
  const result = carryTweaksToLayout(current, next, new Set(Object.keys(newPreset.defaults)), reference);
  if (layoutId === current.templateId) {
    // Same layout: layout options the user changed stay, like a built-in theme switch.
    const options = fields(result.config.templateOptions);
    const presetOptions = fields(newPreset.defaults.templateOptions ?? {});
    for (const [key, value] of Object.entries(fields(current.templateOptions))) {
      if (key in presetOptions) continue;
      if (!sameValue(value, fields(reference.templateOptions)[key])) options[key] = value;
    }
    result.resetLayoutOptions = [];
  }
  delete (result.config as SetlistOverlayTemplateConfig & ThemeRefField).themeRef;
  return result;
}

/** The look a design started from: its built-in theme, or its imported theme's values. */
export function setlistReferenceConfig(current: SetlistOverlayTemplateConfig, importedValues?: Record<string, unknown> | null) {
  if (importedValues && getThemeRef(current)) {
    return setlistConfigFromValues(current.templateId, importedValues);
  }
  return createSetlistThemeConfig(current.templateId, current.presetId);
}

/** A fresh design on a layout, with a theme's values applied over the layout's defaults. */
export function setlistConfigFromValues(layoutId: SetlistTemplateId, values: Record<string, unknown>): SetlistOverlayTemplateConfig {
  const base = createSetlistThemeConfig(layoutId);
  const { templateOptions, ...rest } = values as Partial<SetlistOverlayTemplateConfig>;
  return {
    ...base,
    ...rest,
    templateId: layoutId,
    presetId: base.presetId,
    templateOptions: {
      ...base.templateOptions,
      // A Compact strip theme from before the Strip arrangement keeps the look it was made with.
      ...(layoutId === 'compact_strip' ? { stripArrangement: 'split' as const } : {}),
      ...(templateOptions ?? {}),
    },
  };
}

function carryTweaksToLayout(
  current: SetlistOverlayTemplateConfig,
  next: SetlistOverlayTemplateConfig,
  themeSets: Set<string>,
  reference: SetlistOverlayTemplateConfig = createSetlistThemeConfig(current.templateId, current.presetId),
): SetlistThemeSwitchResult {
  const keptFields: string[] = [];
  const replacedFields: string[] = [];
  const nextFields = fields(next);
  const referenceFields = fields(reference);
  for (const [key, value] of Object.entries(fields(current))) {
    if (STRUCTURAL_FIELDS.has(key)) continue;
    if (!(key in referenceFields)) {
      // The person's own extras (or a field from a newer build) are kept, unless the new theme sets that field.
      if ((EXTRA_FIELDS as readonly string[]).includes(key) && themeSets.has(key)) {
        if (!sameValue(value, nextFields[key])) replacedFields.push(key);
        continue;
      }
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

  const layoutChanged = next.templateId !== current.templateId;
  const resetLayoutOptions = layoutChanged
    ? (Object.keys(current.templateOptions) as (keyof SetlistTemplateOptions)[])
      .filter((key) => !sameValue(current.templateOptions[key], reference.templateOptions[key]))
      .filter((key) => !sameValue(current.templateOptions[key], next.templateOptions[key]))
    : [];

  return { config: next, keptFields, replacedFields, resetLayoutOptions, layoutChanged };
}

/**
 * Apply an imported theme (layout + values) to a setlist design, keeping the user's own tweaks
 * the same way a built-in theme switch does. The design remembers the theme in `themeRef`.
 */
export function applyImportedSetlistTheme(
  current: SetlistOverlayTemplateConfig,
  theme: { layoutId: SetlistTemplateId; values: Record<string, unknown>; ref: ThemeRef },
  currentThemeValues?: Record<string, unknown> | null,
): SetlistThemeSwitchResult {
  const reference = setlistReferenceConfig(current, currentThemeValues);
  const target = setlistConfigFromValues(theme.layoutId, theme.values);
  const themeSets = new Set(Object.keys(theme.values));
  let result: SetlistThemeSwitchResult;
  if (theme.layoutId === current.templateId) {
    // Same layout: keep layout options the theme doesn't set.
    const merged = { ...target, templateOptions: { ...current.templateOptions, ...((theme.values.templateOptions as object) ?? {}) } };
    result = carryTweaksToLayout(current, merged, themeSets, reference);
  } else {
    result = carryTweaksToLayout(current, target, themeSets, reference);
  }
  (result.config as SetlistOverlayTemplateConfig & ThemeRefField).themeRef = { ...theme.ref };
  return result;
}

export interface LyricsThemeApplyResult {
  config: LyricsOverlayTemplateConfig;
  keptFields: string[];
  replacedFields: string[];
}

/** Apply an imported lyrics theme: its values go over the design, and the design moves to the theme's layout. */
export function applyImportedLyricsTheme(
  current: LyricsOverlayTemplateConfig,
  theme: { values: Record<string, unknown>; ref: ThemeRef; layoutId?: string },
): LyricsThemeApplyResult {
  const reference = fields(createDefaultLyricsConfig());
  const keptFields: string[] = [];
  const replacedFields: string[] = [];
  const next = fields({ ...current });
  for (const [key, value] of Object.entries(fields(current))) {
    if ((EXTRA_FIELDS as readonly string[]).includes(key)) {
      if (key in theme.values) {
        if (!sameValue(value, theme.values[key])) replacedFields.push(key);
      } else {
        keptFields.push(key);
      }
      continue;
    }
    if (key === 'themeRef' || !(key in reference) || sameValue(value, reference[key])) continue;
    if (key in theme.values) {
      if (!sameValue(value, theme.values[key])) replacedFields.push(key);
    } else {
      keptFields.push(key);
    }
  }
  Object.assign(next, theme.values, { themeRef: { ...theme.ref } });
  if (theme.layoutId) next.layoutId = theme.layoutId;
  delete next.styleId;
  return { config: next as unknown as LyricsOverlayTemplateConfig, keptFields, replacedFields };
}

const LYRICS_STRUCTURAL_FIELDS = new Set(['layoutId', 'styleId', 'themeRef', 'box']);

/**
 * Switch a lyrics design to a built-in layout and style, keeping the person's own changes: every setting they
 * changed from the look they started from carries over, unless the new theme sets it on purpose.
 * The look they started from is their built-in theme, or the imported theme's values when they used one.
 */
export function switchLyricsTheme(
  current: LyricsOverlayTemplateConfig,
  layoutId: string,
  styleId: string,
  currentThemeValues?: Record<string, unknown> | null,
): LyricsThemeApplyResult & { layoutChanged: boolean } {
  const imported = currentThemeValues && getThemeRef(current);
  const reference = fields(imported
    ? lyricsConfigFromValues(currentThemeValues!, lyricsLayoutOf(current))
    : createLyricsThemeConfig(lyricsLayoutOf(current), lyricsStyleOf(current)));
  const next = fields(createLyricsThemeConfig(layoutId, styleId));
  const themeSets = lyricsThemeSets(lyricsLayoutOf(next), String(next.styleId), !imported && lyricsLayoutOf(next) === lyricsLayoutOf(current));
  const keptFields: string[] = [];
  const replacedFields: string[] = [];
  for (const [key, value] of Object.entries(fields(current))) {
    if (LYRICS_STRUCTURAL_FIELDS.has(key)) continue;
    const isExtra = (EXTRA_FIELDS as readonly string[]).includes(key);
    if (!(key in reference)) {
      // The person's own extras, engine settings left at their defaults, or fields from a newer build.
      if (themeSets.has(key) || (imported && isExtra && key in currentThemeValues!)) {
        if (!sameValue(value, next[key])) replacedFields.push(key);
        continue;
      }
      next[key] = value;
      continue;
    }
    if (sameValue(value, reference[key])) continue; // not a change of theirs
    if (themeSets.has(key)) {
      if (!sameValue(value, next[key])) replacedFields.push(key);
      continue;
    }
    next[key] = value;
    keptFields.push(key);
  }
  return { config: next as unknown as LyricsOverlayTemplateConfig, keptFields, replacedFields, layoutChanged: lyricsLayoutOf(current) !== lyricsLayoutOf(next) };
}

/** Back to the built-in lyrics theme: the imported theme's values go, the user's own changes stay. */
export function resetLyricsToDefaultTheme(
  current: LyricsOverlayTemplateConfig,
  themeValues: Record<string, unknown> | null,
): LyricsThemeApplyResult {
  const defaults = fields(createDefaultLyricsConfig());
  const next = fields({ ...current });
  const keptFields: string[] = [];
  const replacedFields: string[] = [];
  for (const [key, value] of Object.entries(themeValues ?? {})) {
    if ((EXTRA_FIELDS as readonly string[]).includes(key)) {
      // The theme's own images, CSS and options go; ones the person changed stay.
      if (sameValue(next[key], value)) {
        delete next[key];
        replacedFields.push(key);
      } else if (next[key] !== undefined) {
        keptFields.push(key);
      }
      continue;
    }
    if (!(key in defaults)) continue;
    if (sameValue(next[key], value)) {
      next[key] = defaults[key];
      replacedFields.push(key);
    } else if (!sameValue(next[key], defaults[key])) {
      keptFields.push(key);
    }
  }
  delete next.themeRef;
  return { config: next as unknown as LyricsOverlayTemplateConfig, keptFields, replacedFields };
}

/** A fresh lyrics config on a layout, with an imported theme's values. */
export function lyricsConfigFromValues(values: Record<string, unknown>, layoutId?: string): LyricsOverlayTemplateConfig {
  const base: Record<string, unknown> = layoutId && layoutId !== LYRICS_LAYOUT_ID ? { ...createLyricsThemeConfig(layoutId) } : { ...createDefaultLyricsConfig() };
  delete base.styleId;
  return { ...base, ...values } as unknown as LyricsOverlayTemplateConfig;
}

/** True when a design differs from the values of the imported theme it uses. */
export function isEditedFromValues(config: object, values: Record<string, unknown>): boolean {
  const current = fields(config);
  return Object.entries(values).some(([key, value]) => {
    if (key === 'templateOptions' && value && typeof value === 'object') {
      const options = fields(current.templateOptions as object ?? {});
      return Object.entries(value as FieldMap).some(([optionKey, optionValue]) => !sameValue(options[optionKey], optionValue));
    }
    return !sameValue(current[key], value);
  });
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
