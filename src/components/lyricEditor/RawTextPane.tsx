import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import IconButton from './IconButton';

import PasteIcon from '../../assets/icons/paste.svg';
import ImportIcon from '../../assets/icons/file_import.svg';
import SearchIcon from '../../assets/icons/search.svg';

interface RawTextPaneProps {
    text: string;
    onChange: (text: string) => void;
    /** Called on ×, Esc or a click outside the pane; the editor applies the text to the lines then. */
    onClose: () => void;
    onImport: (content: string, type: 'lrc' | 'txt') => void;
    onSearch: () => void;
    onRemoveBlank: () => void;
    /** "Saved automatically" (untimed songs) or "Saved with Save LRC" (timed songs). */
    saveNote: string;
}

/** Floating, non-blocking raw lyrics pane on the right edge (same slot as the lyrics search pane). */
const RawTextPane: React.FC<RawTextPaneProps> = ({ text, onChange, onClose, onImport, onSearch, onRemoveBlank, saveNote }) => {
    const { t } = useTranslation();
    const paneRef = useRef<HTMLDivElement>(null);
    const textRef = useRef<HTMLTextAreaElement>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    // Outside clicks close the pane but still reach what was clicked. The header toggle handles itself.
    useEffect(() => {
        const onPointerDown = (e: PointerEvent) => {
            const target = e.target as Element | null;
            if (!target || paneRef.current?.contains(target) || target.closest('[data-raw-text-toggle="true"]')) return;
            onCloseRef.current();
        };
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') onCloseRef.current();
        };
        document.addEventListener('pointerdown', onPointerDown, true);
        window.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('pointerdown', onPointerDown, true);
            window.removeEventListener('keydown', onKeyDown);
        };
    }, []);

    const paste = async () => {
        const clip = await navigator.clipboard.readText().catch(() => '');
        if (!clip) return;
        const el = textRef.current;
        const start = el?.selectionStart ?? text.length;
        const end = el?.selectionEnd ?? text.length;
        onChange(text.slice(0, start) + clip + text.slice(end));
    };

    const importFile = async (file: File | undefined) => {
        if (!file) return;
        const content = await file.text();
        onImport(content, /\.lrc$/i.test(file.name) ? 'lrc' : 'txt');
    };

    return (
        <div
            ref={paneRef}
            data-testid="raw-text-pane"
            style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                right: 0,
                width: '400px',
                backgroundColor: 'var(--n-1a1a1a)',
                borderLeft: '1px solid var(--n-333333)',
                zIndex: 1000,
                boxShadow: '-5px 0 30px rgba(0,0,0,0.5)',
                display: 'flex',
                flexDirection: 'column',
            }}
        >
            <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--n-333333)', backgroundColor: 'var(--n-252525)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ color: 'var(--n-ffffff)', fontWeight: 700 }}>{t('lyrics.editor.lyricsText')}</div>
                    <div style={{ color: 'var(--n-888888)', fontSize: '11px' }}>{saveNote}</div>
                </div>
                <button
                    type="button"
                    title={t('common.close')}
                    aria-label={t('common.close')}
                    onClick={onClose}
                    style={{ background: 'none', border: 'none', color: 'var(--n-aaaaaa)', cursor: 'pointer', fontSize: '20px', padding: '4px' }}
                >
                    ×
                </button>
            </div>
            <div style={{ display: 'flex', gap: '4px', padding: '8px 12px', borderBottom: '1px solid var(--n-2a2a2a)', flexWrap: 'wrap' }}>
                <IconButton icon={PasteIcon} title={t('lyrics.editor.rawPane.paste')} onClick={() => void paste()}>{t('lyrics.editor.rawPane.paste')}</IconButton>
                <IconButton icon={ImportIcon} title={t('lyrics.editor.rawPane.importTitle')} onClick={() => fileRef.current?.click()}>{t('lyrics.editor.rawPane.import')}</IconButton>
                <IconButton icon={SearchIcon} title={t('lyrics.search.title')} onClick={onSearch}>{t('common.search')}</IconButton>
                <button
                    type="button"
                    onClick={onRemoveBlank}
                    style={{ marginLeft: 'auto', padding: '4px 8px', background: 'var(--n-2a2a2a)', color: 'var(--n-aaaaaa)', border: '1px solid var(--n-333333)', borderRadius: '6px', cursor: 'pointer', fontSize: '12px' }}
                >
                    {t('lyrics.editor.clearBlank')}
                </button>
                <input
                    ref={fileRef}
                    type="file"
                    accept=".txt,.lrc"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                        void importFile(e.target.files?.[0]);
                        e.target.value = '';
                    }}
                />
            </div>
            <textarea
                ref={textRef}
                autoFocus
                value={text}
                onChange={(e) => onChange(e.target.value)}
                placeholder={t('lyrics.editor.lyricsPlaceholder')}
                style={{
                    flex: 1,
                    margin: '12px',
                    background: 'var(--n-0f0f0f)',
                    border: '1px solid var(--n-222222)',
                    color: 'var(--n-ffffff)',
                    borderRadius: '8px',
                    padding: '10px',
                    resize: 'none',
                    fontSize: '13px',
                    lineHeight: 1.6,
                }}
            />
        </div>
    );
};

export default RawTextPane;
