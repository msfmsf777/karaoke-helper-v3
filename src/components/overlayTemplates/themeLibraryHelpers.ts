import { useState } from 'react';
import type React from 'react';
import type { TFunction } from 'i18next';
import type {
  LyricsOverlayDesign,
  OverlayKind,
  OverlayTemplatesConfig,
  SetlistOverlayDesign,
  SetlistTemplateId,
} from '../../../shared/overlayTemplates';
import type { LyricsOverlayTemplateConfig, SetlistOverlayTemplateConfig } from '../../../shared/overlayTemplates';
import { createLyricsThemeConfig, lyricsLayoutOf, lyricsStyleOf } from '../../../shared/lyricsThemes';
import {
  applyImportedLyricsTheme,
  applyImportedSetlistTheme,
  createSetlistThemeConfig,
  getThemeRef,
  listOverlayLayouts,
  listOverlayThemes,
  lyricsConfigFromValues,
  setlistConfigFromValues,
  switchLyricsTheme,
  switchSetlistTheme,
  type ThemeRef,
} from '../../../shared/overlayThemes';
import { DEFAULT_STYLE_ID, findThemeStyle, localizedText, styleValues, themeStyles, type KthemeManifest } from '../../../shared/ktheme';
import { parseThemeOptions, type ThemeOptionValue } from '../../../shared/overlayExtras';
import { boxAfterThemeChange, defaultBox, layoutIdOf, withBox } from '../../../shared/overlayBox';
import type { StoredThemeInfo, ThemeImportOutcome } from '../../../shared/overlayThemeApi';
import { designThemeStatus, importedChoiceId, importedIdFromChoice, importedThemesFor, themeName } from '../../utils/overlayThemeLibrary';
import type { AnyOverlayDesign, PickerTheme, ThemeChoice } from './OverlayThemeUi';
import { layoutLabel, overlayUiText } from './overlayUiText';

/** A design that shows what a stored theme (one of its styles) looks like. */
export function designFromManifest(manifest: KthemeManifest, styleId?: string | null): AnyOverlayDesign {
  const values = styleValues(manifest, styleId);
  const config = manifest.type === 'lyrics'
    ? lyricsConfigFromValues(values, manifest.layout.id)
    : setlistConfigFromValues(manifest.layout.id as SetlistTemplateId, values);
  return { id: `theme-${manifest.id}`, name: '', config } as AnyOverlayDesign;
}

/** The reference a design keeps to the imported theme style it uses. */
export const themeRefFor = (manifest: KthemeManifest, styleId?: string | null): ThemeRef => ({
  id: manifest.id,
  version: manifest.version,
  name: manifest.name,
  style: findThemeStyle(manifest, styleId).id,
});

/** Built-in themes of a type, with their styles. */
export const builtInPickerThemes = (t: TFunction, kind: OverlayKind): PickerTheme[] => listOverlayLayouts(kind).map((layout) => ({
  id: layout.id,
  label: overlayUiText(t, layout.label),
  styles: listOverlayThemes(kind, layout.id).map((preset) => ({ id: preset.id, label: preset.label.startsWith('overlays.') ? t(preset.label) : preset.label })),
}));

/** The picker choice for an imported theme: its first style. */
export const importedThemeChoice = (manifest: KthemeManifest): ThemeChoice => ({
  themeId: importedChoiceId(manifest.id),
  styleId: themeStyles(manifest)[0].id,
});

/** Imported themes of a type, as the picker lists them. */
export function customPickerThemes(t: TFunction, library: StoredThemeInfo[], kind: OverlayKind, language: string): PickerTheme[] {
  return importedThemesFor(library, kind).map((theme) => ({
    id: importedChoiceId(theme.id),
    label: themeName(theme.manifest, language),
    styles: themeStyles(theme.manifest).map((style) => ({ id: style.id, label: localizedText(style.name, language, style.id) })),
    base: layoutLabel(t, kind, theme.manifest.layout.id),
    author: theme.manifest.author?.name,
  }));
}

/** Which designs use an imported theme (by its id). */
export function designsUsingTheme(config: OverlayTemplatesConfig, themeId: string) {
  return [
    ...config.lyricsDesigns.filter((design) => getThemeRef(design.config)?.id === themeId),
    ...config.setlistDesigns.filter((design) => getThemeRef(design.config)?.id === themeId),
  ];
}

