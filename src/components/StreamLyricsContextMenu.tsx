import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { LyricLanguage } from '../../shared/lyricsLanguage';
import { useUserData } from '../contexts/UserDataContext';
import { DEFAULT_OVERLAY_DESIGN_ID, type SetlistTemplateId } from '../../shared/overlayTemplates';

export interface StreamLyricsContextMenuProps {
    isOpen: boolean;
    position: { x: number; y: number } | null;
    onClose: () => void;
    hasSong: boolean;
    detectedLang: LyricLanguage;
    furiganaEnabled: boolean;
    romajiEnabled: boolean;
    onToggleFurigana?: () => void;
    onToggleRomaji?: () => void;
    isSeparated: boolean;
    showVocalRange?: boolean;
    onToggleVocalRange?: () => void;
    onEditLyrics: () => void;
    onOpenAppAppearance: () => void;
    onOpenObsSettings: () => void;
    onCopyToast: (message: string) => void;
}

interface ObsTemplateItem {
    id: string;
    name: string;
    templateId?: SetlistTemplateId;
}

interface MenuItemButtonProps {
    icon?: React.ReactNode;
    label: string;
    checked?: boolean;
    hasSubmenu?: boolean;
    onClick?: () => void;
    onMouseEnter?: () => void;
}

const MenuSeparator: React.FC = () => (
    <div style={{ height: '1px', backgroundColor: 'var(--n-3e3e3e)', margin: '4px 6px' }} />
);

const MenuItemButton: React.FC<MenuItemButtonProps> = ({
    icon,
    label,
    checked,
    hasSubmenu,
    onClick,
    onMouseEnter,
}) => {
    const [hovered, setHovered] = useState(false);

    return (
        <button
            type="button"
            onClick={onClick}
            onMouseEnter={() => {
                setHovered(true);
                onMouseEnter?.();
            }}
            onMouseLeave={() => setHovered(false)}
            style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
                padding: '7px 12px',
                border: 'none',
                borderRadius: '5px',
                backgroundColor: hovered ? 'var(--n-3e3e3e)' : 'transparent',
                color: 'var(--n-f0f0f0)',
                fontSize: '13px',
                textAlign: 'left',
                cursor: 'pointer',
                lineHeight: 1.35,
                WebkitAppRegion: 'no-drag',
            } as React.CSSProperties}
        >
            <span style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                <span
                    style={{
                        width: '16px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '12px',
                        color: 'var(--n-bdbdbd)',
                        flexShrink: 0,
                    }}
                >
                    {icon ?? null}
                </span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {label}
                </span>
            </span>
            {checked !== undefined && (
                <span style={{ width: '14px', textAlign: 'right', color: '#4ade80', fontWeight: 700, flexShrink: 0 }}>
                    {checked ? '✓' : ''}
                </span>
            )}
            {hasSubmenu && (
                <span style={{ color: '#9ca3af', fontSize: '12px', flexShrink: 0 }} aria-hidden="true">
                    ›
                </span>
            )}
        </button>
    );
};

interface ObsSubmenuRowProps {
    label: string;
    designs: ObsTemplateItem[];
    isOpen: boolean;
    openLeft: boolean;
    onOpen: () => void;
    onSelectDesign: (design: ObsTemplateItem) => void;
}

const ObsSubmenuRow: React.FC<ObsSubmenuRowProps> = ({
    label,
    designs,
    isOpen,
    openLeft,
    onOpen,
    onSelectDesign,
}) => (
    <div style={{ position: 'relative' }} onMouseEnter={onOpen}>
        <MenuItemButton icon="🔗" label={label} hasSubmenu onMouseEnter={onOpen} />
        {isOpen && designs.length > 0 && (
            <div
                style={{
                    position: 'absolute',
                    top: '-4px',
                    right: openLeft ? 'calc(100% - 2px)' : undefined,
                    left: openLeft ? undefined : 'calc(100% - 2px)',
                    minWidth: '210px',
                    maxWidth: '280px',
                    backgroundColor: 'var(--n-2d2d2d)',
                    border: '1px solid var(--n-3a3a3a)',
                    borderRadius: '8px',
                    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.55)',
                    padding: '4px',
                    zIndex: 10001,
                    WebkitAppRegion: 'no-drag',
                } as React.CSSProperties}
            >
                {designs.map((design) => (
                    <MenuItemButton
                        key={design.id}
                        label={design.name}
                        onClick={() => onSelectDesign(design)}
                    />
                ))}
            </div>
        )}
    </div>
);

