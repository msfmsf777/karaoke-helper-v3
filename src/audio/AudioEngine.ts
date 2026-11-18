
// Extend AudioContext to support setSinkId (experimental/Electron)
interface AudioContextWithSinkId extends AudioContext {
  setSinkId(sinkId: string): Promise<void>;
}

// Import SoundTouchJS and Processor code as raw strings
import soundtouchLib from 'soundtouchjs/dist/soundtouch.js?raw';
import processorCode from './SoundTouchProcessor.js?raw';
import { NativeAudioPlayer } from './NativeAudioPlayer';
import { resolveNativeCompletionRole, resolveNativeStartDelays, resolveOutputGains } from './outputRouting';
import { loadVolumePreferences } from '../settings/volumePreferences';
import {
  calculateAudioBufferLufs,
  calculateNormGain,
  getTargetLufs,
  LoudnessPreset,
  DEFAULT_CUSTOM_LUFS,
} from './loudness';

export type OutputRole = 'stream' | 'headphone';
export type TrackType = 'instrumental' | 'vocal';

export interface PlaybackTransform {
  speed: number;       // 0.5–2.0
  transpose: number;   // -12–+12 semitones
}

export interface PlaybackBounds {
  start: number;
  end: number;
}

export interface NormalizationConfig {
  enabled: boolean;
  preset: LoudnessPreset;
  customLufs: number;
}

export interface AudioEngine {
  loadFile(
    paths: string | { instrumental: string; vocal: string | null },
    options?: { loudnessLufs?: number; onLoudnessCalculated?: (lufs: number) => void }
  ): Promise<void>;
  loadStream(url: string): Promise<void>;
  play(): Promise<void> | void;
  pause(): void;
  stop(): void;
  seek(positionSeconds: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  isPlaying(): boolean;
  onTimeUpdate(callback: (timeSeconds: number) => void): () => void;
  onEnded(callback: () => void): () => void;
  enumerateOutputDevices(): Promise<MediaDeviceInfo[]>;
  setOutputDevice(role: OutputRole, deviceId: string | null): Promise<void>;
  setOutputVolume(role: OutputRole, volume: number): void;
  setTrackVolume(track: TrackType, volume: number): void;

  // New API
  setPlaybackTransform(transform: PlaybackTransform): void;
  getPlaybackTransform(): PlaybackTransform;

  // Normalization
  setNormalizationConfig(config: Partial<NormalizationConfig>): void;
  getNormalizationConfig(): NormalizationConfig;
  getNormalizationGain(): number;

  // Calibration
  setOffset(offsetMs: number): void;
  setLoop(loop: boolean): void;
  getSampleRate(role: OutputRole): number;
  getVolume(role: OutputRole): number;
  getTrackVolume(track: TrackType): number;
  onVolumeChange(callback: (track: TrackType, volume: number) => void): () => void;

  // Playback Bounds (Non-destructive Trim)
  setTrimBounds(bounds: PlaybackBounds | null): void;
  getTrimBounds(): PlaybackBounds | null;
}

type SinkableAudioElement = HTMLAudioElement & { setSinkId?: (sinkId: string) => Promise<void> };

/**
 * Wraps the AudioWorkletNode and AudioContext.
 */
class AudioPlayer {
  public audioContext: AudioContextWithSinkId;
  private workletNode: AudioWorkletNode | null = null;
  private normGainNode: GainNode;
  private delayNode: DelayNode;
  private gainNode: GainNode;
  private safetyLimiterNode: DynamicsCompressorNode;

  // Fallback
  private destinationNode: MediaStreamAudioDestinationNode | null = null;
  private audioElement: SinkableAudioElement | null = null;

  private role: OutputRole;
  private isReady = false;
  public loop = false;

  // State mirrors
  private _duration = 0;
  private _currentTime = 0;
  private _isPlaying = false;
  private pendingLoadResolve: (() => void) | null = null;

  public onEnded?: () => void;

