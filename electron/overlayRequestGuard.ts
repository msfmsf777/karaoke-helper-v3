// Request checks for the local OBS overlay server.
// - Host: only localhost, IP literals, single-label LAN names (e.g. DESKTOP-ABC) and mDNS *.local names.
//   A web page can't reach the server through a rebinding public domain name, while two-PC setups
//   (OBS pointing at http://<LAN IP or PC name>:10001) keep working.
// - Origin: browsers only send it cross-origin (or on WebSocket upgrades). Only the overlay's own
//   origin and the Vite dev server may read responses or open the live update socket.

const IPV4_LITERAL = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/

function splitHostHeader(host: string): { hostname: string; port: string } | null {
  const value = host.trim().toLowerCase()
  if (!value) return null
  if (value.startsWith('[')) {
    const end = value.indexOf(']')
    if (end < 0) return null
    const rest = value.slice(end + 1)
    if (rest && !/^:\d+$/.test(rest)) return null
    return { hostname: value.slice(0, end + 1), port: rest.slice(1) }
  }
  const parts = value.split(':')
  if (parts.length > 2) return null
  if (parts.length === 2 && !/^\d+$/.test(parts[1])) return null
  return { hostname: parts[0], port: parts[1] ?? '' }
}

function isIpLiteral(hostname: string): boolean {
  if (hostname.startsWith('[') && hostname.endsWith(']')) return hostname.length > 2 && /^[0-9a-f:.]+$/.test(hostname.slice(1, -1))
  const match = IPV4_LITERAL.exec(hostname)
  return Boolean(match && match.slice(1).every((part) => Number(part) <= 255))
}

export function isAllowedOverlayHost(host: string | undefined, port: number): boolean {
  if (!host) return false
  const parsed = splitHostHeader(host)
  if (!parsed) return false
  if (parsed.port && parsed.port !== String(port)) return false
  const { hostname } = parsed
  if (hostname === 'localhost' || isIpLiteral(hostname)) return true
  const label = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/
  if (label.test(hostname)) return true
  return hostname.endsWith('.local') && hostname.slice(0, -'.local'.length).split('.').every((part) => label.test(part))
}

function originOf(url: string | undefined): string | null {
  if (!url) return null
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

/** Origin allowed to read overlay responses cross-origin, or null. Same-origin requests need no header. */
export function getAllowedCorsOrigin(origin: string | undefined, devServerUrl: string | undefined): string | null {
  const dev = originOf(devServerUrl)
  return dev && origin === dev ? dev : null
}

/** WebSocket upgrades carry an Origin; allow the overlay's own origin (any allowed host) and the dev server. */
export function isAllowedOverlaySocketOrigin(origin: string | undefined, host: string | undefined, port: number, devServerUrl: string | undefined): boolean {
  if (!origin) return true // non-browser clients
  if (getAllowedCorsOrigin(origin, devServerUrl)) return true
  const parsed = originOf(origin)
  if (!parsed || !host) return false
  return parsed === `http://${host.toLowerCase()}` && isAllowedOverlayHost(host, port)
}

/** Content-Security-Policy for overlay pages: nothing is loaded from or sent to other sites,
 *  except https images, which song thumbnails from online sources need. */
export function getOverlayContentSecurityPolicy(host: string): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' ws://${host}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')
}
