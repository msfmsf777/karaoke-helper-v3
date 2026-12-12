/**
 * Advanced CSS for overlay designs.
 *
 * People (and imported themes) can add their own CSS. Before it reaches a page it is cleaned:
 * - every selector is scoped to one design's overlay, so it can't restyle the app or other designs;
 * - every declaration gets `!important`, so it wins over the layouts' inline styles;
 * - anything that could load from elsewhere or run code is removed and reported:
 *   @import, @font-face, @namespace, url() other than the design's own images, expression(),
 *   javascript:, behavior and -moz-binding.
 * `url("asset:<id>")` points at an image the design already uses; the caller turns it into a URL.
 */

export const OVERLAY_CSS_MAX_LENGTH = 64 * 1024;

export interface CssSanitizeResult {
  css: string;
  /** Short descriptions of what was removed, for the "removed for safety" list. */
  removed: string[];
}

export interface CssSanitizeOptions {
  /** The selector that stands for the design's overlay root, e.g. `[data-kh-scope="a1"]`. */
  scope: string;
  /** Turns `asset:<id>` into a URL; return null to drop the declaration. */
  resolveAsset?: (id: string) => string | null;
}

const ALLOWED_AT_RULES = new Set(['media', 'keyframes', '-webkit-keyframes', 'supports']);
const BLOCKED_VALUE = /expression\s*\(|javascript:|vbscript:|-moz-binding|\bbehavior\s*:/i;
const ASSET_ID = /^[a-f0-9]{16,64}\.[a-z0-9]{2,5}$/;

interface Block {
  prelude: string;
  body: string | null; // null for statements like @import ...;
}

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?(\*\/|$)/g, '');

/** Splits CSS into top-level blocks, respecting strings and nested braces. */
function splitBlocks(css: string): Block[] {
  const blocks: Block[] = [];
  let i = 0;
  let start = 0;
  while (i < css.length) {
    const char = css[i];
    if (char === '"' || char === "'") {
      const end = css.indexOf(char, i + 1);
      i = end < 0 ? css.length : end + 1;
      continue;
    }
    if (char === ';') {
      const prelude = css.slice(start, i).trim();
      if (prelude) blocks.push({ prelude, body: null });
      start = i + 1;
      i += 1;
      continue;
    }
    if (char === '{') {
      let depth = 1;
      let j = i + 1;
      while (j < css.length && depth > 0) {
        const c = css[j];
        if (c === '"' || c === "'") {
          const end = css.indexOf(c, j + 1);
          j = end < 0 ? css.length : end + 1;
          continue;
        }
        if (c === '{') depth += 1;
        else if (c === '}') depth -= 1;
        j += 1;
      }
      blocks.push({ prelude: css.slice(start, i).trim(), body: css.slice(i + 1, Math.max(i + 1, j - 1)) });
      start = j;
      i = j;
      continue;
    }
    if (char === '}') {
      // Stray closing brace: skip it.
      start = i + 1;
    }
    i += 1;
  }
  const rest = css.slice(start).trim();
  if (rest) blocks.push({ prelude: rest, body: null });
  return blocks;
}

/** Splits a selector list on top-level commas. */
function splitSelectors(prelude: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of prelude) {
    if (char === '(' || char === '[') depth += 1;
    if (char === ')' || char === ']') depth -= 1;
    if (char === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** Puts one selector inside the design's scope. The overlay root itself is the scope. */
export function scopeSelector(selector: string, scope: string): string {
  let value = selector.trim();
  const rootMatch = /^(?::root|html|body)\b/i.exec(value);
  if (rootMatch) value = value.slice(rootMatch[0].length).trim();
  // `.kh-overlay` (with optional compound classes) means the root.
  const overlayMatch = /^\.kh-overlay((?:\.[\w-]+|\[[^\]]*\]|:[\w-]+(?:\([^)]*\))?)*)/.exec(value);
  if (overlayMatch) return `${scope}${overlayMatch[1]}${value.slice(overlayMatch[0].length)}`;
  if (!value) return scope;
  return `${scope} ${value}`;
}

