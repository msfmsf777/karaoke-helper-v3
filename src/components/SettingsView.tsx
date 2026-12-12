import React, { useEffect, useMemo, useRef, useState, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import audioEngine, { OutputRole } from '../audio/AudioEngine';
import { areOutputDevicesOverlapping } from '../audio/outputRouting';
import { useUserData } from '../contexts/UserDataContext';
import CalibrationModal from './CalibrationModal';
import { getAudioOffset, loadOutputDevicePreferences, saveStreamEnabledPreference } from '../settings/devicePreferences';
import HotkeysSettingsSection from './HotkeysSettingsSection';
import OverlayTemplateSettingsSection, { OverlayTemplateEditor, type OverlayEditorOpenOptions } from './OverlayTemplateSettingsSection';
import { OverlayKind } from '../../shared/overlayTemplates';
import WebIcon from '../assets/icons/web.svg';
import VolumeHighIcon from '../assets/icons/volume_high.svg';
import HeadphoneIcon from '../assets/icons/headphone.svg';
import PitchIcon from '../assets/icons/pitch.svg';
import SeparateIcon from '../assets/icons/separate.svg';
import ShieldIcon from '../assets/icons/shield.svg';
import UpdateBaseIcon from '../assets/icons/update_base.svg';
import MicIcon from '../assets/icons/mic.svg';
import ModeOrderIcon from '../assets/icons/mode_order.svg';
import ModeRandomIcon from '../assets/icons/mode_random.svg';
import ModeRepeatIcon from '../assets/icons/mode_repeat_one.svg';
import InfoTooltip from './InfoTooltip';
import LanguageSelector from './LanguageSelector';
import { PRIVACY_NOTICE_URL, TELEMETRYDECK_PRIVACY_URL } from '../constants/privacy';

// Lazy loading DebugUpdaterUI
const DebugUpdaterUI = React.lazy(() => import('./DebugUpdaterUI'));
import { useUpdater } from '../contexts/UpdaterContext';
import { StorageSettingsSection } from './StorageSettingsSection';
import { SeparationSettingsSection } from './SeparationSettingsSection';
import { LyricsAlignSettingsSection } from './LyricsAlignSettingsSection';
import { VocalRangeSetupModal } from './VocalRangeSetupModal';
import type { LoudnessPreset } from '../audio/loudness';

interface SettingsViewProps {
    onBack: () => void;
    onOpenBgm?: () => void;
    streamDeviceId: string | null;
    headphoneDeviceId: string | null;
    onChangeDevice: (role: OutputRole, deviceId: string | null) => void;
    focusRequest?: { section: 'overlayTemplates' | 'bgm'; token: number } | null;
}

const privacyLinkStyle: React.CSSProperties = {
    border: 0,
    padding: 0,
    background: 'transparent',
    color: '#70bbff',
    fontSize: '13px',
    cursor: 'pointer',
    textDecoration: 'underline',
};

const sectionHeadingStyle: React.CSSProperties = {
    margin: '0 0 16px',
    fontSize: '18px',
    color: '#fff',
    borderLeft: '4px solid var(--accent-color)',
    paddingLeft: '12px',
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
};

const headingIconStyle: React.CSSProperties = {
    width: '18px',
    height: '18px',
    filter: 'brightness(0) invert(1)',
    opacity: 0.9,
    flexShrink: 0,
};

const NAV_ITEMS = [
    { id: 'settings-language', labelKey: 'settings.nav.language' },
    { id: 'settings-audio', labelKey: 'settings.nav.audio' },
    { id: 'settings-vocal-range', labelKey: 'settings.nav.vocalRange' },
    { id: 'overlay-template-settings-section', labelKey: 'settings.nav.overlays' },
    { id: 'settings-bgm', labelKey: 'settings.nav.bgm' },
    { id: 'settings-hotkeys', labelKey: 'settings.nav.hotkeys' },
    { id: 'settings-separation', labelKey: 'settings.nav.separation' },
    { id: 'settings-lyrics-align', labelKey: 'settings.nav.lyricsAlign' },
    { id: 'settings-storage', labelKey: 'settings.nav.storage' },
    { id: 'settings-privacy', labelKey: 'settings.nav.privacy' },
    { id: 'settings-updates', labelKey: 'settings.nav.updates' },
];

const SettingsView: React.FC<SettingsViewProps> = ({
    onBack,
    onOpenBgm,
    streamDeviceId,
    headphoneDeviceId,
    onChangeDevice,
    focusRequest,
}) => {
    const { t } = useTranslation();
    const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const {
        separationQuality,
        setSeparationQuality,
        overlayTemplates,
        language,
        setLanguage,
        analytics,
        setAnalytics,
        vocalRange,
        vocalRangeAutoShow,
        setVocalRangeAutoShow,
        volumeNormalization,
        setVolumeNormalization,
        targetLoudnessPreset,
        setTargetLoudnessPreset,
        targetLoudnessCustom,
        setTargetLoudnessCustom,
        bgmSettings,
        updateBgmSettings,
    } = useUserData();
    const [overlayEditor, setOverlayEditor] = useState<{ kind: OverlayKind; designId: string; mode?: 'edit' | 'new'; options?: OverlayEditorOpenOptions } | null>(null);
    const [overlayEditorDirty, setOverlayEditorDirty] = useState(false);
    const [analyticsSaving, setAnalyticsSaving] = useState(false);
    const [analyticsError, setAnalyticsError] = useState(false);
    const overlapReportedRef = useRef(false);

    // Vocal Range Modal State
    const [showVocalRangeModal, setShowVocalRangeModal] = useState(false);

    // Calibration State
    const [showCalibration, setShowCalibration] = useState(false);
    const [currentOffset, setCurrentOffset] = useState(0);

    // Stream Toggle State
    const [streamEnabled, setStreamEnabled] = useState(false);

    // Sample Rates
    const [streamSampleRate, setStreamSampleRate] = useState(0);
    const [headphoneSampleRate, setHeadphoneSampleRate] = useState(0);

    // Click-to-edit numeric entry state for BGM Volume Ratio
    const [isEditingBgmVolume, setIsEditingBgmVolume] = useState(false);
    const [bgmVolumeDraft, setBgmVolumeDraft] = useState<string>(() => String(Math.round(bgmSettings.volumeRatio * 100)));
    const bgmVolumeInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (isEditingBgmVolume && bgmVolumeInputRef.current) {
            bgmVolumeInputRef.current.focus();
            bgmVolumeInputRef.current.select();
        }
    }, [isEditingBgmVolume]);

    useEffect(() => {
        if (bgmSettings.mode === 'disabled' && isEditingBgmVolume) {
            setIsEditingBgmVolume(false);
        }
    }, [bgmSettings.mode, isEditingBgmVolume]);

    const handleStartEditBgmVolume = () => {
        if (bgmSettings.mode === 'disabled') return;
        setBgmVolumeDraft(String(Math.round(bgmSettings.volumeRatio * 100)));
        setIsEditingBgmVolume(true);
    };

    const handleBgmVolumeDraftChange = (rawValue: string) => {
        if (!/^\d{0,3}$/.test(rawValue)) return;
        setBgmVolumeDraft(rawValue);
    };

    const commitBgmVolumeDraft = () => {
        const trimmed = bgmVolumeDraft.trim();
        if (/^\d+$/.test(trimmed)) {
            const clamped = Math.max(0, Math.min(100, parseInt(trimmed, 10)));
            updateBgmSettings({ volumeRatio: clamped / 100 });
        }
        setIsEditingBgmVolume(false);
    };

    // Navigation State
    const [activeSection, setActiveSection] = useState<string>('settings-language');
    const scrollContainerRef = useRef<HTMLDivElement | null>(null);
    const isClickScrollingRef = useRef(false);
    const scrollTimeoutRef = useRef<number | null>(null);

    const scrollToSection = (id: string) => {
        const container = scrollContainerRef.current;
        const el = document.getElementById(id);
        if (!container || !el) return;

        setActiveSection(id);
        isClickScrollingRef.current = true;
        if (scrollTimeoutRef.current) {
            window.clearTimeout(scrollTimeoutRef.current);
        }
        scrollTimeoutRef.current = window.setTimeout(() => {
            isClickScrollingRef.current = false;
        }, 850);

        const containerRect = container.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        const targetTop = container.scrollTop + (elRect.top - containerRect.top) - 20;

        container.scrollTo({
            top: Math.max(0, targetTop),
            behavior: 'smooth',
        });
    };

    useEffect(() => {
        if (overlayEditor) return;
        const container = scrollContainerRef.current;
        if (!container) return;

        const observer = new IntersectionObserver(
            (entries) => {
                if (isClickScrollingRef.current) return;
                const visible = entries.find((e) => e.isIntersecting);
                if (visible?.target?.id) {
                    setActiveSection(visible.target.id);
                }
            },
            {
                root: container,
                rootMargin: '-10% 0px -70% 0px',
                threshold: 0,
            }
        );

        NAV_ITEMS.forEach((item) => {
            const el = document.getElementById(item.id);
            if (el) observer.observe(el);
        });

        return () => {
            observer.disconnect();
            if (scrollTimeoutRef.current) {
                window.clearTimeout(scrollTimeoutRef.current);
            }
        };
    }, [overlayEditor]);

    const refreshDevices = async (showLoading = true) => {
        if (showLoading) setLoading(true);
        setError(null);
        try {
            const list = await audioEngine.enumerateOutputDevices();
            setDevices(list);
            // Also refresh sample rates
            setStreamSampleRate(audioEngine.getSampleRate('stream'));
            setHeadphoneSampleRate(audioEngine.getSampleRate('headphone'));
        } catch (err) {
            console.error('[Settings] Failed to enumerate devices', err);
            setError(t('settings.audio.loadError'));
        } finally {
            if (showLoading) setLoading(false);
        }
    };

    useEffect(() => {
        refreshDevices();
        // Load initial offset & stream enabled state
        const prefs = loadOutputDevicePreferences();
        if (prefs) {
            setCurrentOffset(getAudioOffset(streamDeviceId, headphoneDeviceId)); // refresh offset
            const enabled = prefs.isStreamEnabled ?? true;
            setStreamEnabled(enabled);
        }
    }, []); useEffect(() => { const handleDeviceChange = () => { void refreshDevices(false); }; navigator.mediaDevices?.addEventListener?.('devicechange', handleDeviceChange); return () => { navigator.mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange); }; }, []);

    useEffect(() => {
        if (focusRequest?.section === 'overlayTemplates') {
            setOverlayEditor(null);
            window.setTimeout(() => {
                document.getElementById('overlay-template-settings-section')?.scrollIntoView({ block: 'start' });
            }, 0);
        } else if (focusRequest?.section === 'bgm') {
            setOverlayEditor(null);
            window.setTimeout(() => {
                document.getElementById('settings-bgm')?.scrollIntoView({ block: 'start' });
            }, 0);
        }
    }, [focusRequest?.token, focusRequest?.section]);

    const closeOverlayEditor = () => {
        if (overlayEditorDirty && !window.confirm(t('settings.overlay.unsavedLeaveConfirm'))) {
            return;
        }
        setOverlayEditorDirty(false);
        setOverlayEditor(null);
    };

    const handleBackClick = () => {
        if (overlayEditor) {
            closeOverlayEditor();
            return;
        }
        onBack();
    };

    // Update displayed offset and sample rates when devices change
    useEffect(() => {
        const saved = getAudioOffset(streamDeviceId, headphoneDeviceId);
        setCurrentOffset(saved);

        // Brief delay to ensure context updated if async (though setOutputDevice is awaited in App, here we just react/poll)
        // Ideally App calls refresh, but we can just poll the engine
        setStreamSampleRate(audioEngine.getSampleRate('stream'));
        setHeadphoneSampleRate(audioEngine.getSampleRate('headphone'));
    }, [streamDeviceId, headphoneDeviceId]);

    const handleToggleStream = (enabled: boolean) => {
        setStreamEnabled(enabled);
        saveStreamEnabledPreference(enabled);
        window.dispatchEvent(new Event('khelper:stream-enabled'));
        // Mute or Unmute
        // Default stream volume is usually 0.8 in AudioEngine init, but we can set to 1.0 or restore.
        // For simplicity: ON = 1.0, OFF = 0.
        audioEngine.setOutputVolume('stream', enabled ? 1.0 : 0);
    };

    const overlappingOutputs = streamEnabled
        && areOutputDevicesOverlapping(streamDeviceId, headphoneDeviceId, devices);
    const calibrationEnabled = streamEnabled && !overlappingOutputs;

    useEffect(() => {
        if (overlappingOutputs && !overlapReportedRef.current) {
            overlapReportedRef.current = true;
            void window.khelper?.analytics.track({ type: 'Audio.OutputSafetyTriggered', reason: 'overlapping_devices' });
        } else if (!overlappingOutputs) {
            overlapReportedRef.current = false;
        }
    }, [overlappingOutputs]);

    const handleAnalyticsChange = async (enabled: boolean) => {
        if (!window.khelper?.analytics || analyticsSaving) return;
        setAnalyticsSaving(true);
        setAnalyticsError(false);
        try {
            const saved = await window.khelper.analytics.setConsent(enabled ? 'enabled' : 'disabled');
            setAnalytics(saved);
        } catch (err) {
            console.error('[Settings] Failed to update analytics preference', err);
            setAnalyticsError(true);
        } finally {
            setAnalyticsSaving(false);
        }
    };

    const deviceOptions = useMemo(() => {
        return [
            { deviceId: '', label: t('settings.audio.systemDefault') },
            ...devices.map((d, idx) => ({
                deviceId: d.deviceId,
                label: d.label || t('settings.audio.device', { index: idx + 1 }),
            })),
        ];
    }, [devices, t]);

    return (
        <div style={{
            display: 'flex',
            flexDirection: 'column',
            height: '100%',
            backgroundColor: '#1f1f1f',
            color: '#fff',
            overflow: 'hidden'
        }}>
            {/* Header */}
            <div style={{
                padding: '12px 24px',
                borderBottom: '1px solid #333',
                display: 'flex',
                alignItems: 'center',
                gap: '14px',
                backgroundColor: '#252525',
                flexShrink: 0
            }}>
                <button
                    onClick={handleBackClick}
                    style={{
                        background: 'none',
                        border: '1px solid transparent',
                        color: '#f2f2f2',
                        cursor: 'pointer',
                        fontSize: '28px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        width: '36px',
                        height: '36px',
                        borderRadius: '50%',
                        transition: 'background-color 0.16s ease, border-color 0.16s ease, transform 0.16s ease',
                        padding: 0,
                        lineHeight: 1,
                        fontWeight: 700
                    }}
                    onMouseEnter={e => {
                        e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.08)';
                        e.currentTarget.style.borderColor = 'rgba(255,255,255,0.12)';
                        e.currentTarget.style.transform = 'translateX(-1px)';
                    }}
                    onMouseLeave={e => {
                        e.currentTarget.style.backgroundColor = 'transparent';
                        e.currentTarget.style.borderColor = 'transparent';
                        e.currentTarget.style.transform = 'translateX(0)';
                    }}
                >
                    ‹
                </button>
                <h1 style={{ margin: 0, fontSize: '22px', lineHeight: 1.15, fontWeight: 'bold' }}>{t('common.settings')}</h1>
            </div>

            {/* Category Navigation Bar */}
            {!overlayEditor && (
                <nav
                    aria-label={t('common.settings')}
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '10px 24px',
                        backgroundColor: '#232323',
                        borderBottom: '1px solid #333',
                        overflowX: 'auto',
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                        scrollbarWidth: 'none',
                    }}
                >
                    <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        margin: '0 auto',
                    }}>
                        {NAV_ITEMS.map((item) => {
                            const isActive = activeSection === item.id;
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => scrollToSection(item.id)}
                                    style={{
                                        padding: '5px 14px',
                                        borderRadius: '16px',
                                        border: '1px solid ' + (isActive ? 'var(--accent-color)' : 'transparent'),
                                        backgroundColor: isActive ? 'rgba(var(--accent-color-rgb), 0.16)' : '#2c2c2c',
                                        color: isActive ? '#fff' : '#aaa',
                                        fontSize: '12px',
                                        fontWeight: isActive ? 600 : 500,
                                        cursor: 'pointer',
                                        transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease',
                                        flexShrink: 0,
                                    }}
                                    onMouseEnter={(e) => {
                                        if (!isActive) {
                                            e.currentTarget.style.backgroundColor = '#383838';
                                            e.currentTarget.style.color = '#fff';
                                        }
                                    }}
                                    onMouseLeave={(e) => {
                                        if (!isActive) {
                                            e.currentTarget.style.backgroundColor = '#2c2c2c';
                                            e.currentTarget.style.color = '#aaa';
                                        }
                                    }}
                                >
                                    {t(item.labelKey)}
                                </button>
                            );
                        })}
                    </div>
                </nav>
            )}

            {/* Content Container - Scrollbar lives here */}
            {overlayEditor ? (
                <div style={{
                    flex: 1,
                    overflow: 'hidden',
                    width: '100%',
                }}>
                    <OverlayTemplateEditor
                        key={`${overlayEditor.kind}-${overlayEditor.designId}-${overlayEditor.mode ?? 'edit'}-${overlayEditor.options?.choice?.themeId ?? ''}`}
                        initialKind={overlayEditor.kind}
                        initialDesignId={overlayEditor.designId}
                        initialMode={overlayEditor.mode}
                        initialChoice={overlayEditor.options?.choice}
                        initialApplyThemeId={overlayEditor.options?.applyThemeId}
                        onClose={closeOverlayEditor}
                        onDirtyChange={setOverlayEditorDirty}
                        onSwitchEditor={(kind, mode, options) => {
                            setOverlayEditorDirty(false);
                            setOverlayEditor({
                                kind,
                                designId: kind === 'lyrics' ? overlayTemplates.activeLyricsDesignId : overlayTemplates.activeSetlistDesignId,
                                mode,
                                options,
                            });
                        }}
                    />
                </div>
            ) : (
                <div
                    ref={scrollContainerRef}
                    style={{
                        flex: 1,
                        overflowY: 'auto',
                        width: '100%',
                    }}
                >
                {/* Centered Content Wrapper */}
                <div style={{
                    padding: '32px',
                    maxWidth: '800px',
                    margin: '0 auto',
                    boxSizing: 'border-box'
                }}>

                    {/* Section: Language */}
                    <section id="settings-language" style={{ marginBottom: '40px', scrollMarginTop: 24 }}>
                        <h2 style={sectionHeadingStyle}>
                            <img
                                src={WebIcon}
                                alt=""
                                aria-hidden="true"
                                style={headingIconStyle}
                            />
                            <span>{t('settings.language.title')}</span>
                        </h2>
                        <div style={{ background: '#2a2a2a', padding: '24px', borderRadius: '12px', border: '1px solid #333' }}>
                            <p style={{ margin: '0 0 16px', color: '#aaa', fontSize: '14px', lineHeight: '1.6' }}>
                                {t('settings.language.description')}
                            </p>
                            <label style={{ display: 'block', color: '#ddd', fontSize: '14px', fontWeight: 'bold', marginBottom: '8px' }}>
                                {t('settings.language.label')}
                            </label>
                            <LanguageSelector value={language} onChange={setLanguage} />
                        </div>
                    </section>

                    {/* Section: Audio Devices */}
                    <section id="settings-audio" style={{ marginBottom: '40px', scrollMarginTop: 24 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                            <h2 style={sectionHeadingStyle}>
                                <img
                                    src={HeadphoneIcon}
                                    alt=""
                                    aria-hidden="true"
                                    style={headingIconStyle}
                                />
                                <span>{t('settings.audio.title')}</span>
                            </h2>
                            <button
                                onClick={() => refreshDevices(true)}
                                disabled={loading}
                                style={{
                                    padding: '6px 14px',
                                    backgroundColor: '#333',
                                    color: '#fff',
                                    border: '1px solid #444',
                                    borderRadius: '6px',
                                    cursor: loading ? 'not-allowed' : 'pointer',
                                    fontSize: '13px',
                                    opacity: loading ? 0.7 : 1,
                                    transition: 'background-color 0.15s ease',
                                }}
                                onMouseEnter={e => { if (!loading) e.currentTarget.style.backgroundColor = '#3f3f3f'; }}
                                onMouseLeave={e => { if (!loading) e.currentTarget.style.backgroundColor = '#333'; }}
                            >
                                {loading ? t('settings.audio.scanning') : t('settings.audio.scan')}
                            </button>
                        </div>

                        <p style={{ margin: '0 0 24px', color: '#aaa', fontSize: '14px', lineHeight: '1.6' }}>
                            {t('settings.audio.description')}
                            <br />
                            {t('settings.audio.separationDescription')}
                        </p>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px', marginBottom: '24px' }}>
                            {/* Stream Device Block */}
                            <div style={{ background: '#2a2a2a', padding: '20px', borderRadius: '12px', border: '1px solid #333' }}>
                                {/* Header with Toggle */}
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                                        <input
                                            type="checkbox"
                                            checked={streamEnabled}
                                            onChange={(e) => handleToggleStream(e.target.checked)}
                                            style={{ accentColor: 'var(--accent-color)', width: '16px', height: '16px', cursor: 'pointer' }}
                                        />
                                        <span style={{ color: '#ddd', fontSize: '14px', fontWeight: 'bold' }}>
                                            {t('settings.audio.streamOutput')}
                                        </span>
                                    </label>
                                    {streamSampleRate > 0 && (
                                        <div style={{
                                            fontSize: '11px',
                                            color: '#aaa',
                                            backgroundColor: '#383838',
                                            padding: '2px 8px',
                                            borderRadius: '12px',
                                            border: '1px solid #555'
                                        }}>
                                            {streamSampleRate} Hz
                                        </div>
                                    )}
                                </div>

                                {/* Content: Select (Disabled if Stream OFF) */}
                                <div style={{
                                    opacity: streamEnabled ? 1 : 0.4,
                                    pointerEvents: streamEnabled ? 'auto' : 'none',
                                    transition: 'opacity 0.2s'
                                }}>
                                    <select
                                        value={streamDeviceId ?? ''}
                                        onChange={(e) => onChangeDevice('stream', e.target.value || null)}
                                        disabled={!streamEnabled}
                                        style={{
                                            width: '100%',
                                            padding: '12px',
                                            background: '#1f1f1f',
                                            color: '#fff',
                                            border: '1px solid #444',
                                            borderRadius: '8px',
                                            fontSize: '14px',
                                            outline: 'none',
                                            cursor: !streamEnabled ? 'not-allowed' : 'pointer'
                                        }}
                                    >
                                        {deviceOptions.map((opt) => (
                                            <option key={opt.deviceId} value={opt.deviceId}>
                                                {opt.label}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            <div style={{ background: '#2a2a2a', padding: '20px', borderRadius: '12px', border: '1px solid #333' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                                    <label style={{ display: 'block', color: '#ddd', fontSize: '14px', fontWeight: 'bold' }}>
                                        {t('settings.audio.headphoneOutput')}
                                    </label>
                                    {headphoneSampleRate > 0 && (
                                        <div style={{
                                            fontSize: '11px',
                                            color: '#aaa',
                                            backgroundColor: '#383838',
                                            padding: '2px 8px',
                                            borderRadius: '12px',
                                            border: '1px solid #555'
                                        }}>
                                            {headphoneSampleRate} Hz
                                        </div>
                                    )}
                                </div>
                                <select
                                    value={headphoneDeviceId ?? ''}
                                    onChange={(e) => onChangeDevice('headphone', e.target.value || null)}
                                    style={{
                                        width: '100%',
                                        padding: '12px',
                                        background: '#1f1f1f',
                                        color: '#fff',
                                        border: '1px solid #444',
                                        borderRadius: '8px',
                                        fontSize: '14px',
                                        outline: 'none'
                                    }}
                                >
                                    {deviceOptions.map((opt) => (
                                        <option key={opt.deviceId} value={opt.deviceId}>
                                            {opt.label}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        {overlappingOutputs && (
                            <div
                                role="status"
                                style={{
                                    marginBottom: '16px',
                                    padding: '12px 16px',
                                    borderRadius: '8px',
                                    border: '1px solid rgba(255, 190, 80, 0.45)',
                                    background: 'rgba(255, 190, 80, 0.1)',
                                    color: '#f5d28a',
                                    fontSize: '13px',
                                    lineHeight: '1.5',
                                }}
                            >
                                {t('settings.audio.overlappingOutputWarning')}
                            </div>
                        )}

                        {/* Calibration Row - Disabled if Stream OFF */}
                        <div style={{
                            background: '#2a2a2a',
                            padding: '16px 20px',
                            borderRadius: '12px',
                            border: '1px solid #333',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            opacity: calibrationEnabled ? 1 : 0.4,
                            pointerEvents: calibrationEnabled ? 'auto' : 'none',
                            transition: 'opacity 0.2s'
                        }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                <div style={{ fontSize: '14px', color: '#ddd', fontWeight: 'bold' }}>{t('settings.audio.syncOffset')}</div>
                                <div style={{
                                    fontSize: '14px',
                                    color: currentOffset === 0 ? '#aaa' : 'var(--accent-color)',
                                    fontFamily: 'monospace'
                                }}>
                                    {currentOffset > 0 ? `+${currentOffset}` : currentOffset} ms
                                </div>
                            </div>

                            <button
                                onClick={() => setShowCalibration(true)}
                                disabled={!calibrationEnabled}
                                style={{
                                    padding: '7px 16px',
                                    backgroundColor: '#333',
                                    color: '#fff',
                                    borderRadius: '6px',
                                    border: '1px solid #444',
                                    cursor: !calibrationEnabled ? 'not-allowed' : 'pointer',
                                    fontSize: '13px',
                                    fontWeight: 500,
                                    transition: 'background-color 0.15s ease',
                                }}
                                onMouseEnter={e => { if (calibrationEnabled) e.currentTarget.style.backgroundColor = '#3f3f3f'; }}
                                onMouseLeave={e => { if (calibrationEnabled) e.currentTarget.style.backgroundColor = '#333'; }}
                            >
                                {t('settings.audio.calibrate')}
                            </button>
                        </div>

                        {/* Volume Normalization Card */}
                        <div style={{
                            background: '#2a2a2a',
                            padding: '20px',
                            borderRadius: '12px',
                            border: '1px solid #333',
                            marginTop: '16px',
                        }}>
                            {/* Header Row: Toggle in front of Title & Description */}
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', cursor: 'pointer', margin: 0 }}>
                                    <input
                                        type="checkbox"
                                        checked={volumeNormalization}
                                        onChange={(e) => setVolumeNormalization(e.target.checked)}
                                        style={{ accentColor: 'var(--accent-color)', width: '18px', height: '18px', cursor: 'pointer' }}
                                    />
                                    <span style={{ fontSize: '15px', color: '#fff', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <img
                                            src={VolumeHighIcon}
                                            alt=""
                                            aria-hidden="true"
                                            style={{ width: '16px', height: '16px', filter: 'brightness(0) invert(1)', opacity: 0.9 }}
                                        />
                                        <span>{t('settings.audio.normalization.title', '音量正規化 (Volume Normalization)')}</span>
                                    </span>
                                </label>
                                <div style={{ fontSize: '13px', color: '#aaa', marginLeft: '28px', lineHeight: '1.5' }}>
                                    {t('settings.audio.normalization.description', '自動校準所有歌曲至一致的感知響度 (LUFS)，確保直播與監聽音量平衡，並附帶透明安全防爆音限制器。')}
                                </div>
                            </div>

                            {/* Preset Selection & Slider (Shown when Normalization is ON) */}
                            {volumeNormalization && (
                                <div style={{
                                    marginTop: '16px',
                                    paddingTop: '16px',
                                    borderTop: '1px solid #383838',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '14px',
                                }}>
                                    <div>
                                        <label style={{ display: 'block', color: '#ddd', fontSize: '13px', fontWeight: 'bold', marginBottom: '8px' }}>
                                            {t('settings.audio.normalization.presetLabel', '目標響度預設 (Target Loudness)')}
                                        </label>
                                        <select
                                            value={targetLoudnessPreset}
                                            onChange={(e) => setTargetLoudnessPreset(e.target.value as LoudnessPreset)}
                                            style={{
                                                width: '100%',
                                                padding: '10px 12px',
                                                background: '#1f1f1f',
                                                color: '#fff',
                                                border: '1px solid #444',
                                                borderRadius: '8px',
                                                fontSize: '14px',
                                                outline: 'none',
                                                cursor: 'pointer',
                                            }}
                                        >
                                            <option value="standard">
                                                {t('settings.audio.normalization.presetStandard', '標準平衡 (-14 LUFS · YouTube / Spotify 推薦)')}
                                            </option>
                                            <option value="voice_priority">
                                                {t('settings.audio.normalization.presetVoice', '人聲優先 (-16 LUFS · Twitch 直播凸顯麥克風)')}
                                            </option>
                                            <option value="gentle">
                                                {t('settings.audio.normalization.presetGentle', '輕柔保護 (-18 LUFS · 長時間歌回防疲勞)')}
                                            </option>
                                            <option value="custom">
                                                {t('settings.audio.normalization.presetCustom', '自訂響度 (Other / Custom)')}
                                            </option>
                                        </select>
                                    </div>

                                    {/* Custom Slider (Visible when preset is 'custom') */}
                                    {targetLoudnessPreset === 'custom' && (
                                        <div style={{
                                            background: '#222',
                                            padding: '14px 16px',
                                            borderRadius: '8px',
                                            border: '1px solid #333',
                                        }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                                                <span style={{ fontSize: '13px', color: '#ddd', fontWeight: 'bold' }}>
                                                    {t('settings.audio.normalization.customValue', '自訂目標響度')}
                                                </span>
                                                <span style={{
                                                    fontSize: '13px',
                                                    color: 'var(--accent-color)',
                                                    fontFamily: 'monospace',
                                                    fontWeight: 'bold',
                                                    backgroundColor: 'rgba(255,255,255,0.06)',
                                                    padding: '2px 8px',
                                                    borderRadius: '6px',
                                                }}>
                                                    {targetLoudnessCustom > 0 ? `+${targetLoudnessCustom.toFixed(1)}` : targetLoudnessCustom.toFixed(1)} LUFS
                                                </span>
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                <span style={{ fontSize: '12px', color: '#777', width: '60px' }}>-20.0 LUFS</span>
                                                <input
                                                    type="range"
                                                    min="-20"
                                                    max="-10"
                                                    step="0.5"
                                                    value={targetLoudnessCustom}
                                                    onChange={(e) => setTargetLoudnessCustom(parseFloat(e.target.value))}
                                                    style={{
                                                        flex: 1,
                                                        accentColor: 'var(--accent-color)',
                                                        cursor: 'pointer',
                                                    }}
                                                />
                                                <span style={{ fontSize: '12px', color: '#777', width: '60px', textAlign: 'right' }}>-10.0 LUFS</span>
                                            </div>
                                            <div style={{ fontSize: '11px', color: '#888', marginTop: '6px' }}>
                                                {t('settings.audio.normalization.customHint', '數值愈大音量愈響（上限 -10 LUFS 保護動態）；數值愈小音量愈輕柔。')}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        {error && <div style={{ color: '#ff6666', marginTop: '12px', fontSize: '14px' }}>{error}</div>}
                    </section>

                    {/* Section: Singing & Vocal Range */}
                    <section id="settings-vocal-range" style={{ marginBottom: '40px', scrollMarginTop: 24 }}>
                        <h2 style={sectionHeadingStyle}>
                            <img
                                src={PitchIcon}
                                alt=""
                                aria-hidden="true"
                                style={headingIconStyle}
                            />
                            <span>{t('settings.vocalRange.sectionTitle', '演唱與音域')}</span>
                        </h2>
                        <div style={{ background: '#2a2a2a', padding: '24px', borderRadius: '12px', border: '1px solid #333' }}>
                            <p style={{ margin: '0 0 18px', color: '#aaa', fontSize: '14px', lineHeight: '1.6' }}>
                                {t('settings.vocalRange.sectionDesc', '設定您的個人演唱音域，系統將為伴奏音訊提供專屬智慧轉調建議。')}
                            </p>

                            <div style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                padding: '16px 20px',
                                backgroundColor: '#222',
                                borderRadius: '8px',
                                border: '1px solid #333',
                            }}>
                                <div>
                                    <div style={{ fontSize: '14px', color: '#ddd', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <img
                                            src={MicIcon}
                                            alt=""
                                            aria-hidden="true"
                                            style={{ width: '16px', height: '16px', filter: 'brightness(0) invert(1)', opacity: 0.9 }}
                                        />
                                        <span>{t('vocalRange.settings.title', '個人音域 (Vocal Range Profile)')}</span>
                                    </div>
                                    <div style={{ fontSize: '12px', color: '#9ca3af', marginTop: '4px', marginLeft: '24px' }}>
                                        {vocalRange
                                            ? t('vocalRange.settings.configured', { range: `${vocalRange.lowestNote} ~ ${vocalRange.highestNote}` })
                                            : t('vocalRange.settings.unconfigured')}
                                    </div>
                                </div>
                                <button
                                    onClick={() => setShowVocalRangeModal(true)}
                                    style={{
                                        padding: '8px 16px',
                                        backgroundColor: '#22c55e',
                                        color: '#fff',
                                        borderRadius: '6px',
                                        border: 'none',
                                        cursor: 'pointer',
                                        fontSize: '13px',
                                        fontWeight: 600,
                                        transition: 'filter 0.15s ease',
                                    }}
                                    onMouseEnter={e => e.currentTarget.style.filter = 'brightness(1.1)'}
                                    onMouseLeave={e => e.currentTarget.style.filter = 'brightness(1.0)'}
                                >
                                    {vocalRange ? t('vocalRange.settings.modify', '修改音域') : t('vocalRange.settings.setup', '設定音域')}
                                </button>
                            </div>

                            {/* Minimal selector to disable/enable auto popout - Checkbox in front of text */}
                            <div style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                padding: '14px 20px',
                                backgroundColor: '#222',
                                borderRadius: '8px',
                                marginTop: '10px',
                                border: '1px solid #333',
                            }}>
                                <label style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', cursor: 'pointer', margin: 0, flex: 1 }}>
                                    <input
                                        type="checkbox"
                                        checked={vocalRangeAutoShow}
                                        onChange={(e) => {
                                            const enabled = e.target.checked;
                                            setVocalRangeAutoShow(enabled);
                                            void window.khelper?.analytics.track({
                                                type: 'Feature.VocalRangeActionUsed',
                                                action: enabled ? 'auto_show_on' : 'auto_show_off',
                                            });
                                        }}
                                        style={{
                                            accentColor: '#22c55e',
                                            width: '18px',
                                            height: '18px',
                                            cursor: 'pointer',
                                            marginTop: '2px',
                                            flexShrink: 0,
                                        }}
                                    />
                                    <div>
                                        <div style={{ fontSize: '13px', color: '#eee', fontWeight: 600 }}>
                                            {t('vocalRange.settings.autoShowTitle', '自動彈出歌曲音域 (Auto-popout Vocal Range)')}
                                        </div>
                                        <div style={{ fontSize: '12px', color: '#9ca3af', marginTop: '2px' }}>
                                            {t('vocalRange.settings.autoShowDesc', '開啟時，於切歌或打開調性調整選單時自動顯示音域膠囊；關閉後僅能透過歌詞框頂部按鈕手動打開')}
                                        </div>
                                    </div>
                                </label>
                            </div>
                        </div>
                    </section>

                    <OverlayTemplateSettingsSection
                        onOpenEditor={(kind, designId, mode, options) => setOverlayEditor({
                            kind,
                            designId: designId ?? (kind === 'lyrics' ? overlayTemplates.activeLyricsDesignId : overlayTemplates.activeSetlistDesignId),
                            mode,
                            options,
                        })}
                    />

                    {/* Section: Intermission BGM (Stream Mode) */}
                    <section id="settings-bgm" style={{ marginBottom: '40px', scrollMarginTop: 24 }}>
                        <h2 style={sectionHeadingStyle}>
                            <svg
                                width="24"
                                height="24"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.9"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                                style={{ flexShrink: 0 }}
                            >
                                <circle cx="12" cy="12" r="9" />
                                <circle cx="12" cy="12" r="2.2" />
                                <path d="M12 10V7.5l3-.6" />
                            </svg>
                            <span>{t('settings.bgm.title')}</span>
                        </h2>

                        <p style={{ margin: '0 0 20px', color: '#aaa', fontSize: '14px', lineHeight: '1.6' }}>
                            {t('settings.bgm.description')}
                        </p>

                        <div style={{ background: '#2a2a2a', padding: '24px', borderRadius: '12px', border: '1px solid #333', display: 'flex', flexDirection: 'column', gap: '20px' }}>
                            {(() => {
                                const isBgmDisabled = bgmSettings.mode === 'disabled';
                                const disabledBlockStyle: React.CSSProperties = {
                                    opacity: isBgmDisabled ? 0.42 : 1,
                                    pointerEvents: isBgmDisabled ? 'none' : 'auto',
                                    transition: 'opacity 0.2s ease',
                                };
                                const orderOptions = [
                                    {
                                        id: 'random' as const,
                                        label: t('settings.bgm.orderRandom'),
                                        icon: ModeRandomIcon,
                                        desc: t('settings.bgm.orderDescRandom'),
                                    },
                                    {
                                        id: 'order' as const,
                                        label: t('settings.bgm.orderSequential'),
                                        icon: ModeOrderIcon,
                                        desc: t('settings.bgm.orderDescSequential'),
                                    },
                                    {
                                        id: 'repeat_one' as const,
                                        label: t('settings.bgm.orderRepeatOne'),
                                        icon: ModeRepeatIcon,
                                        desc: t('settings.bgm.orderDescRepeatOne'),
                                    },
                                ];
                                const activeOrderIndex = Math.max(0, orderOptions.findIndex((opt) => opt.id === bgmSettings.order));
                                const activeOrderDesc = orderOptions[activeOrderIndex]?.desc ?? '';

                                return (
                                    <>
                                        {/* Row 1: Trigger Mode & Between-Song Resume Behavior */}
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
                                            <div>
                                                <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#ddd', marginBottom: '8px' }}>
                                                    {t('settings.bgm.modeLabel')}
                                                </label>
                                                <select
                                                    value={bgmSettings.mode}
                                                    onChange={(e) => updateBgmSettings({ mode: e.target.value as 'auto' | 'manual' | 'disabled' })}
                                                    style={{
                                                        width: '100%',
                                                        padding: '10px 12px',
                                                        background: '#1f1f1f',
                                                        color: '#fff',
                                                        border: '1px solid #444',
                                                        borderRadius: '8px',
                                                        fontSize: '13.5px',
                                                        outline: 'none',
                                                    }}
                                                >
                                                    <option value="auto">{t('settings.bgm.modeAuto')}</option>
                                                    <option value="manual">{t('settings.bgm.modeManual')}</option>
                                                    <option value="disabled">{t('settings.bgm.modeDisabled')}</option>
                                                </select>
                                            </div>

                                            <div style={disabledBlockStyle}>
                                                <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#ddd', marginBottom: '8px' }}>
                                                    {t('settings.bgm.resumeLabel')}
                                                </label>
                                                <select
                                                    disabled={isBgmDisabled}
                                                    value={bgmSettings.resumeBehavior}
                                                    onChange={(e) => updateBgmSettings({ resumeBehavior: e.target.value as 'resume_position' | 'next_track' | 'restart_track' })}
                                                    style={{
                                                        width: '100%',
                                                        padding: '10px 12px',
                                                        background: '#1f1f1f',
                                                        color: '#fff',
                                                        border: '1px solid #444',
                                                        borderRadius: '8px',
                                                        fontSize: '13.5px',
                                                        outline: 'none',
                                                        cursor: isBgmDisabled ? 'not-allowed' : 'pointer',
                                                    }}
                                                >
                                                    <option value="resume_position">{t('settings.bgm.resumePosition')}</option>
                                                    <option value="next_track">{t('settings.bgm.resumeNextTrack')}</option>
                                                    <option value="restart_track">{t('settings.bgm.resumeRestartTrack')}</option>
                                                </select>
                                            </div>
                                        </div>

                                        {/* Row 2: Playback Order (3-way Visual Sliding Selector + Live Impact Description) */}
                                        <div style={{ borderTop: '1px solid #353535', paddingTop: '18px', ...disabledBlockStyle }}>
                                            <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#ddd', marginBottom: '10px' }}>
                                                {t('settings.bgm.orderLabel')}
                                            </label>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
                                                <div
                                                    role="radiogroup"
                                                    aria-label={t('settings.bgm.orderLabel')}
                                                    style={{
                                                        position: 'relative',
                                                        display: 'grid',
                                                        gridTemplateColumns: 'repeat(3, minmax(106px, 1fr))',
                                                        padding: '3px',
                                                        borderRadius: '10px',
                                                        backgroundColor: '#181818',
                                                        border: '1px solid #353535',
                                                        flexShrink: 0,
                                                    }}
                                                >
                                                    <div
                                                        aria-hidden="true"
                                                        style={{
                                                            position: 'absolute',
                                                            top: '3px',
                                                            bottom: '3px',
                                                            left: '3px',
                                                            width: 'calc((100% - 6px) / 3)',
                                                            borderRadius: '7px',
                                                            backgroundColor: 'rgba(29, 185, 84, 0.18)',
                                                            border: '1px solid rgba(29, 185, 84, 0.55)',
                                                            boxSizing: 'border-box',
                                                            transform: `translateX(${activeOrderIndex * 100}%)`,
                                                            transition: 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
                                                            pointerEvents: 'none',
                                                        }}
                                                    />
                                                    {orderOptions.map((opt) => {
                                                        const active = bgmSettings.order === opt.id;
                                                        return (
                                                            <button
                                                                key={opt.id}
                                                                type="button"
                                                                role="radio"
                                                                aria-checked={active}
                                                                disabled={isBgmDisabled}
                                                                onClick={() => updateBgmSettings({ order: opt.id })}
                                                                style={{
                                                                    position: 'relative',
                                                                    zIndex: 1,
                                                                    display: 'flex',
                                                                    alignItems: 'center',
                                                                    justifyContent: 'center',
                                                                    gap: '6px',
                                                                    padding: '8px 11px',
                                                                    border: 'none',
                                                                    borderRadius: '7px',
                                                                    background: 'transparent',
                                                                    color: active ? '#fff' : '#a1a1aa',
                                                                    fontSize: '12.5px',
                                                                    fontWeight: active ? 700 : 500,
                                                                    cursor: isBgmDisabled ? 'not-allowed' : 'pointer',
                                                                    whiteSpace: 'nowrap',
                                                                    transition: 'color 0.16s ease',
                                                                }}
                                                            >
                                                                <img
                                                                    src={opt.icon}
                                                                    alt=""
                                                                    aria-hidden="true"
                                                                    style={{
                                                                        width: '14px',
                                                                        height: '14px',
                                                                        filter: 'brightness(0) invert(1)',
                                                                        opacity: active ? 1 : 0.65,
                                                                        flexShrink: 0,
                                                                    }}
                                                                />
                                                                <span>{opt.label}</span>
                                                            </button>
                                                        );
                                                    })}
                                                </div>

                                                <div
                                                    style={{
                                                        flex: '1 1 240px',
                                                        padding: '8px 12px',
                                                        borderRadius: '8px',
                                                        backgroundColor: '#212121',
                                                        border: '1px solid #323232',
                                                        fontSize: '12px',
                                                        color: '#b5bac1',
                                                        lineHeight: 1.5,
                                                    }}
                                                >
                                                    {activeOrderDesc}
                                                </div>
                                            </div>
                                        </div>

                                        {/* Row 3: Output Route (All 4 options in 1 line w/ info tooltips) */}
                                        <div style={{ borderTop: '1px solid #353535', paddingTop: '18px', ...disabledBlockStyle }}>
                                            <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#ddd', marginBottom: '10px' }}>
                                                {t('settings.bgm.outputRouteLabel')}
                                            </label>
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' }}>
                                                {(
                                                    [
                                                        { id: 'both', label: t('settings.bgm.routeBoth'), tooltip: t('settings.bgm.routeBothTooltip') },
                                                        { id: 'stream', label: t('settings.bgm.routeStream'), tooltip: t('settings.bgm.routeStreamTooltip') },
                                                        { id: 'headphone', label: t('settings.bgm.routeHeadphone'), tooltip: t('settings.bgm.routeHeadphoneTooltip') },
                                                        { id: 'custom', label: t('settings.bgm.routeCustom'), tooltip: t('settings.bgm.routeCustomTooltip') },
                                                    ] as const
                                                ).map((opt) => {
                                                    const active = bgmSettings.outputRoute === opt.id;
                                                    return (
                                                        <button
                                                            key={opt.id}
                                                            type="button"
                                                            disabled={isBgmDisabled}
                                                            onClick={() => updateBgmSettings({ outputRoute: opt.id })}
                                                            style={{
                                                                padding: '9px 10px',
                                                                borderRadius: '8px',
                                                                border: active ? '1px solid var(--accent-color)' : '1px solid #3e3e3e',
                                                                background: active ? 'rgba(29, 185, 84, 0.14)' : '#1f1f1f',
                                                                color: active ? '#fff' : '#bbb',
                                                                fontSize: '12.5px',
                                                                fontWeight: active ? 600 : 500,
                                                                cursor: isBgmDisabled ? 'not-allowed' : 'pointer',
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                justifyContent: 'space-between',
                                                                gap: '6px',
                                                                minWidth: 0,
                                                            }}
                                                        >
                                                            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                                {opt.label}
                                                            </span>
                                                            <InfoTooltip text={opt.tooltip} disabled={isBgmDisabled} />
                                                        </button>
                                                    );
                                                })}
                                            </div>

                                            {bgmSettings.outputRoute === 'custom' && (
                                                <div style={{ marginTop: '12px' }}>
                                                    <label style={{ display: 'block', fontSize: '12px', color: '#9ca3af', marginBottom: '6px' }}>
                                                        {t('settings.bgm.customDeviceLabel')}
                                                    </label>
                                                    <select
                                                        disabled={isBgmDisabled}
                                                        value={bgmSettings.customDeviceId ?? ''}
                                                        onChange={(e) => updateBgmSettings({ customDeviceId: e.target.value || null })}
                                                        style={{
                                                            width: '100%',
                                                            padding: '10px 12px',
                                                            background: '#1f1f1f',
                                                            color: '#fff',
                                                            border: '1px solid #444',
                                                            borderRadius: '8px',
                                                            fontSize: '13.5px',
                                                            outline: 'none',
                                                            cursor: isBgmDisabled ? 'not-allowed' : 'pointer',
                                                        }}
                                                    >
                                                        <option value="">{t('settings.audio.systemDefault')}</option>
                                                        {devices.map((device) => (
                                                            <option key={device.deviceId} value={device.deviceId}>
                                                                {device.label || device.deviceId}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                            )}
                                        </div>

                                        {/* Row 4: Transitions & Silence Buffers */}
                                        <div style={{ borderTop: '1px solid #353535', paddingTop: '18px', ...disabledBlockStyle }}>
                                            <div style={{ fontSize: '13px', fontWeight: 700, color: '#ddd', marginBottom: '12px' }}>
                                                {t('settings.bgm.transitionsTitle')}
                                            </div>
                                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
                                                {/* Song <-> BGM Buffer & Fade (Auto Mode Only) */}
                                                <div
                                                    style={{
                                                        background: '#212121',
                                                        border: '1px solid #353535',
                                                        borderRadius: '10px',
                                                        padding: '14px',
                                                        opacity: bgmSettings.mode === 'auto' ? 1 : 0.48,
                                                        transition: 'opacity 0.2s ease',
                                                    }}
                                                >
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                                        <span style={{ fontSize: '13px', fontWeight: 600, color: '#fff' }}>
                                                            {t('settings.bgm.songBgmBufferLabel')}
                                                        </span>
                                                        <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--accent-color)', fontVariantNumeric: 'tabular-nums' }}>
                                                            {bgmSettings.songBgmBufferSec.toFixed(1)}s
                                                        </span>
                                                    </div>
                                                    <input
                                                        type="range"
                                                        min={0}
                                                        max={10}
                                                        step={0.5}
                                                        disabled={isBgmDisabled || bgmSettings.mode !== 'auto'}
                                                        value={bgmSettings.songBgmBufferSec}
                                                        onChange={(e) => updateBgmSettings({ songBgmBufferSec: Number(e.target.value) })}
                                                        style={{
                                                            width: '100%',
                                                            accentColor: 'var(--accent-color)',
                                                            cursor: !isBgmDisabled && bgmSettings.mode === 'auto' ? 'pointer' : 'not-allowed',
                                                        }}
                                                    />
                                                    <div style={{ fontSize: '11.5px', color: '#9ca3af', marginTop: '4px', lineHeight: 1.45 }}>
                                                        {bgmSettings.mode === 'auto'
                                                            ? t('settings.bgm.songBgmBufferHint')
                                                            : t('settings.bgm.songBgmAutoOnlyHint')}
                                                    </div>
                                                    <label
                                                        style={{
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: '8px',
                                                            marginTop: '10px',
                                                            cursor: !isBgmDisabled && bgmSettings.mode === 'auto' ? 'pointer' : 'not-allowed',
                                                            fontSize: '12.5px',
                                                            color: '#e5e7eb',
                                                        }}
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            disabled={isBgmDisabled || bgmSettings.mode !== 'auto'}
                                                            checked={bgmSettings.songBgmFadeEnabled}
                                                            onChange={(e) => updateBgmSettings({ songBgmFadeEnabled: e.target.checked })}
                                                            style={{ accentColor: 'var(--accent-color)', width: '15px', height: '15px' }}
                                                        />
                                                        <span>{t('settings.bgm.applyFadeLabel')}</span>
                                                    </label>
                                                </div>

                                                {/* BGM <-> BGM Buffer & Fade */}
                                                <div
                                                    style={{
                                                        background: '#212121',
                                                        border: '1px solid #353535',
                                                        borderRadius: '10px',
                                                        padding: '14px',
                                                    }}
                                                >
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                                        <span style={{ fontSize: '13px', fontWeight: 600, color: '#fff' }}>
                                                            {t('settings.bgm.bgmBgmBufferLabel')}
                                                        </span>
                                                        <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--accent-color)', fontVariantNumeric: 'tabular-nums' }}>
                                                            {bgmSettings.bgmBgmBufferSec.toFixed(1)}s
                                                        </span>
                                                    </div>
                                                    <input
                                                        type="range"
                                                        min={0}
                                                        max={10}
                                                        step={0.5}
                                                        disabled={isBgmDisabled}
                                                        value={bgmSettings.bgmBgmBufferSec}
                                                        onChange={(e) => updateBgmSettings({ bgmBgmBufferSec: Number(e.target.value) })}
                                                        style={{ width: '100%', accentColor: 'var(--accent-color)', cursor: isBgmDisabled ? 'not-allowed' : 'pointer' }}
                                                    />
                                                    <div style={{ fontSize: '11.5px', color: '#9ca3af', marginTop: '4px', lineHeight: 1.45 }}>
                                                        {t('settings.bgm.bgmBgmBufferHint')}
                                                    </div>
                                                    <label
                                                        style={{
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: '8px',
                                                            marginTop: '10px',
                                                            cursor: isBgmDisabled ? 'not-allowed' : 'pointer',
                                                            fontSize: '12.5px',
                                                            color: '#e5e7eb',
                                                        }}
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            disabled={isBgmDisabled}
                                                            checked={bgmSettings.bgmBgmFadeEnabled}
                                                            onChange={(e) => updateBgmSettings({ bgmBgmFadeEnabled: e.target.checked })}
                                                            style={{ accentColor: 'var(--accent-color)', width: '15px', height: '15px' }}
                                                        />
                                                        <span>{t('settings.bgm.applyFadeLabel')}</span>
                                                    </label>
                                                    {bgmSettings.bgmBgmFadeEnabled && (
                                                        <div
                                                            style={{
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                gap: '6px',
                                                                marginTop: '8px',
                                                                paddingLeft: '22px',
                                                            }}
                                                        >
                                                            <label
                                                                style={{
                                                                    display: 'inline-flex',
                                                                    alignItems: 'center',
                                                                    gap: '7px',
                                                                    cursor: isBgmDisabled ? 'not-allowed' : 'pointer',
                                                                    fontSize: '12px',
                                                                    color: '#cbd5e1',
                                                                }}
                                                            >
                                                                <input
                                                                    type="checkbox"
                                                                    disabled={isBgmDisabled}
                                                                    checked={bgmSettings.applyTransitionOnRepeat}
                                                                    onChange={(e) => updateBgmSettings({ applyTransitionOnRepeat: e.target.checked })}
                                                                    style={{ accentColor: 'var(--accent-color)', width: '14px', height: '14px' }}
                                                                />
                                                                <span>{t('settings.bgm.applyTransitionOnRepeatLabel')}</span>
                                                            </label>
                                                            <InfoTooltip
                                                                text={t('settings.bgm.applyTransitionOnRepeatTooltip')}
                                                                disabled={isBgmDisabled}
                                                            />
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        {/* Row 5: Volume Ratio (w/ icon + manual numeric input) & Manage Link */}
                                        <div style={{ borderTop: '1px solid #353535', paddingTop: '18px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
                                            <div style={{ flex: '1 1 280px', ...disabledBlockStyle }}>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px', marginBottom: '6px', gap: '10px' }}>
                                                    <span style={{ fontWeight: 700, color: '#ddd', display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                                                        <img
                                                            src={VolumeHighIcon}
                                                            alt=""
                                                            aria-hidden="true"
                                                            style={{ width: '15px', height: '15px', filter: 'brightness(0) invert(1)', opacity: 0.9 }}
                                                        />
                                                        <span>{t('settings.bgm.volumeRatioLabel')}</span>
                                                    </span>
                                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', minHeight: '24px' }}>
                                                        {isEditingBgmVolume ? (
                                                            <>
                                                                <input
                                                                    ref={bgmVolumeInputRef}
                                                                    type="text"
                                                                    inputMode="numeric"
                                                                    maxLength={3}
                                                                    disabled={isBgmDisabled}
                                                                    value={bgmVolumeDraft}
                                                                    aria-label={t('settings.bgm.volumeRatioLabel')}
                                                                    onChange={(e) => handleBgmVolumeDraftChange(e.target.value)}
                                                                    onBlur={commitBgmVolumeDraft}
                                                                    onKeyDown={(e) => {
                                                                        if (e.key === 'Enter') {
                                                                            commitBgmVolumeDraft();
                                                                        } else if (e.key === 'Escape') {
                                                                            setIsEditingBgmVolume(false);
                                                                        }
                                                                    }}
                                                                    style={{
                                                                        width: '44px',
                                                                        padding: '1px 6px',
                                                                        borderRadius: '5px',
                                                                        border: '1px solid var(--accent-color)',
                                                                        background: '#1a1a1a',
                                                                        color: 'var(--accent-color)',
                                                                        fontSize: '12.5px',
                                                                        fontWeight: 700,
                                                                        textAlign: 'right',
                                                                        fontVariantNumeric: 'tabular-nums',
                                                                        outline: 'none',
                                                                    }}
                                                                />
                                                                <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--accent-color)' }}>%</span>
                                                            </>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                disabled={isBgmDisabled}
                                                                onClick={handleStartEditBgmVolume}
                                                                title={isBgmDisabled ? undefined : t('playbackControl.clickToEdit')}
                                                                style={{
                                                                    background: 'transparent',
                                                                    border: 'none',
                                                                    borderBottom: isBgmDisabled ? '1px dashed transparent' : '1px dashed rgba(29, 185, 84, 0.45)',
                                                                    padding: '1px 2px',
                                                                    color: 'var(--accent-color)',
                                                                    fontSize: '13px',
                                                                    fontWeight: 700,
                                                                    fontVariantNumeric: 'tabular-nums',
                                                                    cursor: isBgmDisabled ? 'not-allowed' : 'pointer',
                                                                    lineHeight: 1.2,
                                                                }}
                                                            >
                                                                {Math.round(bgmSettings.volumeRatio * 100)}%
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                                <input
                                                    type="range"
                                                    min={0}
                                                    max={100}
                                                    disabled={isBgmDisabled}
                                                    value={Math.round(bgmSettings.volumeRatio * 100)}
                                                    onChange={(e) => updateBgmSettings({ volumeRatio: Number(e.target.value) / 100 })}
                                                    style={{ width: '100%', accentColor: 'var(--accent-color)', cursor: isBgmDisabled ? 'not-allowed' : 'pointer' }}
                                                />
                                                <div style={{ fontSize: '12px', color: '#9ca3af', marginTop: '4px' }}>
                                                    {t('settings.bgm.volumeRatioHint')}
                                                </div>
                                            </div>

                                            {onOpenBgm && (
                                                <button
                                                    type="button"
                                                    onClick={onOpenBgm}
                                                    style={{
                                                        padding: '9px 16px',
                                                        borderRadius: '8px',
                                                        border: '1px solid #464646',
                                                        background: '#222',
                                                        color: '#fff',
                                                        fontSize: '13px',
                                                        fontWeight: 600,
                                                        cursor: 'pointer',
                                                        flexShrink: 0,
                                                    }}
                                                >
                                                    {t('settings.bgm.manageLibraryLink')}
                                                </button>
                                            )}
                                        </div>
                                    </>
                                );
                            })()}
                        </div>
                    </section>

                    <HotkeysSettingsSection />

                    {/* Section: Vocal Separation */}
                    <section id="settings-separation" style={{ marginBottom: '40px', scrollMarginTop: 24 }}>
                        <h2 style={sectionHeadingStyle}>
                            <img
                                src={SeparateIcon}
                                alt=""
                                aria-hidden="true"
                                style={headingIconStyle}
                            />
                            <span>{t('settings.separation.title')}</span>
                        </h2>
                        <div style={{ background: '#2a2a2a', padding: '24px', borderRadius: '12px', border: '1px solid #333' }}>
                            <SeparationSettingsSection />
                            <div style={{ marginTop: '20px', paddingTop: '16px', borderTop: '1px solid #383838' }}>
                                <div style={{ fontSize: '14px', color: '#ddd', fontWeight: 600, marginBottom: '12px' }}>
                                    {t('settings.separation.qualitySubtitle', '預設分離品質')}
                                </div>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer', padding: '8px 12px', borderRadius: '8px', transition: 'background 0.15s ease' }}
                                        onMouseEnter={e => e.currentTarget.style.backgroundColor = '#333'}
                                        onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                                    >
                                        <input
                                            type="radio"
                                            name="separationQuality"
                                            value="fast"
                                            checked={separationQuality === 'fast'}
                                            onChange={() => setSeparationQuality('fast')}
                                            style={{ accentColor: 'var(--accent-color)', width: '18px', height: '18px', cursor: 'pointer' }}
                                        />
                                        <div>
                                            <div style={{ color: '#fff', fontSize: '14px', fontWeight: 'bold' }}>{t('settings.separation.fast')}</div>
                                            <div style={{ color: '#aaa', fontSize: '12px', marginTop: '2px' }}>{t('settings.separation.fastDescription')}</div>
                                        </div>
                                    </label>

                                    <label style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer', padding: '8px 12px', borderRadius: '8px', transition: 'background 0.15s ease' }}
                                        onMouseEnter={e => e.currentTarget.style.backgroundColor = '#333'}
                                        onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                                    >
                                        <input
                                            type="radio"
                                            name="separationQuality"
                                            value="normal"
                                            checked={separationQuality === 'normal'}
                                            onChange={() => setSeparationQuality('normal')}
                                            style={{ accentColor: 'var(--accent-color)', width: '18px', height: '18px', cursor: 'pointer' }}
                                        />
                                        <div>
                                            <div style={{ color: '#fff', fontSize: '14px', fontWeight: 'bold' }}>{t('settings.separation.normal')}</div>
                                            <div style={{ color: '#aaa', fontSize: '12px', marginTop: '2px' }}>{t('settings.separation.normalDescription')}</div>
                                        </div>
                                    </label>

                                    <label style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer', padding: '8px 12px', borderRadius: '8px', transition: 'background 0.15s ease' }}
                                        onMouseEnter={e => e.currentTarget.style.backgroundColor = '#333'}
                                        onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}
                                    >
                                        <input
                                            type="radio"
                                            name="separationQuality"
                                            value="high"
                                            checked={separationQuality === 'high'}
                                            onChange={() => setSeparationQuality('high')}
                                            style={{ accentColor: 'var(--accent-color)', width: '18px', height: '18px', cursor: 'pointer' }}
                                        />
                                        <div>
                                            <div style={{ color: '#fff', fontSize: '14px', fontWeight: 'bold' }}>{t('settings.separation.high')}</div>
                                            <div style={{ color: '#aaa', fontSize: '12px', marginTop: '2px' }}>{t('settings.separation.highDescription')}</div>
                                        </div>
                                    </label>
                                </div>
                            </div>
                        </div>
                    </section>

                    <LyricsAlignSettingsSection />

                    {/* Section: Song Library Storage */}
                    <StorageSettingsSection />

                    {/* Section: Privacy & Improvement */}
                    <section id="settings-privacy" style={{ marginBottom: '40px', scrollMarginTop: 24 }}>
                        <h2 style={sectionHeadingStyle}>
                            <img
                                src={ShieldIcon}
                                alt=""
                                aria-hidden="true"
                                style={headingIconStyle}
                            />
                            <span>{t('settings.privacy.title')}</span>
                        </h2>
                        <div style={{ background: '#2a2a2a', padding: '24px', borderRadius: '12px', border: '1px solid #333' }}>
                            <p style={{ margin: '0 0 18px', color: '#aaa', fontSize: '14px', lineHeight: 1.6 }}>
                                {t('settings.privacy.description')}
                            </p>
                            <label style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: analyticsSaving ? 'wait' : 'pointer', marginBottom: '12px' }}>
                                <input
                                    type="checkbox"
                                    checked={analytics.consent === 'enabled'}
                                    disabled={analyticsSaving}
                                    onChange={(event) => void handleAnalyticsChange(event.target.checked)}
                                    style={{ accentColor: 'var(--accent-color)', width: '18px', height: '18px', cursor: analyticsSaving ? 'wait' : 'pointer' }}
                                />
                                <span style={{ color: '#fff', fontSize: '15px', fontWeight: 'bold' }}>
                                    {t('settings.privacy.shareUsage')}
                                </span>
                            </label>
                            <p style={{ margin: '0 0 18px', color: analytics.consent === 'enabled' ? '#76d394' : '#aaa', fontSize: '13px' }}>
                                {t(analytics.consent === 'enabled' ? 'settings.privacy.enabled' : 'settings.privacy.disabled')}
                            </p>
                            <p style={{ margin: '0 0 8px', color: '#c9c9c9', fontSize: '13px', lineHeight: 1.55 }}>
                                {t('settings.privacy.collected')}
                            </p>
                            <p style={{ margin: '0 0 18px', color: '#c9c9c9', fontSize: '13px', lineHeight: 1.55 }}>
                                {t('settings.privacy.notCollected')}
                            </p>
                            {analyticsError && (
                                <div role="alert" style={{ color: '#ff8e8e', fontSize: '13px', marginBottom: '16px' }}>
                                    {t('settings.privacy.saveError')}
                                </div>
                            )}
                            <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
                                <button type="button" onClick={() => void window.api.openExternal(PRIVACY_NOTICE_URL)} style={privacyLinkStyle}>
                                    {t('settings.privacy.privacyNotice')}
                                </button>
                                <button type="button" onClick={() => void window.api.openExternal(TELEMETRYDECK_PRIVACY_URL)} style={privacyLinkStyle}>
                                    {t('settings.privacy.providerPrivacy')}
                                </button>
                            </div>
                        </div>
                    </section>

                    {/* Section: Software Update */}
                    <section id="settings-updates" style={{ scrollMarginTop: 24 }}>
                        <h2 style={sectionHeadingStyle}>
                            <img
                                src={UpdateBaseIcon}
                                alt=""
                                aria-hidden="true"
                                style={headingIconStyle}
                            />
                            <span>{t('settings.updates.title')}</span>
                        </h2>
                        <div style={{ background: '#2a2a2a', padding: '24px', borderRadius: '12px', border: '1px solid #333' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                <div>
                                    <div style={{ fontSize: '15px', color: '#fff', fontWeight: 'bold', marginBottom: '4px' }}>
                                        {t('settings.updates.check')}
                                    </div>
                                    <LastCheckedText />
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                                    {/* Dev Mode Debug UI embedded */}
                                    <Suspense fallback={null}>
                                        <DebugUpdaterUI inline />
                                    </Suspense>
                                    <CheckForUpdatesButton />
                                </div>
                            </div>
                        </div>
                    </section>

                </div>
                </div>
            )}

            {showCalibration && (
                <CalibrationModal
                    onClose={() => setShowCalibration(false)}
                    streamDeviceId={streamDeviceId}
                    headphoneDeviceId={headphoneDeviceId}
                    initialOffset={currentOffset}
                    onOffsetChange={setCurrentOffset}
                />
            )}

            {showVocalRangeModal && (
                <VocalRangeSetupModal
                    onClose={() => setShowVocalRangeModal(false)}
                />
            )}
        </div>
    );
};

const LastCheckedText: React.FC = () => {
    const { t } = useTranslation();
    const { lastCheckTime, status, errorCode } = useUpdater();
    if (status === 'downloaded') {
        return <div style={{ color: '#76d394', fontSize: '13px' }}>{t('updatesPopup.readyToRestart')}</div>;
    }
    if (status === 'error' && errorCode === 'disk_full') {
        return <div style={{ color: '#fcd34d', fontSize: '13px' }}>{t('updatesPopup.diskFullError')}</div>;
    }
    if (status === 'error' && errorCode === 'install_failed') {
        return <div style={{ color: '#ff8e8e', fontSize: '13px' }}>{t('updatesPopup.installFailedError')}</div>;
    }

    if (!lastCheckTime) return <div style={{ color: '#aaa', fontSize: '13px' }}>{t('settings.updates.neverChecked')}</div>;

    const date = new Date(lastCheckTime);
    const timeString = date.toLocaleString(); // Or simpler formatting

    return (
        <div style={{ color: '#aaa', fontSize: '13px' }}>
            <span style={{ color: '#76d394', marginRight: '8px' }}>✓ {t('settings.updates.upToDate')}</span>
            <span>({t('settings.updates.lastChecked', { time: timeString })})</span>
        </div>
    );
};

// Sub-component for clean context usage
const CheckForUpdatesButton: React.FC = () => {
    const { t } = useTranslation();
    const { checkForUpdates, openUpdatePopup, status, errorCode } = useUpdater();
    const isActionableError = status === 'error' && (errorCode === 'disk_full' || errorCode === 'install_failed');
    const isBusy = status === 'checking' || status === 'installing';
    const label = status === 'checking'
        ? t('settings.updates.checking')
        : status === 'installing'
            ? t('updatesPopup.status.installing')
            : status === 'downloaded'
                ? t('updatesPopup.updateNow')
                : isActionableError
                    ? t('updatesPopup.retry')
                    : t('settings.updates.check');
    const handleClick = () => {
        if (status === 'downloaded' || isActionableError) {
            openUpdatePopup();
            return;
        }
        checkForUpdates(true);
    };

    const isPrimary = status === 'downloaded';

    return (
        <button
            onClick={handleClick}
            disabled={isBusy}
            style={{
                background: isPrimary ? 'var(--accent-color)' : '#333',
                border: '1px solid ' + (isPrimary ? 'var(--accent-color)' : '#444'),
                color: '#fff',
                borderRadius: '6px',
                cursor: isBusy ? 'wait' : 'pointer',
                fontSize: '13px',
                fontWeight: isPrimary ? 600 : 500,
                padding: '7px 18px',
                transition: 'background-color 0.15s ease, border-color 0.15s ease',
            }}
            onMouseEnter={e => {
                if (!isBusy && !isPrimary) e.currentTarget.style.backgroundColor = '#3f3f3f';
            }}
            onMouseLeave={e => {
                if (!isBusy && !isPrimary) e.currentTarget.style.backgroundColor = '#333';
            }}
        >
            {label}
        </button>
    );
};


export default SettingsView;
