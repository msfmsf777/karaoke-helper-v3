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

/** A holly sprig with three berries and a small gold bell tucked in front. */
export const HollyBellArt: React.FC<{ width: number; height: number; style?: React.CSSProperties; testId?: string }> = ({ width, height, style, testId }) => (
    <svg data-testid={testId} aria-hidden="true" width={width} height={height} viewBox="0 0 36 24" style={{ overflow: 'visible', ...style }}>
        <defs>
            <radialGradient id="kh-bell-gold" cx="0.38" cy="0.3" r="0.8">
                <stop offset="0" stopColor="#fff2c4" />
                <stop offset="0.4" stopColor="#f2c14e" />
                <stop offset="1" stopColor="#a8741c" />
            </radialGradient>
        </defs>
        <path d="M17 12 C13 5 6 3.5 1.5 6 C4.4 7.4 3.6 9.6 6.2 10.2 C4.6 12.2 5.8 13.8 8.4 13.6 C8.6 15.8 11 16.4 12.4 15 C13.8 16.6 16 15.4 17 12 Z" fill="#2c8a5b" />
        <path d="M19 12 C23 5 30 3.5 34.5 6 C31.6 7.4 32.4 9.6 29.8 10.2 C31.4 12.2 30.2 13.8 27.6 13.6 C27.4 15.8 25 16.4 23.6 15 C22.2 16.6 20 15.4 19 12 Z" fill="#257a50" />
        <path d="M5 7.4 C9 8 13 9.6 17 12 M31 7.4 C27 8 23 9.6 19 12" fill="none" stroke="#1f6a45" strokeWidth="0.6" />
        <circle cx="15.4" cy="14.6" r="2.4" fill="#d23a50" />
        <circle cx="20.6" cy="14.8" r="2.4" fill="#e0485f" />
        <circle cx="18" cy="11.6" r="2.4" fill="#c8384d" />
        <circle cx="17.3" cy="10.9" r="0.7" fill="#fff" opacity="0.6" />
        <g className="kh-xmas-bell">
            <path d="M18 15 C15.2 15 14.4 17.6 14.2 20 L13.4 21.4 H22.6 L21.8 20 C21.6 17.6 20.8 15 18 15 Z" fill="url(#kh-bell-gold)" stroke="#8a5d12" strokeWidth="0.4" />
            <circle cx="18" cy="22.2" r="1.1" fill="#c99a33" />
        </g>
    </svg>
);
