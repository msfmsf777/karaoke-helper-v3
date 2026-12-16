import React from 'react';
import { useTranslation } from 'react-i18next';
import type { SongMeta } from '../../library/songLibrary';
import { getAudioStatusLabel, getLyricsStatusLabel, getSongTypeLabel } from '../../i18n/domainLabels';
import IconButton from './IconButton';

import EditIcon from '../../assets/icons/edit.svg';
import UndoIcon from '../../assets/icons/undo.svg';
import RedoIcon from '../../assets/icons/redo.svg';
import SearchIcon from '../../assets/icons/search.svg';
import RawTextIcon from '../../assets/icons/raw_text.svg';
import SaveIcon from '../../assets/icons/save_lrc.svg';
import CheckIcon from '../../assets/icons/check.svg';

export type SaveState = 'dirty' | 'saving' | 'clean';

interface EditorHeaderProps {
    song: SongMeta;
    locked: boolean;
    canUndo: boolean;
    canRedo: boolean;
    onUndo: () => void;
    onRedo: () => void;
    onEditSong: () => void;
    onSearch: () => void;
    onToggleRawText: () => void;
    rawTextOpen: boolean;
    saveState: SaveState;
    /** Tooltip for Save: what the save writes (LRC, lyrics, pronunciation). */
    saveTitle: string;
    onSave: () => void;
    /** Lines Smart Lyrics marked for review; while any are left they replace the title (a click goes to the next one). */
    toReview: number;
    onReview: () => void;
    /** Dismisses every mark (one undo step). */
    onDismissAll: () => void;
}

const saveButton: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    marginLeft: '8px',
    height: '36px',
    padding: '0 16px',
    borderRadius: '8px',
    fontSize: '13px',
    fontWeight: 700,
    whiteSpace: 'nowrap',
    transition: 'background-color 0.2s, box-shadow 0.2s',
};

/** Title, song name with Edit Song, a compact details line, and the editor actions (Undo, Redo, Search, Raw text, Save). */
const EditorHeader: React.FC<EditorHeaderProps> = ({
    song, locked, canUndo, canRedo, onUndo, onRedo, onEditSong, onSearch, onToggleRawText, rawTextOpen, saveState, saveTitle, onSave, toReview, onReview, onDismissAll,
}) => {
    const { t } = useTranslation();
    const details = [
        song.artist || t('songManagement.unknownArtist'),
        song.type ? getSongTypeLabel(t, song.type) : null,
        getAudioStatusLabel(t, song.audio_status),
        getLyricsStatusLabel(t, song.lyrics_status, true),
    ].filter(Boolean).join(' · ');

    return (
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexShrink: 0 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
                {toReview > 0 ? (
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', fontSize: '12px' }}>
                        <button
                            type="button"
                            data-testid="review-count"
                            title={t('lyrics.editor.review.next')}
                            onClick={onReview}
                            style={{ padding: 0, background: 'none', border: 'none', fontSize: '12px', fontWeight: 600, color: 'var(--warning-text)', cursor: 'pointer' }}
                        >
                            {t('lyrics.editor.review.count', { count: toReview })}
                        </button>
                        <button
                            type="button"
                            data-testid="review-dismiss-all"
                            onClick={onDismissAll}
                            className="lyric-editor-text-button"
                            style={{ padding: 0, background: 'none', border: 'none', fontSize: '12px', color: 'var(--n-bbbbbb)', cursor: 'pointer' }}
                        >
                            {t('lyrics.editor.review.dismissAll')}
                        </button>
                    </div>
                ) : (
                    <div style={{ fontSize: '12px', color: 'var(--n-999999)' }}>{t('lyrics.editor.title')}</div>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0 }}>
                    <div
                        data-testid="editor-song-title"
                        title={song.title}
                        style={{ color: 'var(--n-ffffff)', fontSize: '18px', fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}
                    >
                        {song.title}
                    </div>
                    <IconButton icon={EditIcon} size={14} title={t('songManagement.editDetails')} onClick={onEditSong} disabled={locked} />
                </div>
                <div title={details} style={{ color: 'var(--n-aaaaaa)', fontSize: '12px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {details}
                </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                <IconButton icon={UndoIcon} size={20} boxSize={36} title={t('lyrics.editor.actions.undo')} onClick={onUndo} disabled={locked || !canUndo} />
                <IconButton icon={RedoIcon} size={20} boxSize={36} title={t('lyrics.editor.actions.redo')} onClick={onRedo} disabled={locked || !canRedo} />
                <IconButton icon={SearchIcon} size={20} boxSize={36} title={t('lyrics.search.title')} onClick={onSearch} disabled={locked} />
                <span data-raw-text-toggle="true" style={{ display: 'inline-flex' }}>
                    <IconButton icon={RawTextIcon} size={20} boxSize={36} title={t('lyrics.editor.lyricsText')} onClick={onToggleRawText} active={rawTextOpen} disabled={locked} />
                </span>
                {saveState === 'dirty' ? (
                    <button
                        type="button"
                        data-testid="editor-save"
                        onClick={onSave}
                        disabled={locked}
                        title={saveTitle}
                        style={{
                            ...saveButton,
                            background: 'var(--accent-color)',
                            border: '1px solid var(--accent-color)',
                            color: 'var(--n-000000)',
                            cursor: locked ? 'default' : 'pointer',
                            boxShadow: '0 0 12px rgba(var(--accent-color-rgb), 0.35)',
                        }}
                    >
                        <img src={SaveIcon} alt="" style={{ width: '15px', height: '15px', filter: 'brightness(0)' }} />
                        {t('common.save')}
                    </button>
                ) : (
                    <button type="button" data-testid="editor-save" disabled title={saveTitle} style={{ ...saveButton, background: 'transparent', border: '1px solid var(--n-2a2a2a)', color: 'var(--n-888888)', cursor: 'default' }}>
                        {saveState === 'saving'
                            ? <span className="lyric-editor-spinner" data-spinner aria-hidden="true" />
                            : <img src={CheckIcon} alt="" style={{ width: '14px', height: '14px', opacity: 0.6 }} />}
                        {saveState === 'saving' ? t('lyrics.editor.saving') : t('lyrics.editor.saved')}
                    </button>
                )}
            </div>
        </div>
    );
};

export default EditorHeader;
