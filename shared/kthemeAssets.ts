import type { KthemeManifest } from './ktheme';
import { cssAssetIds, isOverlayAssetId, mapCssAssetUrls, mapCssRelativeUrls } from './overlayCss';
import { MEDIA_SLOTS } from './overlayExtras';

/**
 * Inside a `.ktheme` file, a theme's images, videos and fonts are plain files (`media/…`), and its
 * values point at them by path. Inside the app they live in the asset store and are pointed at by id.
 * These two functions convert between the forms.
 */

type AddAsset = (bytes: Uint8Array, extension: string, name: string) => Promise<{ ok: true; id: string } | { ok: false }>;
type ReadAsset = (id: string) => Promise<Uint8Array | null>;

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const extensionOf = (file: string) => file.split('.').pop()?.toLowerCase() ?? '';
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/** File form → app form. Files the theme doesn't use are left out. */
export async function unpackThemeAssets(manifest: KthemeManifest, files: Record<string, Uint8Array>, addAsset: AddAsset): Promise<KthemeManifest> {
  const values = { ...manifest.values };
  const byPath = new Map<string, string>();
  const assetFor = async (file: string) => {
    const clean = file.replace(/^\.\//, '');
    if (byPath.has(clean)) return byPath.get(clean)!;
    const bytes = files[clean];
    if (!bytes) return null;
    const result = await addAsset(bytes, extensionOf(clean), clean.split('/').pop() ?? clean);
    if (!result.ok) return null;
    byPath.set(clean, result.id);
    return result.id;
  };

  if (isRecord(values.media)) {
    const media: Record<string, unknown> = { ...values.media };
    for (const slot of MEDIA_SLOTS) {
      const entry = media[slot];
      if (!isRecord(entry)) continue;
      const id = typeof entry.file === 'string' ? await assetFor(entry.file) : null;
      if (id) media[slot] = { id, name: typeof entry.name === 'string' ? entry.name : String(entry.file).split('/').pop() };
      else delete media[slot];
    }
    values.media = media;
  }

  const cssParts: string[] = [];
  for (const file of Array.isArray(manifest.css) ? manifest.css : []) {
    if (typeof file === 'string' && files[file]) cssParts.push(decode(files[file]));
  }
  if (typeof values.customCss === 'string') cssParts.push(values.customCss);
  if (cssParts.length) {
    let css = cssParts.join('\n');
    const paths = new Set<string>();
    mapCssRelativeUrls(css, (target) => { paths.add(target); return null; });
    for (const target of paths) await assetFor(target);
    css = mapCssRelativeUrls(css, (target) => {
      const id = byPath.get(target);
      return id ? `asset:${id}` : null;
    });
    values.customCss = css;
  }

  const next: KthemeManifest = { ...manifest, values };
  delete next.css;
  return next;
}

/** App form → file form, with the files to put in the archive. */
export async function packThemeAssets(manifest: KthemeManifest, readAsset: ReadAsset): Promise<{ manifest: KthemeManifest; files: Record<string, Uint8Array> }> {
  const values = { ...manifest.values };
  const files: Record<string, Uint8Array> = {};
  const fileFor = async (id: string) => {
    const file = `media/${id}`;
    if (files[file]) return file;
    const bytes = isOverlayAssetId(id) ? await readAsset(id) : null;
    if (!bytes) return null;
    files[file] = bytes;
    return file;
  };

  if (isRecord(values.media)) {
    const media: Record<string, unknown> = { ...values.media };
    for (const slot of MEDIA_SLOTS) {
      const entry = media[slot];
      if (!isRecord(entry)) continue;
      const file = typeof entry.id === 'string' ? await fileFor(entry.id) : null;
      if (file) media[slot] = { file, ...(typeof entry.name === 'string' ? { name: entry.name } : {}) };
      else delete media[slot];
    }
    values.media = media;
  }
  if (typeof values.customCss === 'string') {
    for (const id of cssAssetIds(values.customCss)) await fileFor(id);
    values.customCss = mapCssAssetUrls(values.customCss, (id) => (files[`media/${id}`] ? `media/${id}` : null));
  }
  return { manifest: { ...manifest, values }, files };
}
