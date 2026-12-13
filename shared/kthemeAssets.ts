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

  const unpackMedia = async (target: Record<string, unknown>) => {
    if (!isRecord(target.media)) return;
    const media: Record<string, unknown> = { ...target.media };
    for (const slot of MEDIA_SLOTS) {
      const entry = media[slot];
      if (!isRecord(entry)) continue;
      const id = typeof entry.file === 'string' ? await assetFor(entry.file) : null;
      if (id) media[slot] = { id, name: typeof entry.name === 'string' ? entry.name : String(entry.file).split('/').pop() };
      else delete media[slot];
    }
    target.media = media;
  };
  const unpackCss = async (css: string) => {
    const paths = new Set<string>();
    mapCssRelativeUrls(css, (target) => { paths.add(target); return null; });
    for (const target of paths) await assetFor(target);
    return mapCssRelativeUrls(css, (target) => {
      const id = byPath.get(target);
      return id ? `asset:${id}` : null;
    });
  };

  await unpackMedia(values);
  const cssParts: string[] = [];
  for (const file of Array.isArray(manifest.css) ? manifest.css : []) {
    if (typeof file === 'string' && files[file]) cssParts.push(decode(files[file]));
  }
  if (typeof values.customCss === 'string') cssParts.push(values.customCss);
  if (cssParts.length) values.customCss = await unpackCss(cssParts.join('\n'));

  const next: KthemeManifest = { ...manifest, values };
  if (manifest.styles) {
    next.styles = [];
    for (const style of manifest.styles) {
      const own = { ...style.values };
      await unpackMedia(own);
      if (typeof own.customCss === 'string') own.customCss = await unpackCss(own.customCss);
      next.styles.push({ ...style, values: own });
    }
  }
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

  const pack = async (target: Record<string, unknown>) => {
    if (isRecord(target.media)) {
      const media: Record<string, unknown> = { ...target.media };
      for (const slot of MEDIA_SLOTS) {
        const entry = media[slot];
        if (!isRecord(entry)) continue;
        const file = typeof entry.id === 'string' ? await fileFor(entry.id) : null;
        if (file) media[slot] = { file, ...(typeof entry.name === 'string' ? { name: entry.name } : {}) };
        else delete media[slot];
      }
      target.media = media;
    }
    if (typeof target.customCss === 'string') {
      for (const id of cssAssetIds(target.customCss)) await fileFor(id);
      target.customCss = mapCssAssetUrls(target.customCss, (id) => (files[`media/${id}`] ? `media/${id}` : null));
    }
  };
  await pack(values);
  const next: KthemeManifest = { ...manifest, values };
  if (manifest.styles) {
    next.styles = [];
    for (const style of manifest.styles) {
      const own = { ...style.values };
      await pack(own);
      next.styles.push({ ...style, values: own });
    }
  }
  return { manifest: next, files };
}
