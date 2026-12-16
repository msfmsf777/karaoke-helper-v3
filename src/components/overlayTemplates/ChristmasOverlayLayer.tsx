import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ChristmasOverlayEffects } from '../../../shared/overlaySeason';
import { ChristmasTreeArt } from '../ChristmasArt';
import { GLOW_TILE, LIGHTS_TILE, TREE_SIZE } from '../christmasTiles';

/**
 * Christmas effects drawn on top of any overlay design: snow, a Christmas fill on the current song or lyric line,
 * and a small tree or lights. The design itself is never changed. Without a provider (theme gallery, older pages)
 * nothing extra is drawn, so every design looks exactly as before.
 */

// The fill replaces the plain highlight color. The design's outline (a text-shadow) would cover a text-clipped fill,
// so it becomes a soft dark outline drawn with drop-shadow, which keeps the text readable on any background.
// Karaoke: the unsung copy under the fill (a direct child of [data-filling]) keeps the design's look; only the sung
// part gets the Christmas fill.
const TARGETS = [
  '.kh-lyric-line[data-state="active"] .kh-lyric-text:not([data-filling] > *)',
  '.kh-song[data-state="current"] .kh-song-title',
  '.kh-song.kh-song-title[data-state="current"]',
];
const FILLS: Record<Exclude<ChristmasOverlayEffects['fill'], 'none'>, { image: string; size: string; animation: string; shadow: string }> = {
  gold: {
    image: 'linear-gradient(105deg, rgba(255,255,255,0) 42%, rgba(255,250,232,0.95) 50%, rgba(255,255,255,0) 58%), linear-gradient(180deg, #fff3c4 0%, #f5cf63 38%, #d29a32 64%, #f7dc8a 100%)',
    size: '300% 100%, 100% 100%',
    animation: 'kh-xmas-sheen 4.8s ease-in-out infinite',
    shadow: 'drop-shadow(0 0 1.2px rgba(48, 24, 0, 0.95)) drop-shadow(0 2px 4px rgba(0, 0, 0, 0.45))',
  },
  candy: {
    image: 'repeating-linear-gradient(135deg, #ffffff 0 0.3em, #ffd9df 0.3em 0.34em, #e23a52 0.34em 0.5em, #ffd9df 0.5em 0.54em)',
    size: 'auto',
    animation: 'none',
    shadow: 'drop-shadow(0 0 1.2px rgba(90, 0, 16, 0.95)) drop-shadow(0 2px 4px rgba(0, 0, 0, 0.45))',
  },
  frost: {
    image: 'linear-gradient(105deg, rgba(255,255,255,0) 42%, rgba(255,255,255,1) 50%, rgba(255,255,255,0) 58%), linear-gradient(180deg, #ffffff 0%, #e2f4ff 45%, #a6d5f3 100%)',
    size: '300% 100%, 100% 100%',
    animation: 'kh-xmas-sheen 6s ease-in-out infinite',
    shadow: 'drop-shadow(0 0 1.2px rgba(8, 36, 64, 0.95)) drop-shadow(0 0 6px rgba(160, 220, 255, 0.5))',
  },
};
const fillCss = () => {
  const rules = [
    '@keyframes kh-xmas-sheen { 0% { background-position: 150% 0, 0 0; } 40%, 100% { background-position: -50% 0, 0 0; } }',
    '@keyframes kh-xmas-blink { 0%, 100% { opacity: 0.4; } 50% { opacity: 1; } }',
    '.kh-xmas-layer .kh-xmas-baubles circle { animation: kh-xmas-blink 2.8s ease-in-out infinite; }',
    '.kh-xmas-layer .kh-xmas-baubles circle:nth-child(2n) { animation-delay: -1.4s; }',
    '.kh-xmas-layer .kh-xmas-glow { animation: kh-xmas-blink 3.2s ease-in-out infinite; }',
  ];
  for (const [id, fill] of Object.entries(FILLS)) {
    const scope = `.kh-overlay[data-kh-xmas-fill="${id}"]`;
    const text = TARGETS.map((t) => `${scope} ${t}`).join(', ');
    const letters = TARGETS.map((t) => `${scope} ${t} .kh-ch`).join(', ');
    rules.push(`${text}, ${letters} { background-image: ${fill.image}; background-size: ${fill.size}; background-repeat: no-repeat; -webkit-background-clip: text; background-clip: text; color: transparent !important; -webkit-text-fill-color: transparent; text-shadow: none !important; animation: ${fill.animation}; }`);
    rules.push(`${text} { filter: ${fill.shadow}; }`);
  }
  return rules.join('\n');
};
const STYLE_ID = 'kh-xmas-overlay-style';
const ensureStyle = () => {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = fillCss();
  document.head.appendChild(style);
};

interface Flake { x: number; y: number; r: number; speed: number; phase: number; sway: number }