  constructor(role: OutputRole) {
    this.role = role;
    this.audioContext = new AudioContext({ latencyHint: 'playback', sampleRate: 48000 }) as AudioContextWithSinkId;

    this.normGainNode = this.audioContext.createGain();
    this.normGainNode.gain.value = 1.0;

    this.delayNode = this.audioContext.createDelay(1.0); // Max delay 1 second
    this.gainNode = this.audioContext.createGain();

    this.safetyLimiterNode = this.audioContext.createDynamicsCompressor();
    this.safetyLimiterNode.threshold.value = -1.0; // -1 dBFS
    this.safetyLimiterNode.knee.value = 0;         // hard knee
    this.safetyLimiterNode.ratio.value = 20;       // 20:1 brickwall limiter
    this.safetyLimiterNode.attack.value = 0.002;    // 2ms fast attack
    this.safetyLimiterNode.release.value = 0.050;   // 50ms fast recovery

    // Chain: Worklet -> NormGain -> Delay -> Gain -> Limiter -> Destination
    this.normGainNode.connect(this.delayNode);
    this.delayNode.connect(this.gainNode);
    this.gainNode.connect(this.safetyLimiterNode);
    this.safetyLimiterNode.connect(this.audioContext.destination);

    console.log(`[${role}Player] Created. SampleRate: ${this.audioContext.sampleRate}`);
    this.initWorklet();
  }

  private async initWorklet() {
    try {
      // Shim for SoundTouchJS to ensure it attaches to global scope
      // It likely checks for window/self/global. We force them all to globalThis.
      // We also mock module/exports so it doesn't try to export as a module if it detects CommonJS,
      // which might hide the global definition.
      const shim = `
        var global = globalThis;
        var window = globalThis;
        var self = globalThis;
        var module = { exports: {} };
        var exports = module.exports;
        var define = undefined;
      `;
      const combinedCode = `${shim}\n${soundtouchLib}\n${processorCode}`;

      const blob = new Blob([combinedCode], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      await this.audioContext.audioWorklet.addModule(url);

      this.workletNode = new AudioWorkletNode(this.audioContext, 'soundtouch-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2]
      });

      this.workletNode.port.onmessage = (e) => {
        const { type, time, duration } = e.data;
        if (type === 'time') {
          this._currentTime = time;
        } else if (type === 'loaded') {
          this._duration = duration;
          if (this.pendingLoadResolve) {
            const resolve = this.pendingLoadResolve;
            this.pendingLoadResolve = null;
            resolve();
          }
        } else if (type === 'ended') {
          if (this.loop) {
            this.seek(0);
          } else {
            this._isPlaying = false;
            // Trigger internal callback to notify engine
            if (this.onEnded) this.onEnded();
          }
        }
      };

      this.workletNode.connect(this.normGainNode);
      this.isReady = true;
      console.log(`[${this.role}Player] Worklet initialized.`);
    } catch (err) {
      console.error(`[${this.role}Player] Failed to init worklet`, err);
    }
  }

  async setSinkId(deviceId: string | null) {
    const sinkId = (deviceId === 'default' || !deviceId) ? '' : deviceId;

    if (typeof this.audioContext.setSinkId === 'function') {
      try {
        await this.audioContext.setSinkId(sinkId);
        console.log(`[${this.role}Player] setSinkId success: ${sinkId || 'default'} `);
        return;
      } catch (err) {
        console.warn(`[${this.role}Player] setSinkId failed, trying fallback`, err);
      }
    }

    // Fallback
    if (!this.destinationNode) {
      this.destinationNode = this.audioContext.createMediaStreamDestination();
      this.safetyLimiterNode.disconnect();
      this.safetyLimiterNode.connect(this.destinationNode);

      this.audioElement = new Audio();
      this.audioElement.srcObject = this.destinationNode.stream;
      this.audioElement.autoplay = true;
    }

    if (this.audioElement && this.audioElement.setSinkId) {
      try {
        await this.audioElement.setSinkId(sinkId);
        if (this.audioElement.paused) this.audioElement.play();
      } catch (err) { /* ignore */ }
    }
  }

  get outputRole() {
    return this.role;
  }

  async loadBuffers(instrBuffer: AudioBuffer | null, vocalBuffer: AudioBuffer | null): Promise<void> {
    if (!this.isReady || !this.workletNode) await this.initWorklet();
    if (this.audioContext.state === 'suspended') await this.audioContext.resume();

    const payload: any = {};

    if (instrBuffer) {
      payload.instrLeft = instrBuffer.getChannelData(0);
      payload.instrRight = instrBuffer.numberOfChannels > 1 ? instrBuffer.getChannelData(1) : payload.instrLeft;
    }
    if (vocalBuffer) {
      payload.vocalLeft = vocalBuffer.getChannelData(0);
      payload.vocalRight = vocalBuffer.numberOfChannels > 1 ? vocalBuffer.getChannelData(1) : payload.vocalLeft;
    }

    return new Promise<void>((resolve) => {
      this.pendingLoadResolve = resolve;
      this.workletNode?.port.postMessage({ type: 'load', payload });
      this._currentTime = 0;
      this._isPlaying = false;
    });
  }

