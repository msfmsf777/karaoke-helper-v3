import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { SeparationJob } from '../jobs/separationJobs';
import { getAllJobs, subscribeJobUpdates, cancelSeparationJob, retrySeparationJob, removeSeparationJob } from '../jobs/separationJobs';
import { loadAllSongs, SongMeta } from '../library/songLibrary';
import { DownloadJob, MigrationProgress } from '../../shared/songTypes';
import { useSeparationEnv } from '../contexts/SeparationEnvContext';
import type { LyricsAlignJob } from '../../shared/lyricsAlignTypes';
import { isLyricsAlignActive, useLyricsAlignJobs } from '../hooks/useLyricsAlignJobs';

interface TaskPaneDropdownProps {
  onClose: () => void;
  onNavigate?: (view: string) => void;
  /** Opens a song in the Lyric Editor. */
  onOpenSong?: (songId: string) => void;
}

/* ── Status helpers ─────────────────────────────────────────── */

const sepStatusColor = (status: SeparationJob['status']) => {
  switch (status) {
    case 'succeeded': return '#8be28b';
    case 'failed': return '#ff8b8b';
    case 'running': return '#e0a040';
    case 'waiting_for_engine': return '#a5b4fc';
    default: return 'var(--n-b3b3b3)';
  }
};


function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

/* ── Copy-to-clipboard button ──────────────────────────────── */

const CopyErrorButton: React.FC<{ text: string }> = ({ text }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Fallback
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <button
      onClick={handleCopy}
      style={{
        background: 'none',
        border: 'none',
        color: copied ? '#8be28b' : 'var(--n-aaaaaa)',
        cursor: 'pointer',
        fontSize: '11px',
        padding: '2px 6px',
        borderRadius: '4px',
        transition: 'color 0.2s',
        whiteSpace: 'nowrap',
        flexShrink: 0,
      }}
    >
      {copied ? t('tasks.copied') : t('tasks.copyError')}
    </button>
  );
};

/* ── Inline error block ─────────────────────────────────────── */

const ErrorBlock: React.FC<{ message: string; defaultExpanded?: boolean }> = ({ message, defaultExpanded = false }) => {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(defaultExpanded);

  return (
    <div style={{ marginTop: '4px' }}>
      <div
        onClick={(e) => { e.stopPropagation(); setExpanded(!expanded); }}
        style={{
          fontSize: '11px',
          color: 'var(--danger-text)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
        }}
      >
        <span style={{ fontSize: '9px', transition: 'transform 0.2s', transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)', display: 'inline-block' }}>▶</span>
        {expanded ? t('tasks.hideError') : t('tasks.viewError')}
      </div>
      {expanded && (
        <div style={{
          marginTop: '4px',
          padding: '6px 8px',
          background: 'rgba(255, 80, 80, 0.08)',
          borderRadius: '6px',
          border: '1px solid rgba(255, 80, 80, 0.15)',
          maxHeight: '60px',
          overflowY: 'auto',
          display: 'flex',
          gap: '6px',
          alignItems: 'flex-start',
        }}>
          <div style={{
            flex: 1,
            fontSize: '11px',
            color: 'var(--danger-text)',
            fontFamily: 'Consolas, monospace',
            lineHeight: '1.4',
            wordBreak: 'break-all',
            minWidth: 0,
          }}>
            {message}
          </div>
          <CopyErrorButton text={message} />
        </div>
      )}
    </div>
  );
};

/* ── Progress bar ───────────────────────────────────────────── */

const ProgressBar: React.FC<{ value: number; color?: string }> = ({ value, color = 'var(--accent-color)' }) => (
  <div style={{ width: '100%', height: '3px', backgroundColor: 'var(--n-333333)', borderRadius: '2px', overflow: 'hidden', marginTop: '6px' }}>
    <div style={{ width: `${Math.min(value, 100)}%`, height: '100%', backgroundColor: color, transition: 'width 0.3s ease' }} />
  </div>
);

/* ── Hardware engine badge ──────────────────────────────────── */

const EngineBadge: React.FC<{ job: SeparationJob }> = ({ job }) => {
  const { t } = useTranslation();
  if (job.fallbackNotice) {
    const tooltip = job.fallbackNotice === 'GPU 加速失敗，已切換為 CPU (Fallback)'
      ? t('tasks.hardwareBadge.fallback')
      : (job.fallbackNotice || t('tasks.hardwareBadge.fallback'));
    return (
      <span
        title={tooltip}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '3px',
          fontSize: '10px',
          fontWeight: 600,
          color: 'var(--warning-text)',
          background: 'rgba(245, 158, 11, 0.15)',
          border: '1px solid rgba(245, 158, 11, 0.35)',
          borderRadius: '4px',
          padding: '1px 5px',
          cursor: 'help',
          flexShrink: 0,
          lineHeight: '1.2',
        }}
      >
        <span>⚠️</span>
        <span>CPU</span>
      </span>
    );
  }

  if (job.engineMode === 'gpu') {
    return (
      <span
        title={t('tasks.hardwareBadge.gpu')}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '3px',
          fontSize: '10px',
          fontWeight: 600,
          color: '#4ade80',
          background: 'rgba(34, 197, 94, 0.12)',
          border: '1px solid rgba(34, 197, 94, 0.25)',
          borderRadius: '4px',
          padding: '1px 5px',
          flexShrink: 0,
          lineHeight: '1.2',
        }}
      >
        <span>⚡</span>
        <span>GPU</span>
      </span>
    );
  }

  if (job.engineMode === 'cpu') {
    return (
      <span
        title={t('tasks.hardwareBadge.cpu')}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '3px',
          fontSize: '10px',
          fontWeight: 600,
          color: '#9ca3af',
          background: 'rgba(156, 163, 175, 0.12)',
          border: '1px solid rgba(156, 163, 175, 0.25)',
          borderRadius: '4px',
          padding: '1px 5px',
          flexShrink: 0,
          lineHeight: '1.2',
        }}
      >
        <span>💻</span>
        <span>CPU</span>
      </span>
    );
  }

  return null;
};

