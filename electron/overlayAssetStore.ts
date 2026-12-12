import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { isOverlayAssetId } from '../shared/overlayCss'
import { OVERLAY_ASSET_EXTENSIONS, OVERLAY_ASSET_MAX_BYTES, type OverlayAssetKind } from '../shared/overlayExtras'

/**
 * Images, videos and fonts used by overlay designs, in `<userData>/overlay-assets/`.
 * Files are named by their content hash, so the same picture is stored once and a name can
 * never point outside the folder. The overlay server hands them out at /obs-assets/<id>.
 */

export const ASSET_CONTENT_TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  webm: 'video/webm', mp4: 'video/mp4',
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf',
}

export type AssetAddResult =
  | { ok: true; id: string; name: string; kind: OverlayAssetKind }
  | { ok: false; code: 'unsupported' | 'too_large' | 'unreadable' }

export class OverlayAssetStore {
  constructor(private readonly root: string) {}

  pathOf(id: string): string | null {
    return isOverlayAssetId(id) ? path.join(this.root, id) : null
  }

  async addBytes(bytes: Uint8Array, extension: string, name: string): Promise<AssetAddResult> {
    const ext = extension.toLowerCase().replace(/^\./, '')
    const kind = OVERLAY_ASSET_EXTENSIONS[ext]
    if (!kind) return { ok: false, code: 'unsupported' }
    if (bytes.byteLength > OVERLAY_ASSET_MAX_BYTES) return { ok: false, code: 'too_large' }
    const id = `${createHash('sha256').update(bytes).digest('hex').slice(0, 32)}.${ext}`
    const target = path.join(this.root, id)
    try {
      await fs.mkdir(this.root, { recursive: true })
      try {
        await fs.access(target)
      } catch {
        const temp = `${target}.${process.pid}.tmp`
        await fs.writeFile(temp, bytes)
        await fs.rename(temp, target)
      }
    } catch {
      return { ok: false, code: 'unreadable' }
    }
    return { ok: true, id, name: name.slice(0, 200), kind }
  }

  async addFile(filePath: string): Promise<AssetAddResult> {
    const ext = path.extname(filePath).slice(1).toLowerCase()
    if (!OVERLAY_ASSET_EXTENSIONS[ext]) return { ok: false, code: 'unsupported' }
    try {
      const stat = await fs.stat(filePath)
      if (!stat.isFile()) return { ok: false, code: 'unreadable' }
      if (stat.size > OVERLAY_ASSET_MAX_BYTES) return { ok: false, code: 'too_large' }
      return this.addBytes(new Uint8Array(await fs.readFile(filePath)), ext, path.basename(filePath))
    } catch {
      return { ok: false, code: 'unreadable' }
    }
  }

  async read(id: string): Promise<Uint8Array | null> {
    const target = this.pathOf(id)
    if (!target) return null
    try {
      return new Uint8Array(await fs.readFile(target))
    } catch {
      return null
    }
  }
}

export const assetContentType = (id: string) => ASSET_CONTENT_TYPES[id.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream'