  play() {
    this.audioContext.resume();
    this.workletNode?.port.postMessage({ type: 'play' });
    this._isPlaying = true;

    // Ensure fallback element is playing if active
    if (this.audioElement && this.audioElement.paused) {
      this.audioElement.play().catch(() => { });
    }
  }

  pause() {
    this.workletNode?.port.postMessage({ type: 'pause' });
    this._isPlaying = false;
  }

  stop() {
    if (this.pendingLoadResolve) {
      const resolve = this.pendingLoadResolve;
      this.pendingLoadResolve = null;
      resolve();
    }
    this.workletNode?.port.postMessage({ type: 'stop' });
    this._isPlaying = false;
    this._currentTime = 0;
  }

  seek(time: number) {
    this.workletNode?.port.postMessage({ type: 'seek', payload: time });
    this._currentTime = time;
  }

  setVolume(vol: number) {
    this.gainNode.gain.value = vol;
  }

  setNormalizationGain(gain: number) {
    this.normGainNode.gain.setTargetAtTime(gain, this.audioContext.currentTime, 0.05);
  }

  get normalizationGain() {
    return this.normGainNode.gain.value;
  }

  setTrackVolumes(instr: number, vocal: number) {
    this.workletNode?.port.postMessage({ type: 'volumes', payload: { instr, vocal } });
  }

  private transform: PlaybackTransform = { speed: 1.0, transpose: 0 };
  private slewFactor = 1.0;

  async resume(): Promise<void> {
    if (this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
    }
  }

  setTransform(transform: PlaybackTransform) {
    this.transform = transform;
    this.applyTransform();
  }

  setSlew(slewFactor: number) {
    if (Math.abs(this.slewFactor - slewFactor) < 0.0001) return;
    this.slewFactor = slewFactor;
    this.applyTransform();
  }

  private applyTransform() {
    if (this.workletNode) {
      this.workletNode.port.postMessage({
        type: 'setPlaybackTransform',
        payload: {
          speed: this.transform.speed * this.slewFactor,
          transpose: this.transform.transpose,
        },
      });
    } else {
      console.warn(`[${this.role}Player] setTransform called but workletNode is null`);
    }
  }

  setDelay(seconds: number) {
    // Smooth transition
    this.delayNode.delayTime.setTargetAtTime(seconds, this.audioContext.currentTime, 0.05);
  }

  // Getters
  get currentTime() { return this._currentTime; }
  get duration() { return this._duration; }
  get isPlaying() { return this._isPlaying; }
  get volume() { return this.gainNode.gain.value; }

  dispose() {
    this.stop();
    this.audioContext.close();
  }

  get sampleRate() {
    return this.audioContext.sampleRate;
  }
}

export class DualAudioEngine implements AudioEngine {
  private streamPlayer: AudioPlayer;
  private headphonePlayer: AudioPlayer;
  
  private nativeStreamPlayer: NativeAudioPlayer;
  private nativeHeadphonePlayer: NativeAudioPlayer;
  private activeMode: 'soundtouch' | 'native' = 'soundtouch';

  private timeUpdateSubscribers = new Set<(timeSeconds: number) => void>();
  private endedSubscribers = new Set<() => void>();
  private animationFrameId: number | null = null;
  private loadGeneration = 0;

  private transform: PlaybackTransform = { speed: 1.0, transpose: 0 };

  // Track volumes
  private instrVolume = 0.8;
  private vocalVolume = 1.0;
  private streamOutputGain = 0;
  private headphoneOutputGain = 1.0;
  private streamDeviceId: string | null = null;
  private headphoneDeviceId: string | null = null;
  private outputDevices: MediaDeviceInfo[] = [];
  private deviceRefreshPromise: Promise<MediaDeviceInfo[]> | null = null;
  private deviceChangeHandler: (() => void) | null = null;
  private isDisposed = false;
  private offsetMs = 0;
  private smoothedDrift = 0;
  private driftInitialized = false;
  private lastEmergencySeekTime = 0;

  private volumeCallbacks = new Set<(track: TrackType, volume: number) => void>();
  private trimBounds: PlaybackBounds | null = null;

  // Normalization
  private normalizationConfig: NormalizationConfig = {
    enabled: true,
    preset: 'standard',
    customLufs: DEFAULT_CUSTOM_LUFS,
  };
  private currentTrackLufs: number | null = null;
  private currentNormGain = 1.0;