/* ── Lyrics alignment (Beta) ────────────────────────────────── */

const AMBER = '#e0a040';
const smallButton = (color: string): React.CSSProperties => ({
  background: 'none', border: 'none', color, cursor: 'pointer', fontSize: '11px', padding: '2px 6px', borderRadius: '4px',
});

const alignErrorKey = (error?: string) => {
  if (error === 'not-separated') return 'tasks.lyricsAlign.errors.notSeparated';
  if (error === 'song-missing') return 'tasks.lyricsAlign.errors.songMissing';
  if (error === 'no_lyrics') return 'tasks.lyricsAlign.errors.noLyrics';
  if (error === 'too_short') return 'tasks.lyricsAlign.errors.tooShort';
  if (error === 'separation-failed') return 'tasks.lyricsAlign.errors.separationFailed';
  if (error?.startsWith('setup-')) return 'tasks.lyricsAlign.errors.setup';
  return 'tasks.lyricsAlign.errors.failed';
};

const LyricsAlignRow: React.FC<{ job: LyricsAlignJob; name: string; onOpen?: (songId: string) => void }> = ({ job, name, onOpen }) => {
  const { t } = useTranslation();
  const api = window.khelper?.lyricsAlign;
  const percent = Math.round(job.progress * 100);
  let label: string;
  let color = 'var(--n-b3b3b3)';
  // Steps: find lyrics → separate → time the lines.
  const paused = job.status === 'done' && job.outcome === 'needs-lyrics' && Boolean(job.find);
  if (job.status === 'queued') label = t('tasks.lyricsAlign.queued');
  else if (job.status === 'finding') { label = t('tasks.lyricsAlign.finding'); color = '#a5b4fc'; }
  else if (job.status === 'waiting-separation') {
    label = job.stage === 'engine' ? t('tasks.lyricsAlign.waitingEngine')
      : job.separationJobId ? t('tasks.lyricsAlign.separating') : t('tasks.lyricsAlign.waitingSeparation');
    color = '#a5b4fc';
  }
  else if (job.status === 'setup') {
    label = job.stage === 'downloading' || !job.stage ? t('tasks.lyricsAlign.setup', { percent }) : t('tasks.lyricsAlign.setupInstalling');
    color = AMBER;
  } else if (job.status === 'running') {
    label = job.stage === 'listening' ? t('tasks.lyricsAlign.listening', { percent })
      : job.stage === 'aligning' ? t('tasks.lyricsAlign.aligning', { percent }) : t('tasks.lyricsAlign.loading');
    color = AMBER;
  } else if (job.status === 'failed') { label = t('tasks.lyricsAlign.failed'); color = '#ff8b8b'; }
  else if (job.status === 'cancelled') { label = t('tasks.lyricsAlign.cancelled'); color = 'var(--n-888888)'; }
  else if (job.outcome === 'mismatch') { label = t('tasks.lyricsAlign.mismatch'); color = AMBER; }
  else if (job.outcome === 'review') { label = t('tasks.lyricsAlign.review'); color = AMBER; }
  else if (paused) { label = t('tasks.lyricsAlign.needsLyricsPick'); color = AMBER; }
  else if (job.outcome === 'needs-lyrics') { label = t('tasks.lyricsAlign.needsLyrics'); color = AMBER; }
  else if (job.outcome === 'found') { label = t('tasks.lyricsAlign.found'); color = '#8be28b'; }
  else if (job.toCheck) { label = t('tasks.lyricsAlign.alignedToCheck', { n: job.toCheck }); color = AMBER; }
  else { label = t('tasks.lyricsAlign.aligned'); color = '#8be28b'; }

  const active = isLyricsAlignActive(job);
  const open = () => {
    if (!paused) void api?.dismiss(job.id); // a paused task stays until a result is picked in the editor
    onOpen?.(job.songId);
  };
  const modeLabel = job.find === 'sync' ? t('tasks.lyricsAlign.modes.findSync')
    : job.find === 'only' ? t('tasks.lyricsAlign.modes.findOnly') : t(`tasks.lyricsAlign.modes.${job.mode}`);
  const error = job.status === 'failed' ? [t(alignErrorKey(job.error)), job.errorDetail].filter(Boolean).join('\n') : '';

  return (
    <div data-testid="lyrics-align-task" style={{ padding: '8px 16px', borderTop: '1px solid var(--n-252525)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
        <div style={{ fontSize: '13px', color: 'var(--n-e6e6e6)', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: 1, minWidth: 0 }}>
          {name}
        </div>
        {job.status === 'running' && job.device && <EngineBadge job={{ engineMode: job.device } as SeparationJob} />}
        <div style={{ fontSize: '11px', color, display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0, maxWidth: '55%', textAlign: 'right' }}>
          <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: color, display: 'inline-block', flexShrink: 0 }} />
          {label}
        </div>
      </div>
      {(job.status === 'running' || job.status === 'setup') && <ProgressBar value={percent} />}
      {error && (
        <>
          <div style={{ fontSize: '11px', color: 'var(--danger-text)', marginTop: '4px' }}>{t(alignErrorKey(job.error))}</div>
          <ErrorBlock message={error} />
        </>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2px' }}>
        <div style={{ fontSize: '11px', color: 'var(--n-666666)' }}>{modeLabel}</div>
        <div style={{ display: 'flex', gap: '4px' }}>
          {active && <button type="button" style={smallButton('#ff8888')} onClick={() => void api?.cancel(job.id)}>{t('common.cancel')}</button>}
          {(job.status === 'failed' || job.status === 'cancelled') && (
            <button type="button" style={smallButton('var(--accent-color)')} onClick={() => void api?.retry(job.id)}>{t('common.retry')}</button>
          )}
          {job.status === 'done' && job.outcome === 'mismatch' && (
            <button type="button" style={smallButton(AMBER)} onClick={open}>{t('tasks.lyricsAlign.reviewAnyway')}</button>
          )}
          {job.status === 'done' && job.outcome !== 'mismatch' && onOpen && (
            <button type="button" style={smallButton('var(--accent-color)')} onClick={open}>{t(paused ? 'tasks.lyricsAlign.pickResult' : 'tasks.lyricsAlign.open')}</button>
          )}
          {!active && (
            <button type="button" style={smallButton('var(--n-888888)')} onClick={() => void api?.dismiss(job.id)}>{t('tasks.lyricsAlign.dismiss')}</button>
          )}
        </div>
      </div>
    </div>
  );
};

/* ── Main component ─────────────────────────────────────────── */

const TaskPaneDropdown: React.FC<TaskPaneDropdownProps> = ({ onClose, onNavigate, onOpenSong }) => {
  const { t } = useTranslation();
  /* Separation jobs state */
  const [sepJobs, setSepJobs] = useState<SeparationJob[]>([]);
  const [songs, setSongs] = useState<Record<string, SongMeta>>({});

  /* Download jobs state */
  const [dlJobs, setDlJobs] = useState<DownloadJob[]>([]);

  /* Separation Engine state */
  const { installProgress, isInstalling, cancelInstall, openSetupModal } = useSeparationEnv();
  const alignJobs = useLyricsAlignJobs();

  const refreshSongs = useCallback(async () => {
    try {
      const list = await loadAllSongs();
      const map = Object.fromEntries(list.map((s) => [s.id, s]));
      setSongs(map);
    } catch (err) {
      console.error('[TaskPane] Failed to refresh songs', err);
    }
  }, []);

  /* Separation subscription */
  useEffect(() => {
    const load = async () => {
      try {
        const list = await getAllJobs();
        const debugJobs = (import.meta.env.DEV && (window as any).__khelper_debug_sep_jobs) || [];
        setSepJobs([...debugJobs, ...list]);
      } catch (err) {
        console.error('[TaskPane] Failed to load separation jobs', err);
      }
    };
    load();
    refreshSongs();

    const unsub = subscribeJobUpdates((next) => {
      const debugJobs = (import.meta.env.DEV && (window as any).__khelper_debug_sep_jobs) || [];
      setSepJobs([...debugJobs, ...next]);
      refreshSongs();
    });
    return () => unsub();
  }, [refreshSongs]);

  /* DEV Mode Debug Job Injection */
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const handleDebugInject = (e: Event) => {
      const customEvent = e as CustomEvent<SeparationJob[]>;
      if (Array.isArray(customEvent.detail)) {
        setSepJobs((prev) => [...customEvent.detail, ...prev]);
      }
    };
    const handleDebugClear = () => {
      (window as any).__khelper_debug_sep_jobs = [];
      void getAllJobs().then(setSepJobs);
    };
    window.addEventListener('khelper:debug-inject-sep-jobs', handleDebugInject);
    window.addEventListener('khelper:debug-clear-sep-jobs', handleDebugClear);
    return () => {
      window.removeEventListener('khelper:debug-inject-sep-jobs', handleDebugInject);
      window.removeEventListener('khelper:debug-clear-sep-jobs', handleDebugClear);
    };
  }, []);

  /* Download subscription */
  useEffect(() => {
    window.khelper?.downloads.getAllJobs().then(setDlJobs);
    const unsub = window.khelper?.downloads.subscribeUpdates((updated) => {
      setDlJobs(updated);
    });
    return () => { unsub?.(); };
  }, []);

  /* Migration state & subscription */
  const [migration, setMigration] = useState<MigrationProgress | null>(null);
  useEffect(() => {
    const unsub = window.khelper?.storage?.subscribeProgress?.((updated) => {
      setMigration(updated);
    });
    return () => { unsub?.(); };
  }, []);

  /* Separation Runtime Migration state & subscription */
  const [sepMigration, setSepMigration] = useState<import('../../shared/separationTypes').SeparationMigrationProgress | null>(null);
  useEffect(() => {
    const unsub = window.khelper?.separationEnv?.subscribeMigrationProgress?.((updated) => {
      setSepMigration(updated);
    });
    return () => { unsub?.(); };
  }, []);

  /* Derived lists */
  const activeDownloads = useMemo(() =>
    dlJobs.filter(j => ['queued', 'downloading', 'processing'].includes(j.status)),
    [dlJobs]
  );
  const failedDownloads = useMemo(() =>
    dlJobs.filter(j => j.status === 'failed'),
    [dlJobs]
  );
  const recentlyCompleted = useMemo(() => {
    const thirtyMinAgo = Date.now() - 30 * 60 * 1000;
    return dlJobs
      .filter(j => j.status === 'completed' && new Date(j.updatedAt).getTime() > thirtyMinAgo)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 5);
  }, [dlJobs]);

  const hasDownloadSection = activeDownloads.length > 0 || failedDownloads.length > 0 || recentlyCompleted.length > 0;

  // Separation: recently completed (30-min window, max 5)
  const activeSepJobs = useMemo(() =>
    sepJobs.filter(j => j.status === 'queued' || j.status === 'running'),
    [sepJobs]
  );
  const failedSepJobs = useMemo(() =>
    sepJobs.filter(j => j.status === 'failed'),
    [sepJobs]
  );
  const recentlyCompletedSep = useMemo(() => {
    const thirtyMinAgo = Date.now() - 30 * 60 * 1000;
    return sepJobs
      .filter(j => j.status === 'succeeded' && new Date(j.updatedAt).getTime() > thirtyMinAgo)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 5);
  }, [sepJobs]);
  const hasSepSection = activeSepJobs.length > 0 || failedSepJobs.length > 0 || recentlyCompletedSep.length > 0;
  const hasMigrationSection = Boolean(migration && migration.status !== 'idle');
  const hasSepMigrationSection = Boolean(sepMigration && sepMigration.status !== 'idle');

  const isEmpty = alignJobs.length === 0 && !hasSepSection && !hasDownloadSection && !hasMigrationSection && !hasSepMigrationSection && !isInstalling && (!installProgress || installProgress.stage !== 'error');

  const getSongName = (songId: string) => {
    if (songId === 'mock-song-gpu') return '測試歌曲 1';
    if (songId === 'mock-song-cpu') return '測試歌曲 2';
    if (songId === 'mock-song-fallback') return '測試歌曲 3';
    if (songId === 'mock-song-done') return '測試歌曲 4';
    const song = songs[songId];
    if (!song) return songId;
    return `${song.title}${song.artist ? ` - ${song.artist}` : ''}`;
  };

  const handleNavToDownloads = () => {
    onNavigate?.('download-manager');
    onClose();
  };

  const getSepStatusLabel = (status: SeparationJob['status']) => t(`tasks.separationStatus.${status}`);

  const getQualityLabel = (quality: SeparationJob['quality']) => {
    if (quality === 'high') return 'HQ';
    if (quality === 'fast') return t('tasks.quality.fast');
    return t('tasks.quality.normal');
  };

  return (
    <div style={{
      position: 'absolute',
      top: 'calc(100% + 6px)',
      right: '0',
      width: '380px',
      maxHeight: '70vh',
      background: 'var(--n-1e1e1e)',
      border: '1px solid var(--n-2d2d2d)',
      borderRadius: '10px',
      boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      zIndex: 1000,
      animation: 'taskPaneSlideIn 0.15s ease-out',
    }}>
      <style>{`
        @keyframes taskPaneSlideIn {
          from { opacity: 0; transform: translateY(-4px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .task-pane-scroll::-webkit-scrollbar { width: 5px; }
        .task-pane-scroll::-webkit-scrollbar-track { background: transparent; }
        .task-pane-scroll::-webkit-scrollbar-thumb { background: var(--n-444444); border-radius: 3px; }
        .task-pane-scroll::-webkit-scrollbar-thumb:hover { background: var(--n-666666); }
      `}</style>

      {/* Header */}
      <div style={{
        padding: '12px 16px',
        borderBottom: '1px solid var(--n-2a2a2a)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexShrink: 0,
      }}>
        <div style={{ fontWeight: 600, fontSize: '14px', color: 'var(--n-ffffff)' }}>{t('tasks.title')}</div>
        <button
          onClick={onClose}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--n-888888)',
            cursor: 'pointer',
            fontSize: '18px',
            padding: '0 4px',
            lineHeight: 1,
          }}
        >×</button>
      </div>

      {/* Scrollable body */}
      <div className="task-pane-scroll" style={{ flex: 1, overflowY: 'auto' }}>

        {/* ── Separation Engine Setup Section ── */}
        {(isInstalling || (installProgress && installProgress.stage === 'error')) && (
          <div style={{ borderBottom: '1px solid var(--n-2a2a2a)', padding: '12px 16px', background: 'rgba(99, 102, 241, 0.05)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--n-ffffff)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span>⚡</span>
                <span>{t('tasks.separationEnv.title', 'AI 分離引擎配置')}</span>
              </div>
              <div style={{ fontSize: '11px', color: installProgress?.stage === 'error' ? 'var(--danger-text)' : '#a5b4fc', fontWeight: 600 }}>
                {installProgress?.stage === 'error' ? `✗ ${t('tasks.failed')}` : `${installProgress?.percent ?? 0}%`}
              </div>
            </div>

            <div style={{ fontSize: '12px', color: 'var(--n-cccccc)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {installProgress?.message || t('tasks.separationEnv.inProgress', '正在安裝分離引擎...')}
            </div>

            {isInstalling && (
              <>
                <ProgressBar value={installProgress?.percent ?? 0} color="#6366f1" />
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }}>
                  <button
                    onClick={() => void cancelInstall()}
                    style={{
                      background: 'none',
                      border: '1px solid var(--n-444444)',
                      borderRadius: '4px',
                      color: 'var(--n-aaaaaa)',
                      cursor: 'pointer',
                      fontSize: '11px',
                      padding: '2px 8px'
                    }}
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </>
            )}

            {installProgress?.stage === 'error' && installProgress.error && (
              <>
                <ErrorBlock message={installProgress.error} defaultExpanded />
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }}>
                  <button
                    onClick={() => openSetupModal()}
                    style={{
                      background: '#6366f1',
                      border: 'none',
                      borderRadius: '4px',
                      color: 'var(--n-ffffff)',
                      cursor: 'pointer',
                      fontSize: '11px',
                      padding: '2px 8px'
                    }}
                  >
                    {t('tasks.actions.retry', '重試')}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* ── Storage Migration Section ── */}
        {hasMigrationSection && migration && (
          <div style={{ borderBottom: '1px solid var(--n-2a2a2a)', padding: '12px 16px', background: 'rgba(255, 255, 255, 0.02)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--n-ffffff)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span>📦</span>
                <span>{t('tasks.migration.title', 'Library Migration')}</span>
              </div>
              <div style={{ fontSize: '11px', color: migration.status === 'failed' ? 'var(--danger-text)' : migration.status === 'completed' ? '#8be28b' : 'var(--warning-text)' }}>
                {migration.status === 'running' && `${migration.percent}%`}
                {migration.status === 'verifying' && t('tasks.migration.verifying', 'Verifying...')}
                {migration.status === 'completed' && `✓ ${t('tasks.migration.completed', 'Completed')}`}
                {migration.status === 'failed' && `✗ ${t('tasks.migration.failed', 'Failed')}`}
                {migration.status === 'cancelled' && t('tasks.migration.cancelled', 'Cancelled')}
              </div>
            </div>

            {(migration.status === 'running' || migration.status === 'verifying') && (
              <>
                <div style={{ fontSize: '12px', color: 'var(--n-cccccc)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {migration.currentSongTitle ? `[${migration.copiedSongs}/${migration.totalSongs}] ${migration.currentSongTitle}` : `${migration.copiedSongs}/${migration.totalSongs}`}
                </div>
                <ProgressBar value={migration.percent} color="var(--accent-color)" />
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }}>
                  <button
                    onClick={() => void window.khelper?.storage.cancelMigration()}
                    style={{
                      background: 'none',
                      border: '1px solid var(--n-444444)',
                      borderRadius: '4px',
                      color: 'var(--n-aaaaaa)',
                      cursor: 'pointer',
                      fontSize: '11px',
                      padding: '2px 8px'
                    }}
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </>
            )}

            {migration.status === 'failed' && migration.error && (
              <ErrorBlock message={migration.error} defaultExpanded />
            )}

            {(migration.status === 'completed' || migration.status === 'cancelled') && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
                <button
                  onClick={() => setMigration(null)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--n-888888)',
                    cursor: 'pointer',
                    fontSize: '11px',
                    padding: '2px 6px'
                  }}
                >
                  {t('common.close')}
                </button>
              </div>
            )}
          </div>
        )}

        {/* ── Separation Runtime Migration Section ── */}
        {hasSepMigrationSection && sepMigration && (
          <div style={{ borderBottom: '1px solid var(--n-2a2a2a)', padding: '12px 16px', background: 'rgba(99, 102, 241, 0.04)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--n-ffffff)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span>🚚</span>
                <span>{t('tasks.sepMigration.title', 'AI 分離引擎搬移')}</span>
              </div>
              <div style={{ fontSize: '11px', color: sepMigration.status === 'failed' ? 'var(--danger-text)' : sepMigration.status === 'completed' ? '#8be28b' : '#a5b4fc', fontWeight: 600 }}>
                {sepMigration.status === 'copying' && `${sepMigration.totalBytes > 0 ? Math.round((sepMigration.transferredBytes / sepMigration.totalBytes) * 100) : 0}%`}
                {sepMigration.status === 'preparing' && t('common.loading', '準備中...')}
                {sepMigration.status === 'verifying' && t('tasks.migration.verifying', '校驗中...')}
                {sepMigration.status === 'completed' && `✓ ${t('tasks.migration.completed', 'Completed')}`}
                {sepMigration.status === 'failed' && `✗ ${t('tasks.migration.failed', 'Failed')}`}
                {sepMigration.status === 'cancelled' && t('tasks.migration.cancelled', 'Cancelled')}
              </div>
            </div>

            {(sepMigration.status === 'preparing' || sepMigration.status === 'copying' || sepMigration.status === 'verifying') && (
              <>
                <div style={{ fontSize: '12px', color: 'var(--n-cccccc)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {sepMigration.currentFile ? `[${formatBytes(sepMigration.transferredBytes)} / ${formatBytes(sepMigration.totalBytes)}] ${sepMigration.currentFile}` : `${formatBytes(sepMigration.transferredBytes)} / ${formatBytes(sepMigration.totalBytes)}`}
                </div>
                <ProgressBar
                  value={sepMigration.totalBytes > 0 ? Math.round((sepMigration.transferredBytes / sepMigration.totalBytes) * 100) : 0}
                  color="#6366f1"
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '6px' }}>
                  <button
                    onClick={() => void window.khelper?.separationEnv.cancelMigration()}
                    style={{
                      background: 'none',
                      border: '1px solid var(--n-444444)',
                      borderRadius: '4px',
                      color: 'var(--n-aaaaaa)',
                      cursor: 'pointer',
                      fontSize: '11px',
                      padding: '2px 8px'
                    }}
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              </>
            )}

            {sepMigration.status === 'failed' && sepMigration.error && (
              <ErrorBlock message={sepMigration.error} defaultExpanded />
            )}

            {(sepMigration.status === 'completed' || sepMigration.status === 'cancelled') && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
                <button
                  onClick={() => setSepMigration(null)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--n-888888)',
                    cursor: 'pointer',
                    fontSize: '11px',
                    padding: '2px 6px'
                  }}
                >
                  {t('common.close')}
                </button>
              </div>
            )}
          </div>
        )}

        {/* ── Lyrics Alignment Section (Beta) ─────────────── */}
        {alignJobs.length > 0 && (
          <div style={{ borderBottom: '1px solid var(--n-2a2a2a)' }}>
            <div style={{ padding: '10px 16px 6px', fontSize: '12px', color: 'var(--n-aaaaaa)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
              {t('tasks.lyricsAlign.title')}
              <span style={{ fontSize: '10px', fontWeight: 700, color: 'var(--accent-color)', border: '1px solid var(--accent-color)', borderRadius: '999px', padding: '0 6px' }}>{t('settings.lyricsAlign.beta')}</span>
            </div>
            {[...alignJobs].reverse().map((job) => (
              <LyricsAlignRow key={job.id} job={job} name={songs[job.songId] ? getSongName(job.songId) : job.title} onOpen={onOpenSong ? (id) => { onOpenSong(id); onClose(); } : undefined} />
            ))}
          </div>
        )}

        {/* ── Download Section (hidden when empty) ──────────── */}
        {hasDownloadSection && (
          <div style={{ borderBottom: '1px solid var(--n-2a2a2a)' }}>
            <div style={{
              padding: '10px 16px 6px',
              fontSize: '12px',
              color: 'var(--n-aaaaaa)',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}>
              {t('tasks.download')}
              {activeDownloads.length > 0 && (
                <span style={{
                  fontSize: '11px',
                  color: 'var(--n-888888)',
                  background: 'var(--n-282828)',
                  padding: '1px 6px',
                  borderRadius: '8px',
                }}>{activeDownloads.length}</span>
              )}
            </div>

            {/* Active downloads */}
            {activeDownloads.map(job => (
              <div key={job.id} style={{ padding: '8px 16px', borderTop: '1px solid var(--n-252525)' }}>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}>
                  <div style={{
                    fontSize: '13px',
                    color: 'var(--n-e6e6e6)',
                    fontWeight: 500,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    flex: 1,
                    minWidth: 0,
                  }}>
                    {job.title}{job.artist ? ` - ${job.artist}` : ''}
                  </div>
                  <div style={{
                    fontSize: '11px',
                    color: 'var(--n-aaaaaa)',
                    marginLeft: '8px',
                    flexShrink: 0,
                  }}>
                    {job.status === 'queued' ? t('tasks.queuedDownload') : `${job.progress.toFixed(1)}%`}
                  </div>
                </div>
                {job.status !== 'queued' && <ProgressBar value={job.progress} />}
              </div>
            ))}

            {/* Failed downloads */}
            {failedDownloads.map(job => (
              <div key={job.id} style={{ padding: '8px 16px', borderTop: '1px solid var(--n-252525)' }}>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}>
                  <div style={{
                    fontSize: '13px',
                    color: '#ffcece',
                    fontWeight: 500,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    flex: 1,
                    minWidth: 0,
                  }}>
                    {job.title}{job.artist ? ` - ${job.artist}` : ''}
                  </div>
                  <div style={{
                    fontSize: '11px',
                    color: 'var(--danger-text)',
                    marginLeft: '8px',
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}>
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--danger)', display: 'inline-block' }} />
                    {t('tasks.failed')}
                  </div>
                </div>
                {job.error && <ErrorBlock message={job.error} defaultExpanded={false} />}
              </div>
            ))}

            {/* Recently completed downloads */}
            {recentlyCompleted.map(job => (
              <div key={job.id} style={{ padding: '8px 16px', borderTop: '1px solid var(--n-252525)' }}>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}>
                  <div style={{
                    fontSize: '13px',
                    color: 'var(--n-aaaaaa)',
                    fontWeight: 500,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    flex: 1,
                    minWidth: 0,
                  }}>
                    {job.title}{job.artist ? ` - ${job.artist}` : ''}
                  </div>
                  <div style={{
                    fontSize: '11px',
                    color: '#8be28b',
                    marginLeft: '8px',
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}>
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#8be28b', display: 'inline-block' }} />
                    {t('tasks.completed')}
                  </div>
                </div>
              </div>
            ))}

            {/* Nav to download manager */}
            <div
              onClick={handleNavToDownloads}
              style={{
                padding: '10px 16px',
                fontSize: '12px',
                color: 'var(--accent-color)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                borderTop: '1px solid var(--n-252525)',
                transition: 'background 0.15s',
              }}
              onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.03)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
            >
              <span>▸</span> {t('tasks.viewAllDownloads')}
            </div>
          </div>
        )}

        {/* ── Separation Jobs Section ───────────────────────── */}
        {hasSepSection && (
          <div>
            <div style={{
              padding: '10px 16px 6px',
              fontSize: '12px',
              color: 'var(--n-aaaaaa)',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
            }}>
              {t('tasks.separation')}
              {activeSepJobs.length > 0 && (
                <span style={{
                  fontSize: '11px',
                  color: 'var(--n-888888)',
                  background: 'var(--n-282828)',
                  padding: '1px 6px',
                  borderRadius: '8px',
                }}>{activeSepJobs.length}</span>
              )}
            </div>

            {/* Active + Failed separation jobs */}
            {[...activeSepJobs, ...failedSepJobs].map((job, idx) => (
              <div key={job.id} style={{
                padding: '8px 16px',
                borderTop: '1px solid var(--n-252525)',
              }}>
                {/* Title + status row */}
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}>
                  <div style={{
                    fontSize: '13px',
                    color: 'var(--n-e6e6e6)',
                    fontWeight: 500,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    flex: 1,
                    minWidth: 0,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {getSongName(job.songId)}
                    </span>
                    <EngineBadge job={job} />
                  </div>
                  <div style={{
                    fontSize: '11px',
                    color: sepStatusColor(job.status),
                    marginLeft: '8px',
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}>
                    <span style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      background: sepStatusColor(job.status),
                      display: 'inline-block',
                    }} />
                    {getSepStatusLabel(job.status)}
                  </div>
                </div>

                {/* Quality badge + action buttons */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2px' }}>
                  <div style={{ fontSize: '11px', color: 'var(--n-666666)' }}>
                    {getQualityLabel(job.quality)}
                  </div>
                  <div style={{ display: 'flex', gap: '4px' }}>
                    {/* Cancel button for queued/running */}
                    {(job.status === 'queued' || job.status === 'running') && (
                      <button
                        onClick={(e) => { e.stopPropagation(); cancelSeparationJob(job.id); }}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'var(--danger-text)',
                          cursor: 'pointer',
                          fontSize: '11px',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          transition: 'background 0.15s',
                        }}
                        onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,80,80,0.1)'}
                        onMouseLeave={e => e.currentTarget.style.background = 'none'}
                      >{t('tasks.actions.cancel')}</button>
                    )}
                    {/* Retry button for failed */}
                    {job.status === 'failed' && (
                      <button
                        onClick={(e) => { e.stopPropagation(); retrySeparationJob(job.id); }}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'var(--warning-text)',
                          cursor: 'pointer',
                          fontSize: '11px',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          transition: 'background 0.15s',
                        }}
                        onMouseEnter={e => e.currentTarget.style.background = 'rgba(224,160,64,0.1)'}
                        onMouseLeave={e => e.currentTarget.style.background = 'none'}
                      >{t('tasks.actions.retry')}</button>
                    )}
                    {/* Remove button for failed */}
                    {job.status === 'failed' && (
                      <button
                        onClick={(e) => { e.stopPropagation(); removeSeparationJob(job.id); }}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'var(--n-888888)',
                          cursor: 'pointer',
                          fontSize: '11px',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          transition: 'background 0.15s',
                        }}
                        onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.05)'}
                        onMouseLeave={e => e.currentTarget.style.background = 'none'}
                      >{t('tasks.actions.remove')}</button>
                    )}
                  </div>
                </div>

                {/* Progress bar for running */}
                {job.status === 'running' && typeof job.progress === 'number' && (
                  <ProgressBar value={job.progress} color="#e0a040" />
                )}

                {/* Error block for failed */}
                {job.status === 'failed' && job.errorMessage && (
                  <ErrorBlock message={job.errorMessage} defaultExpanded={idx === 0} />
                )}
              </div>
            ))}

            {/* Recently completed separations */}
            {recentlyCompletedSep.map(job => (
              <div key={job.id} style={{ padding: '8px 16px', borderTop: '1px solid var(--n-252525)' }}>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}>
                  <div style={{
                    fontSize: '13px',
                    color: 'var(--n-aaaaaa)',
                    fontWeight: 500,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    flex: 1,
                    minWidth: 0,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {getSongName(job.songId)}
                    </span>
                    <EngineBadge job={job} />
                  </div>
                  <div style={{
                    fontSize: '11px',
                    color: '#8be28b',
                    marginLeft: '8px',
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}>
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#8be28b', display: 'inline-block' }} />
                    {t('tasks.completed')}
                    <button
                      onClick={(e) => { e.stopPropagation(); removeSeparationJob(job.id); }}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--n-666666)',
                        cursor: 'pointer',
                        fontSize: '11px',
                        padding: '0 2px',
                        marginLeft: '2px',
                      }}
                    >×</button>
                  </div>
                </div>
                <div style={{ fontSize: '11px', color: 'var(--n-555555)', marginTop: '2px' }}>
                  {getQualityLabel(job.quality)}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ── Global empty state ────────────────────────────── */}
        {isEmpty && (
          <div style={{
            padding: '32px 16px',
            textAlign: 'center',
            color: 'var(--n-666666)',
            fontSize: '13px',
          }}>
            {t('tasks.empty')}
          </div>
        )}
      </div>
    </div>
  );
};

export default TaskPaneDropdown;
