import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUserData } from '../contexts/UserDataContext';
import { christmasSeason, seasonLastDayLabel, withSeasonOff } from '../../shared/season';
import { useAppliedMotion, useShownSeasonDay } from '../theme/useShownSeason';
import { particlesAllowed, spawnParticles } from '../theme/particles';
import { ChristmasTreeArt, HollyBellArt } from './ChristmasArt';
import { BULB_GROUPS, SNOW_CAP_TILE, WIRE_TILE, bulbGroupTile } from './christmasTiles';

/**
 * Christmas decorations for the app window, shown only while the Christmas look is on. They never take clicks and
 * never change layout. Animations follow the Animations setting: Full moves, Reduced and Off keep them still.
 */

/**
 * Living lights along the bottom edge of the top bar, inside it. Each of three bulb groups twinkles at its own speed
 * and slowly fades between two colors (index.css); at Reduced or Off they stay steadily lit.
 */
export const TopBarLights: React.FC = () => {
    const band: React.CSSProperties = { position: 'absolute', left: 0, right: 0, bottom: 0, height: '10px', backgroundRepeat: 'repeat-x', backgroundSize: '160px 10px', pointerEvents: 'none' };
    return (
        <div aria-hidden="true" data-testid="christmas-lights">
            <div style={{ ...band, backgroundImage: WIRE_TILE }} />
            {Array.from({ length: BULB_GROUPS }, (_, group) => (
                <React.Fragment key={group}>
                    <div className={`kh-xmas-bulbs kh-xmas-bulbs-${group}`} style={{ ...band, backgroundImage: bulbGroupTile(group, false) }} />
                    <div className={`kh-xmas-bulbs-alt kh-xmas-bulbs-${group}`} style={{ ...band, backgroundImage: bulbGroupTile(group, true), opacity: 0 }} />
                </React.Fragment>
            ))}
        </div>
    );
};

const PLAYER_BAR_HEIGHT = 90;
const CAP_HEIGHT = 10;
/** How far the cap reaches down over the player bar's top edge. */
const CAP_OVERLAP = 4;
const FALL_HEIGHT = 110;

interface Flake { x: number; y: number; r: number; speed: number; phase: number; sway: number; settle: number }

/**
 * A few slow flakes falling, settling on the ground line and fading into it. Runs only while mounted (the callers
 * mount it at Full animations), and pauses while the window is hidden.
 */
const Snowfall: React.FC<{ height: number; ground: number; style?: React.CSSProperties }> = ({ height, ground, style }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return;
        let flakes: Flake[] = [];
        let width = 0;
        let frame = 0;
        let last = 0;
        const spawn = (f: Partial<Flake> = {}): Flake => ({
            x: Math.random() * width,
            y: -4 - Math.random() * 20,
            r: 0.8 + Math.random() * 1.4,
            speed: 7 + Math.random() * 9,
            phase: Math.random() * Math.PI * 2,
            sway: 4 + Math.random() * 8,
            settle: 0,
            ...f,
        });
        const resize = () => {
            const dpr = window.devicePixelRatio || 1;
            width = canvas.clientWidth;
            canvas.width = Math.round(width * dpr);
            canvas.height = Math.round(height * dpr);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            const count = Math.max(10, Math.min(28, Math.round(width / 60)));
            flakes = Array.from({ length: count }, () => spawn({ y: Math.random() * ground }));
        };
        const draw = (now: number) => {
            frame = requestAnimationFrame(draw);
            if (now - last < 33) return; // about 30 frames a second is plenty for slow snow
            const dt = Math.min(0.1, (now - (last || now)) / 1000);
            last = now;
            ctx.clearRect(0, 0, width, height);
            for (let i = 0; i < flakes.length; i++) {
                const f = flakes[i];
                if (f.y >= ground) {
                    f.settle += dt / 0.8; // fade into the snow cap
                    if (f.settle >= 1) { flakes[i] = spawn(); continue; }
                } else {
                    f.y += f.speed * dt;
                    f.phase += dt * 0.8;
                }
                const fadeIn = Math.min(1, (f.y + 4) / 24);
                const alpha = 0.85 * fadeIn * (1 - f.settle);
                if (alpha <= 0) continue;
                ctx.globalAlpha = alpha;
                ctx.fillStyle = '#f4f8fa';
                ctx.beginPath();
                ctx.arc(f.x + Math.sin(f.phase) * f.sway, Math.min(f.y, ground), f.r, 0, Math.PI * 2);
                ctx.fill();
            }
        };
        const start = () => { if (!frame && !document.hidden) { last = 0; frame = requestAnimationFrame(draw); } };
        const stop = () => { cancelAnimationFrame(frame); frame = 0; };
        const onVisibility = () => (document.hidden ? stop() : start());
        resize();
        start();
        window.addEventListener('resize', resize);
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            stop();
            window.removeEventListener('resize', resize);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [height, ground]);
    return <canvas ref={canvasRef} style={{ position: 'absolute', left: 0, right: 0, width: '100%', height, ...style }} />;
};

