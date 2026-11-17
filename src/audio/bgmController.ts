import { useSyncExternalStore } from 'react';
import { NativeAudioPlayer } from './NativeAudioPlayer';
import { resolveOutputGains } from './outputRouting';
import { calculateNormGain, getTargetLufs, type LoudnessPreset } from './loudness';
import { getSeparatedSongPaths } from '../library/songLibrary';
import type { SongMeta } from '../../shared/songTypes';
import { pickNextBgmTrackId, type BgmSettings } from '../../shared/bgm';

export interface BgmRuntimeState {
  currentSongId: string | null;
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

const FADE_IN_MS = 650;
const FADE_OUT_MS = 280;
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
  private lastStreamDeviceId: string | null | undefined = undefined;
  private lastHeadphoneDeviceId: string | null | undefined = undefined;
  private lastCustomDeviceId: string | null | undefined = undefined;

  private loadToken = 0;
  private fadeMultiplier = 0;
  private fadeRafId: number | null = null;
  private monitorRafId: number | null = null;
  private handlingEnd = false;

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
        Math.abs(virtualPos - this.state.currentTime) >= 0.25
        || Math.abs(effectiveDuration - this.state.duration) >= 0.25
      ) {
        this.setState({ currentTime: virtualPos, duration: effectiveDuration });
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
    const prevRoute = this.latestContext?.settings.outputRoute;
    const prevCustomId = this.latestContext?.settings.customDeviceId;
    this.latestContext = ctx;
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
    this.latestContext = ctx;
    await this.syncDevices(ctx);
    if (ctx.settings.mode !== 'auto' || ctx.pool.length === 0) {
      return;
    }
    this.setState({ isPausedByUser: false });
    await this.startPlaybackFromContext(ctx, false);
  }

  async exitIntermission(): Promise<void> {
    this.loadToken += 1;
    this.saveCurrentPosition();
    this.stopMonitorLoop();
    if (this.state.isPlaying) {
      await this.animateFade(0, FADE_OUT_MS);
    }
    this.haltPlayers(false);
    this.setState({ isPlaying: false, isPausedByUser: false, isLoading: false });
  }

  async pauseImmediately(): Promise<void> {
    this.loadToken += 1;
    this.saveCurrentPosition();
    this.stopMonitorLoop();
    this.cancelFade();
    this.fadeMultiplier = 0;
    this.haltPlayers(false);
    this.setState({ isPlaying: false, isLoading: false });
  }

  async togglePlayPause(ctx?: BgmPlaybackContext): Promise<void> {
    const resolved = ctx ?? this.latestContext;
    if (!resolved) return;
    this.latestContext = resolved;
    if (this.state.isLoading) return;

    if (this.state.isPlaying) {
      this.saveCurrentPosition();
      this.stopMonitorLoop();
      await this.animateFade(0, FADE_OUT_MS);
      this.haltPlayers(false);
      this.setState({ isPlaying: false, isPausedByUser: true });
      return;
    }

    if (resolved.pool.length === 0) return;
    this.setState({ isPausedByUser: false });

    if (this.activeSong && resolved.pool.some((s) => s.id === this.activeSong!.id) && this.state.currentSongId === this.activeSong.id) {
      await this.syncDevices(resolved);
      this.resumeLoadedPlayers();
      this.setState({ isPlaying: true });
      this.startMonitorLoop();
      await this.animateFade(1, 300);
      return;
    }

    await this.startPlaybackFromContext(resolved, false);
  }

  async skipNext(ctx?: BgmPlaybackContext): Promise<void> {
    const resolved = ctx ?? this.latestContext;
    if (!resolved) return;
    this.latestContext = resolved;
    if (resolved.pool.length === 0) return;
    await this.startPlaybackFromContext(resolved, true);
  }

  /** Called when the active BGM playlist changes during active intermission playback. */
  async switchToActivePlaylist(ctx: BgmPlaybackContext): Promise<void> {
    this.latestContext = ctx;
    if (!this.state.isPlaying) return;
    if (ctx.pool.length === 0) {
      await this.exitIntermission();
      return;
    }
    await this.startPlaybackFromContext(ctx, true);
  }

  /** Ensures removed tracks don't keep playing if dropped from active playlist. */
  async reconcilePoolChange(ctx: BgmPlaybackContext): Promise<void> {
    this.latestContext = ctx;
    if (!this.state.isPlaying || !this.state.currentSongId) return;
    const stillPresent = ctx.pool.some((s) => s.id === this.state.currentSongId);
    if (!stillPresent) {
      if (ctx.pool.length === 0) {
        await this.exitIntermission();
      } else {
        await this.startPlaybackFromContext(ctx, true);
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
    if (!ctx || !this.state.isPlaying) return;
    if (this.activeSong) {
      this.resumePositions.set(this.activeSong.id, this.activeSong.trimStart ?? 0);
    }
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
    await this.loadAndPlaySong(nextSong, ctx, nextSong.trimStart ?? 0, false);
  }

  private async startPlaybackFromContext(ctx: BgmPlaybackContext, forceNext: boolean): Promise<void> {
    const { settings, pool } = ctx;
    if (pool.length === 0) {
      await this.exitIntermission();
      return;
    }

    let chosenId: string | null = null;
    let startAt: number | undefined;

    if (!forceNext && settings.resumeBehavior === 'resume_position' && this.state.currentSongId) {
      const prevSong = pool.find((s) => s.id === this.state.currentSongId);
      if (prevSong) {
        const saved = this.resumePositions.get(prevSong.id);
        const start = prevSong.trimStart ?? 0;
        const end = prevSong.trimEnd ?? prevSong.duration ?? 0;
        if (saved !== undefined && saved >= start && (end <= 0 || end - saved >= NEAR_END_MARGIN_SEC)) {
          chosenId = prevSong.id;
          startAt = saved;
        }
      }
    } else if (!forceNext && settings.resumeBehavior === 'restart_track' && this.state.currentSongId) {
      const prevSong = pool.find((s) => s.id === this.state.currentSongId);
      if (prevSong) {
        chosenId = prevSong.id;
        startAt = prevSong.trimStart ?? 0;
      }
    }

    if (!chosenId) {
      chosenId = pickNextBgmTrackId(pool, this.state.currentSongId, settings.order);
    }
    const chosenSong = chosenId ? pool.find((s) => s.id === chosenId) : pool[0];
    if (!chosenSong) return;

    await this.loadAndPlaySong(chosenSong, ctx, startAt ?? (chosenSong.trimStart ?? 0), true);
  }

  private async loadAndPlaySong(
    song: SongMeta,
    ctx: BgmPlaybackContext,
    startSeconds: number,
    withFadeIn: boolean,
  ): Promise<void> {
    const token = ++this.loadToken;
    this.stopMonitorLoop();
    this.cancelFade();
    this.haltPlayers(true);

    this.activeSong = song;
    this.setState({
      currentSongId: song.id,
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

      this.fadeMultiplier = withFadeIn ? 0 : 1;
      this.applyEffectiveVolumes();
      this.resumeLoadedPlayers();

      this.setState({
        isLoading: false,
        isPlaying: true,
        currentTime: Math.max(0, seekPos - bounds.start),
        duration: Math.max(0, bounds.end - bounds.start),
      });
      this.startMonitorLoop();

      if (withFadeIn) {
        await this.animateFade(1, FADE_IN_MS);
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
