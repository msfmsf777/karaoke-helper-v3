/** Christmas drawings shared by the app window and the overlays, as CSS images. All drawn for KHelper. */

export const svgUrl = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

// A string of small lights: scalloped wire, five bulbs per tile (crimson, gold, warm white, pine, gold).
const BULBS: Array<[number, string]> = [[16, '#e0485f'], [48, '#f2c14e'], [80, '#fff1d6'], [112, '#5cc98a'], [144, '#f2c14e']];
export const LIGHTS_TILE = svgUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="10" viewBox="0 0 160 10">`
    + `<path d="M0 1 Q16 7 32 1 Q48 7 64 1 Q80 7 96 1 Q112 7 128 1 Q144 7 160 1" fill="none" stroke="#56645a" stroke-width="0.8"/>`
    + BULBS.map(([x, c]) => `<rect x="${x - 0.6}" y="3.2" width="1.2" height="1.4" fill="#56645a"/><ellipse cx="${x}" cy="6.2" rx="1.6" ry="2.1" fill="${c}"/>`).join('')
    + `</svg>`,
);
export const GLOW_TILE = svgUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="10" viewBox="0 0 160 10">`
    + `<defs><filter id="g" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="1.4"/></filter></defs>`
    + BULBS.map(([x, c]) => `<circle cx="${x}" cy="6.2" r="3.2" fill="${c}" opacity="0.7" filter="url(#g)"/>`).join('')
    + `</svg>`,
);

/** The tree's natural size; it scales with width and height. */
export const TREE_SIZE = { width: 34, height: 46 };