  setTrimBounds(bounds: PlaybackBounds | null): void {
    if (bounds) {
      const start = Math.max(0, bounds.start);
      const end = Math.max(start, bounds.end);
      this.trimBounds = { start, end };
    } else {
      this.trimBounds = null;
    }
  }

  getTrimBounds(): PlaybackBounds | null {
    return this.trimBounds;
  }

  private applyNormalizationGain() {
    const targetLufs = getTargetLufs(this.normalizationConfig.preset, this.normalizationConfig.customLufs);
    const gain = calculateNormGain(this.currentTrackLufs, targetLufs, this.normalizationConfig.enabled);
    this.currentNormGain = gain;
    this.streamPlayer.setNormalizationGain(gain);
    this.headphonePlayer.setNormalizationGain(gain);
  }

  setNormalizationConfig(config: Partial<NormalizationConfig>): void {
    this.normalizationConfig = {
      ...this.normalizationConfig,
      ...config,
    };
    this.applyNormalizationGain();
  }

  getNormalizationConfig(): NormalizationConfig {
    return { ...this.normalizationConfig };
  }

  getNormalizationGain(): number {
    return this.currentNormGain;
  }

  constructor() {
    console.log('[AudioEngine] Initializing SoundTouch-based Dual Engine...');
    const savedVolumes = loadVolumePreferences();
    if (savedVolumes) {
      this.instrVolume = savedVolumes.streamVolume;
      this.vocalVolume = savedVolumes.headphoneVolume;
    }
    this.streamPlayer = new AudioPlayer('stream');
    this.headphonePlayer = new AudioPlayer('headphone');
    
    this.nativeStreamPlayer = new NativeAudioPlayer('stream');
    this.nativeHeadphonePlayer = new NativeAudioPlayer('headphone');

    // Wire up event-based ended detection to avoid race conditions in the render loop
    this.headphonePlayer.onEnded = () => {
      if (this.activeMode === 'soundtouch') {
          this.handleEnded();
      }
    };
    
    this.nativeStreamPlayer.onEnded = () => {
      if (this.activeMode === 'native' && this.getNativeCompletionRole() === 'stream') {
        this.handleEnded();
      }
    };

    this.nativeHeadphonePlayer.onEnded = () => {
      if (this.activeMode === 'native' && this.getNativeCompletionRole() === 'headphone') {
        this.handleEnded();
      }
    };

    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
      this.deviceChangeHandler = () => {
        void this.refreshOutputDevices();
      };
      navigator.mediaDevices.addEventListener('devicechange', this.deviceChangeHandler);
    }

    this.applyTrackVolumes();
    void this.refreshOutputDevices();
  }

  private toFileUrl(filePath: string): string {
    if (filePath.startsWith('file://') || filePath.startsWith('http://') || filePath.startsWith('https://') || filePath.startsWith('blob:')) {
      return filePath;
    }
    const normalized = filePath.replace(/\\/g, '/');
    return `file:///${encodeURI(normalized.startsWith('/') ? normalized.slice(1) : normalized)}`;
  }

