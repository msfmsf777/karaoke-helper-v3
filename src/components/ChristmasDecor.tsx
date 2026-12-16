import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUserData } from '../contexts/UserDataContext';
import { christmasSeason, seasonLastDayLabel, withSeasonOff } from '../../shared/season';
import { useAppliedMotion, useShownSeason } from '../theme/useShownSeason';
import { ChristmasTreeArt } from './ChristmasArt';
import { GLOW_TILE, LIGHTS_TILE, svgUrl } from './christmasTiles';

/**
 * Christmas decorations for the app window, shown only while the Christmas look is on. They never take clicks and
 * never change layout. Animations follow the Animations setting: Full moves, Reduced and Off keep them still.
 */

/** Lights along the bottom edge of the top bar, inside it. */
export const TopBarLights: React.FC = () => {
    const season = useShownSeason();
    if (season !== 'christmas') return null;
    const band: React.CSSProperties = { position: 'absolute', left: 0, right: 0, bottom: 0, height: '10px', backgroundRepeat: 'repeat-x', backgroundSize: '160px 10px', pointerEvents: 'none' };
    return (
        <div aria-hidden="true" data-testid="christmas-lights">
            <div style={{ ...band, backgroundImage: GLOW_TILE }} className="kh-xmas-glow" />
            <div style={{ ...band, backgroundImage: LIGHTS_TILE }} />
        </div>
    );
};

// A thin, uneven snow cap that tiles seamlessly (both ends at the same height).
const SNOW_CAP_TILE = svgUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="10" viewBox="0 0 240 10">`
    + `<path d="M0 10 V6 C14 8 22 3 30 5 C40 7 48 4 58 3.5 C70 3 76 6 88 6 C100 6 104 3 116 3 C128 3 134 5.5 146 5.5 C158 5.5 162 2.5 176 3 C190 3.5 194 6.5 206 6 C218 5.5 226 4 240 6 V10 Z" fill="#eef4f7"/>`
    + `<rect x="0" y="8.4" width="240" height="1.6" fill="#c3d3da"/>`
    + `</svg>`,
);

const PLAYER_BAR_HEIGHT = 90;
const CAP_HEIGHT = 10;
/** How far the cap reaches down over the player bar's top edge. */
const CAP_OVERLAP = 4;
const FALL_HEIGHT = 110;

interface Flake { x: number; y: number; r: number; speed: number; phase: number; sway: number; settle: number }

/** A few slow flakes falling onto the player bar. Runs only at Full animations, while the window is visible. */
const Snowfall: React.FC = () => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return;
        let flakes: Flake[] = [];
        let width = 0;
        let frame = 0;
        let last = 0;
        const height = FALL_HEIGHT;
        const ground = height - CAP_HEIGHT + 3;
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
    }, []);
    return <canvas ref={canvasRef} style={{ position: 'absolute', left: 0, right: 0, bottom: CAP_HEIGHT - 3, width: '100%', height: FALL_HEIGHT }} />;
};

/** A small flat tree standing in the snow at the right end of the player bar. */
const SnowTree: React.FC = () => (
    <ChristmasTreeArt testId="christmas-tree" width={34} height={46} style={{ position: 'absolute', right: '22px', bottom: CAP_HEIGHT - 4 }} />
);

/** Snow settling on the player bar: a thin snow cap on its top edge, falling flakes, and a small tree. */
export const PlayerBarSnow: React.FC = () => {
    const season = useShownSeason();
    const motion = useAppliedMotion();
    if (season !== 'christmas') return null;
    return (
        <div
            aria-hidden="true"
            data-testid="christmas-snow"
            style={{ position: 'fixed', left: 0, right: 0, bottom: PLAYER_BAR_HEIGHT - CAP_OVERLAP, height: FALL_HEIGHT + CAP_HEIGHT, pointerEvents: 'none', zIndex: 101 }}
        >
            {motion === 'full' && <Snowfall />}
            <SnowTree />
            <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: CAP_HEIGHT, backgroundImage: SNOW_CAP_TILE, backgroundRepeat: 'repeat-x', backgroundSize: '240px 10px', filter: 'drop-shadow(0 1px 1px rgba(0, 0, 0, 0.35))' }} />
        </div>
    );
};

const NOTICE_KEY = 'khelper_season_notice';

/**
 * Once per season, a small note that the Christmas look turned itself on, with a one-click way to turn it off.
 * It never blocks anything and goes away for the season after either button.
 */
export const ChristmasNotice: React.FC = () => {
    const { t, i18n } = useTranslation();
    const { appearance, setAppearance } = useUserData();
    const shown = useShownSeason() === 'christmas';
    const season = christmasSeason(new Date());
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        if (!shown || !season) return;
        let seen: string | null = null;
        try { seen = localStorage.getItem(NOTICE_KEY); } catch { /* storage blocked: show it */ }
        if (seen === season.key) return;
        const timer = window.setTimeout(() => setVisible(true), 1500);
        return () => window.clearTimeout(timer);
    }, [shown, season?.key]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!visible || !season) return null;
    const close = (turnOff: boolean) => {
        try { localStorage.setItem(NOTICE_KEY, season.key); } catch { /* the note may show again next start */ }
        setVisible(false);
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
            style={{ position: 'fixed', right: '16px', bottom: PLAYER_BAR_HEIGHT + 64, zIndex: 150, width: '300px', padding: '14px 16px', background: 'var(--n-2a2a2a)', border: '1px solid var(--n-3a3a3a)', color: 'var(--n-dddddd)', fontSize: '13px', lineHeight: 1.5 }}
        >
            <div>{t('settings.appearance.christmas.notice', { date: seasonLastDayLabel(season, i18n.language) })}</div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '12px' }}>
                <button type="button" className="kh-btn kh-btn-quiet" style={{ padding: '6px 12px', fontSize: '13px' }} onClick={() => close(true)}>{t('settings.appearance.christmas.turnOff')}</button>
                <button type="button" className="kh-btn kh-btn-primary" style={{ padding: '6px 14px', fontSize: '13px', fontWeight: 600 }} onClick={() => close(false)}>{t('settings.appearance.christmas.keep')}</button>
            </div>
        </div>
    );
};
