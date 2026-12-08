export type SongType = '伴奏' | '原曲' | 'BGM';

export type AudioStatus =
  | 'streaming'
  | 'original_only'
  | 'separation_pending'
  | 'separating'
  | 'separation_failed'
  | 'separated'
  // Legacy values from earlier phases; kept so older meta.json files still parse.
  | 'ready'
  | 'missing'
  | 'error';

export type LyricsStatus = 'none' | 'text_only' | 'synced';

export interface SongSourceFile {
  kind: 'file';
  originalPath: string;
}

export interface SongSourceYouTube {
  kind: 'youtube';
  youtubeId: string;
  originalPath: string;
}

export interface NoteEvidence {
  note: string;
  midi: number;
  timestamp: number;
  duration: number;
  confidence: number;
}

export interface SongVocalRange {
  lowestMidi: number;
  highestMidi: number;
  lowestNote: string;
  highestNote: string;
  analyzedAt: string;
  analysisVersion?: number;
  lowestNoteEvidence?: NoteEvidence;
  highestNoteEvidence?: NoteEvidence;
}

export interface SongMeta {
  id: string;
  title: string;
  artist?: string;
  type: SongType;
  audio_status: AudioStatus;
  lyrics_status?: LyricsStatus;
  lyrics_raw_path?: string;
  lyrics_lrc_path?: string;
  source: SongSourceFile | SongSourceYouTube;
  stored_filename: string;
  instrumental_path?: string;
  vocal_path?: string;
  last_separation_error: string | null;
  separation_quality?: 'high' | 'normal' | 'fast';
  created_at: string;
  updated_at: string;
  playback?: {
    speed: number;      // 0.5 - 2.0
    transpose: number;  // -12 - +12
  };
  duration?: number;
  thumbnailUrl?: string;
  thumbnail_path?: string;
  vocal_range?: SongVocalRange;
  loudness_lufs?: number;
  trimStart?: number;
  trimEnd?: number;
  /** Lyrics auto-align (Beta) summary for the song list; older builds ignore it. */
  lyrics_align?: import('./lyricsAlignTypes').LyricsAlignSummary;
}

export interface DownloadJob {
  id: string;
  youtubeId: string;
  title: string;
  artist?: string;
  quality: 'best' | 'high' | 'normal';
  type?: SongType;
  lyricsText?: string;
  lyricsLrc?: string;
  thumbnailUrl?: string;
  status: 'queued' | 'downloading' | 'processing' | 'completed' | 'failed';
  progress: number;
  error?: string;
  createdAt: string;
  updatedAt: string;
  songId?: string;
  analyticsTarget?: 'original' | 'instrumental' | 'custom';
  bgmPlaylistId?: string;
}

export interface RubySegment {
  surface: string;
  furigana: string | null;
}

export interface EnrichedLyricLine {
  original: string;
  romaji: string;
  ruby: RubySegment[];
}

export interface LinePronunciationOverride {
  ruby?: RubySegment[];
  romaji?: string;
  romajiCustom?: boolean;
}

export interface SongPronunciationOverrides {
  version: 1;
  lines: Record<string, LinePronunciationOverride>;
}

export interface MigrationProgress {
  status: 'idle' | 'checking' | 'running' | 'verifying' | 'completed' | 'failed' | 'cancelled';
  sourcePath: string;
  targetPath: string;
  totalSongs: number;
  copiedSongs: number;
  currentSongTitle: string;
  totalBytes: number;
  copiedBytes: number;
  percent: number;
  error?: string;
  startedAt?: string;
}

export interface StoragePreflightResult {
  valid: boolean;
  canDirectSwitch: boolean;
  existingSongCountInTarget?: number;
  totalSongs: number;
  totalBytes: number;
  targetFreeBytes: number;
  error?: string;
}

export interface StorageInfo {
  currentPath: string;
  isDefault: boolean;
  totalSongs: number;
  totalBytes: number;
  freeBytes: number;
}