  private startTimer() {
    if (this.animationFrameId) cancelAnimationFrame(this.animationFrameId);
    const loop = () => {
      if (this.isPlaying()) {
        const time = this.getCurrentTime();
        
        // Sync stream player if drifting
        const nativeRouting = this.getResolvedOutputGains();
        const dualOutputAudible = nativeRouting.stream > 0 && nativeRouting.headphone > 0;

        if (
          this.activeMode === 'native'
          && dualOutputAudible
          && this.nativeStreamPlayer.isPlaying
          && this.nativeHeadphonePlayer.isPlaying
        ) {
             const desiredDiff = this.offsetMs / 1000;
             const drift = (this.nativeStreamPlayer.currentTime - this.nativeHeadphonePlayer.currentTime) - desiredDiff;
             if (Math.abs(drift) > 0.15) {
                 this.nativeStreamPlayer.seek(Math.max(0, this.nativeHeadphonePlayer.currentTime + desiredDiff));
             }
        } else if (
          this.activeMode === 'soundtouch'
          && dualOutputAudible
          && this.streamPlayer.isPlaying
          && this.headphonePlayer.isPlaying
        ) {
          const hpTime = this.headphonePlayer.currentTime;
          const streamTime = this.streamPlayer.currentTime;

          // Begin drift management as soon as audio starts (> 0.05s)
          if (hpTime > 0.05 && streamTime > 0.05) {
            const rawDrift = streamTime - hpTime;
            // Seed filter immediately on first reading to eliminate ramp-up latency
            if (!this.driftInitialized) {
              this.smoothedDrift = rawDrift;
              this.driftInitialized = true;
            } else {
              this.smoothedDrift = this.smoothedDrift * 0.80 + rawDrift * 0.20;
            }
            const now = performance.now();

            if (Math.abs(this.smoothedDrift) > 0.35 && now - this.lastEmergencySeekTime > 3000) {
              // Catastrophic freeze fallback (> 350ms): snap seek with 3s cooldown
              this.lastEmergencySeekTime = now;
              this.streamPlayer.seek(hpTime);
              this.streamPlayer.setSlew(1.0);
              this.driftInitialized = false;
              this.smoothedDrift = 0;
            } else {
              const isStartup = hpTime < 2.5;
              if (isStartup) {
                // Dynamic fast startup alignment (eliminates initial desync in < 1 second)
                if (this.smoothedDrift > 0.05) {
                  this.streamPlayer.setSlew(0.93);
                } else if (this.smoothedDrift > 0.025) {
                  this.streamPlayer.setSlew(0.96);
                } else if (this.smoothedDrift < -0.05) {
                  this.streamPlayer.setSlew(1.07);
                } else if (this.smoothedDrift < -0.025) {
                  this.streamPlayer.setSlew(1.04);
                } else {
                  this.streamPlayer.setSlew(1.0);
                }
              } else {
                // Steady-state gentle slewing (inaudible continuous maintenance)
                if (this.smoothedDrift > 0.06) {
                  this.streamPlayer.setSlew(0.98);
                } else if (this.smoothedDrift > 0.025) {
                  this.streamPlayer.setSlew(0.99);
                } else if (this.smoothedDrift < -0.06) {
                  this.streamPlayer.setSlew(1.02);
                } else if (this.smoothedDrift < -0.025) {
                  this.streamPlayer.setSlew(1.01);
                } else {
                  this.streamPlayer.setSlew(1.0);
                }
              }
            }
          }
        }

        this.timeUpdateSubscribers.forEach((cb) => cb(time));

        if (this.trimBounds && this.getRawCurrentTime() >= this.trimBounds.end) {
          this.handleEnded();
          return;
        }

        this.animationFrameId = requestAnimationFrame(loop);
      }
    };
    this.animationFrameId = requestAnimationFrame(loop);
  }

  private stopTimer() {
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
  }

  private handleEnded() {
    this.stop();
    this.endedSubscribers.forEach(cb => cb());
  }

  // --- Public API ---

  async loadStream(url: string): Promise<void> {
    this.stop();
    const generation = ++this.loadGeneration;
    this.activeMode = 'native';
    this.currentTrackLufs = null;
    this.applyNormalizationGain();
    console.log('[AudioEngine] Loading Native Stream:', url);
    const outputGains = this.getResolvedOutputGains();
    await Promise.all([
      this.nativeStreamPlayer.loadUrl(url, outputGains.stream > 0),
      this.nativeHeadphonePlayer.loadUrl(url, outputGains.headphone > 0)
    ]);
    if (generation !== this.loadGeneration) return;
    this.applyTrackVolumes();
  }

