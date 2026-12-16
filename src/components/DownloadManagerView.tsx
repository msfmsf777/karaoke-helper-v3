import React, { useEffect, useState, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { DownloadJob, SongMeta } from '../../shared/songTypes';
import SongList from './SongList';
import { useLibrary } from '../contexts/LibraryContext';
import DownloadIcon from '../assets/icons/download.svg';
import { appConfirm, appAlert } from './AppDialog';

interface DownloadManagerViewProps {
    onOpenLyrics?: (song: SongMeta) => void;
}

const DownloadManagerView: React.FC<DownloadManagerViewProps> = ({ onOpenLyrics }) => {
    const { t } = useTranslation();
    const [jobs, setJobs] = useState<DownloadJob[]>([]);
    const { allSongs } = useLibrary();

    useEffect(() => {
        // Initial load
        window.khelper?.downloads.getAllJobs().then(setJobs);

        // Subscribe
        const unsubscribe = window.khelper?.downloads.subscribeUpdates((updated) => {
            setJobs(updated);
        });

        return () => {
            unsubscribe?.();
        };
    }, []);

    const activeJobs = jobs.filter(j => ['queued', 'downloading', 'processing'].includes(j.status));
    const failedJobs = jobs.filter(j => j.status === 'failed');

    // Filter out failed jobs from history for the SongList, keep only completed
    const completedJobs = jobs.filter(j => j.status === 'completed');

    // Map history jobs to SongMeta for SongList
    const historySongs = useMemo(() => {
        return completedJobs.map(job => {
            // Try to find the actual song in the library (including BGM tracks)
            const existingSong = allSongs.find(s => s.id === job.songId);
            if (existingSong) return existingSong;

            // Fallback (rare for completed jobs unless song deleted)
            return {
                id: job.songId || `job-${job.id}`,
                title: job.title,
                artist: job.artist,
                type: job.type || '原曲',
                audio_status: 'original_only',
                lyrics_status: 'none',
                source: { kind: 'youtube', youtubeId: job.youtubeId, originalPath: '' },
                stored_filename: '',
                created_at: job.createdAt,
                last_separation_error: job.error || null,
                _isJob: true,
                _jobStatus: job.status
            } as unknown as SongMeta;
        });
    }, [completedJobs, allSongs]);

    const handleRetry = async (job: DownloadJob) => {
        if (!window.khelper?.downloads) return;
        try {
            await window.khelper.downloads.queueDownload(
                `https://www.youtube.com/watch?v=${job.youtubeId}`,
                job.quality,
                job.title,
                job.artist,
                job.type,
                job.lyricsText,
                job.lyricsLrc,
                job.analyticsTarget,
                job.bgmPlaylistId
            );
        } catch (err) {
            console.error('Retry failed', err);
            void appAlert(t('songManagement.download.retryFailed', { message: (err as Error).message }));
        }
    };

    const handleDeleteJob = async (id: string) => {
        if (!window.khelper?.downloads) return;
        if (await appConfirm(t('songManagement.download.removeConfirm'), { danger: true })) {
            await window.khelper.downloads.removeJob(id);
        }
    };

    const handleCopyError = (error: string) => {
        navigator.clipboard.writeText(error);
        void appAlert(t('songManagement.download.errorCopied'));
    };

    const getQualityLabel = (quality: DownloadJob['quality']) => {
        if (quality === 'best') return t('songManagement.download.quality.best');
        if (quality === 'high') return t('songManagement.download.quality.high');
        return t('songManagement.download.quality.normal');
    };

    const renderProgressBar = (progress: number) => (
        <div style={{ width: '100%', height: '4px', backgroundColor: 'var(--n-333333)', borderRadius: '2px', marginTop: '8px', overflow: 'hidden' }}>
            <div style={{ width: `${progress}%`, height: '100%', backgroundColor: 'var(--accent-color)', transition: 'width 0.2s' }} />
        </div>
    );

    return (
        <div style={{ height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ padding: '32px 32px 0' }}>
                <h1 style={{ fontSize: '28px', fontWeight: 'bold', margin: '0 0 24px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <img src={DownloadIcon} alt="" style={pageTitleIconStyle} />
                    {t('songManagement.download.title')}
                </h1>

                {/* Active Downloads Section */}
                <section style={{ marginBottom: '24px' }}>
                    <h2 style={{ fontSize: '18px', color: 'var(--n-ffffff)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {t('songManagement.download.active')} <span style={{ fontSize: '12px', color: 'var(--n-888888)', background: 'var(--n-222222)', padding: '2px 8px', borderRadius: '12px' }}>{activeJobs.length}</span>
                    </h2>

                    {activeJobs.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '200px', overflowY: 'auto', paddingRight: '8px' }}>
                            {activeJobs.map(job => (
                                <div key={job.id} style={{ background: 'var(--n-1f1f1f)', padding: '16px', borderRadius: '8px', border: '1px solid var(--n-2f2f2f)' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                                        <div style={{ fontWeight: 600, color: 'var(--n-ffffff)' }}>
                                            {job.title} <span style={{ fontWeight: 'normal', color: 'var(--n-888888)' }}>{job.artist ? `- ${job.artist}` : ''}</span>
                                        </div>
                                        <div style={{ fontSize: '12px', color: 'var(--n-aaaaaa)' }}>{job.status === 'queued' ? t('songManagement.download.queuedEllipsis') : `${job.progress.toFixed(1)}%`}</div>
                                    </div>
                                    <div style={{ fontSize: '12px', color: 'var(--n-888888)' }}>
                                        {getQualityLabel(job.quality)} • YouTube ID: {job.youtubeId}
                                    </div>
                                    {renderProgressBar(job.progress)}
                                </div>
                            ))}
                        </div>
                    )}
                </section>

                {/* Failed Downloads Section */}
                {failedJobs.length > 0 && (
                    <section style={{ marginBottom: '24px' }}>
                        <h2 style={{ fontSize: '18px', color: 'var(--danger-text)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {t('songManagement.download.failed')} <span style={{ fontSize: '12px', color: 'var(--n-ffffff)', background: 'var(--danger)', padding: '2px 8px', borderRadius: '12px' }}>{failedJobs.length}</span>
                        </h2>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '200px', overflowY: 'auto', paddingRight: '8px' }}>
                            {failedJobs.map(job => (
                                <div key={job.id} style={{
                                    display: 'grid',
                                    gridTemplateColumns: '1fr auto',
                                    gap: '16px',
                                    background: 'var(--n-2a1f1f)',
                                    padding: '12px 16px',
                                    borderRadius: '8px',
                                    border: '1px solid #4a2f2f',
                                    alignItems: 'center'
                                }}>
                                    <div>
                                        <div style={{ fontWeight: 600, color: '#ffcece' }}>
                                            {job.title} <span style={{ fontWeight: 'normal', color: '#aa8888' }}>{job.artist ? `- ${job.artist}` : ''}</span>
                                        </div>
                                        <div
                                            title={job.error}
                                            style={{
                                                fontSize: '12px',
                                                color: 'var(--danger-text)',
                                                whiteSpace: 'nowrap',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis',
                                                maxWidth: '400px',
                                                cursor: 'help'
                                            }}
                                        >
                                            {job.error}
                                        </div>
                                    </div>
                                    <div style={{ display: 'flex', gap: '8px' }}>
                                        <button
                                            onClick={() => handleRetry(job)}
                                            className="kh-btn kh-btn-secondary"
                                            style={{ border: 'none', padding: '6px 12px', cursor: 'pointer', fontSize: '12px' }}
                                        >
                                            {t('common.retry')}
                                        </button>
                                        <button
                                            onClick={() => handleCopyError(job.error || '')}
                                            className="kh-btn kh-btn-secondary"
                                            style={{ border: 'none', padding: '6px 12px', cursor: 'pointer', fontSize: '12px' }}
                                        >
                                            {t('songManagement.download.copyError')}
                                        </button>
                                        <button
                                            onClick={() => handleDeleteJob(job.id)}
                                            style={{ background: 'var(--danger-tint)', border: '1px solid var(--danger-edge)', color: 'var(--danger-text)', padding: '6px 12px', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' }}
                                        >
                                            {t('songManagement.download.remove')}
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </section>
                )}
            </div>

            {/* Completed / History Section - Using SongList */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, padding: '0 32px 32px' }}>
                <h2 style={{ fontSize: '18px', color: 'var(--n-ffffff)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>{t('songManagement.download.completed')} <span style={{ fontSize: '12px', color: 'var(--n-888888)', background: 'var(--n-222222)', padding: '2px 8px', borderRadius: '12px' }}>{historySongs.length}</span></h2>

                <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
                    <SongList
                        songs={historySongs}
                        context="library"
                        listKey="downloads"
                        hideQueueActions={true}
                        emptyMessage={t('songManagement.download.emptyHistory')}
                        showType={true}
                        showAudioStatus={true}
                        onEditLyrics={onOpenLyrics}
                    />
                </div>
            </div>
        </div>
    );
};

const pageTitleIconStyle: React.CSSProperties = {
    width: '26px',
    height: '26px',
    filter: 'brightness(0) invert(1)',
    opacity: 0.9,
    flexShrink: 0,
};

export default DownloadManagerView;
