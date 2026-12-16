import type { SupportedLanguage } from './i18n';
import type { SetlistTemplateId } from './overlayTemplates';

export const ANALYTICS_NOTICE_VERSION = 2;

export type AnalyticsConsent = 'unset' | 'enabled' | 'disabled';

export interface AnalyticsSettings {
  consent: AnalyticsConsent;
  noticeVersion: number;
  decidedAt?: string;
}

export interface TelemetryClientRecord {
  version: 1;
  clientId: string;
}

export type AnalyticsReleaseChannel = 'beta' | 'stable';
export type AnalyticsWindowsVersion = '10' | '11' | 'other';
export type AnalyticsEngineStatus = 'gpu' | 'cpu' | 'not_installed';
export type AnalyticsComputeDevice = 'gpu' | 'cpu';
export type AnalyticsBgmMode = 'auto' | 'manual' | 'disabled';
export type AnalyticsSkin = 'classic' | 'midnight' | 'sakura' | 'graphite' | 'custom';
export type AnalyticsMotion = 'system' | 'full' | 'reduced' | 'off';
export type AnalyticsLyricsLayout = 'classic_scroll' | 'karaoke' | 'caption_box' | 'card_pop';
export type AnalyticsSmartLyricsOutcome = 'written' | 'review' | 'mismatch' | 'needs-lyrics' | 'found';
export type AnalyticsVocalRangeAction =
  | 'hud_opened'
  | 'recommendation_applied'
  | 'profile_saved'
  | 'auto_show_on'
  | 'auto_show_off';
export type DurationBucket = 'under_10s' | '10s_to_1m' | '1m_to_5m' | 'over_5m';
export type FailureCategory =
  | 'network'
  | 'model_download'
  | 'runtime_start'
  | 'process_exit'
  | 'invalid_input'
  | 'disk_space'
  | 'interrupted'
  | 'permission'
  | 'unknown';
export type AnalyticsResult = 'success' | 'failure';

export interface AnalyticsCommonProperties {
  appVersion: string;
  releaseChannel: AnalyticsReleaseChannel;
  uiLanguage: SupportedLanguage;
  windowsVersion: AnalyticsWindowsVersion;
}

export type AnalyticsEvent =
  | {
      type: 'App.Launched';
      separationEngine?: AnalyticsEngineStatus;
      smartLyricsEngine?: AnalyticsEngineStatus;
      bgmMode?: AnalyticsBgmMode;
      loudnessEnabled?: boolean;
      vocalRangeConfigured?: boolean;
      vocalRangeAutoShow?: boolean;
      customStorageUsed?: boolean;
      skin?: AnalyticsSkin;
      motion?: AnalyticsMotion;
      /** Sent only during the Christmas season: whether the app's Christmas look is on. */
      christmasLookOn?: boolean;
      /** Sent only during the Christmas season: whether Christmas effects are on for overlays. */
      christmasOverlayEffectsOn?: boolean;
    }
  | { type: 'Privacy.AnalyticsEnabled'; noticeVersion: number }
  | { type: 'Feature.StreamModeEntered' }
  | { type: 'Feature.OnlineSearchUsed' }
  | { type: 'Feature.OnlinePlaybackStarted' }
  | {
      type: 'Feature.DownloadFinished';
      result: AnalyticsResult;
      target: 'original' | 'instrumental' | 'custom' | 'bgm';
      durationBucket: DurationBucket;
      failureCategory?: FailureCategory;
    }
  | {
      type: 'Feature.SeparationSetupFinished';
      result: AnalyticsResult;
      mode: AnalyticsComputeDevice;
      durationBucket: DurationBucket;
      failureCategory?: FailureCategory;
    }
  | {
      type: 'Feature.SeparationFinished';
      result: AnalyticsResult;
      quality: 'high' | 'normal' | 'fast';
      durationBucket: DurationBucket;
      device?: AnalyticsComputeDevice;
      fallback?: boolean;
      failureCategory?: FailureCategory;
    }
  | {
      type: 'Feature.SmartLyricsSetupFinished';
      result: AnalyticsResult;
      variant: AnalyticsComputeDevice;
      durationBucket: DurationBucket;
      failureCategory?: FailureCategory;
    }
  | {
      type: 'Feature.SmartLyricsFinished';
      result: AnalyticsResult;
      mode: 'auto' | 'fix' | 'retime' | 'find';
      device?: AnalyticsComputeDevice;
      outcome?: AnalyticsSmartLyricsOutcome;
      durationBucket: DurationBucket;
      failureCategory?: FailureCategory;
    }
  | { type: 'Feature.BgmPlaybackStarted'; mode: 'auto' | 'manual' }
  | { type: 'Feature.SongTrimSaved' }
  | { type: 'Feature.VocalRangeActionUsed'; action: AnalyticsVocalRangeAction }
  | {
      type: 'Feature.LyricsActionUsed';
      action:
        | 'online_search'
        | 'raw_save'
        | 'lrc_save'
        | 'tap_sync'
        | 'smart_align'
        | 'japanese_assist'
        | 'pronunciation_edit'
        | 'waveform_used'
        | 'multi_select';
    }
  | {
      type: 'Feature.ObsLinkCopied';
      kind: 'lyrics' | 'setlist';
      designClass: 'built_in' | 'custom';
      builtInTemplateId?: SetlistTemplateId;
      /** Lyrics only: the built-in layout of the design. */
      lyricsLayoutId?: AnalyticsLyricsLayout;
      /** Copied with the button, or dragged onto OBS. */
      method?: 'copy' | 'drag';
      source?: 'overlays_page' | 'stream_mode';
    }
  | { type: 'Feature.OverlayThemeShared'; action: 'export' | 'import'; result: AnalyticsResult }
  | { type: 'Audio.OutputSafetyTriggered'; reason: 'overlapping_devices' }
  | { type: 'Reliability.SettingsRecovery'; result: 'restored_backup' | 'defaulted_after_corruption' }
  | { type: 'Reliability.OverlayTransportFallback'; from: 'websocket'; to: 'sse' }
  | {
      type: 'Update.Result';
      stage: 'check' | 'download' | 'install';
      result: AnalyticsResult;
      failureCategory?: FailureCategory;
    };

