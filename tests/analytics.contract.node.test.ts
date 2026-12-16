import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ANALYTICS_NOTICE_VERSION,
  categorizeAnalyticsFailure,
  createDefaultAnalyticsSettings,
  durationBucketFromMilliseconds,
  isAnalyticsEvent,
  normalizeAnalyticsSettings,
  shouldPromptForAnalyticsConsent,
} from '../shared/analytics.ts';

describe('analytics consent settings', () => {
  it('defaults to unset consent for users without analytics settings', () => {
    assert.deepEqual(createDefaultAnalyticsSettings(), {
      consent: 'unset',
      noticeVersion: ANALYTICS_NOTICE_VERSION,
    });
    assert.deepEqual(normalizeAnalyticsSettings(undefined), {
      consent: 'unset',
      noticeVersion: ANALYTICS_NOTICE_VERSION,
    });
  });

  it('requires a new choice when the privacy notice version changes', () => {
    assert.deepEqual(normalizeAnalyticsSettings({
      consent: 'enabled',
      noticeVersion: ANALYTICS_NOTICE_VERSION - 1,
      decidedAt: '2026-05-01T00:00:00.000Z',
    }), {
      consent: 'unset',
      noticeVersion: ANALYTICS_NOTICE_VERSION,
    });
  });

  it('preserves an explicit decision for the current notice version', () => {
    assert.deepEqual(normalizeAnalyticsSettings({
      consent: 'disabled',
      noticeVersion: ANALYTICS_NOTICE_VERSION,
      decidedAt: '2026-05-26T00:00:00.000Z',
    }), {
      consent: 'disabled',
      noticeVersion: ANALYTICS_NOTICE_VERSION,
      decidedAt: '2026-05-26T00:00:00.000Z',
    });
  });

  it('prompts only until the current notice has an explicit decision', () => {
    assert.equal(shouldPromptForAnalyticsConsent(createDefaultAnalyticsSettings()), true);
    assert.equal(shouldPromptForAnalyticsConsent({
      consent: 'enabled',
      noticeVersion: ANALYTICS_NOTICE_VERSION,
    }), false);
    assert.equal(shouldPromptForAnalyticsConsent({
      consent: 'disabled',
      noticeVersion: ANALYTICS_NOTICE_VERSION,
    }), false);
  });
});

