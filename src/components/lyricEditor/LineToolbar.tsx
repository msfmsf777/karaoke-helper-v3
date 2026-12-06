import React from 'react';
import { useTranslation } from 'react-i18next';
import IconButton from './IconButton';

import SetToNowIcon from '../../assets/icons/set_to_now.svg';
import LoopIcon from '../../assets/icons/loop_line.svg';
import EditIcon from '../../assets/icons/edit.svg';
import AddIcon from '../../assets/icons/add.svg';
import DeleteIcon from '../../assets/icons/delete.svg';
import ResetIcon from '../../assets/icons/reset_times.svg';

interface LineToolbarProps {
    /** Focused line index, or -1 when there is none. */
    focusIndex: number;
    focusTimed: boolean;
    disabled: boolean;
    onNudge: (delta: number) => void;
    onSetToNow: () => void;
    looping: boolean;
    onToggleLoop: () => void;
    onEditText: () => void;
    onAddBelow: () => void;
    deleteArmed: boolean;
    onDelete: () => void;
    /** あ / 拼 / 가, or null when the song's language has no pronunciation help. */
    pronunciationGlyph: string | null;
    showPronunciation: boolean;
    onTogglePronunciation: () => void;
    resetArmed: boolean;
    onResetAll: () => void;
}

const textButton: React.CSSProperties = {
    height: '30px',
    padding: '0 8px',
    background: 'transparent',
    border: '1px solid #333',
    borderRadius: '8px',
    color: '#ddd',
    cursor: 'pointer',
    fontSize: '12px',
    fontWeight: 600,
    fontFamily: 'monospace',
};

/** Sticky toolbar acting on the focused line, plus song-wide pronunciation and Reset all. */
const LineToolbar: React.FC<LineToolbarProps> = ({
    focusIndex, focusTimed, disabled, onNudge, onSetToNow, looping, onToggleLoop, onEditText, onAddBelow, deleteArmed, onDelete,
    pronunciationGlyph, showPronunciation, onTogglePronunciation, resetArmed, onResetAll,
}) => {
    const { t } = useTranslation();
    const noLine = disabled || focusIndex < 0;
    return (
        <div
            data-testid="line-toolbar"
            style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                padding: '6px 10px',
                background: '#141414',
                border: '1px solid #222',
                borderRadius: '10px',
                flexShrink: 0,
            }}
        >
            <span
                title={t('lyrics.editor.toolbar.focusedLine')}
                style={{ minWidth: '36px', padding: '3px 8px', borderRadius: '6px', background: '#222', color: 'var(--accent-color)', fontSize: '12px', fontWeight: 700, textAlign: 'center' }}
            >
                {focusIndex >= 0 ? `#${focusIndex + 1}` : '#–'}
            </span>
            <button type="button" title={t('lyrics.editor.toolbar.earlierKey')} disabled={noLine || !focusTimed} onClick={() => onNudge(-0.05)} style={{ ...textButton, opacity: noLine || !focusTimed ? 0.35 : 1 }}>−50</button>
            <button type="button" title={t('lyrics.editor.toolbar.laterKey')} disabled={noLine || !focusTimed} onClick={() => onNudge(0.05)} style={{ ...textButton, opacity: noLine || !focusTimed ? 0.35 : 1 }}>+50</button>
            <IconButton icon={SetToNowIcon} title={t('lyrics.editor.setToCurrentTime')} onClick={onSetToNow} disabled={noLine} />
            <IconButton icon={LoopIcon} title={t('lyrics.editor.toolbar.loopLine')} onClick={onToggleLoop} disabled={noLine || !focusTimed} active={looping} />
            <IconButton icon={EditIcon} size={15} title={t('lyrics.editor.editLineText')} onClick={onEditText} disabled={noLine} />
            <IconButton icon={AddIcon} title={t('lyrics.editor.addLineBelow')} onClick={onAddBelow} disabled={noLine} />
            <IconButton icon={DeleteIcon} title={deleteArmed ? t('lyrics.editor.clickAgainDelete') : t('common.delete')} onClick={onDelete} disabled={noLine} danger={deleteArmed}>
                {deleteArmed ? `${t('common.confirm')}?` : null}
            </IconButton>

            <div style={{ flex: 1 }} />

            {pronunciationGlyph && (
                <button
                    type="button"
                    title={t('lyrics.editor.pronunciation.toggle')}
                    aria-label={t('lyrics.editor.pronunciation.toggle')}
                    aria-pressed={showPronunciation}
                    onClick={onTogglePronunciation}
                    style={{
                        width: '30px',
                        height: '30px',
                        borderRadius: '8px',
                        fontWeight: 700,
                        fontSize: '14px',
                        cursor: 'pointer',
                        padding: 0,
                        backgroundColor: showPronunciation ? '#2a2a2a' : 'transparent',
                        color: showPronunciation ? '#fff' : '#888',
                        border: showPronunciation ? '1px solid var(--accent-color)' : '1px solid #333',
                    }}
                >
                    {pronunciationGlyph}
                </button>
            )}
            <IconButton icon={ResetIcon} title={resetArmed ? t('lyrics.editor.toolbar.clickAgainReset') : t('lyrics.editor.resetAllTimes')} onClick={onResetAll} disabled={disabled} danger>
                {resetArmed ? `${t('common.confirm')}?` : null}
            </IconButton>
        </div>
    );
};

export default LineToolbar;