/** Light snow over the whole box, at about 30 frames a second; pauses while the page is hidden. */
const OverlaySnow: React.FC<{ behind: boolean }> = ({ behind }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let flakes: Flake[] = [];
    let width = 0;
    let height = 0;
    let scale = 1;
    let frame = 0;
    let last = 0;
    const spawn = (top: boolean): Flake => ({
      x: Math.random() * width,
      y: top ? -6 : Math.random() * height,
      r: (1 + Math.random() * 1.8) * scale,
      speed: (14 + Math.random() * 18) * scale,
      phase: Math.random() * Math.PI * 2,
      sway: (6 + Math.random() * 10) * scale,
    });
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      scale = Math.max(0.8, Math.min(2, Math.min(width, height) / 360));
      const count = Math.max(12, Math.min(60, Math.round((width * height) / 16000)));
      flakes = Array.from({ length: count }, () => spawn(false));
    };
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (now - last < 33) return;
      const dt = Math.min(0.1, (now - (last || now)) / 1000);
      last = now;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = '#ffffff';
      const fade = Math.max(8, Math.min(30, height * 0.2));
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.y += f.speed * dt;
        f.phase += dt * 0.9;
        if (f.y > height + 6) { flakes[i] = spawn(true); continue; }
        // Fade in at the top and out near the bottom, so flakes never pop.
        ctx.globalAlpha = 0.8 * Math.min(1, (f.y + 6) / fade) * Math.min(1, (height - f.y) / fade);
        ctx.beginPath();
        ctx.arc(f.x + Math.sin(f.phase) * f.sway, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    const start = () => { if (!frame && !document.hidden) { last = 0; frame = requestAnimationFrame(draw); } };
    const stop = () => { cancelAnimationFrame(frame); frame = 0; };
    const onVisibility = () => (document.hidden ? stop() : start());
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();
    start();
    document.addEventListener('visibilitychange', onVisibility);
    return () => { stop(); observer.disconnect(); document.removeEventListener('visibilitychange', onVisibility); };
  }, []);
  return <canvas ref={canvasRef} data-testid="xmas-overlay-snow" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: behind ? -1 : 5 }} />;
};

const TEXT_SELECTOR = '.kh-song-title, .kh-song-artist, .kh-label, .kh-count, .kh-section-header, .kh-footer-label, .kh-song-number, .kh-song-duration, .kh-ticker, .kh-waiting, .kh-empty';
type Corner = 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';
const CORNERS: Corner[] = ['top-right', 'bottom-right', 'top-left', 'bottom-left'];

/** The tree on the first corner of the box where it covers no text; hidden when every corner has text. */
const CornerTree: React.FC = () => {
  // A marker of its own: its ref is set before this effect runs (a parent's ref is not yet).
  const markerRef = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<{ corner: Corner; height: number } | null>(null);
  useLayoutEffect(() => {
    const layer = markerRef.current?.parentElement;
    const root = layer?.closest('.kh-overlay');
    if (!layer || !root) return;
    let pending = 0;
    const measure = () => {
      pending = 0;
      const box = layer.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0 || layer.offsetWidth <= 0) return;
      // Sized in the overlay's own pixels; compared on screen, where an editor preview is scaled down.
      const height = Math.round(Math.max(32, Math.min(96, Math.min(layer.offsetHeight, layer.offsetWidth) / 6)));
      const k = box.width / layer.offsetWidth;
      const treeHeight = height * k;
      const width = ((height * TREE_SIZE.width) / TREE_SIZE.height) * k;
      const inset = Math.round(height * 0.12) * k;
      // The text itself, not its row: a label row often spans the width with its words on one side.
      const range = document.createRange();
      const texts: DOMRect[] = [];
      for (const el of root.querySelectorAll(TEXT_SELECTOR)) {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent?.trim()) continue;
          range.selectNodeContents(node);
          for (const r of range.getClientRects()) if (r.width > 0 && r.height > 0) texts.push(r);
        }
      }
      const free = CORNERS.find((corner) => {
        const left = corner.endsWith('right') ? box.right - inset - width : box.left + inset;
        const top = corner.startsWith('bottom') ? box.bottom - inset - treeHeight : box.top + inset;
        return !texts.some((r) => r.left < left + width && r.right > left && r.top < top + treeHeight && r.bottom > top);
      });
      setPlace((prev) => (free ? (prev?.corner === free && prev.height === height ? prev : { corner: free, height }) : null));
    };
    const schedule = () => { if (!pending) pending = window.setTimeout(measure, 250); };
    measure();
    const resize = new ResizeObserver(schedule);
    resize.observe(root);
    const mutation = new MutationObserver(schedule);
    mutation.observe(root, { childList: true, subtree: true, characterData: true });
    return () => { window.clearTimeout(pending); resize.disconnect(); mutation.disconnect(); };
  }, []);
  const marker = <span ref={markerRef} style={{ display: 'none' }} />;
  if (!place) return marker;
  const width = (place.height * TREE_SIZE.width) / TREE_SIZE.height;
  const inset = Math.round(place.height * 0.12);
  const [v, h] = place.corner.split('-') as ['top' | 'bottom', 'left' | 'right'];
  return <>{marker}<ChristmasTreeArt testId="xmas-overlay-tree" width={width} height={place.height} style={{ position: 'absolute', [v]: inset, [h]: inset, zIndex: 6 }} /></>;
};