/** A small flat tree standing in the snow at the right end of the player bar. */
const SnowTree: React.FC = () => (
    <ChristmasTreeArt testId="christmas-tree" width={34} height={46} style={{ position: 'absolute', right: '22px', bottom: CAP_HEIGHT - 4 }} />
);

/** Snow settling on the player bar: a thin snow cap on its top edge, falling flakes, and a small tree. */
export const PlayerBarSnow: React.FC = () => {
    const motion = useAppliedMotion();
    return (
        <div
            aria-hidden="true"
            data-testid="christmas-snow"
            style={{ position: 'fixed', left: 0, right: 0, bottom: PLAYER_BAR_HEIGHT - CAP_OVERLAP, height: FALL_HEIGHT + CAP_HEIGHT, pointerEvents: 'none', zIndex: 101 }}
        >
            {motion === 'full' && <Snowfall height={FALL_HEIGHT} ground={FALL_HEIGHT - CAP_HEIGHT + 3} style={{ bottom: CAP_HEIGHT - 3 }} />}
            <SnowTree />
            <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: CAP_HEIGHT, backgroundImage: SNOW_CAP_TILE, backgroundRepeat: 'repeat-x', backgroundSize: '240px 10px', filter: 'drop-shadow(0 1px 1px rgba(0, 0, 0, 0.35))' }} />
        </div>
    );
};

const NOTICE_KEY = 'khelper_season_notice';
const GREETING_KEY = 'khelper_season_greeting';
const readKey = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const writeKey = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* may show again next start */ } };

/**
 * Once per season, a small note that the Christmas look turned itself on, with a one-click way to turn it off.
 * It never blocks anything and goes away for the season after either button. onDone runs once it has been seen.
 */
const ChristmasNotice: React.FC<{ onDone: () => void }> = ({ onDone }) => {
    const { t, i18n } = useTranslation();
    const { appearance, setAppearance } = useUserData();
    const season = christmasSeason(new Date());
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        if (!season) return;
        if (readKey(NOTICE_KEY) === season.key) { onDone(); return; }
        const timer = window.setTimeout(() => setVisible(true), 1500);
        return () => window.clearTimeout(timer);
    }, [season?.key]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!visible || !season) return null;
    const close = (turnOff: boolean) => {
        writeKey(NOTICE_KEY, season.key);
        setVisible(false);
        onDone();
        if (turnOff) {
            const seasonOff = withSeasonOff(appearance.seasonOff, season.key, true);
            setAppearance({ ...appearance, ...(seasonOff ? { seasonOff } : {}) });
        }
    };
    return (
        <div
            role="status"
            data-testid="christmas-notice"
            className="kh-dialog"
            style={{ position: 'fixed', right: '16px', bottom: PLAYER_BAR_HEIGHT + 64, zIndex: 150, width: '300px', padding: '22px 16px 14px', background: 'var(--n-2a2a2a)', border: '1px solid var(--n-3a3a3a)', color: 'var(--n-dddddd)', fontSize: '13px', lineHeight: 1.5 }}
        >
            <div>{t('settings.appearance.christmas.notice', { date: seasonLastDayLabel(season, i18n.language) })}</div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
                <button type="button" className="kh-btn kh-btn-quiet" style={{ padding: '6px 12px', fontSize: '13px' }} onClick={() => close(true)}>{t('settings.appearance.christmas.turnOff')}</button>
                <button type="button" className="kh-btn kh-btn-primary" style={{ padding: '6px 14px', fontSize: '13px', fontWeight: 600 }} onClick={() => close(false)}>{t('settings.appearance.christmas.keep')}</button>
            </div>
        </div>
    );
};

/** A small burst of snowflakes where the person clicks (Full animations only; text fields and sliders excluded). */
export const ClickSnow: React.FC = () => {
    useEffect(() => {
        const onClick = (event: MouseEvent) => {
            if (event.button !== 0 || event.detail === 0 || !particlesAllowed()) return;
            const target = event.target as Element | null;
            if (target?.closest?.('input:not([type=checkbox]):not([type=radio]):not([type=button]), textarea, select, [contenteditable="true"]')) return;
            spawnParticles('flake', event.clientX, event.clientY, 6);
        };
        window.addEventListener('click', onClick, { capture: true, passive: true });
        return () => window.removeEventListener('click', onClick, { capture: true });
    }, []);
    return null;
};