const CONSENTS = new Set<AnalyticsConsent>(['unset', 'enabled', 'disabled']);
const RESULTS = new Set<AnalyticsResult>(['success', 'failure']);
const DURATIONS = new Set<DurationBucket>(['under_10s', '10s_to_1m', '1m_to_5m', 'over_5m']);
const ENGINE_STATUSES = new Set<AnalyticsEngineStatus>(['gpu', 'cpu', 'not_installed']);
const COMPUTE_DEVICES = new Set<AnalyticsComputeDevice>(['gpu', 'cpu']);
const BGM_MODES = new Set<AnalyticsBgmMode>(['auto', 'manual', 'disabled']);
const SKINS = new Set<AnalyticsSkin>(['classic', 'midnight', 'sakura', 'graphite', 'custom']);
const MOTIONS = new Set<AnalyticsMotion>(['system', 'full', 'reduced', 'off']);
const LYRICS_LAYOUTS = new Set<AnalyticsLyricsLayout>(['classic_scroll', 'karaoke', 'caption_box', 'card_pop']);
const SMART_LYRICS_OUTCOMES = new Set<AnalyticsSmartLyricsOutcome>([
  'written',
  'review',
  'mismatch',
  'needs-lyrics',
  'found',
]);
const VOCAL_RANGE_ACTIONS = new Set<AnalyticsVocalRangeAction>([
  'hud_opened',
  'recommendation_applied',
  'profile_saved',
  'auto_show_on',
  'auto_show_off',
]);
const LYRICS_ACTIONS = new Set([
  'online_search',
  'raw_save',
  'lrc_save',
  'tap_sync',
  'smart_align',
  'japanese_assist',
  'pronunciation_edit',
  'waveform_used',
  'multi_select',
]);
const FAILURES = new Set<FailureCategory>([
  'network',
  'model_download',
  'runtime_start',
  'process_exit',
  'invalid_input',
  'disk_space',
  'interrupted',
  'permission',
  'unknown',
]);
const SETLIST_TEMPLATE_IDS = new Set<SetlistTemplateId>([
  'classic_list',
  'record_card',
  'compact_strip',
  'neon_signboard',
  'countdown_counter',
  'index_grid',
  'pager_console',
  'cassette_deck',
  'stage_marquee',
  'photo_stack',
  'vertical_column',
  'spinning_disk_list',
  'phone_player',
]);

export function createDefaultAnalyticsSettings(): AnalyticsSettings {
  return {
    consent: 'unset',
    noticeVersion: ANALYTICS_NOTICE_VERSION,
  };
}

export function normalizeAnalyticsSettings(value: unknown): AnalyticsSettings {
  if (!isRecord(value)
    || value.noticeVersion !== ANALYTICS_NOTICE_VERSION
    || typeof value.consent !== 'string'
    || !CONSENTS.has(value.consent as AnalyticsConsent)) {
    return createDefaultAnalyticsSettings();
  }

  const consent = value.consent as AnalyticsConsent;
  if (consent === 'unset') return createDefaultAnalyticsSettings();

  return {
    consent,
    noticeVersion: ANALYTICS_NOTICE_VERSION,
    ...(typeof value.decidedAt === 'string' ? { decidedAt: value.decidedAt } : {}),
  };
}

