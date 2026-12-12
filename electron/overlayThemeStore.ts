import fs from 'node:fs/promises'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import {
  KTHEME_EXTENSION,
  KTHEME_LIMITS,
  compareVersions,
  readKtheme,
  validateManifest,
  writeKtheme,
  type KthemeErrorCode,
  type KthemeManifest,
} from '../shared/ktheme'

/**
 * Imported overlay themes live in `<userData>/overlay-themes/<themeId>/<version>/`.
 * Versions sit side by side, so importing an update never restyles a design by surprise.
 */

export interface StoredTheme {
  id: string
  /** Newest version's manifest. */
  manifest: KthemeManifest
  versions: string[]
  /** Every stored version's manifest, so designs on an older version still know their theme. */
  manifests: Record<string, KthemeManifest>
}

export type ThemeImportResult =
  | { path: string; ok: true; manifest: KthemeManifest; status: 'added' | 'updated' | 'already'; ignoredValues: string[] }
  | { path: string; ok: false; code: KthemeErrorCode | 'unreadable' | 'wrong_type'; detail?: string; minAppVersion?: string; actualType?: 'lyrics' | 'setlist' }

export interface ThemeExportRequest {
  fileName: string
  manifest: KthemeManifest
  /** The stored theme the design was built on: its files (images, CSS) go into the export too. */
  filesFrom?: { id: string; version: string }
}

const SAFE_SEGMENT = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/

export class OverlayThemeStore {
  constructor(private readonly root: string, private readonly appVersion: string) {}

  private themeDir(id: string, version?: string) {
    if (!SAFE_SEGMENT.test(id) || (version !== undefined && !SAFE_SEGMENT.test(version))) {
      throw new Error('Invalid theme id or version')
    }
    return version ? path.join(this.root, id, version) : path.join(this.root, id)
  }

  async list(): Promise<StoredTheme[]> {
    let ids: string[] = []
    try {
      ids = (await fs.readdir(this.root, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory() && SAFE_SEGMENT.test(entry.name))
        .map((entry) => entry.name)
    } catch {
      return []
    }
    const themes: StoredTheme[] = []
    for (const id of ids) {
      const versions: { version: string; manifest: KthemeManifest }[] = []
      let entries: string[] = []
      try {
        entries = (await fs.readdir(this.themeDir(id), { withFileTypes: true }))
          .filter((entry) => entry.isDirectory() && SAFE_SEGMENT.test(entry.name))
          .map((entry) => entry.name)
      } catch {
        continue
      }
      for (const version of entries) {
        try {
          const manifest = JSON.parse(await fs.readFile(path.join(this.themeDir(id, version), 'manifest.json'), 'utf8')) as KthemeManifest
          if (manifest.id === id && manifest.version === version) versions.push({ version, manifest })
        } catch {
          // A broken folder is skipped; the rest of the library still loads.
        }
      }
      if (!versions.length) continue
      versions.sort((a, b) => compareVersions(b.version, a.version))
      themes.push({
        id,
        manifest: versions[0].manifest,
        versions: versions.map((item) => item.version),
        manifests: Object.fromEntries(versions.map((item) => [item.version, item.manifest])),
      })
    }
    return themes.sort((a, b) => a.id.localeCompare(b.id))
  }

  async getVersion(id: string, version: string): Promise<KthemeManifest | null> {
    try {
      return JSON.parse(await fs.readFile(path.join(this.themeDir(id, version), 'manifest.json'), 'utf8')) as KthemeManifest
    } catch {
      return null
    }
  }

  async importFile(filePath: string, expectedType?: 'lyrics' | 'setlist'): Promise<ThemeImportResult> {
    let data: Buffer
    try {
      const stat = await fs.stat(filePath)
      if (!stat.isFile()) return { path: filePath, ok: false, code: 'unreadable' }
      if (stat.size > KTHEME_LIMITS.maxArchiveBytes) return { path: filePath, ok: false, code: 'too_large' }
      data = await fs.readFile(filePath)
    } catch {
      return { path: filePath, ok: false, code: 'unreadable' }
    }
    const parsed = readKtheme(new Uint8Array(data), this.appVersion)
    if (!parsed.ok) {
      return { path: filePath, ok: false, code: parsed.code, detail: parsed.detail, minAppVersion: parsed.minAppVersion }
    }
    const { manifest, files, ignoredValues } = parsed
    if (expectedType && manifest.type !== expectedType) {
      // Nothing is stored: the person imported into the wrong place.
      return { path: filePath, ok: false, code: 'wrong_type', actualType: manifest.type }
    }
    const target = this.themeDir(manifest.id, manifest.version)
    const existing = await this.list().then((themes) => themes.find((theme) => theme.id === manifest.id))
    if (existing?.versions.includes(manifest.version)) {
      return { path: filePath, ok: true, manifest, status: 'already', ignoredValues }
    }

    // Unpack into a temporary folder, then move it into place in one step.
    await fs.mkdir(this.root, { recursive: true })
    const temp = path.join(this.root, `.import-${randomBytes(6).toString('hex')}`)
    try {
      await fs.mkdir(temp, { recursive: true })
      for (const [relative, bytes] of Object.entries(files)) {
        const destination = path.join(temp, ...relative.split('/'))
        if (!destination.startsWith(temp + path.sep)) throw new Error('Path escapes theme folder')
        await fs.mkdir(path.dirname(destination), { recursive: true })
        await fs.writeFile(destination, bytes)
      }
      await fs.writeFile(path.join(temp, 'manifest.json'), JSON.stringify(manifest, null, 2))
      await fs.mkdir(path.dirname(target), { recursive: true })
      await fs.rename(temp, target)
    } catch (error) {
      await fs.rm(temp, { recursive: true, force: true }).catch(() => {})
      return { path: filePath, ok: false, code: 'unreadable', detail: String(error) }
    }
    return { path: filePath, ok: true, manifest, status: existing ? 'updated' : 'added', ignoredValues }
  }

  async remove(id: string): Promise<boolean> {
    try {
      await fs.rm(this.themeDir(id), { recursive: true, force: true })
      return true
    } catch {
      return false
    }
  }

  /** The files of a stored theme version, without its manifest. */
  private async readStoredFiles(id: string, version: string): Promise<Record<string, Uint8Array>> {
    const base = this.themeDir(id, version)
    const files: Record<string, Uint8Array> = {}
    const walk = async (folder: string) => {
      for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
        const full = path.join(folder, entry.name)
        if (entry.isDirectory()) await walk(full)
        else if (entry.isFile()) {
          const relative = path.relative(base, full).split(path.sep).join('/')
          if (relative !== 'manifest.json') files[relative] = new Uint8Array(await fs.readFile(full))
        }
      }
    }
    await walk(base)
    return files
  }