/** Lights along the top edge of the box, scaled with its size. */
const TopLights: React.FC = () => {
  const band: React.CSSProperties = { position: 'absolute', left: 0, right: 0, top: 0, height: 20, backgroundRepeat: 'repeat-x', backgroundSize: '320px 20px', pointerEvents: 'none' };
  return (
    <div data-testid="xmas-overlay-lights" style={{ position: 'absolute', inset: 0, zIndex: 6 }}>
      <div className="kh-xmas-glow" style={{ ...band, backgroundImage: GLOW_TILE }} />
      <div style={{ ...band, backgroundImage: LIGHTS_TILE }} />
    </div>
  );
};

type Region = { left: number; top: number; width: number; height: number };
const hasPaint = (style: CSSStyleDeclaration) => {
  const color = style.backgroundColor;
  const clear = color === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(color);
  return !clear || style.backgroundImage !== 'none' || parseFloat(style.borderTopWidth) > 0;
};

/**
 * Where the effects go, in the overlay's own pixels. A boxed design is its own card, so the whole box. A full-canvas
 * design keeps them on its card (the largest painted panel), or else on the band its text uses, so snow never covers
 * the rest of the stream.
 */
function useEffectsRegion(boxed: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [region, setRegion] = useState<Region | null>(null);
  useLayoutEffect(() => {
    const layer = ref.current;
    const root = layer?.parentElement;
    if (boxed || !layer || !root) { setRegion(null); return; }
    let pending = 0;
    const measure = () => {
      pending = 0;
      const box = root.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0 || root.offsetWidth <= 0) return;
      const k = box.width / root.offsetWidth;
      let card: DOMRect | null = null;
      const all = root.querySelectorAll('*');
      for (let i = 0; i < all.length && i < 600; i++) {
        const el = all[i];
        if (layer.contains(el) || el.classList.contains('kh-bg')) continue;
        const r = el.getBoundingClientRect();
        const share = (r.width * r.height) / (box.width * box.height);
        if (share < 0.03 || share > 0.9 || (card && r.width * r.height <= card.width * card.height)) continue;
        if (hasPaint(getComputedStyle(el))) card = r;
      }
      let next: Region | null = null;
      if (card) {
        next = { left: card.left - box.left, top: card.top - box.top, width: card.width, height: card.height };
      } else {
        const range = document.createRange();
        let top = Infinity;
        let bottom = -Infinity;
        for (const el of root.querySelectorAll('.kh-lyric-text, .kh-song-title, .kh-label')) {
          range.selectNodeContents(el);
          const r = range.getBoundingClientRect();
          if (r.height > 0) { top = Math.min(top, r.top); bottom = Math.max(bottom, r.bottom); }
        }
        const pad = Math.min(box.width, box.height) * 0.06;
        if (bottom > top) next = { left: 0, top: Math.max(0, top - box.top - pad), width: box.width, height: 0 };
        if (next) next.height = Math.min(box.height, bottom - box.top + pad) - next.top;
      }
      const css = next && { left: next.left / k, top: next.top / k, width: next.width / k, height: next.height / k };
      // Small changes (a lyric line of another length) don't move the effects.
      setRegion((prev) => (prev && css && Math.abs(prev.left - css.left) + Math.abs(prev.top - css.top) + Math.abs(prev.width - css.width) + Math.abs(prev.height - css.height) < 24 ? prev : css));
    };
    const schedule = () => { if (!pending) pending = window.setTimeout(measure, 300); };
    measure();
    const resize = new ResizeObserver(schedule);
    resize.observe(root);
    const mutation = new MutationObserver((records) => { if (records.some((r) => !layer.contains(r.target))) schedule(); });
    mutation.observe(root, { childList: true, subtree: true });
    return () => { window.clearTimeout(pending); resize.disconnect(); mutation.disconnect(); };
  }, [boxed]);
  return { ref, region };
}

/** Drawn inside an overlay's root (kh-overlay), after its content. */
export const ChristmasOverlayLayer: React.FC<{ effects: ChristmasOverlayEffects; kind: 'lyrics' | 'setlist'; boxed: boolean }> = ({ effects, kind, boxed }) => {
  ensureStyle();
  const { ref, region } = useEffectsRegion(boxed);
  const decoration = kind === 'lyrics' && effects.decoration === 'tree' ? 'lights' : effects.decoration;
  const place: React.CSSProperties = region ? { left: region.left, top: region.top, width: region.width, height: region.height } : { inset: 0 };
  return (
    <div ref={ref} className="kh-xmas-layer" aria-hidden="true" style={{ position: 'absolute', ...place, pointerEvents: 'none', zIndex: kind === 'lyrics' ? -1 : undefined }}>
      {effects.snow && <OverlaySnow behind={kind === 'lyrics'} />}
      {decoration === 'tree' && <CornerTree />}
      {decoration === 'lights' && <TopLights />}
    </div>
  );
};
