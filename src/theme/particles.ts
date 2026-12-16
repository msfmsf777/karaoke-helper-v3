/**
 * One small particle layer per window, for short decorative bursts (click snowflakes, gold sparks). Seasons and any
 * future animation reuse it instead of drawing their own canvas.
 *
 * Cost rules: the canvas is created on the first burst and draws only while particles are alive (no idle loop), at
 * about 30 frames a second, clearing only the area it drew. Nothing spawns unless animations are at Full
 * (html[data-motion='full']) and the window is visible, and at most MAX_PARTICLES live at once.
 */

export interface Particle {
    kind: string;
    x: number;
    y: number;
    /** Pixels per second. */
    vx: number;
    vy: number;
    /** Milliseconds lived, and the lifetime. */
    age: number;
    life: number;
    size: number;
    rotation: number;
    spin: number;
    color: string;
}

export interface ParticleKind {
    /** Fills in a new particle's motion, size and look; x and y are already set. */
    init: (p: Particle, random: () => number) => void;
    /** Pixels per second squared, downwards. */
    gravity: number;
    /** Draws one particle; t runs from 0 (born) to 1 (gone). */
    draw: (ctx: CanvasRenderingContext2D, p: Particle, t: number) => void;
}

export const MAX_PARTICLES = 80;
const FRAME_MS = 33;

const kinds = new Map<string, ParticleKind>();

/** Adds a kind of particle that spawnParticles can make. */
export function registerParticleKind(name: string, kind: ParticleKind): void {
    kinds.set(name, kind);
}

/** Moves every particle on by dtMs and drops the ones whose time is up. Pure apart from mutating the particles. */
export function stepParticles(list: Particle[], dtMs: number): Particle[] {
    const dt = dtMs / 1000;
    const alive: Particle[] = [];
    for (const p of list) {
        p.age += dtMs;
        if (p.age >= p.life) continue;
        p.vy += (kinds.get(p.kind)?.gravity ?? 0) * dt;
        p.vx *= 1 - Math.min(1, 1.6 * dt);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rotation += p.spin * dt;
        alive.push(p);
    }
    return alive;
}

/** Adds particles, dropping the oldest beyond MAX_PARTICLES. */
export function addParticles(list: Particle[], made: Particle[]): Particle[] {
    const next = list.concat(made);
    return next.length > MAX_PARTICLES ? next.slice(next.length - MAX_PARTICLES) : next;
}

/** Makes `count` particles of a kind at a point (none for an unknown kind). */
export function makeParticles(kind: string, x: number, y: number, count: number, random: () => number = Math.random): Particle[] {
    const def = kinds.get(kind);
    if (!def) return [];
    return Array.from({ length: count }, () => {
        const p: Particle = { kind, x, y, vx: 0, vy: 0, age: 0, life: 600, size: 3, rotation: 0, spin: 0, color: '#ffffff' };
        def.init(p, random);
        return p;
    });
}

/** Whether bursts may show in this window now: animations at Full and the window visible. */
export const particlesAllowed = (): boolean =>
    typeof document !== 'undefined' && document.documentElement.dataset.motion === 'full' && !document.hidden;

let particles: Particle[] = [];
let canvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let frame = 0;
let lastTime = 0;
let lastDrawn = 0;
let dirty: { x0: number; y0: number; x1: number; y1: number } | null = null;

