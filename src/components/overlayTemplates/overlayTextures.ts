/**
 * Textures for the "Real tape" and "Real LCD" styles, drawn here as small SVGs (no image files, nothing licensed):
 * film grain for plastic and paper, and a faint scratch layer for the LCD glass.
 */

const svgUrl = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

/** Fine grain as a repeating tile; `alpha` is how strong the dark specks are. */
export const grainTexture = (alpha: number, frequency = 0.85) => svgUrl(
  `<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'>`
  + `<filter id='g'><feTurbulence type='fractalNoise' baseFrequency='${frequency}' numOctaves='2' stitchTiles='stitch'/>`
  + `<feColorMatrix values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 ${alpha} 0'/></filter>`
  + `<rect width='100%' height='100%' filter='url(#g)'/></svg>`,
);

/** Thin light scratches, always the same (a fixed seed), so the overlay never flickers between renders. */
export const scratchTexture = (() => {
  let seed = 7;
  const next = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const lines: string[] = [];
  for (let i = 0; i < 16; i++) {
    const x = next() * 480;
    const y = next() * 280;
    const length = 30 + next() * 120;
    const angle = (next() - 0.5) * 0.7;
    const opacity = (0.18 + next() * 0.3).toFixed(2);
    lines.push(`<line x1='${x.toFixed(1)}' y1='${y.toFixed(1)}' x2='${(x + Math.cos(angle) * length).toFixed(1)}' y2='${(y + Math.sin(angle) * length).toFixed(1)}' stroke='white' stroke-opacity='${opacity}' stroke-width='0.7'/>`);
  }
  return svgUrl(`<svg xmlns='http://www.w3.org/2000/svg' width='480' height='280'>${lines.join('')}</svg>`);
})();
