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

// Living lights in the app's top bar: the wire and caps on their own, and each bulb group's colored bulbs with their
// glow, twice (its own color and the color it slowly fades to). Groups twinkle at different speeds (index.css).
const ALT_COLORS = ['#f2c14e', '#e0485f', '#9fd8ff', '#fff1d6', '#5cc98a'];
export const WIRE_TILE = svgUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="10" viewBox="0 0 160 10">`
    + `<path d="M0 1 Q16 7 32 1 Q48 7 64 1 Q80 7 96 1 Q112 7 128 1 Q144 7 160 1" fill="none" stroke="#56645a" stroke-width="0.8"/>`
    + BULBS.map(([x]) => `<rect x="${x - 0.6}" y="3.2" width="1.2" height="1.4" fill="#56645a"/>`).join('')
    + `</svg>`,
);
/** Bulbs 0..4 in three groups: {0, 3}, {1, 4}, {2}. */
export const BULB_GROUPS = 3;
export const bulbGroupTile = (group: number, alt: boolean) => svgUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="10" viewBox="0 0 160 10">`
    + `<defs><filter id="g" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="1.4"/></filter></defs>`
    + BULBS.map(([x, c], i) => {
        if (i % BULB_GROUPS !== group) return '';
        const color = alt ? ALT_COLORS[i] : c;
        return `<circle cx="${x}" cy="6.2" r="3.2" fill="${color}" opacity="0.7" filter="url(#g)"/><ellipse cx="${x}" cy="6.2" rx="1.6" ry="2.1" fill="${color}"/>`;
    }).join('')
    + `</svg>`,
);

// A thin, uneven snow cap that tiles seamlessly (both ends at the same height).
export const SNOW_CAP_TILE = svgUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="10" viewBox="0 0 240 10">`
    + `<path d="M0 10 V6 C14 8 22 3 30 5 C40 7 48 4 58 3.5 C70 3 76 6 88 6 C100 6 104 3 116 3 C128 3 134 5.5 146 5.5 C158 5.5 162 2.5 176 3 C190 3.5 194 6.5 206 6 C218 5.5 226 4 240 6 V10 Z" fill="#eef4f7"/>`
    + `<rect x="0" y="8.4" width="240" height="1.6" fill="#c3d3da"/>`
    + `</svg>`,
);