  async loadFile(
    paths: string | { instrumental: string; vocal: string | null },
    options?: { loudnessLufs?: number; onLoudnessCalculated?: (lufs: number) => void }
  ): Promise<void> {
    this.stop();
    const generation = ++this.loadGeneration;
    this.activeMode = 'soundtouch';

    let instrPath: string;
    let vocalPath: string | null;

    if (typeof paths === 'string') {
      instrPath = paths;
      vocalPath = paths; // Fallback: load same file for both if single path provided
    } else {
      instrPath = paths.instrumental;
      vocalPath = paths.vocal;
    }

    console.log('[AudioEngine] Loading:', { instrPath, vocalPath });

    const instrUrl = this.toFileUrl(instrPath);
    const vocalUrl = vocalPath ? this.toFileUrl(vocalPath) : null;

    // Parallel fetch buffers
    const [instrBuf, vocalBuf] = await Promise.all([
      fetch(instrUrl).then(r => r.arrayBuffer()),
      vocalUrl ? fetch(vocalUrl).then(r => r.arrayBuffer()) : Promise.resolve(null)
    ]);
    if (generation !== this.loadGeneration) return;

    const decode = async (ctx: AudioContext, buf: ArrayBuffer | null) => {
      if (!buf || buf.byteLength === 0) return null;
      return ctx.decodeAudioData(buf.slice(0));
    };

    // Decode instrumental once and vocal once (eliminates 4x redundant decode overhead)
    const [instrumentalBuffer, vocalBuffer] = await Promise.all([
      decode(this.headphonePlayer.audioContext, instrBuf),
      decode(this.headphonePlayer.audioContext, vocalBuf)
    ]);
    if (generation !== this.loadGeneration) return;

    // Loudness calculation & caching
    if (options?.loudnessLufs !== undefined && options.loudnessLufs !== null && Number.isFinite(options.loudnessLufs)) {
      this.currentTrackLufs = options.loudnessLufs;
    } else if (instrumentalBuffer) {
      const calculated = calculateAudioBufferLufs(instrumentalBuffer);
      this.currentTrackLufs = calculated;
      if (options?.onLoudnessCalculated) {
        try {
          options.onLoudnessCalculated(calculated);
        } catch (e) {
          console.warn('[AudioEngine] onLoudnessCalculated callback error', e);
        }
      }
    } else {
      this.currentTrackLufs = null;
    }
    this.applyNormalizationGain();

    // Load into players: streamPlayer only needs instrumental (vocals are permanently muted)
    await Promise.all([
      this.streamPlayer.loadBuffers(instrumentalBuffer, null),
      this.headphonePlayer.loadBuffers(instrumentalBuffer, vocalBuffer)
    ]);
    if (generation !== this.loadGeneration) return;

    // Reset drift tracker for new track
    this.smoothedDrift = 0;
    this.driftInitialized = false;
    this.lastEmergencySeekTime = 0;
    this.applyTrackVolumes();
  }

  private applyTrackVolumes() {
    // Stream: Instr Only (Vocal = 0)
    // Headphone: Instr + Vocal
    const outputGains = this.getResolvedOutputGains();

    // Stream Player
    this.streamPlayer.setVolume(outputGains.stream);
    this.streamPlayer.setTrackVolumes(this.instrVolume, 0);
    this.nativeStreamPlayer.setVolume(this.instrVolume * outputGains.stream);

    // Headphone Player
    this.headphonePlayer.setVolume(outputGains.headphone);
    this.headphonePlayer.setTrackVolumes(this.instrVolume, this.vocalVolume);
    // For native mode (unseparated streaming), we map the entire track to the "instrumental" control
    this.nativeHeadphonePlayer.setVolume(this.instrVolume * outputGains.headphone);
  }

  async play(): Promise<void> {
    if (this.trimBounds) {
      const raw = this.getRawCurrentTime();
      if (raw < this.trimBounds.start - 0.05 || raw >= this.trimBounds.end - 0.05) {
        this.seekRaw(this.trimBounds.start);
      }
    }
    if (this.activeMode === 'native') {
        const outputGains = this.getResolvedOutputGains();
        const dualOutputAudible = outputGains.stream > 0 && outputGains.headphone > 0;
        const delays = resolveNativeStartDelays(this.offsetMs, dualOutputAudible);
        const position = this.nativeHeadphonePlayer.currentTime;

        this.nativeStreamPlayer.pause();
        this.nativeHeadphonePlayer.pause();
        this.nativeStreamPlayer.seek(position);
        this.nativeHeadphonePlayer.seek(position);

        if (outputGains.stream > 0) this.nativeStreamPlayer.play(delays.stream);
        if (outputGains.headphone > 0) this.nativeHeadphonePlayer.play(delays.headphone);
    } else {
        // SoundTouch mode:
        // 1. Ensure both AudioContexts are actively running before playback
        await Promise.all([
          this.streamPlayer.resume(),
          this.headphonePlayer.resume()
        ]);

        // 2. Align start playheads only when mid-track (> 0.05s) to avoid wiping startup buffer
        const position = this.headphonePlayer.currentTime;
        if (position > 0.05) {
          this.streamPlayer.seek(position);
          this.headphonePlayer.seek(position);
        }
        this.streamPlayer.setSlew(1.0);
        this.headphonePlayer.setSlew(1.0);
        this.driftInitialized = false;
        this.smoothedDrift = 0;

        // 3. Trigger playback: Start physical master (headphone) first to offset DAC startup delay
        this.headphonePlayer.play();
        this.streamPlayer.play();
    }
    this.startTimer();
  }

  pause(): void {
    if (this.activeMode === 'native') {
        this.nativeStreamPlayer.pause();
        this.nativeHeadphonePlayer.pause();
    } else {
        this.streamPlayer.pause();
        this.headphonePlayer.pause();
        this.streamPlayer.setSlew(1.0);
    }
    this.driftInitialized = false;
    this.smoothedDrift = 0;
    this.stopTimer();
    const time = this.getCurrentTime();
    this.timeUpdateSubscribers.forEach(cb => cb(time));
  }

