import { useSyncExternalStore } from 'react';
import { NativeAudioPlayer } from './NativeAudioPlayer';
import { resolveOutputGains } from './outputRouting';
import { calculateNormGain, getTargetLufs, type LoudnessPreset } from './loudness';
import { getSeparatedSongPaths } from '../library/songLibrary';
import type { SongMeta } from '../../shared/songTypes';
import {
  DEFAULT_BGM_BUFFER_SEC,
  DEFAULT_BGM_FADE_MS,
  pickNextBgmTrackId,
  type BgmSettings,
} from '../../shared/bgm';

export interface BgmRuntimeState {
  currentSongId: string | null;
  upcomingSongId: string | null;
  isPlaying: boolean;
  isPausedByUser: boolean;
  isLoading: boolean;
  currentTime: number;
  duration: number;
}

export interface BgmPlaybackContext {
  settings: BgmSettings;
  pool: SongMeta[];
  baseInstrVolume: number;
  streamDeviceId: string | null;
  headphoneDeviceId: string | null;
  isStreamEnabled: boolean;
  outputDevices: readonly MediaDeviceInfo[];
  normalizationEnabled: boolean;
  targetLoudnessPreset: LoudnessPreset;
  targetLoudnessCustom: number;
}

const FADE_IN_MS = DEFAULT_BGM_FADE_MS;
const FADE_OUT_MS = DEFAULT_BGM_FADE_MS;
const NEAR_END_MARGIN_SEC = 3.0;

function toFileUrl(filePath: string): string {
  if (
    filePath.startsWith('file://')
    || filePath.startsWith('http://')
    || filePath.startsWith('https://')
    || filePath.startsWith('blob:')
  ) {
    return filePath;
  }
  const normalized = filePath.replace(/\\/g, '/');
  return `file:///${encodeURI(normalized.startsWith('/') ? normalized.slice(1) : normalized)}`;
}

/**
 * Independent lightweight controller for Stream Mode Intermission BGM.
 * Keeps singing playback, OBS overlays, and main transport state completely untouched.
 */
class BgmController {
  private readonly streamPlayer = new NativeAudioPlayer('stream');
  private readonly headphonePlayer = new NativeAudioPlayer('headphone');
  private readonly customPlayer = new NativeAudioPlayer('stream');

  private state: BgmRuntimeState = {
    currentSongId: null,
    upcomingSongId: null,
    isPlaying: false,
    isPausedByUser: false,
    isLoading: false,
    currentTime: 0,
    duration: 0,
  };

  private subscribers = new Set<() => void>();
  private resumePositions = new Map<string, number>();
  private latestContext: BgmPlaybackContext | null = null;
  private activeSong: SongMeta | null = null;
  private stagedSongId: string | null = null;
  private preselectedNextId: string | null = null;
  private lastStreamDeviceId: string | null | undefined = undefined;
  private lastHeadphoneDeviceId: string | null | undefined = undefined;
  private lastCustomDeviceId: string | null | undefined = undefined;

  private loadToken = 0;
  private transitionToken = 0;
  private handoffToken = 0;
  private bufferTimer: ReturnType<typeof setTimeout> | null = null;
  private resolveBufferWaiter: ((completed: boolean) => void) | null = null;
  private handoffPromise: Promise<void> | null = null;
  private isFadingOut = false;
  private fadeMultiplier = 0;
  private fadeRafId: number | null = null;
  private monitorRafId: number | null = null;
  private handlingEnd = false;
  private trackedIntermissionPlayback = false;
  private lastPoolKey = '';
  private lastOrderMode: BgmSettings['order'] = 'random';

  constructor() {
    const handleTrackEnded = () => {
      if (this.handlingEnd) return;
      this.handlingEnd = true;
      void this.onTrackFinished().finally(() => {
        this.handlingEnd = false;
      });
    };

    this.streamPlayer.onEnded = () => {
      if (this.getPrimaryCompletionPlayer() === this.streamPlayer) handleTrackEnded();
    };
    this.headphonePlayer.onEnded = () => {
      if (this.getPrimaryCompletionPlayer() === this.headphonePlayer) handleTrackEnded();
    };
    this.customPlayer.onEnded = () => {
      if (this.getPrimaryCompletionPlayer() === this.customPlayer) handleTrackEnded();
    };
  }

