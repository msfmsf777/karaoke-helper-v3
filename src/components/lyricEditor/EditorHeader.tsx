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
    saveLabel: string;
    onSave: () => void;
}

/** Title, song name with Edit Song, a compact details line, and the editor actions (Undo, Redo, Search, Raw text, Save). */
const EditorHeader: React.FC<EditorHeaderProps> = ({
    song, locked, canUndo, canRedo, onUndo, onRedo, onEditSong, onSearch, onToggleRawText, rawTextOpen, saveState, saveLabel, onSave,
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
                <div style={{ fontSize: '12px', color: '#999' }}>{t('lyrics.editor.title')}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0 }}>
                    <div
                        data-testid="editor-song-title"
                        title={song.title}
                        style={{ color: '#fff', fontSize: '18px', fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}
                    >
                        {song.title}
                    </div>
                    <IconButton icon={EditIcon} size={14} title={t('songManagement.editDetails')} onClick={onEditSong} disabled={locked} />
                </div>
                <div title={details} style={{ color: '#aaa', fontSize: '12px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {details}
                </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                <IconButton icon={UndoIcon} title={t('lyrics.editor.actions.undo')} onClick={onUndo} disabled={locked || !canUndo} />
                <IconButton icon={RedoIcon} title={t('lyrics.editor.actions.redo')} onClick={onRedo} disabled={locked || !canRedo} />
                <IconButton icon={SearchIcon} title={t('lyrics.search.title')} onClick={onSearch} disabled={locked} />
                <span data-raw-text-toggle="true" style={{ display: 'inline-flex' }}>
                    <IconButton icon={RawTextIcon} title={t('lyrics.editor.lyricsText')} onClick={onToggleRawText} active={rawTextOpen} disabled={locked} />
                </span>
                <button
                    type="button"
                    onClick={onSave}
                    disabled={locked || saveState !== 'dirty'}
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        marginLeft: '6px',
                        padding: '7px 14px',
                        background: saveState === 'dirty' ? 'var(--accent-color)' : '#2a2a2a',
                        border: saveState === 'dirty' ? 'none' : '1px solid #333',
                        borderRadius: '8px',
                        color: saveState === 'dirty' ? '#000' : '#999',
                        cursor: saveState === 'dirty' && !locked ? 'pointer' : 'default',
                        fontSize: '13px',
                        fontWeight: 700,
                        whiteSpace: 'nowrap',
                    }}
                >
                    <img src={SaveIcon} alt="" style={{ width: '15px', height: '15px', filter: saveState === 'dirty' ? 'brightness(0)' : 'opacity(0.6)' }} />
                    {saveState === 'saving' ? t('lyrics.editor.saving') : saveState === 'clean' ? t('lyrics.editor.saved') : saveLabel}
                    {saveState === 'dirty' && <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#000' }} />}
                </button>
            </div>
        </div>
    );
};

export default EditorHeader;