export function shouldPromptForAnalyticsConsent(settings: AnalyticsSettings): boolean {
  return settings.noticeVersion !== ANALYTICS_NOTICE_VERSION || settings.consent === 'unset';
}

export function durationBucketFromMilliseconds(milliseconds: number): DurationBucket {
  const duration = Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : 0;
  if (duration < 10_000) return 'under_10s';
  if (duration < 60_000) return '10s_to_1m';
  if (duration < 300_000) return '1m_to_5m';
  return 'over_5m';
}

export function categorizeAnalyticsFailure(error: unknown): FailureCategory {
  const message = String(error instanceof Error ? error.message : error).toLowerCase();

  if (['disk-space', 'disk space', 'enospc', '磁碟空間不足', '磁碟可用空間不足'].some((term) => message.includes(term))) {
    return 'disk_space';
  }
  if (['model', 'onnx', 'verification', 'checksum'].some((term) => message.includes(term))) return 'model_download';
  if (['network', 'fetch', 'socket', 'timeout', 'timed out', 'http'].some((term) => message.includes(term))) return 'network';
  if (['cancel', 'abort', 'interrupt', '已取消'].some((term) => message.includes(term))) return 'interrupted';
  if (['permission', 'denied', 'eacces', 'eperm'].some((term) => message.includes(term))) return 'permission';
  if (['spawn', 'python', 'enoent', 'runtime', 'packages', 'pip'].some((term) => message.includes(term))) return 'runtime_start';
  if (['exit code', 'process failed', 'sigterm'].some((term) => message.includes(term))) return 'process_exit';
  if (['invalid', 'not found', 'unsupported'].some((term) => message.includes(term))) return 'invalid_input';
  return 'unknown';
}

