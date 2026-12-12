import type { KthemeErrorCode, KthemeManifest } from './ktheme';

/** Shapes passed between the app window and the theme store. */
export interface StoredThemeInfo {
  id: string;
  manifest: KthemeManifest;
  versions: string[];
  manifests: Record<string, KthemeManifest>;
}

export interface ThemeExportRequestInfo {
  fileName: string;
  manifest: KthemeManifest;
  filesFrom?: { id: string; version: string };
}

export type ThemeImportOutcome =
  | { path: string; ok: true; manifest: KthemeManifest; status: 'added' | 'updated' | 'already'; ignoredValues: string[] }
  | { path: string; ok: false; code: KthemeErrorCode | 'unreadable' | 'wrong_type'; detail?: string; minAppVersion?: string; actualType?: 'lyrics' | 'setlist' };
