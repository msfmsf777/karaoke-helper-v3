import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LyricsAlignDevice } from '../../shared/lyricsAlignTypes';
import { formatAlignBytes, setupProgressText, useLyricsAlignSetup } from '../hooks/useLyricsAlignSetup';
import LyricsIcon from '../assets/icons/lyrics.svg';

export const BetaBadge: React.FC = () => {
    const { t } = useTranslation();
    return (
        <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--accent-color)', border: '1px solid var(--accent-color)', borderRadius: '999px', padding: '1px 7px', lineHeight: 1.4 }}>
            {t('settings.lyricsAlign.beta')}
        </span>
    );
};

const buttonStyle: React.CSSProperties = {
    padding: '7px 14px', background: 'var(--n-333333)', color: 'var(--n-ffffff)', border: '1px solid var(--n-444444)', borderRadius: '8px', cursor: 'pointer', fontSize: '13px',
};

export const LyricsAlignSettingsSection: React.FC = () => {
    const { t } = useTranslation();
    const { status, progress, failure, install, refresh, setStatus } = useLyricsAlignSetup();
    const [device, setDevice] = useState<LyricsAlignDevice>('auto');

    useEffect(() => {
        void window.khelper?.userData.loadSettings().then((s: { lyricsAlign?: { device?: LyricsAlignDevice } } | undefined) => {
            setDevice(s?.lyricsAlign?.device === 'cpu' ? 'cpu' : 'auto');
        });
    }, []);

    const changeDevice = async (next: LyricsAlignDevice) => {
        setDevice(next);
        const updated = await window.khelper?.lyricsAlign.setDevice(next);
        if (updated) setStatus(updated);
    };

    const remove = async () => {
        await window.khelper?.lyricsAlign.remove();
        await refresh();
    };

    const installing = status?.state === 'installing';
    let statusText = '';
    if (status?.state === 'ready') statusText = t('settings.lyricsAlign.ready', { size: formatAlignBytes(status.bytes) });
    else if (installing) statusText = setupProgressText(t, progress);
    else if (status) statusText = t('settings.lyricsAlign.notInstalled', { size: formatAlignBytes(status.bytes) });

    let deviceText = '';
    if (status?.device === 'gpu') deviceText = status.gpuName ? t('settings.lyricsAlign.usesGpu', { name: status.gpuName }) : t('settings.lyricsAlign.usesGpuUnnamed');
    else if (status) deviceText = device === 'auto' ? t('settings.lyricsAlign.noGpuRuntime') : t('settings.lyricsAlign.usesCpu');

    return (
        <section id="settings-lyrics-align" style={{ marginBottom: '40px', scrollMarginTop: 24 }}>
            <h2 style={{ margin: '0 0 16px', fontSize: '18px', color: 'var(--n-ffffff)', borderLeft: '4px solid var(--accent-color)', paddingLeft: '12px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                <img src={LyricsIcon} alt="" aria-hidden="true" style={{ width: '18px', height: '18px', filter: 'brightness(0) invert(1)', opacity: 0.9, flexShrink: 0 }} />
                <span>{t('settings.lyricsAlign.title')}</span>
                <BetaBadge />
            </h2>
            <div style={{ background: 'var(--n-2a2a2a)', padding: '24px', borderRadius: '12px', border: '1px solid var(--n-333333)', display: 'grid', gap: '18px' }}>
                <p style={{ margin: 0, color: 'var(--n-aaaaaa)', fontSize: '14px', lineHeight: 1.6 }}>{t('settings.lyricsAlign.description')}</p>

                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', background: 'var(--n-232323)', border: '1px solid var(--n-333333)', borderRadius: '8px', padding: '12px 14px' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '14px', color: 'var(--n-dddddd)', fontWeight: 600 }}>{t('settings.lyricsAlign.model')}</div>
                        <div data-testid="lyrics-align-status" style={{ fontSize: '12px', color: status?.state === 'ready' ? '#8be28b' : 'var(--n-aaaaaa)', marginTop: '3px' }}>{statusText}</div>
                        {installing && (
                            <div style={{ height: '4px', background: 'var(--n-3a3a3a)', borderRadius: '2px', marginTop: '8px', overflow: 'hidden' }}>
                                <div style={{ width: `${progress?.stage === 'downloading' ? progress.percent ?? 0 : 100}%`, height: '100%', background: 'var(--accent-color)', transition: 'width 0.3s ease' }} />
                            </div>
                        )}
                        {failure && <div role="alert" style={{ fontSize: '12px', color: 'var(--danger-text)', marginTop: '6px' }}>{t(`settings.lyricsAlign.failed.${failure}`)}</div>}
                    </div>
                    {status?.state === 'ready' && <button type="button" onClick={() => void remove()} style={{ ...buttonStyle, color: 'var(--danger-text)' }}>{t('settings.lyricsAlign.remove')}</button>}
                    {status?.state === 'not-installed' && <button type="button" onClick={() => void install()} style={buttonStyle}>{t('settings.lyricsAlign.download')}</button>}
                    {installing && <button type="button" onClick={() => void window.khelper?.lyricsAlign.cancelInstall()} style={buttonStyle}>{t('common.cancel')}</button>}
                </div>

                <label style={{ display: 'grid', gap: '8px', color: 'var(--n-dddddd)', fontSize: '14px', fontWeight: 600 }}>
                    {t('settings.lyricsAlign.device')}
                    <select
                        value={device}
                        onChange={(e) => void changeDevice(e.target.value === 'cpu' ? 'cpu' : 'auto')}
                        style={{ width: '320px', maxWidth: '100%', padding: '10px 12px', background: 'var(--n-252525)', color: 'var(--n-ffffff)', border: '1px solid var(--n-3a3a3a)', borderRadius: '8px', fontWeight: 400 }}
                    >
                        <option value="auto">{t('settings.lyricsAlign.deviceAuto')}</option>
                        <option value="cpu">{t('settings.lyricsAlign.deviceCpu')}</option>
                    </select>
                </label>
                <div data-testid="lyrics-align-device" style={{ fontSize: '12px', color: 'var(--n-aaaaaa)', marginTop: '-10px' }}>{deviceText}</div>
            </div>
        </section>
    );
};