const GREETING_SCENE_HEIGHT = 168;

/** A quiet night scene: sky, a few stars, snowy hills, the tree with its star glowing, and two small gifts. */
const GreetingScene: React.FC = () => (
    <svg width="100%" height={GREETING_SCENE_HEIGHT} viewBox="0 0 380 168" preserveAspectRatio="xMidYMax slice" aria-hidden="true" style={{ display: 'block' }}>
        <defs>
            <linearGradient id="kh-greet-sky" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#0c1a12" />
                <stop offset="1" stopColor="#173826" />
            </linearGradient>
            <radialGradient id="kh-greet-glow" cx="0.5" cy="0.36" r="0.5">
                <stop offset="0" stopColor="#f2c14e" stopOpacity="0.22" />
                <stop offset="1" stopColor="#f2c14e" stopOpacity="0" />
            </radialGradient>
        </defs>
        <rect width="380" height="168" fill="url(#kh-greet-sky)" />
        <rect width="380" height="168" fill="url(#kh-greet-glow)" />
        <g className="kh-xmas-sky-stars" fill="#fff6dc">
            <circle cx="42" cy="28" r="1" /><circle cx="96" cy="54" r="0.8" /><circle cx="140" cy="20" r="1.1" />
            <circle cx="258" cy="30" r="0.9" /><circle cx="312" cy="58" r="1.1" /><circle cx="344" cy="22" r="0.8" />
        </g>
        <path d="M0 140 C60 126 110 134 170 132 C240 129 300 122 380 136 V168 H0 Z" fill="#dfe9ee" opacity="0.55" />
        <path d="M0 150 C70 140 140 146 200 144 C260 142 320 138 380 148 V168 H0 Z" fill="#eef4f7" />
        <g transform="translate(160 44) scale(1.75)"><ChristmasTreeArt width={34} height={46} /></g>
        <g transform="translate(222 124)">
            <rect x="0" y="6" width="22" height="18" rx="2" fill="#c8384d" />
            <rect x="9.5" y="6" width="3" height="18" fill="#f2c14e" />
            <rect x="0" y="5" width="22" height="5" rx="1.5" fill="#e0485f" />
            <path d="M11 5 C7 0 3 2 6 5 M11 5 C15 0 19 2 16 5" fill="none" stroke="#f2c14e" strokeWidth="1.4" strokeLinecap="round" />
        </g>
        <g transform="translate(132 132)">
            <rect x="0" y="4" width="18" height="13" rx="2" fill="#d9a63c" />
            <rect x="7.5" y="4" width="3" height="13" fill="#8f1f33" />
            <rect x="0" y="3" width="18" height="4" rx="1.5" fill="#f2c14e" />
        </g>
    </svg>
);

/**
 * On Dec 24 and 25, once a year: a small greeting card. It waits until nothing is playing and the season notice has
 * been seen, never shows in Stream Mode (the whole slot is hidden there), and closes with one button.
 */
