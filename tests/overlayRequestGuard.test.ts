import { describe, expect, it } from 'vitest'
import {
  getAllowedCorsOrigin,
  getOverlayContentSecurityPolicy,
  isAllowedOverlayHost,
  isAllowedOverlaySocketOrigin,
} from '../electron/overlayRequestGuard'

describe('overlay request guard', () => {
  it('allows loopback names and IP literals on the overlay port', () => {
    for (const host of ['localhost:10001', '127.0.0.1:10001', '[::1]:10001', '192.168.1.20:10001', 'LOCALHOST:10001', 'localhost', '10.0.0.5', 'desktop-abc12:10001', 'stream-pc.local:10001']) {
      expect(isAllowedOverlayHost(host, 10001)).toBe(true)
    }
  })

  it('refuses domain names, other ports and malformed hosts', () => {
    for (const host of [undefined, '', 'evil.example:10001', 'localhost.evil.example:10001', '127.0.0.1:8080', '999.1.1.1:10001', 'localhost:10001:1', '[::1', 'a b:10001', 'evil.example.local.evil.example:10001', '-bad:10001']) {
      expect(isAllowedOverlayHost(host, 10001)).toBe(false)
    }
  })

  it('only grants CORS to the dev server', () => {
    expect(getAllowedCorsOrigin('http://localhost:5173', 'http://localhost:5173/')).toBe('http://localhost:5173')
    expect(getAllowedCorsOrigin('https://evil.example', 'http://localhost:5173/')).toBeNull()
    expect(getAllowedCorsOrigin('http://localhost:5173', undefined)).toBeNull()
    expect(getAllowedCorsOrigin(undefined, 'http://localhost:5173/')).toBeNull()
  })

  it('accepts live-update sockets from the overlay page itself, LAN pages and the dev server', () => {
    expect(isAllowedOverlaySocketOrigin(undefined, 'localhost:10001', 10001, undefined)).toBe(true)
    expect(isAllowedOverlaySocketOrigin('http://localhost:10001', 'localhost:10001', 10001, undefined)).toBe(true)
    expect(isAllowedOverlaySocketOrigin('http://192.168.1.20:10001', '192.168.1.20:10001', 10001, undefined)).toBe(true)
    expect(isAllowedOverlaySocketOrigin('http://localhost:5173', 'localhost:10001', 10001, 'http://localhost:5173')).toBe(true)
    expect(isAllowedOverlaySocketOrigin('https://evil.example', 'localhost:10001', 10001, undefined)).toBe(false)
    expect(isAllowedOverlaySocketOrigin('http://localhost:10001', 'evil.example:10001', 10001, undefined)).toBe(false)
  })

  it('builds a CSP that keeps the page on its own server', () => {
    const csp = getOverlayContentSecurityPolicy('localhost:10001')
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain('connect-src \'self\' ws://localhost:10001')
    expect(csp).not.toContain('unsafe-eval')
  })
})