const StreamLyricsContextMenu: React.FC<StreamLyricsContextMenuProps> = ({
    isOpen,
    position,
    onClose,
    hasSong,
    detectedLang,
    furiganaEnabled,
    romajiEnabled,
    onToggleFurigana,
    onToggleRomaji,
    isSeparated,
    showVocalRange,
    onToggleVocalRange,
    onEditLyrics,
    onOpenAppAppearance,
    onOpenObsSettings,
    onCopyToast,
}) => {
    const { t } = useTranslation();
    const { overlayTemplates } = useUserData();
    const menuRef = useRef<HTMLDivElement>(null);
    const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);
    const [openSubmenu, setOpenSubmenu] = useState<'lyrics' | 'setlist' | null>(null);
    const [openSubmenuLeft, setOpenSubmenuLeft] = useState(false);

    useLayoutEffect(() => {
        if (!isOpen || !position) {
            setCoords(null);
            setOpenSubmenu(null);
            return;
        }
        const el = menuRef.current;
        if (!el) {
            setCoords({ left: position.x, top: position.y });
            return;
        }
        const rect = el.getBoundingClientRect();
        const margin = 8;
        const left = Math.max(margin, Math.min(position.x, window.innerWidth - rect.width - margin));
        const top = Math.max(margin, Math.min(position.y, window.innerHeight - rect.height - margin));
        setCoords({ left, top });
        setOpenSubmenuLeft(left + rect.width + 230 > window.innerWidth);
    }, [isOpen, position, hasSong, detectedLang, isSeparated]);

    useEffect(() => {
        if (!isOpen) return;

        const handlePointerDown = (event: MouseEvent) => {
            if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
                onClose();
            }
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onClose();
            }
        };
        const handleWindowDismiss = () => onClose();

        document.addEventListener('mousedown', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);
        window.addEventListener('blur', handleWindowDismiss);
        window.addEventListener('resize', handleWindowDismiss);

        return () => {
            document.removeEventListener('mousedown', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
            window.removeEventListener('blur', handleWindowDismiss);
            window.removeEventListener('resize', handleWindowDismiss);
        };
    }, [isOpen, onClose]);

    if (!isOpen || !position) {
        return null;
    }

    const copyDesignLink = (kind: 'lyrics' | 'setlist', design: ObsTemplateItem) => {
        const url = `http://localhost:10001/obs/${kind}?design=${encodeURIComponent(design.id)}`;
        void navigator.clipboard.writeText(url);
        void window.khelper?.analytics.track(
            kind === 'setlist'
                ? {
                    type: 'Feature.ObsLinkCopied',
                    kind,
                    designClass: 'built_in',
                    builtInTemplateId: design.templateId!,
                }
                : {
                    type: 'Feature.ObsLinkCopied',
                    kind,
                    designClass: design.id === DEFAULT_OVERLAY_DESIGN_ID ? 'built_in' : 'custom',
                },
        );
        onCopyToast(t(kind === 'lyrics' ? 'lyrics.stream.copiedLyricsObs' : 'lyrics.stream.copiedSetlistObs', { name: design.name }));
        onClose();
    };

    const lyricsDesigns: ObsTemplateItem[] = overlayTemplates.lyricsDesigns.map((d) => ({
        id: d.id,
        name: d.name,
    }));
    const setlistDesigns: ObsTemplateItem[] = overlayTemplates.setlistDesigns.map((d) => ({
        id: d.id,
        name: d.name,
        templateId: d.config.templateId,
    }));

    const showCjkSection = detectedLang !== 'none';

    return createPortal(
        <div
            ref={menuRef}
            onContextMenu={(e) => e.preventDefault()}
            onMouseLeave={() => setOpenSubmenu(null)}
            style={{
                position: 'fixed',
                left: coords?.left ?? position.x,
                top: coords?.top ?? position.y,
                minWidth: '240px',
                backgroundColor: 'var(--n-2d2d2d)',
                border: '1px solid var(--n-3a3a3a)',
                borderRadius: '8px',
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.55)',
                padding: '4px',
                zIndex: 10000,
                visibility: coords ? 'visible' : 'hidden',
                userSelect: 'none',
                WebkitAppRegion: 'no-drag',
            } as React.CSSProperties}
        >
            {hasSong && (
                <>
                    <MenuItemButton
                        icon="✏️"
                        label={t('lyrics.stream.contextMenu.editLyrics', { defaultValue: '編輯歌詞與注音' })}
                        onMouseEnter={() => setOpenSubmenu(null)}
                        onClick={() => {
                            onEditLyrics();
                            onClose();
                        }}
                    />
                    {(showCjkSection || isSeparated) && <MenuSeparator />}
                </>
            )}

            {detectedLang === 'ja' && (
                <>
                    <MenuItemButton
                        icon="あ"
                        label={t('lyrics.ruby.furigana', { defaultValue: '振假名 (Furigana)' })}
                        checked={furiganaEnabled}
                        onMouseEnter={() => setOpenSubmenu(null)}
                        onClick={() => {
                            onToggleFurigana?.();
                            onClose();
                        }}
                    />
                    <MenuItemButton
                        icon="a"
                        label={t('lyrics.ruby.romaji', { defaultValue: '羅馬字 (Romaji)' })}
                        checked={romajiEnabled}
                        onMouseEnter={() => setOpenSubmenu(null)}
                        onClick={() => {
                            onToggleRomaji?.();
                            onClose();
                        }}
                    />
                </>
            )}

            {detectedLang === 'zh' && (
                <MenuItemButton
                    icon="拼"
                    label={t('lyrics.ruby.pinyin', { defaultValue: '拼音 (Pinyin)' })}
                    checked={furiganaEnabled}
                    onMouseEnter={() => setOpenSubmenu(null)}
                    onClick={() => {
                        onToggleFurigana?.();
                        onClose();
                    }}
                />
            )}

            {detectedLang === 'ko' && (
                <MenuItemButton
                    icon="a"
                    label={t('lyrics.ruby.koreanRomanization', { defaultValue: '韓語羅馬拼音 (Korean Romanization)' })}
                    checked={romajiEnabled}
                    onMouseEnter={() => setOpenSubmenu(null)}
                    onClick={() => {
                        onToggleRomaji?.();
                        onClose();
                    }}
                />
            )}

            {isSeparated && (
                <MenuItemButton
                    icon="🎹"
                    label={t('lyrics.stream.contextMenu.showVocalRange', { defaultValue: '顯示歌曲音域與推薦調性' })}
                    {...(showVocalRange !== undefined ? { checked: showVocalRange } : {})}
                    onMouseEnter={() => setOpenSubmenu(null)}
                    onClick={() => {
                        onToggleVocalRange?.();
                        onClose();
                    }}
                />
            )}

            {(hasSong || showCjkSection || isSeparated) && <MenuSeparator />}

            <ObsSubmenuRow
                label={t('lyrics.stream.contextMenu.copyLyricsObsLink', { defaultValue: '複製歌詞 OBS 連結' })}
                designs={lyricsDesigns}
                isOpen={openSubmenu === 'lyrics'}
                openLeft={openSubmenuLeft}
                onOpen={() => setOpenSubmenu('lyrics')}
                onSelectDesign={(design) => copyDesignLink('lyrics', design)}
            />
            <ObsSubmenuRow
                label={t('lyrics.stream.contextMenu.copySetlistObsLink', { defaultValue: '複製歌單 OBS 連結' })}
                designs={setlistDesigns}
                isOpen={openSubmenu === 'setlist'}
                openLeft={openSubmenuLeft}
                onOpen={() => setOpenSubmenu('setlist')}
                onSelectDesign={(design) => copyDesignLink('setlist', design)}
            />

            <MenuSeparator />

            <MenuItemButton
                icon="🎨"
                label={t('lyrics.stream.contextMenu.appAppearance', { defaultValue: 'App 內歌詞顯示...' })}
                onMouseEnter={() => setOpenSubmenu(null)}
                onClick={() => {
                    onOpenAppAppearance();
                    onClose();
                }}
            />
            <MenuItemButton
                icon="🖥️"
                label={t('lyrics.stream.contextMenu.obsTemplateSettings', { defaultValue: 'OBS 模板設定...' })}
                onMouseEnter={() => setOpenSubmenu(null)}
                onClick={() => {
                    onOpenObsSettings();
                    onClose();
                }}
            />
        </div>,
        document.body,
    );
};

export default StreamLyricsContextMenu;