const ChristmasGreeting: React.FC<{ ready: boolean }> = ({ ready }) => {
    const { t } = useTranslation();
    const day = useShownSeasonDay();
    const motion = useAppliedMotion();
    const season = christmasSeason(new Date());
    const [visible, setVisible] = useState(false);
    const buttonRef = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (!ready || day !== 'christmasday' || !season || visible) return;
        if (readKey(GREETING_KEY) === season.key) return;
        const timer = window.setTimeout(() => setVisible(true), 1200);
        return () => window.clearTimeout(timer);
    }, [ready, day, season?.key, visible]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => { if (visible) buttonRef.current?.focus(); }, [visible]);
    if (!visible || !season) return null;
    const close = () => { writeKey(GREETING_KEY, season.key); setVisible(false); };
    return (
        <div className="kh-backdrop" style={{ position: 'fixed', inset: 0, zIndex: 3000, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={close}>
            <div
                className="kh-dialog kh-greeting"
                role="dialog"
                aria-modal="true"
                aria-labelledby="kh-greeting-title"
                data-testid="christmas-greeting"
                onClick={(event) => event.stopPropagation()}
                onKeyDown={(event) => { if (event.key === 'Escape') close(); }}
                style={{ width: 380, overflow: 'hidden', background: 'var(--n-1e1e1e)', border: '1px solid rgba(242, 193, 78, 0.35)', color: 'var(--n-dddddd)', textAlign: 'center' }}
            >
                <div style={{ position: 'relative' }}>
                    <GreetingScene />
                    {motion === 'full' && <Snowfall height={GREETING_SCENE_HEIGHT} ground={GREETING_SCENE_HEIGHT - 14} style={{ top: 0 }} />}
                </div>
                <div style={{ padding: '18px 28px 24px' }}>
                    <div id="kh-greeting-title" style={{ fontSize: 24, fontWeight: 700, color: '#f2d27a', letterSpacing: 0.2 }}>{t('settings.appearance.christmas.greetingTitle')}</div>
                    <div style={{ marginTop: 8, fontSize: 13.5, lineHeight: 1.6, color: 'var(--n-cccccc)' }}>{t('settings.appearance.christmas.greetingBody')}</div>
                    <button ref={buttonRef} type="button" className="kh-btn kh-btn-primary" style={{ marginTop: 18, padding: '8px 22px', fontSize: 14, fontWeight: 600 }} onClick={close}>
                        {t('settings.appearance.christmas.greetingClose')}
                    </button>
                </div>
            </div>
        </div>
    );
};

/** Everything Christmas the main window shows besides the bars: click snow, the season notice and the greeting. */
export const ChristmasApp: React.FC<{ playing?: boolean }> = ({ playing = false }) => {
    const [noticeDone, setNoticeDone] = useState(false);
    return (
        <>
            <ClickSnow />
            <ChristmasNotice onDone={() => setNoticeDone(true)} />
            <ChristmasGreeting ready={noticeDone && !playing} />
        </>
    );
};

/** A gold glass ornament, for album art when a song has none (player bar and mini player). */
export const OrnamentArt: React.FC<{ size: number }> = ({ size }) => (
    <svg data-testid="christmas-ornament" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
        <defs>
            <radialGradient id="kh-orn-gold" cx="0.36" cy="0.34" r="0.75">
                <stop offset="0" stopColor="#fff2c4" />
                <stop offset="0.35" stopColor="#f2c14e" />
                <stop offset="1" stopColor="#9a6a17" />
            </radialGradient>
        </defs>
        <path d="M12 1.2 a1.6 1.6 0 1 1 0.01 0" fill="none" stroke="#c9b27a" strokeWidth="0.9" />
        <rect x="9.6" y="3.6" width="4.8" height="2.6" rx="0.6" fill="#b8bfbb" />
        <circle cx="12" cy="14.2" r="8.4" fill="url(#kh-orn-gold)" />
        <path d="M4.2 12.6 C8 14.6 16 14.6 19.8 12.6" fill="none" stroke="#8f1f33" strokeWidth="1.3" opacity="0.75" />
        <ellipse cx="9" cy="10.6" rx="2" ry="1.2" fill="#ffffff" opacity="0.55" transform="rotate(-30 9 10.6)" />
    </svg>
);

/**
 * Gold sparks on the seek bar's bauble (Full animations only): a pair while it is dragged, and one now and then while
 * a song plays. All of it goes through the shared particle layer, which is idle between sparks.
 */
export const SeekSparkle: React.FC<{ input: HTMLInputElement | null; playing: boolean }> = ({ input, playing }) => {
    useEffect(() => {
        if (!input) return;
        const at = () => {
            const rect = input.getBoundingClientRect();
            const max = Number(input.max) || 1;
            const ratio = Math.min(1, Math.max(0, Number(input.value) / max));
            return { x: rect.left + 6.5 + ratio * (rect.width - 13), y: rect.top + rect.height / 2 };
        };
        let last = 0;
        const onInput = () => {
            const now = performance.now();
            if (now - last < 60) return;
            last = now;
            const { x, y } = at();
            spawnParticles('spark', x, y, 2);
        };
        input.addEventListener('input', onInput);
        const timer = playing ? window.setInterval(() => { const { x, y } = at(); spawnParticles('spark', x, y, 1); }, 1500) : 0;
        return () => { input.removeEventListener('input', onInput); window.clearInterval(timer); };
    }, [input, playing]);
    return null;
};

/** The mini player's Christmas touch: a holly sprig with a little gold bell on its top-right shoulder, and click snow. */
export const MiniPlayerSnow: React.FC = () => (
    <>
        <ClickSnow />
        <HollyBellArt testId="christmas-mini-holly" width={36} height={24} style={{ position: 'absolute', right: 58, top: -13, pointerEvents: 'none', zIndex: 2, filter: 'drop-shadow(0 1px 1.5px rgba(0, 0, 0, 0.45))' }} />
    </>
);
