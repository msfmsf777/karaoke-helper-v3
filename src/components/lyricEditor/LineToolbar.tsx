import React, { useState } from 'react';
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
    /** The focused line's text, shown after its number; clicking it edits the text in place. */
    lineText: string;
    onCommitText: (text: string) => void;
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
    border: '1px solid transparent',
    borderRadius: '8px',
    color: '#ddd',
    cursor: 'pointer',
    fontSize: '12px',
    fontWeight: 600,
    fontFamily: 'monospace',
};

/** Sticky toolbar acting on the focused line, plus song-wide pronunciation and Reset all. */
const LineToolbar: React.FC<LineToolbarProps> = ({
    focusIndex, focusTimed, lineText, onCommitText, disabled, onNudge, onSetToNow, looping, onToggleLoop, onEditText, onAddBelow, deleteArmed, onDelete,
    pronunciationGlyph, showPronunciation, onTogglePronunciation, resetArmed, onResetAll,
}) => {
    const { t } = useTranslation();
    const noLine = disabled || focusIndex < 0;
    const [editing, setEditing] = useState(false);
    const finishEdit = (value: string | null) => {
        setEditing(false);
        if (value !== null && value !== lineText) onCommitText(value);
    };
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
            <div style={{ flex: 1, minWidth: 0, margin: '0 6px' }}>
                {editing && !noLine ? (
                    <input
                        autoFocus
                        defaultValue={lineText}
                        data-testid="toolbar-line-input"
                        onFocus={(e) => e.currentTarget.select()}
                        onKeyDown={(e) => {
                            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                            if (e.key === 'Enter') finishEdit(e.currentTarget.value.replace(/\r?\n/g, ''));
                            if (e.key === 'Escape') finishEdit(null);
                        }}
                        onBlur={(e) => finishEdit(e.currentTarget.value.replace(/\r?\n/g, ''))}
                        style={{ width: '100%', height: '30px', boxSizing: 'border-box', padding: '0 8px', background: '#101014', color: '#fff', border: '1px solid var(--accent-color)', borderRadius: '6px', fontSize: '13px', fontWeight: 600, outline: 'none' }}
                    />
                ) : (
                    <button
                        type="button"
                        data-testid="toolbar-line-text"
                        disabled={noLine}
                        title={noLine ? undefined : t('lyrics.editor.editLineText')}
                        onClick={() => setEditing(true)}
                        className="lyric-editor-text-button"
                        style={{
                            display: 'block',
                            width: '100%',
                            height: '30px',
                            padding: '0 8px',
                            textAlign: 'left',
                            background: 'transparent',
                            border: '1px solid transparent',
                            borderRadius: '6px',
                            color: lineText ? '#eee' : '#666',
                            fontSize: '13px',
                            fontWeight: 600,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            cursor: noLine ? 'default' : 'text',
                        }}
                    >
                        {noLine ? '' : lineText || '—'}
                    </button>
                )}
            </div>
            <button type="button" title={t('lyrics.editor.toolbar.earlierKey')} disabled={noLine || !focusTimed} onClick={() => onNudge(-0.05)} className="lyric-editor-text-button" style={{ ...textButton, opacity: noLine || !focusTimed ? 0.35 : 1 }}>−50</button>
            <button type="button" title={t('lyrics.editor.toolbar.laterKey')} disabled={noLine || !focusTimed} onClick={() => onNudge(0.05)} className="lyric-editor-text-button" style={{ ...textButton, opacity: noLine || !focusTimed ? 0.35 : 1 }}>+50</button>
            <IconButton icon={SetToNowIcon} title={t('lyrics.editor.setToCurrentTime')} onClick={onSetToNow} disabled={noLine} />
            <IconButton icon={LoopIcon} title={t('lyrics.editor.toolbar.loopLine')} onClick={onToggleLoop} disabled={noLine || !focusTimed} active={looping} />
            <IconButton icon={EditIcon} size={15} title={t('lyrics.editor.editLineText')} onClick={onEditText} disabled={noLine} />
            <IconButton icon={AddIcon} title={t('lyrics.editor.addLineBelow')} onClick={onAddBelow} disabled={noLine} />
            <IconButton icon={DeleteIcon} title={deleteArmed ? t('lyrics.editor.clickAgainDelete') : t('common.delete')} onClick={onDelete} disabled={noLine} danger={deleteArmed}>
                {deleteArmed ? `${t('common.confirm')}?` : null}
            </IconButton>

            <div style={{ width: '1px', height: '20px', background: '#2a2a2a', margin: '0 6px' }} />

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
            <button
                type="button"
                data-testid="toolbar-reset-all"
                title={resetArmed ? t('lyrics.editor.toolbar.clickAgainReset') : t('lyrics.editor.resetAllTimes')}
                onClick={onResetAll}
                disabled={disabled}
                style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    height: '30px',
                    padding: '0 10px',
                    marginLeft: '4px',
                    borderRadius: '8px',
                    border: '1px solid #6a3030',
                    background: resetArmed ? '#3a1a1a' : 'transparent',
                    color: '#ff6b6b',
                    cursor: disabled ? 'not-allowed' : 'pointer',
                    opacity: disabled ? 0.35 : 1,
                    fontSize: '12px',
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                }}
            >
                <span aria-hidden="true" style={{ width: '14px', height: '14px', background: 'currentColor', WebkitMask: `url(${JSON.stringify(ResetIcon)}) center / contain no-repeat`, mask: `url(${JSON.stringify(ResetIcon)}) center / contain no-repeat` }} />
                {resetArmed ? `${t('common.confirm')}?` : t('lyrics.editor.toolbar.resetAll')}
            </button>
        </div>
    );
};

export default LineToolbar;
