import { useEffect, useState } from 'react';
import { compareVersions, findThemeStyle, localizedText, styleValues, type KthemeManifest, type KthemeStyle } from '../../shared/ktheme';
import type { StoredThemeInfo, ThemeExportRequestInfo, ThemeImportOutcome } from '../../shared/overlayThemeApi';
import type { OverlayKind } from '../../shared/overlayTemplates';
import { getThemeRef, isEditedFromValues, type ThemeRef } from '../../shared/overlayThemes';

/**
 * The app window's view of the imported theme library, shared by the overview, the
 * theme library tab and the picker, plus theme files waiting to be imported
 * (double-clicked .ktheme files).
 */

type Listener = () => void;

let themes: StoredThemeInfo[] = [];
let loaded = false;
let pendingOpens: string[] = [];
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((listener) => listener());

const api = () => window.khelper?.overlayThemes;

export async function refreshThemeLibrary() {
  const bridge = api();
  if (!bridge) {
    loaded = true;
    emit();
    return themes;
  }
  try {
    themes = await bridge.list();
  } catch (error) {
    console.error('[OverlayThemes] Failed to list themes', error);
  }
  loaded = true;
  emit();
  return themes;
}

export const getThemeLibrary = () => themes;

export const findStoredTheme = (id: string | undefined | null) => (id ? themes.find((theme) => theme.id === id) ?? null : null);

export function useThemeLibrary() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const listener = () => setTick((tick) => tick + 1);
    listeners.add(listener);
    if (!loaded) void refreshThemeLibrary();
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return { themes, loaded };
}

export async function importThemes(source: { files?: File[]; paths?: string[]; pick?: boolean }, expectedType?: 'lyrics' | 'setlist'): Promise<ThemeImportOutcome[] | null> {
  const bridge = api();
  if (!bridge) return null;
  let results: ThemeImportOutcome[] | null;
  if (source.pick) results = await bridge.pickAndImport(expectedType);
  else if (source.files) results = await bridge.importFiles(source.files, expectedType);
  else results = await bridge.importPaths(source.paths ?? [], expectedType);
  if (results?.some((result) => result.ok)) await refreshThemeLibrary();
  return results;
}

export async function removeTheme(id: string) {
  const ok = await api()?.remove(id);
  await refreshThemeLibrary();
  return !!ok;
}

export async function exportThemes(requests: ThemeExportRequestInfo[]) {
  return api()?.exportThemes(requests) ?? null;
}

/** In the picker, an imported theme's choice id is `@<theme id>`, next to built-in ids. */
export const IMPORTED_THEME_PREFIX = '@';
export const importedChoiceId = (id: string) => `${IMPORTED_THEME_PREFIX}${id}`;
export const importedIdFromChoice = (themeId: string) => (themeId.startsWith(IMPORTED_THEME_PREFIX) ? themeId.slice(1) : null);

export const themeName = (manifest: KthemeManifest, language: string) => localizedText(manifest.name, language, manifest.id);

/** Imported themes of a type, optionally only those for one layout. */
export const importedThemesFor = (list: StoredThemeInfo[], kind: OverlayKind, layoutId?: string) =>
  list.filter((theme) => theme.manifest.type === kind && (!layoutId || theme.manifest.layout.id === layoutId));

export interface DesignThemeStatus {
  ref: ThemeRef;
  /** The stored theme, or null when it was deleted from the library. */
  stored: StoredThemeInfo | null;
  /** The manifest of the version the design uses (falls back to the newest one). */
  manifest: KthemeManifest | null;
  /** The style the design uses, and that style's values. */
  style: KthemeStyle | null;
  values: Record<string, unknown> | null;
  updateAvailable: boolean;
  edited: boolean;
}

/** What a design built on an imported theme should show. Null for designs on a built-in theme. */
export function designThemeStatus(list: StoredThemeInfo[], config: object): DesignThemeStatus | null {
  const ref = getThemeRef(config);
  if (!ref) return null;
  const stored = list.find((theme) => theme.id === ref.id) ?? null;
  const manifest = stored ? stored.manifests?.[ref.version] ?? stored.manifest : null;
  const style = manifest ? findThemeStyle(manifest, ref.style) : null;
  const values = manifest ? styleValues(manifest, style?.id) : null;
  const updateAvailable = !!stored && compareVersions(stored.manifest.version, ref.version) > 0;
  const edited = values ? isEditedFromValues(config, values) : false;
  return { ref, stored, manifest, style, values, updateAvailable, edited };
}

/** Theme files the app was asked to open. The overlay settings take them when they are on screen. */
export function queueThemeOpens(paths: string[]) {
  if (!paths.length) return;
  pendingOpens = [...pendingOpens, ...paths];
  emit();
}

export function takeThemeOpens() {
  const taken = pendingOpens;
  pendingOpens = [];
  return taken;
}

export function usePendingThemeOpens() {
  const [count, setCount] = useState(pendingOpens.length);
  useEffect(() => {
    const listener = () => setCount(pendingOpens.length);
    listeners.add(listener);
    listener();
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return count;
}
