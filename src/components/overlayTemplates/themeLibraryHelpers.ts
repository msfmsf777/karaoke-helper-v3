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
import {
  createDefaultLyricsConfig,
  type LyricsOverlayTemplateConfig,
  type SetlistOverlayTemplateConfig,
} from '../../../shared/overlayTemplates';
import {
  LYRICS_DEFAULT_THEME_ID,
  LYRICS_LAYOUT_ID,
  applyImportedLyricsTheme,
  applyImportedSetlistTheme,
  createSetlistThemeConfig,
  getThemeRef,
  lyricsConfigFromValues,
  resetLyricsToDefaultTheme,
  setlistConfigFromValues,
  switchSetlistTheme,
} from '../../../shared/overlayThemes';
import type { KthemeManifest } from '../../../shared/ktheme';
import { parseThemeOptions, type ThemeOptionValue } from '../../../shared/overlayExtras';
import type { StoredThemeInfo, ThemeImportOutcome } from '../../../shared/overlayThemeApi';
import { designThemeStatus, importedChoiceId, importedIdFromChoice } from '../../utils/overlayThemeLibrary';
import type { AnyOverlayDesign, ThemeChoice } from './OverlayThemeUi';

/** A design that shows what a stored theme looks like. */
export function designFromManifest(manifest: KthemeManifest): AnyOverlayDesign {
  const config = manifest.type === 'lyrics'
    ? lyricsConfigFromValues(manifest.values)
    : setlistConfigFromValues(manifest.layout.id as SetlistTemplateId, manifest.values);
  return { id: `theme-${manifest.id}`, name: '', config } as AnyOverlayDesign;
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
  const ref = { id: manifest.id, version: manifest.version, name: manifest.name };
  const currentValues = designThemeStatus(library, design.config)?.manifest?.values ?? null;
  if (kind === 'lyrics') {
    const result = applyImportedLyricsTheme((design as LyricsOverlayDesign).config, { values: manifest.values, ref });
    return { kept: result.keptFields, replaced: result.replacedFields, reset: [] };
  }
  const result = applyImportedSetlistTheme(
    (design as SetlistOverlayDesign).config,
    { layoutId: manifest.layout.id as SetlistTemplateId, values: manifest.values, ref },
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
  const result = applyThemeChoiceValues(kind, choice, current, library);
  const importedId = importedIdFromChoice(choice.themeId);
  const stored = importedId ? library.find((theme) => theme.id === importedId) : null;
  const defs = stored ? parseThemeOptions(stored.manifest.options) : [];
  if (!result || !defs.length) return result;
  // Options the theme offers start at their defaults; on an update of the same theme the person's choices stay.
  const sameTheme = current ? getThemeRef(current)?.id === importedId : false;
  const mine = sameTheme ? ((current as { themeOptions?: Record<string, ThemeOptionValue> }).themeOptions ?? {}) : {};
  const themeOptions: Record<string, ThemeOptionValue> = {};
  for (const def of defs) {
    themeOptions[def.id] = mine[def.id] ?? ((stored!.manifest.values.themeOptions as Record<string, ThemeOptionValue> | undefined)?.[def.id]) ?? def.default;
  }
  return { ...result, config: { ...result.config, themeOptions } as unknown as ThemeChoiceResult['config'] };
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
  const ref = stored ? { id: stored.id, version: stored.manifest.version, name: stored.manifest.name } : null;
  const currentValues = current ? designThemeStatus(library, current)?.manifest?.values ?? null : null;
  const unchanged = { kept: [], replaced: [], reset: [], layoutChanged: false };

  if (kind === 'lyrics') {
    if (!current) {
      const config = stored
        ? ({ ...lyricsConfigFromValues(stored.manifest.values), themeRef: ref } as LyricsOverlayTemplateConfig)
        : createDefaultLyricsConfig();
      return { config, ...unchanged };
    }
    const result = stored && ref
      ? applyImportedLyricsTheme(current as LyricsOverlayTemplateConfig, { values: stored.manifest.values, ref })
      : resetLyricsToDefaultTheme(current as LyricsOverlayTemplateConfig, currentValues);
    return { config: result.config, kept: result.keptFields, replaced: result.replacedFields, reset: [], layoutChanged: false };
  }

  const layoutId = choice.layoutId as SetlistTemplateId;
  if (!current) {
    const config = stored
      ? ({ ...setlistConfigFromValues(layoutId, stored.manifest.values), themeRef: ref } as SetlistOverlayTemplateConfig)
      : createSetlistThemeConfig(layoutId, choice.themeId);
    return { config, ...unchanged };
  }
  const result = stored && ref
    ? applyImportedSetlistTheme(current as SetlistOverlayTemplateConfig, { layoutId, values: stored.manifest.values, ref }, currentValues)
    : switchSetlistTheme(current as SetlistOverlayTemplateConfig, layoutId, choice.themeId, currentValues);
  return {
    config: result.config,
    kept: result.keptFields,
    replaced: result.replacedFields,
    reset: result.resetLayoutOptions.map(String),
    layoutChanged: result.layoutChanged,
  };
}

/** The theme choice a design is on now: its imported theme, or its built-in one. */
export function currentThemeChoice(kind: OverlayKind, config: LyricsOverlayTemplateConfig | SetlistOverlayTemplateConfig): ThemeChoice {
  const ref = getThemeRef(config);
  if (kind === 'lyrics') return { layoutId: LYRICS_LAYOUT_ID, themeId: ref ? importedChoiceId(ref.id) : LYRICS_DEFAULT_THEME_ID };
  const setlist = config as SetlistOverlayTemplateConfig;
  return { layoutId: setlist.templateId, themeId: ref ? importedChoiceId(ref.id) : setlist.presetId };
}
