import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import ObsLinkIcon from '../assets/icons/obs_link.svg';
import { useUserData } from '../contexts/UserDataContext';
import { DEFAULT_OVERLAY_DESIGN_ID, type SetlistTemplateId } from '../../shared/overlayTemplates';

interface StreamControlDropdownProps {
    onCopy: (label: string) => void;
    onOpenOverlaySettings?: () => void;
}

type OverlaySubmenu = 'lyrics' | 'setlist' | null;

const menuButtonStyle: React.CSSProperties = {
    background: 'transparent',
    border: 'none',
    color: 'var(--n-eeeeee)',
    padding: '8px 12px',
    textAlign: 'left',
    fontSize: '13px',
    cursor: 'pointer',
    borderRadius: '4px',
    transition: 'background-color 0.1s',
    whiteSpace: 'nowrap',
    width: '100%',
};

const StreamControlDropdown: React.FC<StreamControlDropdownProps> = ({ onCopy, onOpenOverlaySettings }) => {
    const { t } = useTranslation();
    const { overlayTemplates } = useUserData();
    const [isOpen, setIsOpen] = useState(false);
    const [activeSubmenu, setActiveSubmenu] = useState<OverlaySubmenu>(null);
    const timeoutRef = useRef<NodeJS.Timeout | null>(null);

    const handleMouseEnter = () => {
        if (timeoutRef.current) clearTimeout(timeoutRef.current);
        setIsOpen(true);
    };

    const handleMouseLeave = () => {
        timeoutRef.current = setTimeout(() => {
            setIsOpen(false);
            setActiveSubmenu(null);
        }, 300);
    };

    const copyDesignLink = (kind: 'lyrics' | 'setlist', designId: string, designName: string, templateId?: SetlistTemplateId) => {
        const url = `http://localhost:10001/obs/${kind}?design=${encodeURIComponent(designId)}`;
        navigator.clipboard.writeText(url);
        void window.khelper?.analytics.track(kind === 'setlist'
            ? { type: 'Feature.ObsLinkCopied', kind, designClass: 'built_in', builtInTemplateId: templateId! }
            : { type: 'Feature.ObsLinkCopied', kind, designClass: designId === DEFAULT_OVERLAY_DESIGN_ID ? 'built_in' : 'custom' });
        onCopy(t(kind === 'lyrics' ? 'lyrics.stream.copiedLyricsObs' : 'lyrics.stream.copiedSetlistObs', { name: designName }));
        setIsOpen(false);
        setActiveSubmenu(null);
    };

    const renderDesignSubmenu = (kind: 'lyrics' | 'setlist') => {
        const designs = kind === 'lyrics'
            ? overlayTemplates.lyricsDesigns.map((design) => ({ design, templateId: undefined }))
            : overlayTemplates.setlistDesigns.map((design) => ({ design, templateId: design.config.templateId }));

        return (
            <div
                style={{
                    position: 'absolute',
                    top: 0,
                    right: 'calc(100% + 6px)',
                    backgroundColor: 'var(--n-222222)',
                    border: '1px solid var(--n-444444)',
                    borderRadius: '8px',
                    padding: '4px',
                    width: '220px',
                    maxHeight: '260px',
                    overflowY: 'auto',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                }}
            >
                {designs.map(({ design, templateId }) => (
                    <button
                        key={design.id}
                        onClick={() => copyDesignLink(kind, design.id, design.name, templateId)}
                        style={{
                            ...menuButtonStyle,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                        }}
                        onMouseEnter={(event) => event.currentTarget.style.backgroundColor = 'var(--n-333333)'}
                        onMouseLeave={(event) => event.currentTarget.style.backgroundColor = 'transparent'}
                        title={design.name}
                    >
                        {design.name}
                    </button>
                ))}
            </div>
        );
    };

    const renderSubmenuTrigger = (kind: 'lyrics' | 'setlist', label: string) => (
        <div
            style={{ position: 'relative' }}
            onMouseEnter={() => setActiveSubmenu(kind)}
        >
            <button
                style={{
                    ...menuButtonStyle,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 16,
                }}
                onMouseEnter={(event) => event.currentTarget.style.backgroundColor = 'var(--n-333333)'}
                onMouseLeave={(event) => event.currentTarget.style.backgroundColor = 'transparent'}
            >
                <span
                    title={label}
                    style={{
                        minWidth: 0,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                    }}
                >
                    {label}
                </span>
                <span style={{ color: 'var(--n-aaaaaa)' }}>›</span>
            </button>
            {activeSubmenu === kind && renderDesignSubmenu(kind)}
        </div>
    );

    return (
        <div
            style={{ position: 'relative', zIndex: 50 }}
            onMouseEnter={handleMouseEnter}
            onMouseLeave={handleMouseLeave}
        >
            <button
                className="stream-control-btn"
                style={{
                    width: '32px',
                    height: '32px',
                    backgroundColor: isOpen ? 'var(--accent-color)' : 'rgba(0,0,0,0.5)',
                    color: 'var(--n-ffffff)',
                    border: '1px solid rgba(255,255,255,0.2)',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backdropFilter: 'blur(4px)',
                    transition: 'background-color 0.2s',
                }}
            >
                <img src={ObsLinkIcon} alt="OBS Link" style={{ width: '20px', height: '20px', filter: 'invert(1)' }} />
            </button>

            {isOpen && (
                <div style={{
                    position: 'absolute',
                    top: '100%',
                    right: 0,
                    marginTop: '8px',
                    backgroundColor: 'var(--n-222222)',
                    border: '1px solid var(--n-444444)',
                    borderRadius: '8px',
                    padding: '4px',
                    minWidth: '210px',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px'
                }}>
                    {renderSubmenuTrigger('lyrics', t('lyrics.stream.copyLyricsObs'))}
                    {renderSubmenuTrigger('setlist', t('lyrics.stream.copySetlistObs'))}
                    {onOpenOverlaySettings && (
                        <>
                            <div style={{ height: 1, background: 'var(--n-3a3a3a)', margin: '3px 4px' }} />
                            <button
                                onClick={() => {
                                    onOpenOverlaySettings();
                                    setIsOpen(false);
                                    setActiveSubmenu(null);
                                }}
                                style={menuButtonStyle}
                                onMouseEnter={(event) => {
                                    setActiveSubmenu(null);
                                    event.currentTarget.style.backgroundColor = 'var(--n-333333)';
                                }}
                                onMouseLeave={(event) => event.currentTarget.style.backgroundColor = 'transparent'}
                            >
                                {t('lyrics.stream.obsTemplateSettings')}
                            </button>
                        </>
                    )}
                </div>
            )}
        </div>
    );
};

export default StreamControlDropdown;
