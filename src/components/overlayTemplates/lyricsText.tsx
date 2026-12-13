import React from 'react';
import type { EditableLyricLine } from '../../library/lyrics';
import type { EnrichedLyricLine } from '../../../shared/songTypes';
import type { LyricsOverlayTemplateConfig } from '../../../shared/overlayTemplates';
import type { LyricsEngine } from '../../../shared/lyricsEngine';

/** How a lyric line's text, readings and outline draw; shared by every lyrics display mode. */

export const renderLyricContent = (
  line: EditableLyricLine,
  enriched: EnrichedLyricLine | null | undefined,
  showFurigana: boolean,
  showRomaji: boolean,
  config: LyricsOverlayTemplateConfig,
  engine?: Pick<LyricsEngine, 'furiganaSide' | 'romajiSide'>,
) => {
  if (line.text.trim().length === 0) {
    return <div aria-hidden="true">&nbsp;</div>;
  }

  const furiganaUnder = engine?.furiganaSide === 'under';
  const mainContent = showFurigana && enriched
    ? enriched.ruby.map((segment, index) => (
      segment.furigana ? (
        <ruby key={`${segment.surface}-${index}`} className="kh-lyric-ruby" style={{ rubyPosition: furiganaUnder ? 'under' : 'over' }}>
          {segment.surface}
          <rt className="kh-lyric-furigana" style={{ fontSize: '0.46em', opacity: 0.88, ...(furiganaUnder ? { paddingTop: 4 } : { paddingBottom: 4 }) }}>{segment.furigana}</rt>
        </ruby>
      ) : <span key={`${segment.surface}-${index}`}>{segment.surface}</span>
    ))
    : line.text;

  const romajiAbove = engine?.romajiSide === 'above';
  const romaji = showRomaji && enriched?.romaji ? (
    <div className="kh-lyric-romaji" style={{
      fontSize: '0.5em',
      opacity: 0.8,
      ...(romajiAbove ? { marginBottom: config.romajiMarginTop } : { marginTop: config.romajiMarginTop }),
      fontWeight: 500,
      letterSpacing: config.romajiLetterSpacing,
    }}>
      {enriched.romaji}
    </div>
  ) : null;

  return (
    <>
      {romajiAbove && romaji}
      <div className="kh-lyric-text">{mainContent}</div>
      {!romajiAbove && romaji}
    </>
  );
};

export const lyricTextShadow = (config: LyricsOverlayTemplateConfig, glowing: boolean) => [
  config.strokeWidth > 0
    ? `0 0 1px ${config.strokeColor}, -${config.strokeWidth}px 0 ${config.strokeColor}, ${config.strokeWidth}px 0 ${config.strokeColor}, 0 -${config.strokeWidth}px ${config.strokeColor}, 0 ${config.strokeWidth}px ${config.strokeColor}`
    : '',
  glowing && config.glowStrength > 0 ? `0 0 ${Math.round(30 * config.glowStrength)}px ${config.glowColor}` : '',
].filter(Boolean).join(', ') || undefined;

/** The writing direction and alignment for a lyrics box. */
export const engineTextStyle = (engine: LyricsEngine): React.CSSProperties => ({
  writingMode: engine.direction === 'vertical' ? 'vertical-rl' : undefined,
  textOrientation: engine.direction === 'vertical' ? 'mixed' : undefined,
  textAlign: engine.textAlign,
});