export const importErrorText = (t: TFunction, outcome: Extract<ThemeImportOutcome, { ok: false }>, expected?: OverlayKind) => {
  switch (outcome.code) {
    case 'not_ktheme': return t('overlays.import.errorNotTheme');
    case 'too_large': return t('overlays.import.errorTooLarge');
    case 'blocked_files': return t('overlays.import.errorBlockedFiles');
    case 'invalid_manifest': return t('overlays.import.errorInvalid');
    case 'needs_newer_app':
      return outcome.minAppVersion
        ? t('overlays.import.errorNeedsVersion', { version: outcome.minAppVersion })
        : t('overlays.import.errorNeedsNewer');
    case 'unknown_layout': return t('overlays.import.errorUnknownLayout');
    case 'wrong_type':
      return t('overlays.import.errorWrongType', {
        actual: t(`overlays.import.type_${outcome.actualType ?? 'setlist'}`),
        expected: t(`overlays.import.type_${expected ?? 'setlist'}`),
      });
    default: return t('overlays.import.errorUnreadable');
  }
};

/** Lets the person drop .ktheme files on an area. */
export function useThemeDrop(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  const hasFiles = (event: React.DragEvent) => Array.from(event.dataTransfer.types).includes('Files');
  return {
    over,
    props: {
      onDragOver: (event: React.DragEvent) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setOver(true);
      },
      onDragLeave: (event: React.DragEvent) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setOver(false);
      },
      onDrop: (event: React.DragEvent) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setOver(false);
        const files = Array.from(event.dataTransfer.files).filter((file) => file.name.toLowerCase().endsWith('.ktheme'));
        if (files.length) onFiles(files);
      },
    },
  };
}

export interface ThemeChangePreview {
  kept: string[];
  replaced: string[];
  reset: string[];
}

export function previewThemeOnDesign(kind: OverlayKind, design: AnyOverlayDesign, manifest: KthemeManifest, library: StoredThemeInfo[]): ThemeChangePreview {
  const ref = themeRefFor(manifest);
  const values = styleValues(manifest, ref.style);
  const currentValues = designThemeStatus(library, design.config)?.values ?? null;
  if (kind === 'lyrics') {
    const result = applyImportedLyricsTheme((design as LyricsOverlayDesign).config, { values, ref, layoutId: manifest.layout.id });
    return { kept: result.keptFields, replaced: result.replacedFields, reset: [] };
  }
  const result = applyImportedSetlistTheme(
    (design as SetlistOverlayDesign).config,
    { layoutId: manifest.layout.id as SetlistTemplateId, values, ref },
    currentValues,
  );
  return { kept: result.keptFields, replaced: result.replacedFields, reset: result.resetLayoutOptions.map(String) };
}


export interface ThemeChoiceResult {
  config: LyricsOverlayTemplateConfig | SetlistOverlayTemplateConfig;
  kept: string[];
  replaced: string[];
  reset: string[];
  layoutChanged: boolean;
}

/**
 * What a design's config becomes with a picked theme (built-in or imported).
 * `current` is the design being changed, or null for a new design.
 * Returns null when the picked imported theme is no longer in the library.
 */
export function applyThemeChoice(
  kind: OverlayKind,
  choice: ThemeChoice,
  current: LyricsOverlayTemplateConfig | SetlistOverlayTemplateConfig | null,
  library: StoredThemeInfo[],
): ThemeChoiceResult | null {
  const result = withThemeBox(kind, current, applyThemeChoiceValues(kind, choice, current, library));
  const importedId = importedIdFromChoice(choice.themeId);
  const stored = importedId ? library.find((theme) => theme.id === importedId) : null;
  const defs = stored ? parseThemeOptions(stored.manifest.options) : [];
  if (!result || !defs.length) return result;
  // Options the theme offers start at their defaults; within the same theme the person's choices stay.
  const sameTheme = current ? getThemeRef(current)?.id === importedId : false;
  const mine = sameTheme ? ((current as { themeOptions?: Record<string, ThemeOptionValue> }).themeOptions ?? {}) : {};
  const styleOptions = styleValues(stored!.manifest, choice.styleId).themeOptions as Record<string, ThemeOptionValue> | undefined;
  const themeOptions: Record<string, ThemeOptionValue> = {};
  for (const def of defs) {
    themeOptions[def.id] = mine[def.id] ?? styleOptions?.[def.id] ?? def.default;
  }
  return { ...result, config: { ...result.config, themeOptions } as unknown as ThemeChoiceResult['config'] };
}