  getSnapshot = (): BgmRuntimeState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.subscribers.add(listener);
    return () => this.subscribers.delete(listener);
  };

  private emit(): void {
    this.subscribers.forEach((cb) => cb());
  }

  private setState(patch: Partial<BgmRuntimeState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private getEffectiveBounds(song: SongMeta, rawDuration: number): { start: number; end: number } {
    const start = Math.max(0, song.trimStart ?? 0);
    const fallbackEnd = rawDuration > 0 ? rawDuration : (song.duration ?? 0);
    const end = song.trimEnd !== undefined && song.trimEnd > start ? song.trimEnd : fallbackEnd;
    return { start, end };
  }

  private getPrimaryPlayer(): NativeAudioPlayer {
    const ctx = this.latestContext;
    if (ctx?.settings.outputRoute === 'custom') return this.customPlayer;
    if (ctx?.settings.outputRoute === 'stream') return this.streamPlayer;
    return this.headphonePlayer;
  }

  private getPrimaryCompletionPlayer(): NativeAudioPlayer {
    const ctx = this.latestContext;
    if (!ctx) return this.headphonePlayer;
    if (ctx.settings.outputRoute === 'custom') return this.customPlayer;
    const gains = this.computeRouteGains(ctx);
    if (gains.headphone > 0) return this.headphonePlayer;
    if (gains.stream > 0) return this.streamPlayer;
    return this.headphonePlayer;
  }

  private computeRouteGains(ctx: BgmPlaybackContext): { stream: number; headphone: number; custom: number } {
    const { outputRoute } = ctx.settings;
    if (outputRoute === 'custom') {
      return { stream: 0, headphone: 0, custom: 1 };
    }
    if (outputRoute === 'stream') {
      return { stream: 1, headphone: 0, custom: 0 };
    }
    if (outputRoute === 'headphone') {
      return { stream: 0, headphone: 1, custom: 0 };
    }

    const resolved = resolveOutputGains({
      streamDeviceId: ctx.streamDeviceId,
      headphoneDeviceId: ctx.headphoneDeviceId,
      streamOutputGain: ctx.isStreamEnabled ? 1 : 0,
      headphoneOutputGain: 1,
      outputDevices: ctx.outputDevices,
    });
    return { stream: resolved.stream, headphone: resolved.headphone, custom: 0 };
  }

  private async syncDevices(ctx: BgmPlaybackContext): Promise<void> {
    if (this.lastStreamDeviceId !== ctx.streamDeviceId) {
      this.lastStreamDeviceId = ctx.streamDeviceId;
      await this.streamPlayer.setSinkId(ctx.streamDeviceId);
    }
    if (this.lastHeadphoneDeviceId !== ctx.headphoneDeviceId) {
      this.lastHeadphoneDeviceId = ctx.headphoneDeviceId;
      await this.headphonePlayer.setSinkId(ctx.headphoneDeviceId);
    }
    const targetCustomId = ctx.settings.customDeviceId ?? '';
    if (this.lastCustomDeviceId !== targetCustomId) {
      this.lastCustomDeviceId = targetCustomId;
      await this.customPlayer.setSinkId(targetCustomId || null);
    }
  }

  private applyEffectiveVolumes(): void {
    const ctx = this.latestContext;
    if (!ctx) return;

    const targetLufs = getTargetLufs(ctx.targetLoudnessPreset, ctx.targetLoudnessCustom);
    const normGain = calculateNormGain(this.activeSong?.loudness_lufs, targetLufs, ctx.normalizationEnabled);
    const baseLevel = Math.min(1, Math.max(0, ctx.settings.volumeRatio * ctx.baseInstrVolume * normGain));
    const gains = this.computeRouteGains(ctx);

    this.streamPlayer.setVolume(Math.min(1, baseLevel * gains.stream * this.fadeMultiplier));
    this.headphonePlayer.setVolume(Math.min(1, baseLevel * gains.headphone * this.fadeMultiplier));
    this.customPlayer.setVolume(Math.min(1, baseLevel * gains.custom * this.fadeMultiplier));
  }

  private cancelFade(): void {
    if (this.fadeRafId !== null) {
      cancelAnimationFrame(this.fadeRafId);
      this.fadeRafId = null;
    }
  }

  private animateFade(target: number, durationMs: number): Promise<void> {
    this.cancelFade();
    const startVal = this.fadeMultiplier;
    if (durationMs <= 0 || Math.abs(target - startVal) < 0.005) {
      this.fadeMultiplier = target;
      this.applyEffectiveVolumes();
      return Promise.resolve();
    }

    return new Promise<void>((resolve) => {
      const startTime = performance.now();
      const step = (now: number) => {
        const elapsed = now - startTime;
        const progress = Math.min(1, Math.max(0, elapsed / durationMs));
        this.fadeMultiplier = startVal + (target - startVal) * progress;
        this.applyEffectiveVolumes();
        if (progress < 1) {
          this.fadeRafId = requestAnimationFrame(step);
        } else {
          this.fadeRafId = null;
          resolve();
        }
      };
      this.fadeRafId = requestAnimationFrame(step);
    });
  }

  private cancelPendingTransition(): number {
    if (this.bufferTimer !== null) {
      clearTimeout(this.bufferTimer);
      this.bufferTimer = null;
    }
    if (this.resolveBufferWaiter) {
      const resolve = this.resolveBufferWaiter;
      this.resolveBufferWaiter = null;
      resolve(false);
    }
    this.transitionToken += 1;
    return this.transitionToken;
  }

  private waitDelayMs(ms: number, token: number): Promise<boolean> {
    if (ms <= 0) return Promise.resolve(token === this.transitionToken);
    if (this.bufferTimer !== null) {
      clearTimeout(this.bufferTimer);
      this.bufferTimer = null;
    }
    if (this.resolveBufferWaiter) {
      const prevResolve = this.resolveBufferWaiter;
      this.resolveBufferWaiter = null;
      prevResolve(false);
    }

    return new Promise<boolean>((resolve) => {
      this.resolveBufferWaiter = resolve;
      this.bufferTimer = setTimeout(() => {
        this.bufferTimer = null;
        if (this.resolveBufferWaiter === resolve) {
          this.resolveBufferWaiter = null;
        }
        resolve(token === this.transitionToken);
      }, ms);
    });
  }

  private resolveUpcomingSongId(ctx: BgmPlaybackContext, excludeSongId?: string | null): string | null {
    const { settings, pool } = ctx;
    if (pool.length === 0) return null;

    if (this.stagedSongId && pool.some((s) => s.id === this.stagedSongId)) {
      return this.stagedSongId;
    }

    const currentId = excludeSongId !== undefined ? excludeSongId : this.state.currentSongId;
    if (settings.resumeBehavior === 'resume_position' && currentId) {
      const prevSong = pool.find((s) => s.id === currentId);
      if (prevSong) {
        const saved = this.resumePositions.get(prevSong.id);
        const start = prevSong.trimStart ?? 0;
        const end = prevSong.trimEnd ?? prevSong.duration ?? 0;
        if (saved !== undefined && saved >= start && (end <= 0 || end - saved >= NEAR_END_MARGIN_SEC)) {
          return prevSong.id;
        }
      }
    } else if (settings.resumeBehavior === 'restart_track' && currentId) {
      if (pool.some((s) => s.id === currentId)) {
        return currentId;
      }
    }

    if (
      this.preselectedNextId
      && pool.some((s) => s.id === this.preselectedNextId)
      && (pool.length === 1 || settings.order === 'repeat_one' || this.preselectedNextId !== currentId)
    ) {
      return this.preselectedNextId;
    }

    const picked = pickNextBgmTrackId(pool, currentId, settings.order);
    this.preselectedNextId = picked;
    return picked;
  }

  private syncUpcomingState(ctx: BgmPlaybackContext): void {
    const nextUpcoming = this.state.isPlaying
      ? (this.state.currentSongId ?? this.resolveUpcomingSongId(ctx))
      : this.resolveUpcomingSongId(ctx);
    if (nextUpcoming !== this.state.upcomingSongId) {
      this.setState({ upcomingSongId: nextUpcoming });
    }
  }

  hasActivePlayback(): boolean {
    return this.state.isPlaying || this.state.isLoading || this.isFadingOut;
  }

  private startMonitorLoop(): void {
    this.stopMonitorLoop();
    const tick = () => {
      if (!this.state.isPlaying || !this.activeSong) {
        this.monitorRafId = null;
        return;
      }

      const primary = this.getPrimaryPlayer();
      const rawPos = primary.currentTime;
      const bounds = this.getEffectiveBounds(this.activeSong, primary.duration);
      const effectiveDuration = Math.max(0, bounds.end - bounds.start);
      const virtualPos = Math.max(0, rawPos - bounds.start);

      this.resumePositions.set(this.activeSong.id, rawPos);
      if (
        Math.abs(virtualPos - this.state.currentTime) >= 0.12
        || Math.abs(effectiveDuration - this.state.duration) >= 0.12
      ) {
        this.setState({ currentTime: virtualPos, duration: effectiveDuration });
      }

      const ctx = this.latestContext;
      if (ctx?.settings.bgmBgmFadeEnabled && !this.isFadingOut && this.fadeRafId === null) {
        const applyRepeatTransition = ctx.settings.bgmBgmFadeEnabled && ctx.settings.applyTransitionOnRepeat;
        const willLoopGaplessly = (ctx.settings.order === 'repeat_one' || ctx.pool.length <= 1) && !applyRepeatTransition;
        const fadeWindowSec = DEFAULT_BGM_FADE_MS / 1000;
        if (!willLoopGaplessly && bounds.end > bounds.start + fadeWindowSec + 0.3 && rawPos >= bounds.end - fadeWindowSec) {
          this.fadeMultiplier = Math.max(0, Math.min(1, (bounds.end - rawPos) / fadeWindowSec));
          this.applyEffectiveVolumes();
        }
      }

      if (bounds.end > bounds.start && rawPos >= bounds.end) {
        void this.onTrackFinished();
        return;
      }

      this.monitorRafId = requestAnimationFrame(tick);
    };
    this.monitorRafId = requestAnimationFrame(tick);
  }

  private stopMonitorLoop(): void {
    if (this.monitorRafId !== null) {
      cancelAnimationFrame(this.monitorRafId);
      this.monitorRafId = null;
    }
  }

  updateContext(ctx: BgmPlaybackContext): void {
    const prevMode = this.latestContext?.settings.mode;
    const prevRoute = this.latestContext?.settings.outputRoute;
    const prevCustomId = this.latestContext?.settings.customDeviceId;
    this.latestContext = ctx;

    if (this.activeSong) {
      const updatedActive = ctx.pool.find((s) => s.id === this.activeSong!.id);
      if (updatedActive) {
        this.activeSong = updatedActive;
      }
    }

    const nextPoolKey = ctx.pool.map((s) => s.id).join(',');
    if ((nextPoolKey !== this.lastPoolKey || ctx.settings.order !== this.lastOrderMode) && ctx.settings.order === 'order') {
      this.preselectedNextId = null;
    }
    this.lastPoolKey = nextPoolKey;
    this.lastOrderMode = ctx.settings.order;

    if (ctx.settings.mode === 'disabled') {
      if (prevMode !== 'disabled' || this.hasActivePlayback()) {
        void this.pauseImmediately();
      }
      return;
    }

    this.syncUpcomingState(ctx);
    void this.syncDevices(ctx).then(() => {
      this.applyEffectiveVolumes();
      if (
        this.state.isPlaying
        && !this.state.isLoading
        && (prevRoute !== ctx.settings.outputRoute || prevCustomId !== ctx.settings.customDeviceId)
      ) {
        this.haltPlayers(false);
        this.resumeLoadedPlayers();
      }
    });
    this.applyEffectiveVolumes();
  }

  async enterIntermission(ctx: BgmPlaybackContext): Promise<void> {
    const myTransitionToken = this.cancelPendingTransition();
    this.handoffToken += 1;
    this.handoffPromise = null;
    this.latestContext = ctx;
    await this.syncDevices(ctx);
    this.syncUpcomingState(ctx);
    if (ctx.settings.mode !== 'auto' || ctx.pool.length === 0) {
      return;
    }
    this.setState({ isPausedByUser: false });

    const bufferMs = Math.round(Math.max(0, ctx.settings.songBgmBufferSec * 1000));
    if (bufferMs > 0) {
      const ok = await this.waitDelayMs(bufferMs, myTransitionToken);
      if (!ok) return;
    }

    const liveCtx = this.latestContext ?? ctx;
    if (liveCtx.settings.mode !== 'auto' || liveCtx.pool.length === 0 || this.state.isPausedByUser) {
      return;
    }
    const enterFadeMs = liveCtx.settings.songBgmFadeEnabled ? FADE_IN_MS : 0;
    await this.startPlaybackFromContext(liveCtx, false, enterFadeMs);
  }

  beginExitHandoff(): Promise<void> {
    this.trackedIntermissionPlayback = false;
    if (this.handoffPromise) {
      return this.handoffPromise;
    }

    const wasPlaying = this.hasActivePlayback();
    const myTransitionToken = this.cancelPendingTransition();
    const myHandoffToken = ++this.handoffToken;
    this.loadToken += 1;
    this.saveCurrentPosition();
    this.stopMonitorLoop();

    if (!wasPlaying) {
      this.cancelFade();
      this.isFadingOut = false;
      this.fadeMultiplier = 0;
      this.haltPlayers(false);
      const nextUpcoming = this.latestContext ? this.resolveUpcomingSongId(this.latestContext) : this.state.upcomingSongId;
      this.setState({ isPlaying: false, isPausedByUser: false, isLoading: false, upcomingSongId: nextUpcoming });
      return Promise.resolve();
    }

    const settings = this.latestContext?.settings;
    const fadeOutMs = (settings?.songBgmFadeEnabled ?? true) ? FADE_OUT_MS : 0;
    const bufferMs = Math.round(Math.max(0, (settings?.songBgmBufferSec ?? DEFAULT_BGM_BUFFER_SEC) * 1000));

    const promise = (async () => {
      this.isFadingOut = true;
      await this.animateFade(0, fadeOutMs);
      this.isFadingOut = false;
      if (myHandoffToken !== this.handoffToken) return;
      this.haltPlayers(false);
      const nextUpcoming = this.latestContext ? this.resolveUpcomingSongId(this.latestContext) : this.state.upcomingSongId;
      this.setState({ isPlaying: false, isPausedByUser: false, isLoading: false, upcomingSongId: nextUpcoming });
      if (bufferMs > 0) {
        await this.waitDelayMs(bufferMs, myTransitionToken);
      }
    })().finally(() => {
      this.isFadingOut = false;
      if (this.handoffPromise === promise) {
        this.handoffPromise = null;
      }
    });

    this.handoffPromise = promise;
    return promise;
  }

  async exitIntermission(): Promise<void> {
    return this.beginExitHandoff();
  }

  async pauseImmediately(): Promise<void> {
    this.trackedIntermissionPlayback = false;
    this.cancelPendingTransition();
    this.handoffToken += 1;
    this.handoffPromise = null;
    this.loadToken += 1;
    this.saveCurrentPosition();
    this.stopMonitorLoop();
    this.cancelFade();
    this.isFadingOut = false;
    this.fadeMultiplier = 0;
    this.haltPlayers(false);
    const nextUpcoming = this.latestContext ? this.resolveUpcomingSongId(this.latestContext) : this.state.upcomingSongId;
    this.setState({ isPlaying: false, isLoading: false, upcomingSongId: nextUpcoming });
  }

  async togglePlayPause(ctx?: BgmPlaybackContext): Promise<void> {
    const resolved = ctx ?? this.latestContext;
    if (!resolved || resolved.settings.mode === 'disabled') return;
    this.latestContext = resolved;
    if (this.state.isLoading) return;

    this.cancelPendingTransition();

    if (this.state.isPlaying) {
      this.saveCurrentPosition();
      this.stopMonitorLoop();
      const fadeOutMs = resolved.settings.songBgmFadeEnabled ? FADE_OUT_MS : 0;
      this.isFadingOut = true;
      await this.animateFade(0, fadeOutMs);
      this.isFadingOut = false;
      this.haltPlayers(false);
      this.setState({ isPlaying: false, isPausedByUser: true });
      return;
    }

    if (resolved.pool.length === 0) return;
    this.setState({ isPausedByUser: false });

    const fadeInMs = resolved.settings.songBgmFadeEnabled ? 300 : 0;
    if (
      !this.stagedSongId
      && this.activeSong
      && resolved.pool.some((s) => s.id === this.activeSong!.id)
      && this.state.currentSongId === this.activeSong.id
    ) {
      await this.syncDevices(resolved);
      this.fadeMultiplier = fadeInMs > 0 ? 0 : 1;
      this.applyEffectiveVolumes();
      this.resumeLoadedPlayers();
      this.setState({ isPlaying: true, upcomingSongId: this.activeSong.id });
      this.trackBgmPlaybackOnce(resolved);
      this.startMonitorLoop();
      if (fadeInMs > 0) {
        await this.animateFade(1, fadeInMs);
      }
      return;
    }

    await this.startPlaybackFromContext(resolved, false, resolved.settings.songBgmFadeEnabled ? FADE_IN_MS : 0);
  }

  async selectTrack(songId: string, playNow: boolean, ctx?: BgmPlaybackContext): Promise<void> {
    const resolved = ctx ?? this.latestContext;
    if (!resolved || resolved.settings.mode === 'disabled') return;
    const targetSong = resolved.pool.find((s) => s.id === songId);
    if (!targetSong) return;

    this.stagedSongId = songId;
    this.preselectedNextId = songId;

    if (!playNow) {
      this.setState({ upcomingSongId: songId });
      return;
    }

    this.cancelPendingTransition();
    this.setState({ isPausedByUser: false, upcomingSongId: songId });

    if (this.state.isPlaying && resolved.settings.bgmBgmFadeEnabled) {
      this.stopMonitorLoop();
      this.isFadingOut = true;
      await this.animateFade(0, 300);
      this.isFadingOut = false;
    }

    const fadeInMs = resolved.settings.bgmBgmFadeEnabled ? FADE_IN_MS : 0;
    this.stagedSongId = null;
    this.preselectedNextId = null;
    await this.loadAndPlaySong(targetSong, resolved, targetSong.trimStart ?? 0, fadeInMs);
  }

  async skipNext(ctx?: BgmPlaybackContext): Promise<void> {
    const resolved = ctx ?? this.latestContext;
    if (!resolved || resolved.settings.mode === 'disabled') return;
    this.latestContext = resolved;
    if (resolved.pool.length === 0) return;
    this.cancelPendingTransition();
    await this.startPlaybackFromContext(resolved, true, resolved.settings.bgmBgmFadeEnabled ? FADE_IN_MS : 0);
  }

  /** Called when the active BGM playlist changes during active intermission playback. */
  async switchToActivePlaylist(ctx: BgmPlaybackContext): Promise<void> {
    this.latestContext = ctx;
    this.stagedSongId = null;
    this.preselectedNextId = null;
    if (ctx.settings.mode === 'disabled') {
      await this.pauseImmediately();
      return;
    }
    this.syncUpcomingState(ctx);
    if (!this.state.isPlaying) return;
    if (ctx.pool.length === 0) {
      await this.exitIntermission();
      return;
    }
    await this.startPlaybackFromContext(ctx, true, ctx.settings.songBgmFadeEnabled ? FADE_IN_MS : 0);
  }

  /** Ensures removed tracks don't keep playing if dropped from active playlist. */
  async reconcilePoolChange(ctx: BgmPlaybackContext): Promise<void> {
    this.latestContext = ctx;
    if (this.stagedSongId && !ctx.pool.some((s) => s.id === this.stagedSongId)) {
      this.stagedSongId = null;
    }
    if (this.preselectedNextId && !ctx.pool.some((s) => s.id === this.preselectedNextId)) {
      this.preselectedNextId = null;
    }
    this.syncUpcomingState(ctx);
    if (!this.state.isPlaying || !this.state.currentSongId) return;
    const stillPresent = ctx.pool.some((s) => s.id === this.state.currentSongId);
    if (!stillPresent) {
      if (ctx.pool.length === 0) {
        await this.exitIntermission();
      } else {
        await this.startPlaybackFromContext(ctx, true, ctx.settings.songBgmFadeEnabled ? FADE_IN_MS : 0);
      }
    }
  }

  private saveCurrentPosition(): void {
    if (!this.activeSong) return;
    const pos = this.getPrimaryPlayer().currentTime;
    if (Number.isFinite(pos) && pos >= 0) {
      this.resumePositions.set(this.activeSong.id, pos);
    }
  }

  private async onTrackFinished(): Promise<void> {
    const ctx = this.latestContext;
    if (!ctx || !this.state.isPlaying || !this.activeSong) return;

    const finishedSong = this.activeSong;
    this.resumePositions.set(finishedSong.id, finishedSong.trimStart ?? 0);

    if (ctx.pool.length === 0) {
      await this.exitIntermission();
      return;
    }

    const nextId = pickNextBgmTrackId(ctx.pool, this.state.currentSongId, ctx.settings.order);
    if (!nextId) {
      await this.exitIntermission();
      return;
    }

    const nextSong = ctx.pool.find((s) => s.id === nextId);
    if (!nextSong) return;

    const isRepeatLoop =
      (ctx.settings.order === 'repeat_one' && nextId === this.state.currentSongId)
      || (nextId === finishedSong.id && ctx.pool.length === 1);
    const applyRepeatTransition = ctx.settings.bgmBgmFadeEnabled && ctx.settings.applyTransitionOnRepeat;

    if (isRepeatLoop && !applyRepeatTransition) {
      const bounds = this.getEffectiveBounds(finishedSong, this.getPrimaryPlayer().duration || finishedSong.duration || 0);
      this.streamPlayer.seek(bounds.start);
      this.headphonePlayer.seek(bounds.start);
      this.customPlayer.seek(bounds.start);
      this.fadeMultiplier = 1;
      this.applyEffectiveVolumes();
      this.resumeLoadedPlayers();
      this.setState({ currentTime: 0, upcomingSongId: finishedSong.id });
      this.startMonitorLoop();
      return;
    }

    const myTransitionToken = this.cancelPendingTransition();
    this.stopMonitorLoop();
    this.cancelFade();
    this.haltPlayers(true);
    this.setState({ isPlaying: false, currentTime: 0, upcomingSongId: nextSong.id });

    const bufferMs = Math.round(Math.max(0, ctx.settings.bgmBgmBufferSec * 1000));
    if (bufferMs > 0) {
      const ok = await this.waitDelayMs(bufferMs, myTransitionToken);
      if (!ok || this.state.isPausedByUser) return;
    }

    const liveCtx = this.latestContext ?? ctx;
    if (liveCtx.settings.mode === 'disabled') return;
    const resolvedTarget = liveCtx.pool.find((s) => s.id === nextSong.id) ?? liveCtx.pool[0];
    if (!resolvedTarget) return;
    const fadeInMs = liveCtx.settings.bgmBgmFadeEnabled ? FADE_IN_MS : 0;
    await this.loadAndPlaySong(resolvedTarget, liveCtx, resolvedTarget.trimStart ?? 0, fadeInMs);
  }

  private async startPlaybackFromContext(
    ctx: BgmPlaybackContext,
    forceNext: boolean,
    fadeInMs: number,
  ): Promise<void> {
    const { pool } = ctx;
    if (pool.length === 0) {
      await this.exitIntermission();
      return;
    }

    let chosenId: string | null = null;
    let startAt: number | undefined;

    if (forceNext) {
      this.stagedSongId = null;
      this.preselectedNextId = null;
      chosenId = pickNextBgmTrackId(pool, this.state.currentSongId, ctx.settings.order);
    } else {
      chosenId = this.resolveUpcomingSongId(ctx);
      if (
        chosenId
        && !this.stagedSongId
        && chosenId === this.state.currentSongId
        && ctx.settings.resumeBehavior === 'resume_position'
      ) {
        startAt = this.resumePositions.get(chosenId);
      }
    }

    const chosenSong = (chosenId ? pool.find((s) => s.id === chosenId) : undefined) ?? pool[0];
    if (!chosenSong) return;

    this.stagedSongId = null;
    this.preselectedNextId = null;

    await this.loadAndPlaySong(chosenSong, ctx, startAt ?? (chosenSong.trimStart ?? 0), fadeInMs);
  }

  private async loadAndPlaySong(
    song: SongMeta,
    ctx: BgmPlaybackContext,
    startSeconds: number,
    fadeInMs: number,
  ): Promise<void> {
    const token = ++this.loadToken;
    this.stopMonitorLoop();
    this.cancelFade();
    this.haltPlayers(true);

    this.activeSong = song;
    this.setState({
      currentSongId: song.id,
      upcomingSongId: song.id,
      isLoading: true,
      isPlaying: false,
      currentTime: 0,
      duration: song.duration ?? 0,
    });

    try {
      const paths = await getSeparatedSongPaths(song.id);
      if (token !== this.loadToken || !paths.instrumental) {
        if (token === this.loadToken) this.setState({ isLoading: false });
        return;
      }

      const url = toFileUrl(paths.instrumental);
      await this.syncDevices(ctx);
      const gains = this.computeRouteGains(ctx);

      await Promise.all([
        this.streamPlayer.loadUrl(url, gains.stream > 0),
        this.headphonePlayer.loadUrl(url, gains.headphone > 0),
        this.customPlayer.loadUrl(url, gains.custom > 0),
      ]);
      if (token !== this.loadToken) return;

      const rawDuration = this.getPrimaryPlayer().duration || song.duration || 0;
      const bounds = this.getEffectiveBounds(song, rawDuration);
      const seekPos = Math.max(bounds.start, Math.min(startSeconds, Math.max(bounds.start, bounds.end - 0.5)));

      this.streamPlayer.seek(seekPos);
      this.headphonePlayer.seek(seekPos);
      this.customPlayer.seek(seekPos);

      this.fadeMultiplier = fadeInMs > 0 ? 0 : 1;
      this.applyEffectiveVolumes();
      this.resumeLoadedPlayers();

      this.setState({
        isLoading: false,
        isPlaying: true,
        currentTime: Math.max(0, seekPos - bounds.start),
        duration: Math.max(0, bounds.end - bounds.start),
      });
      this.trackBgmPlaybackOnce(ctx);
      this.startMonitorLoop();

      if (fadeInMs > 0) {
        await this.animateFade(1, fadeInMs);
      }
    } catch (err) {
      if (token === this.loadToken) {
        console.error('[BgmController] Failed to play intermission BGM', song.id, err);
        this.setState({ isLoading: false, isPlaying: false });
      }
    }
  }

  private resumeLoadedPlayers(): void {
    const ctx = this.latestContext;
    if (!ctx) return;
    const gains = this.computeRouteGains(ctx);
    const pos = this.getPrimaryPlayer().currentTime;

    if (gains.stream > 0) {
      this.streamPlayer.seek(pos);
      this.streamPlayer.play();
    }
    if (gains.headphone > 0) {
      this.headphonePlayer.seek(pos);
      this.headphonePlayer.play();
    }
    if (gains.custom > 0) {
      this.customPlayer.seek(pos);
      this.customPlayer.play();
    }
  }

  private trackBgmPlaybackOnce(ctx: BgmPlaybackContext): void {
    if (this.trackedIntermissionPlayback || typeof window === 'undefined') return;
    this.trackedIntermissionPlayback = true;
    const mode = ctx.settings.mode === 'auto' ? 'auto' : 'manual';
    void window.khelper?.analytics.track({ type: 'Feature.BgmPlaybackStarted', mode });
  }

  private haltPlayers(resetPos: boolean): void {
    if (resetPos) {
      this.streamPlayer.stop();
      this.headphonePlayer.stop();
      this.customPlayer.stop();
    } else {
      this.streamPlayer.pause();
      this.headphonePlayer.pause();
      this.customPlayer.pause();
    }
  }
}

export const bgmController = new BgmController();

export function useBgmControllerState(): BgmRuntimeState {
  return useSyncExternalStore(bgmController.subscribe, bgmController.getSnapshot);
}