function cleanDeclarations(body: string, options: CssSanitizeOptions, removed: string[]): string {
  const out: string[] = [];
  for (const raw of body.split(/;(?=(?:[^"']|"[^"]*"|'[^']*')*$)/)) {
    const declaration = raw.trim();
    if (!declaration) continue;
    const colon = declaration.indexOf(':');
    if (colon <= 0) continue;
    const property = declaration.slice(0, colon).trim().toLowerCase();
    let value = declaration.slice(colon + 1).trim().replace(/!\s*important\s*$/i, '').trim();
    if (!/^(--)?[a-z-]+$/.test(property)) {
      removed.push(declaration);
      continue;
    }
    if (BLOCKED_VALUE.test(value) || property === 'behavior' || property === '-moz-binding') {
      removed.push(`${property}: ${value}`);
      continue;
    }
    let dropped = false;
    value = value.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (match, _quote, target: string) => {
      const asset = /^asset:(.+)$/.exec(target.trim());
      const resolved = asset && ASSET_ID.test(asset[1]) ? options.resolveAsset?.(asset[1]) ?? null : null;
      if (resolved) return `url("${resolved}")`;
      dropped = true;
      return match;
    });
    if (dropped) {
      removed.push(`${property}: ${value}`);
      continue;
    }
    out.push(`${property}: ${value} !important`);
  }
  return out.join('; ');
}

function sanitizeBlocks(blocks: Block[], options: CssSanitizeOptions, removed: string[], inKeyframes = false): string {
  const out: string[] = [];
  for (const block of blocks) {
    if (block.prelude.startsWith('@')) {
      const name = /^@([\w-]+)/.exec(block.prelude)?.[1]?.toLowerCase() ?? '';
      if (!ALLOWED_AT_RULES.has(name) || block.body === null) {
        removed.push(block.prelude.length > 80 ? `${block.prelude.slice(0, 80)}…` : block.prelude);
        continue;
      }
      if (name.endsWith('keyframes')) {
        const keyframes = sanitizeBlocks(splitBlocks(block.body), options, removed, true);
        out.push(`${block.prelude} { ${keyframes} }`);
      } else {
        out.push(`${block.prelude} { ${sanitizeBlocks(splitBlocks(block.body), options, removed)} }`);
      }
      continue;
    }
    if (block.body === null) {
      removed.push(block.prelude);
      continue;
    }
    if (inKeyframes) {
      // Keyframe selectors (from, to, 50%) stay as they are; !important is not allowed inside keyframes.
      const declarations = cleanDeclarations(block.body, options, removed).replace(/ !important/g, '');
      out.push(`${block.prelude} { ${declarations} }`);
      continue;
    }
    const selectors = splitSelectors(block.prelude);
    if (!selectors.length) continue;
    const declarations = cleanDeclarations(block.body, options, removed);
    if (!declarations) continue;
    out.push(`${selectors.map((selector) => scopeSelector(selector, options.scope)).join(', ')} { ${declarations} }`);
  }
  return out.join('\n');
}

export function sanitizeOverlayCss(css: string | undefined | null, options: CssSanitizeOptions): CssSanitizeResult {
  if (!css || typeof css !== 'string') return { css: '', removed: [] };
  const removed: string[] = [];
  let source = css;
  if (source.length > OVERLAY_CSS_MAX_LENGTH) {
    source = source.slice(0, OVERLAY_CSS_MAX_LENGTH);
    removed.push(`CSS after ${OVERLAY_CSS_MAX_LENGTH} characters`);
  }
  // `<` can't appear in valid CSS outside strings; dropping it keeps the text from ending a <style> tag.
  source = stripComments(source).replace(/<\/?style/gi, '');
  return { css: sanitizeBlocks(splitBlocks(source), options, removed), removed };
}

/** The asset ids a piece of CSS refers to. */
export function cssAssetIds(css: string | undefined | null): string[] {
  if (!css) return [];
  const ids = new Set<string>();
  for (const match of css.matchAll(/url\(\s*['"]?asset:([^'")\s]+)['"]?\s*\)/gi)) {
    if (ASSET_ID.test(match[1])) ids.add(match[1]);
  }
  return [...ids];
}

/** Rewrites `url("asset:<id>")` with a function (used when packing and unpacking theme files). */
export function mapCssAssetUrls(css: string, map: (id: string) => string | null): string {
  return css.replace(/url\(\s*(['"]?)asset:([^'")\s]+)\1\s*\)/gi, (match, _quote, id: string) => {
    const next = map(id);
    return next ? `url("${next}")` : match;
  });
}

/** Rewrites relative `url("path")` references (inside a theme file) with a function. */
export function mapCssRelativeUrls(css: string, map: (path: string) => string | null): string {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (match, _quote, target: string) => {
    const value = target.trim();
    if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('/')) return match;
    const next = map(value.replace(/^\.\//, ''));
    return next ? `url("${next}")` : match;
  });
}

export const isOverlayAssetId = (value: unknown): value is string => typeof value === 'string' && ASSET_ID.test(value);