/** A new design starts in its layout's box; a changed design keeps its box rules (see boxAfterThemeChange). */
function withThemeBox(kind: OverlayKind, current: object | null, result: ThemeChoiceResult | null): ThemeChoiceResult | null {
  if (!result) return result;
  const box = current ? boxAfterThemeChange(kind, current, result.config) : defaultBox(layoutIdOf(kind, result.config));
  return { ...result, config: withBox(result.config, box) };
}

function applyThemeChoiceValues(
  kind: OverlayKind,
  choice: ThemeChoice,
  current: LyricsOverlayTemplateConfig | SetlistOverlayTemplateConfig | null,
  library: StoredThemeInfo[],
): ThemeChoiceResult | null {
  const importedId = importedIdFromChoice(choice.themeId);
  const stored = importedId ? library.find((theme) => theme.id === importedId) ?? null : null;
  if (importedId && !stored) return null;
  const ref = stored ? themeRefFor(stored.manifest, choice.styleId) : null;
  const values = stored ? styleValues(stored.manifest, choice.styleId) : null;
  const currentValues = current ? designThemeStatus(library, current)?.values ?? null : null;
  const unchanged = { kept: [], replaced: [], reset: [], layoutChanged: false };

  if (kind === 'lyrics') {
    // A built-in lyrics theme is a layout and its styles; an imported one is based on a layout.
    const lyricsLayout = stored ? stored.manifest.layout.id : choice.themeId;
    if (!current) {
      const config = values
        ? ({ ...lyricsConfigFromValues(values, lyricsLayout), themeRef: ref } as LyricsOverlayTemplateConfig)
        : createLyricsThemeConfig(lyricsLayout, choice.styleId);
      return { config, ...unchanged };
    }
    if (values && ref) {
      const result = applyImportedLyricsTheme(current as LyricsOverlayTemplateConfig, { values, ref, layoutId: lyricsLayout });
      return { config: result.config, kept: result.keptFields, replaced: result.replacedFields, reset: [], layoutChanged: lyricsLayoutOf(current) !== lyricsLayout };
    }
    const result = switchLyricsTheme(current as LyricsOverlayTemplateConfig, lyricsLayout, choice.styleId, currentValues);
    return { config: result.config, kept: result.keptFields, replaced: result.replacedFields, reset: [], layoutChanged: result.layoutChanged };
  }

  // A built-in theme is a layout and its styles are presets; a custom theme is based on a layout.
  const layoutId = (stored ? stored.manifest.layout.id : choice.themeId) as SetlistTemplateId;
  if (!current) {
    const config = values
      ? ({ ...setlistConfigFromValues(layoutId, values), themeRef: ref } as SetlistOverlayTemplateConfig)
      : createSetlistThemeConfig(layoutId, choice.styleId);
    return { config, ...unchanged };
  }
  const result = values && ref
    ? applyImportedSetlistTheme(current as SetlistOverlayTemplateConfig, { layoutId, values, ref }, currentValues)
    : switchSetlistTheme(current as SetlistOverlayTemplateConfig, layoutId, choice.styleId, currentValues);
  return {
    config: result.config,
    kept: result.keptFields,
    replaced: result.replacedFields,
    reset: result.resetLayoutOptions.map(String),
    layoutChanged: result.layoutChanged,
  };
}

/** The theme and style a design is on now: an imported theme, or a built-in one. */
export function currentThemeChoice(
  kind: OverlayKind,
  config: LyricsOverlayTemplateConfig | SetlistOverlayTemplateConfig,
  library: StoredThemeInfo[],
): ThemeChoice {
  const status = designThemeStatus(library, config);
  if (status) return { themeId: importedChoiceId(status.ref.id), styleId: status.style?.id ?? status.ref.style ?? DEFAULT_STYLE_ID };
  if (kind === 'lyrics') return { themeId: lyricsLayoutOf(config), styleId: lyricsStyleOf(config) };
  const setlist = config as SetlistOverlayTemplateConfig;
  return { themeId: setlist.templateId, styleId: setlist.presetId };
}