  /**
   * Writes theme files. Each manifest is checked like an import would check it, and a design built
   * on a theme whose license doesn't allow sharing is refused.
   */
  async writeExports(requests: ThemeExportRequest[], destinationFolder: string | null, singleFilePath: string | null): Promise<string[]> {
    const saved: string[] = []
    for (const request of requests) {
      const manifest = { ...request.manifest, minAppVersion: request.manifest.minAppVersion || this.appVersion }
      const checked = validateManifest(manifest, this.appVersion)
      if (!checked.ok) throw new Error(`Invalid theme: ${checked.code}`)
      let files: Record<string, Uint8Array> = {}
      if (request.filesFrom) {
        const source = await this.getVersion(request.filesFrom.id, request.filesFrom.version)
        if (source?.license?.redistributable === false) throw new Error('This theme can\'t be shared')
        if (source) files = await this.readStoredFiles(request.filesFrom.id, request.filesFrom.version)
      }
      const fileName = sanitizeFileName(request.fileName) + KTHEME_EXTENSION
      const target = singleFilePath && requests.length === 1
        ? singleFilePath
        : path.join(destinationFolder ?? '', fileName)
      const unique = singleFilePath ? target : await uniquePath(target)
      await fs.writeFile(unique, writeKtheme(checked.manifest, files))
      saved.push(unique)
    }
    return saved
  }
}

export const sanitizeFileName = (name: string) => {
  const cleaned = Array.from(name)
    .filter((char) => char.charCodeAt(0) >= 32 && !'<>:"/\\|?*'.includes(char))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  return cleaned || 'theme'
}

const uniquePath = async (target: string) => {
  const ext = path.extname(target)
  const base = target.slice(0, target.length - ext.length)
  let candidate = target
  for (let i = 2; i < 100; i += 1) {
    try {
      await fs.access(candidate)
      candidate = `${base} (${i})${ext}`
    } catch {
      return candidate
    }
  }
  return candidate
}

/** `.ktheme` paths passed on the command line (double-clicked files, "Open with"). */
export const findThemePathsInArgs = (args: string[]) => args.filter((arg) => !arg.startsWith('-') && arg.toLowerCase().endsWith(KTHEME_EXTENSION))