  stop(): void {
    if (this.activeMode === 'native') {
        this.nativeStreamPlayer.stop();
        this.nativeHeadphonePlayer.stop();
    } else {
        this.streamPlayer.stop();
        this.headphonePlayer.stop();
        this.streamPlayer.setSlew(1.0);
    }
    this.driftInitialized = false;
    this.smoothedDrift = 0;
    this.stopTimer();
    this.timeUpdateSubscribers.forEach(cb => cb(0));
  }

  seek(positionSeconds: number): void {
    if (this.trimBounds) {
      const maxVirtual = Math.max(0, this.trimBounds.end - this.trimBounds.start);
      const clampedVirtual = Math.max(0, Math.min(positionSeconds, maxVirtual));
      const rawTarget = this.trimBounds.start + clampedVirtual;
      this.seekRaw(rawTarget);
      this.timeUpdateSubscribers.forEach(cb => cb(clampedVirtual));
    } else {
      this.seekRaw(positionSeconds);
      this.timeUpdateSubscribers.forEach(cb => cb(positionSeconds));
    }
  }

  private seekRaw(positionSeconds: number): void {
    this.driftInitialized = false;
    this.smoothedDrift = 0;
    this.lastEmergencySeekTime = 0;
    if (this.activeMode === 'native') {
        const shouldResume = this.isPlaying();
        this.nativeStreamPlayer.pause();
        this.nativeHeadphonePlayer.pause();
        this.nativeStreamPlayer.seek(positionSeconds);
        this.nativeHeadphonePlayer.seek(positionSeconds);
        if (shouldResume) this.play();
    } else {
        this.streamPlayer.seek(positionSeconds);
        this.headphonePlayer.seek(positionSeconds);
        this.streamPlayer.setSlew(1.0);
    }
  }

  private getRawCurrentTime(): number {
    return this.activeMode === 'native' ? this.nativeHeadphonePlayer.currentTime : this.headphonePlayer.currentTime;
  }

  private getRawDuration(): number {
    return this.activeMode === 'native' ? this.nativeHeadphonePlayer.duration : this.headphonePlayer.duration;
  }

  getCurrentTime(): number {
    const raw = this.getRawCurrentTime();
    if (!this.trimBounds) return raw;
    return Math.max(0, Math.min(raw - this.trimBounds.start, this.trimBounds.end - this.trimBounds.start));
  }

  getDuration(): number {
    const raw = this.getRawDuration();
    if (!this.trimBounds) return raw;
    return Math.max(0, this.trimBounds.end - this.trimBounds.start);
  }

  isPlaying(): boolean {
    return this.activeMode === 'native'
      ? this.nativeHeadphonePlayer.isPlaying || this.nativeHeadphonePlayer.isPendingPlay
      : this.headphonePlayer.isPlaying;
  }

  onTimeUpdate(callback: (timeSeconds: number) => void): () => void {
    this.timeUpdateSubscribers.add(callback);
    return () => this.timeUpdateSubscribers.delete(callback);
  }

  onEnded(callback: () => void): () => void {
    this.endedSubscribers.add(callback);
    return () => this.endedSubscribers.delete(callback);
  }

  onVolumeChange(callback: (track: TrackType, volume: number) => void): () => void {
    this.volumeCallbacks.add(callback);
    return () => this.volumeCallbacks.delete(callback);
  }

  async enumerateOutputDevices(): Promise<MediaDeviceInfo[]> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return [];
    if (this.deviceRefreshPromise) return this.deviceRefreshPromise;