export function isAnalyticsEvent(value: unknown): value is AnalyticsEvent {
  if (!isRecord(value) || typeof value.type !== 'string') return false;

  switch (value.type) {
    case 'App.Launched':
      return hasOnlyKeys(value, [
        'type',
        'separationEngine',
        'smartLyricsEngine',
        'bgmMode',
        'loudnessEnabled',
        'vocalRangeConfigured',
        'vocalRangeAutoShow',
        'customStorageUsed',
        'skin',
        'motion',
        'christmasLookOn',
        'christmasOverlayEffectsOn',
      ])
        && (value.separationEngine === undefined || ENGINE_STATUSES.has(value.separationEngine as AnalyticsEngineStatus))
        && (value.smartLyricsEngine === undefined || ENGINE_STATUSES.has(value.smartLyricsEngine as AnalyticsEngineStatus))
        && (value.bgmMode === undefined || BGM_MODES.has(value.bgmMode as AnalyticsBgmMode))
        && isOptionalBoolean(value.loudnessEnabled)
        && isOptionalBoolean(value.vocalRangeConfigured)
        && isOptionalBoolean(value.vocalRangeAutoShow)
        && isOptionalBoolean(value.customStorageUsed)
        && (value.skin === undefined || SKINS.has(value.skin as AnalyticsSkin))
        && (value.motion === undefined || MOTIONS.has(value.motion as AnalyticsMotion))
        && isOptionalBoolean(value.christmasLookOn)
        && isOptionalBoolean(value.christmasOverlayEffectsOn);
    case 'Feature.StreamModeEntered':
    case 'Feature.OnlineSearchUsed':
    case 'Feature.OnlinePlaybackStarted':
    case 'Feature.SongTrimSaved':
      return hasExactKeys(value, ['type']);
    case 'Privacy.AnalyticsEnabled':
      return hasExactKeys(value, ['type', 'noticeVersion'])
        && value.noticeVersion === ANALYTICS_NOTICE_VERSION;
    case 'Feature.DownloadFinished':
      return hasOptionalFailureKeys(value, ['type', 'result', 'target', 'durationBucket'])
        && RESULTS.has(value.result as AnalyticsResult)
        && ['original', 'instrumental', 'custom', 'bgm'].includes(String(value.target))
        && DURATIONS.has(value.durationBucket as DurationBucket);
    case 'Feature.SeparationSetupFinished':
      return hasOptionalFailureKeys(value, ['type', 'result', 'mode', 'durationBucket'])
        && RESULTS.has(value.result as AnalyticsResult)
        && COMPUTE_DEVICES.has(value.mode as AnalyticsComputeDevice)
        && DURATIONS.has(value.durationBucket as DurationBucket);
    case 'Feature.SeparationFinished':
      return hasRequiredKeysAndAllowed(value, ['type', 'result', 'quality', 'durationBucket'], ['device', 'fallback', 'failureCategory'])
        && RESULTS.has(value.result as AnalyticsResult)
        && ['high', 'normal', 'fast'].includes(String(value.quality))
        && DURATIONS.has(value.durationBucket as DurationBucket)
        && (value.device === undefined || COMPUTE_DEVICES.has(value.device as AnalyticsComputeDevice))
        && isOptionalBoolean(value.fallback)
        && isOptionalFailureCategory(value.failureCategory);
    case 'Feature.SmartLyricsSetupFinished':
      return hasOptionalFailureKeys(value, ['type', 'result', 'variant', 'durationBucket'])
        && RESULTS.has(value.result as AnalyticsResult)
        && COMPUTE_DEVICES.has(value.variant as AnalyticsComputeDevice)
        && DURATIONS.has(value.durationBucket as DurationBucket);
    case 'Feature.SmartLyricsFinished':
      return hasRequiredKeysAndAllowed(value, ['type', 'result', 'mode', 'durationBucket'], ['device', 'outcome', 'failureCategory'])
        && RESULTS.has(value.result as AnalyticsResult)
        && ['auto', 'fix', 'retime', 'find'].includes(String(value.mode))
        && DURATIONS.has(value.durationBucket as DurationBucket)
        && (value.device === undefined || COMPUTE_DEVICES.has(value.device as AnalyticsComputeDevice))
        && (value.outcome === undefined || SMART_LYRICS_OUTCOMES.has(value.outcome as AnalyticsSmartLyricsOutcome))
        && isOptionalFailureCategory(value.failureCategory);
    case 'Feature.BgmPlaybackStarted':
      return hasExactKeys(value, ['type', 'mode'])
        && ['auto', 'manual'].includes(String(value.mode));
    case 'Feature.VocalRangeActionUsed':
      return hasExactKeys(value, ['type', 'action'])
        && VOCAL_RANGE_ACTIONS.has(value.action as AnalyticsVocalRangeAction);
    case 'Feature.LyricsActionUsed':
      return hasExactKeys(value, ['type', 'action'])
        && LYRICS_ACTIONS.has(String(value.action));
    case 'Feature.ObsLinkCopied': {
      const requiredKeys = value.designClass === 'built_in' && value.kind === 'setlist'
        ? ['type', 'kind', 'designClass', 'builtInTemplateId']
        : ['type', 'kind', 'designClass'];
      const optionalKeys = value.kind === 'lyrics' ? ['lyricsLayoutId', 'method', 'source'] : ['method', 'source'];
      return hasRequiredKeysAndAllowed(value, requiredKeys, optionalKeys)
        && ['lyrics', 'setlist'].includes(String(value.kind))
        && ['built_in', 'custom'].includes(String(value.designClass))
        && (value.kind !== 'setlist' || value.designClass !== 'built_in'
          || SETLIST_TEMPLATE_IDS.has(value.builtInTemplateId as SetlistTemplateId))
        && (value.lyricsLayoutId === undefined || LYRICS_LAYOUTS.has(value.lyricsLayoutId as AnalyticsLyricsLayout))
        && (value.method === undefined || ['copy', 'drag'].includes(String(value.method)))
        && (value.source === undefined || ['overlays_page', 'stream_mode'].includes(String(value.source)));
    }
    case 'Feature.OverlayThemeShared':
      return hasExactKeys(value, ['type', 'action', 'result'])
        && ['export', 'import'].includes(String(value.action))
        && RESULTS.has(value.result as AnalyticsResult);
    case 'Audio.OutputSafetyTriggered':
      return hasExactKeys(value, ['type', 'reason']) && value.reason === 'overlapping_devices';
    case 'Reliability.SettingsRecovery':
      return hasExactKeys(value, ['type', 'result'])
        && ['restored_backup', 'defaulted_after_corruption'].includes(String(value.result));
    case 'Reliability.OverlayTransportFallback':
      return hasExactKeys(value, ['type', 'from', 'to']) && value.from === 'websocket' && value.to === 'sse';
    case 'Update.Result':
      return hasOptionalFailureKeys(value, ['type', 'stage', 'result'])
        && ['check', 'download', 'install'].includes(String(value.stage))
        && RESULTS.has(value.result as AnalyticsResult);
    default:
      return false;
  }
}

function isOptionalBoolean(value: unknown): boolean {
  return value === undefined || typeof value === 'boolean';
}

function isOptionalFailureCategory(value: unknown): boolean {
  return value === undefined || FAILURES.has(value as FailureCategory);
}

function hasRequiredKeysAndAllowed(
  value: Record<string, unknown>,
  requiredKeys: string[],
  optionalKeys: string[],
): boolean {
  const allowedKeys = [...requiredKeys, ...optionalKeys];
  return hasOnlyKeys(value, allowedKeys) && requiredKeys.every((key) => key in value);
}

function hasOptionalFailureKeys(value: Record<string, unknown>, requiredKeys: string[]): boolean {
  return hasRequiredKeysAndAllowed(value, requiredKeys, ['failureCategory'])
    && isOptionalFailureCategory(value.failureCategory);
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every((key) => key in value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