function ensureCanvas(): CanvasRenderingContext2D | null {
    if (ctx && canvas?.isConnected) return ctx;
    canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.dataset.testid = 'particles';
    canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483000;';
    document.body.appendChild(canvas);
    const resize = () => {
        if (!canvas || !ctx) return;
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.round(window.innerWidth * dpr);
        canvas.height = Math.round(window.innerHeight * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        dirty = null;
    };
    ctx = canvas.getContext('2d');
    window.addEventListener('resize', resize);
    resize();
    return ctx;
}

function setCount(n: number) {
    if (canvas) canvas.dataset.particles = String(n);
}

function tick(now: number) {
    frame = 0;
    if (!ctx) return;
    const dt = lastTime ? Math.min(100, now - lastTime) : FRAME_MS;
    if (dt < FRAME_MS - 2 && particles.length) {
        frame = requestAnimationFrame(tick);
        return;
    }
    lastTime = now;
    particles = document.hidden ? [] : stepParticles(particles, dt);
    if (dirty) ctx.clearRect(dirty.x0, dirty.y0, dirty.x1 - dirty.x0, dirty.y1 - dirty.y0);
    dirty = null;
    for (const p of particles) {
        const def = kinds.get(p.kind);
        if (!def) continue;
        ctx.save();
        def.draw(ctx, p, p.age / p.life);
        ctx.restore();
        const r = p.size * 2 + 8;
        dirty = dirty
            ? { x0: Math.min(dirty.x0, p.x - r), y0: Math.min(dirty.y0, p.y - r), x1: Math.max(dirty.x1, p.x + r), y1: Math.max(dirty.y1, p.y + r) }
            : { x0: p.x - r, y0: p.y - r, x1: p.x + r, y1: p.y + r };
    }
    if (particles.length !== lastDrawn) setCount(particles.length);
    lastDrawn = particles.length;
    if (particles.length) frame = requestAnimationFrame(tick);
    else lastTime = 0;
}

/** Shows a short burst at a point (window coordinates). Does nothing below Full animations or while hidden. */
export function spawnParticles(kind: string, x: number, y: number, count: number): void {
    if (!particlesAllowed() || !kinds.has(kind)) return;
    if (!ensureCanvas()) return;
    particles = addParticles(particles, makeParticles(kind, x, y, count));
    setCount(particles.length);
    if (!frame) frame = requestAnimationFrame(tick);
}

// --- Built-in kinds ---

/** A tiny six-armed snowflake that pops out, drifts down and fades. */
registerParticleKind('flake', {
    gravity: 150,
    init: (p, random) => {
        const angle = -Math.PI / 2 + (random() - 0.5) * 2.2;
        const speed = 50 + random() * 70;
        p.vx = Math.cos(angle) * speed;
        p.vy = Math.sin(angle) * speed;
        p.life = 520 + random() * 260;
        p.size = 2.2 + random() * 1.6;
        p.rotation = random() * Math.PI;
        p.spin = (random() - 0.5) * 4;
        p.color = '#ffffff';
    },
    draw: (ctx, p, t) => {
        ctx.globalAlpha = 0.9 * (1 - t * t);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 1;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
            const a = (i * Math.PI) / 3;
            ctx.moveTo(-Math.cos(a) * p.size, -Math.sin(a) * p.size);
            ctx.lineTo(Math.cos(a) * p.size, Math.sin(a) * p.size);
        }
        ctx.stroke();
    },
});

/** A small four-pointed gold glint that rises a little and fades. */
registerParticleKind('spark', {
    gravity: 40,
    init: (p, random) => {
        p.vx = (random() - 0.5) * 50;
        p.vy = -15 - random() * 30;
        p.life = 480 + random() * 320;
        p.size = 1.6 + random() * 1.4;
        p.color = random() < 0.3 ? '#fff4cf' : '#f2c14e';
    },
    draw: (ctx, p, t) => {
        // Grows in quickly, then fades out.
        const grow = Math.min(1, t * 5);
        const s = p.size * grow * (1 - t * 0.4);
        ctx.globalAlpha = 1 - t;
        ctx.translate(p.x, p.y);
        ctx.fillStyle = p.color;
        ctx.shadowColor = 'rgba(242, 193, 78, 0.9)';
        ctx.shadowBlur = 4;
        ctx.beginPath();
        ctx.moveTo(0, -s * 2);
        ctx.quadraticCurveTo(0, 0, s * 2, 0);
        ctx.quadraticCurveTo(0, 0, 0, s * 2);
        ctx.quadraticCurveTo(0, 0, -s * 2, 0);
        ctx.quadraticCurveTo(0, 0, 0, -s * 2);
        ctx.fill();
    },
});