describe('analytics event allowlist', () => {
  it('accepts only defined categorical product events', () => {
    assert.equal(isAnalyticsEvent({ type: 'App.Launched' }), true);
    assert.equal(isAnalyticsEvent({
      type: 'App.Launched',
      separationEngine: 'gpu',
      smartLyricsEngine: 'cpu',
      bgmMode: 'auto',
      loudnessEnabled: true,
      vocalRangeConfigured: true,
      vocalRangeAutoShow: false,
      customStorageUsed: true,
    }), true);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.SeparationSetupFinished',
      result: 'success',
      mode: 'gpu',
      durationBucket: '1m_to_5m',
    }), true);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.SeparationFinished',
      result: 'failure',
      quality: 'normal',
      device: 'cpu',
      fallback: true,
      durationBucket: '10s_to_1m',
      failureCategory: 'model_download',
    }), true);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.DownloadFinished',
      result: 'success',
      target: 'bgm',
      durationBucket: '10s_to_1m',
    }), true);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.SmartLyricsSetupFinished',
      result: 'failure',
      variant: 'gpu',
      durationBucket: '10s_to_1m',
      failureCategory: 'disk_space',
    }), true);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.SmartLyricsFinished',
      result: 'success',
      mode: 'retime',
      device: 'gpu',
      outcome: 'review',
      durationBucket: '10s_to_1m',
    }), true);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.BgmPlaybackStarted',
      mode: 'auto',
    }), true);
    assert.equal(isAnalyticsEvent({ type: 'Feature.SongTrimSaved' }), true);
    for (const action of ['hud_opened', 'recommendation_applied', 'profile_saved', 'auto_show_on', 'auto_show_off'] as const) {
      assert.equal(isAnalyticsEvent({ type: 'Feature.VocalRangeActionUsed', action }), true);
    }
    for (const action of ['pronunciation_edit', 'waveform_used', 'multi_select'] as const) {
      assert.equal(isAnalyticsEvent({ type: 'Feature.LyricsActionUsed', action }), true);
    }
    assert.equal(isAnalyticsEvent({
      type: 'Feature.ObsLinkCopied',
      kind: 'setlist',
      designClass: 'built_in',
      builtInTemplateId: 'cassette_deck',
    }), true);
  });

  it('accepts the v3.6 appearance, overlay link and theme sharing categories', () => {
    assert.equal(isAnalyticsEvent({
      type: 'App.Launched',
      skin: 'sakura',
      motion: 'reduced',
      christmasLookOn: true,
      christmasOverlayEffectsOn: false,
    }), true);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.ObsLinkCopied',
      kind: 'lyrics',
      designClass: 'custom',
      lyricsLayoutId: 'karaoke',
      method: 'drag',
      source: 'overlays_page',
    }), true);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.ObsLinkCopied',
      kind: 'setlist',
      designClass: 'built_in',
      builtInTemplateId: 'phone_player',
      method: 'copy',
      source: 'stream_mode',
    }), true);
    for (const action of ['export', 'import'] as const) {
      assert.equal(isAnalyticsEvent({ type: 'Feature.OverlayThemeShared', action, result: 'success' }), true);
    }
  });

  it('rejects free-form values in the v3.6 categories', () => {
    assert.equal(isAnalyticsEvent({ type: 'App.Launched', skin: '#ff00aa' }), false);
    assert.equal(isAnalyticsEvent({ type: 'App.Launched', motion: 'fast' }), false);
    assert.equal(isAnalyticsEvent({ type: 'App.Launched', christmasLookOn: 'yes' }), false);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.ObsLinkCopied',
      kind: 'lyrics',
      designClass: 'custom',
      lyricsLayoutId: 'my-private-layout',
    }), false);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.ObsLinkCopied',
      kind: 'setlist',
      designClass: 'built_in',
      builtInTemplateId: 'classic_list',
      lyricsLayoutId: 'karaoke',
    }), false);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.ObsLinkCopied',
      kind: 'lyrics',
      designClass: 'built_in',
      method: 'email',
    }), false);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.ObsLinkCopied',
      kind: 'lyrics',
      designClass: 'built_in',
      url: 'http://localhost:10001/obs/lyrics?design=private',
    }), false);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.OverlayThemeShared',
      action: 'export',
      result: 'success',
      themeName: 'My private theme',
    }), false);
    assert.equal(isAnalyticsEvent({ type: 'Feature.OverlayThemeShared', action: 'delete', result: 'success' }), false);
  });

  it('rejects content-bearing or arbitrary event properties', () => {
    assert.equal(isAnalyticsEvent({
      type: 'App.Launched',
      customSongsPath: 'D:\\Karaoke\\Songs',
    }), false);
    assert.equal(isAnalyticsEvent({
      type: 'App.Launched',
      lowestMidi: 48,
    }), false);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.VocalRangeActionUsed',
      action: 'profile_saved',
      lowestMidi: 48,
      highestMidi: 72,
    }), false);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.SongTrimSaved',
      trimStart: 12.5,
      trimEnd: 180.0,
    }), false);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.SmartLyricsFinished',
      result: 'success',
      mode: 'auto',
      durationBucket: '10s_to_1m',
      songTitle: 'private title',
    }), false);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.OnlineSearchUsed',
      query: 'secret unreleased cover',
    }), false);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.SeparationFinished',
      result: 'failure',
      quality: 'normal',
      durationBucket: '10s_to_1m',
      failureCategory: 'model_download',
      error: 'D:\\private\\song.wav',
    }), false);
    assert.equal(isAnalyticsEvent({
      type: 'Feature.ObsLinkCopied',
      kind: 'setlist',
      designClass: 'custom',
      builtInTemplateId: 'my-private-overlay',
    }), false);
  });
});

describe('analytics property sanitizers', () => {
  it('reduces durations to fixed buckets', () => {
    assert.equal(durationBucketFromMilliseconds(500), 'under_10s');
    assert.equal(durationBucketFromMilliseconds(10_000), '10s_to_1m');
    assert.equal(durationBucketFromMilliseconds(60_000), '1m_to_5m');
    assert.equal(durationBucketFromMilliseconds(300_000), 'over_5m');
    assert.equal(durationBucketFromMilliseconds(Number.NaN), 'under_10s');
  });

  it('reduces failures to fixed categories without returning raw details', () => {
    assert.equal(categorizeAnalyticsFailure(new Error('fetch timed out')), 'network');
    assert.equal(categorizeAnalyticsFailure(new Error('permission denied writing file')), 'permission');
    assert.equal(categorizeAnalyticsFailure(new Error('ENOSPC: disk-space full')), 'disk_space');
    assert.equal(categorizeAnalyticsFailure(new Error('使用者已取消')), 'interrupted');
    assert.equal(categorizeAnalyticsFailure(new Error('verification failed')), 'model_download');
    assert.equal(categorizeAnalyticsFailure(new Error('packages install failed')), 'runtime_start');
    assert.equal(categorizeAnalyticsFailure(new Error('private song title')), 'unknown');
  });
});