    this.deviceRefreshPromise = (async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const audioOutputs = devices.filter((d) => d.kind === 'audiooutput');
        if (!this.isDisposed) {
          this.outputDevices = audioOutputs;
        }
        return audioOutputs;
      } catch (err) {
        return [];
      } finally {
        this.deviceRefreshPromise = null;
      }
    })();

    return this.deviceRefreshPromise;
  }

  private async refreshOutputDevices(): Promise<void> {
    await this.enumerateOutputDevices();
    if (!this.isDisposed) {
      this.applyTrackVolumes();
    }
  }

  async setOutputDevice(role: OutputRole, deviceId: string | null): Promise<void> {
    const restartNativePlayback = this.activeMode === 'native' && this.isPlaying();
    if (role === 'stream') {
      this.streamDeviceId = deviceId;
      await this.streamPlayer.setSinkId(deviceId);
      await this.nativeStreamPlayer.setSinkId(deviceId);
    } else {
      this.headphoneDeviceId = deviceId;
      await this.headphonePlayer.setSinkId(deviceId);
      await this.nativeHeadphonePlayer.setSinkId(deviceId);
    }
    if (
      this.outputDevices.length === 0
      || (deviceId && deviceId !== 'default' && deviceId !== 'communications' && !this.outputDevices.some((d) => d.deviceId === deviceId))
    ) {
      await this.enumerateOutputDevices();
    }
    if (this.isDisposed) return;
    this.applyTrackVolumes();
    if (restartNativePlayback) this.seek(this.getCurrentTime());
  }

  setOutputVolume(role: OutputRole, volume: number): void {
    const restartNativePlayback = this.activeMode === 'native' && this.isPlaying();
    if (role === 'stream') {
      this.streamOutputGain = volume;
    } else {
      this.headphoneOutputGain = volume;
    }
    this.applyTrackVolumes();
    if (restartNativePlayback) this.seek(this.getCurrentTime());
  }

  setTrackVolume(track: TrackType, volume: number): void {
    if (track === 'instrumental') {
      this.instrVolume = volume;
    } else {
      this.vocalVolume = volume;
    }
    this.applyTrackVolumes();
    this.volumeCallbacks.forEach(cb => cb(track, volume));
  }

  setPlaybackTransform(transform: PlaybackTransform): void {
    this.transform = transform;
    this.streamPlayer.setTransform(transform);
    this.headphonePlayer.setTransform(transform);
  }

  setOffset(offsetMs: number): void {
    // offsetMs > 0 => Delay Monitor (Headphone)
    // offsetMs < 0 => Delay Stream
    this.offsetMs = offsetMs;
    const abs = Math.abs(offsetMs) / 1000;

    if (offsetMs > 0) {
      this.headphonePlayer.setDelay(abs);
      this.streamPlayer.setDelay(0);
    } else {
      this.headphonePlayer.setDelay(0);
      this.streamPlayer.setDelay(abs);
    }

    if (this.activeMode === 'native' && this.isPlaying()) {
      this.seek(this.getCurrentTime());
    }
  }

  setLoop(loop: boolean): void {
    this.streamPlayer.loop = loop;
    this.headphonePlayer.loop = loop;
    this.nativeStreamPlayer.loop = loop;
    this.nativeHeadphonePlayer.loop = loop;
  }

  getPlaybackTransform(): PlaybackTransform {
    return this.transform;
  }

  dispose() {
    this.isDisposed = true;
    if (this.deviceChangeHandler && typeof navigator !== 'undefined' && navigator.mediaDevices?.removeEventListener) {
      navigator.mediaDevices.removeEventListener('devicechange', this.deviceChangeHandler);
      this.deviceChangeHandler = null;
    }
    this.streamPlayer.dispose();
    this.headphonePlayer.dispose();
    this.nativeStreamPlayer.dispose();
    this.nativeHeadphonePlayer.dispose();
  }

  getSampleRate(role: OutputRole): number {
    return this.activeMode === 'native'
        ? (role === 'stream' ? this.nativeStreamPlayer.sampleRate : this.nativeHeadphonePlayer.sampleRate)
        : (role === 'stream' ? this.streamPlayer.sampleRate : this.headphonePlayer.sampleRate);
  }

  getVolume(role: OutputRole): number {
    return this.activeMode === 'native'
        ? (role === 'stream' ? this.nativeStreamPlayer.volume : this.nativeHeadphonePlayer.volume)
        : (role === 'stream' ? this.streamPlayer.volume : this.headphonePlayer.volume);
  }

  getTrackVolume(track: TrackType): number {
    return track === 'instrumental' ? this.instrVolume : this.vocalVolume;
  }

  private getResolvedOutputGains() {
    return resolveOutputGains({
      streamDeviceId: this.streamDeviceId,
      headphoneDeviceId: this.headphoneDeviceId,
      streamOutputGain: this.streamOutputGain,
      headphoneOutputGain: this.headphoneOutputGain,
      outputDevices: this.outputDevices,
    });
  }

  private getNativeCompletionRole(): OutputRole {
    const outputGains = this.getResolvedOutputGains();
    const dualOutputAudible = outputGains.stream > 0 && outputGains.headphone > 0;
    return resolveNativeCompletionRole(this.offsetMs, dualOutputAudible);
  }
}

const audioEngine: AudioEngine = new DualAudioEngine();

export default audioEngine;
