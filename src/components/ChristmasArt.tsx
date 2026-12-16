import React from 'react';
import { TREE_SIZE } from './christmasTiles';

/** Christmas drawings shared by the app window and the overlays. All drawn for KHelper, no outside artwork. */

/** A small flat tree: three pine tiers, a gold garland, five baubles and a star. */
export const ChristmasTreeArt: React.FC<{ width: number; height: number; style?: React.CSSProperties; testId?: string }> = ({ width, height, style, testId }) => (
    <svg data-testid={testId} aria-hidden="true" width={width} height={height} viewBox={`0 0 ${TREE_SIZE.width} ${TREE_SIZE.height}`} style={{ overflow: 'visible', ...style }}>
        <rect x="15" y="38" width="4" height="6" rx="1" fill="#6b4a2f" />
        <path d="M17 18 L30 39 H4 Z" fill="#1f6a45" stroke="#1f6a45" strokeWidth="2" strokeLinejoin="round" />
        <path d="M17 11 L27 29 H7 Z" fill="#257a50" stroke="#257a50" strokeWidth="2" strokeLinejoin="round" />
        <path d="M17 5 L24 19 H10 Z" fill="#2c8a5b" stroke="#2c8a5b" strokeWidth="2" strokeLinejoin="round" />
        <path d="M8 31.5 Q15 34.5 25.5 28.5" fill="none" stroke="#f2c14e" strokeWidth="0.9" strokeLinecap="round" opacity="0.85" />
        <path d="M10.5 22.5 Q16 25 23 20.5" fill="none" stroke="#f2c14e" strokeWidth="0.9" strokeLinecap="round" opacity="0.85" />
        <g className="kh-xmas-baubles">
            <circle cx="12" cy="33" r="1.7" fill="#e0485f" />
            <circle cx="22.5" cy="34.5" r="1.7" fill="#f2c14e" />
            <circle cx="18" cy="26" r="1.6" fill="#fff1d6" />
            <circle cx="12.5" cy="22" r="1.5" fill="#f2c14e" />
            <circle cx="21" cy="17" r="1.4" fill="#e0485f" />
        </g>
        <path className="kh-xmas-star" d="M17 0.2 L18.3 3.3 L21.6 3.5 L19.1 5.6 L19.9 8.8 L17 7.1 L14.1 8.8 L14.9 5.6 L12.4 3.5 L15.7 3.3 Z" fill="#f2c14e" style={{ filter: 'drop-shadow(0 0 2px rgba(242, 193, 78, 0.8))' }} />
    </svg>
);
