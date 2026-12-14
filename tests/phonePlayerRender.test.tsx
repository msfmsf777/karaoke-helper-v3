import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createDefaultSetlistConfig } from '../shared/overlayTemplates';
import { SAMPLE_SETLIST_STATE, TemplatedSetlistOverlay, type OverlaySetlistState } from '../src/components/overlayTemplates/OverlayTemplateRenderers';

const design = (options: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => {
  const config = createDefaultSetlistConfig('phone_player', 'glass');
  return { id: 'p', name: 'p', config: { ...config, ...extra, templateOptions: { ...config.templateOptions, ...options } } };
};
const withCover: OverlaySetlistState = {
  ...SAMPLE_SETLIST_STATE,
  songs: { ...SAMPLE_SETLIST_STATE.songs, 'sample-current': { ...SAMPLE_SETLIST_STATE.songs['sample-current'], thumbnailUrl: 'cover.png' } },
};
const render = (d: ReturnType<typeof design>, state: OverlaySetlistState) =>
  renderToStaticMarkup(<TemplatedSetlistOverlay design={d as never} state={state} preview />);

describe('Phone player cover and progress', () => {
  it('the cover replaces the disc by default', () => {
    const html = render(design(), withCover);
    expect(html).toContain('data-part="cover"');
    expect(html).not.toContain('data-part="disc"');
  });

  it('"On the disc label" puts the cover inside the spinning disc', () => {
    const html = render(design({ phoneCover: 'label' }), withCover);
    expect(html).toMatch(/data-part="disc"[^>]*>.*data-part="disc-label"/);
    expect(html).toMatch(/data-part="disc"[^>]*animation:khelperSetlistDiskSpin/);
  });

  it('while playing, the line shows the time into the song', () => {
    const html = render(design(), { ...SAMPLE_SETLIST_STATE, playback: { songId: 'sample-current', currentTime: 113, isPlaying: true } });
    expect(html).toContain('width:50%'); // 113 of 226 seconds
    expect(html).toMatch(/data-testid="phone-time-left"[^>]*>1:53</);
  });

  it('paused, the count shows and the disc rests', () => {
    const html = render(design(), { ...SAMPLE_SETLIST_STATE, playback: { songId: 'sample-current', currentTime: 113, isPlaying: false } });
    expect(html).toMatch(/data-testid="phone-time-left"[^>]*>1 \/ 9</);
    expect(html).not.toMatch(/data-part="disc"[^>]*animation/);
  });

  it('with Duration off, there is no progress line', () => {
    const html = render(design({}, { showDuration: false }), { ...SAMPLE_SETLIST_STATE, playback: { songId: 'sample-current', currentTime: 113, isPlaying: true } });
    expect(html).not.toContain('phone-progress');
    expect(html).toMatch(/data-testid="phone-time-left"[^>]*>1 \/ 9</);
  });
});
