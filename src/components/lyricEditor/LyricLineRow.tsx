import React from 'react';
import { useTranslation } from 'react-i18next';
import IconButton from './IconButton';
import { formatLineTime, parseTimeInput } from './timeInput';
import type { OrderFlag } from './lineTiming';
import type { AlignMark } from '../../../shared/lyricsAlign';

import PlayFromHereIcon from '../../assets/icons/play_from_here.svg';
import SetToNowIcon from '../../assets/icons/set_to_now.svg';
import EditIcon from '../../assets/icons/edit.svg';
import AddIcon from '../../assets/icons/add.svg';
import DeleteIcon from '../../assets/icons/delete.svg';
import ResetIcon from '../../assets/icons/reset_times.svg';
import SelectAboveIcon from '../../assets/icons/select_above.svg';
import SelectBelowIcon from '../../assets/icons/select_below.svg';
import CheckIcon from '../../assets/icons/check.svg';
import RejectIcon from '../../assets/icons/cancel.svg';

interface LineTimeBoxProps {
    time: number | null;
    orderFlag: OrderFlag;
    /** The line has a Smart Lyrics mark to review: the time shows in the mark's yellow. */
    review?: boolean;
    duration: number;
    onCommit: (time: number) => void;
}

/**
 * A row's time: plain text until hovered, then a box you can click and type into. Digits fill from the right
 * ("1234" → 00:12.34); m:ss.xx and plain seconds also work. Enter or leaving commits, Esc cancels.
 */
export const LineTimeBox: React.FC<LineTimeBoxProps> = ({ time, orderFlag, review, duration, onCommit }) => {
    const { t } = useTranslation();
    const shown = formatLineTime(time);
    return (
        <input
            type="text"
            key={time ?? 'untimed'}
            defaultValue={shown}
            data-no-seek="true"
            className={`lyric-editor-time-box${review ? ' review' : ''}${orderFlag ? ' out-of-order' : ''}`}
            title={orderFlag ? t(`lyrics.editor.timing.${orderFlag}`) : t('lyrics.editor.timing.inputHint')}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => {
                const val = e.target.value.trim();
                if (val === shown) return;
                const next = parseTimeInput(val);
                if (next !== null && next <= duration) onCommit(next);
                else e.target.value = shown;
            }}
            onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') {
                    e.currentTarget.value = shown;
                    e.currentTarget.blur();
                }
            }}
            style={{ width: '84px', borderRadius: '4px', padding: '2px 4px', fontFamily: 'monospace', fontSize: '13px', textAlign: 'center' }}
        />
    );
};

interface RowActionsProps {
    visible: boolean;
    timed: boolean;
    hasOverride: boolean;
    deleteArmed: boolean;
    onPlayFromHere: () => void;
    onSetToNow: () => void;
    onEditText: () => void;
    onAddBelow: () => void;
    onDelete: () => void;
    onResetReadings: () => void;
}

/** A row's hover icons. Delete asks for a second click. */
export const RowActions: React.FC<RowActionsProps> = ({
    visible, timed, hasOverride, deleteArmed, onPlayFromHere, onSetToNow, onEditText, onAddBelow, onDelete, onResetReadings,
}) => {
    const { t } = useTranslation();
    const shown = visible || deleteArmed;
    return (
        <div
            data-testid="row-actions"
            style={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0, opacity: shown ? 1 : 0, pointerEvents: shown ? 'auto' : 'none', transition: 'opacity 0.15s' }}
        >
            {/* Shown first, in the same light blue as the edited readings it resets. */}
            {hasOverride && <IconButton icon={ResetIcon} size={14} color="#7df9ff" title={t('lyrics.editor.pronunciation.resetLine')} onClick={onResetReadings} />}
            <IconButton icon={PlayFromHereIcon} size={14} title={t('lyrics.editor.row.playFromHere')} onClick={onPlayFromHere} disabled={!timed} />
            <IconButton icon={SetToNowIcon} size={15} title={t('lyrics.editor.setToCurrentTime')} onClick={onSetToNow} />
            <IconButton icon={EditIcon} size={14} title={t('lyrics.editor.editLineText')} onClick={onEditText} />
            <IconButton icon={AddIcon} size={15} title={t('lyrics.editor.addLineBelow')} onClick={onAddBelow} />
            <IconButton icon={DeleteIcon} size={15} color="#ff6b6b" title={deleteArmed ? t('lyrics.editor.clickAgainDelete') : t('common.delete')} onClick={onDelete} danger={deleteArmed}>
                {deleteArmed ? `${t('common.confirm')}?` : null}
            </IconButton>
        </div>
    );
};

interface SelectActionsProps {
    visible: boolean;
    onSelectAbove: () => void;
    onSelectBelow: () => void;
}

/** A row's hover icons in multi-select: add every line above or below (including this one) to the selection. */
export const SelectActions: React.FC<SelectActionsProps> = ({ visible, onSelectAbove, onSelectBelow }) => {
    const { t } = useTranslation();
    return (
        <div
            data-testid="row-select-actions"
            style={{ display: 'flex', alignItems: 'center', gap: '2px', flexShrink: 0, opacity: visible ? 1 : 0, pointerEvents: visible ? 'auto' : 'none', transition: 'opacity 0.15s' }}
        >
            <IconButton icon={SelectAboveIcon} title={t('lyrics.editor.multi.selectAbove')} onClick={onSelectAbove} />
            <IconButton icon={SelectBelowIcon} title={t('lyrics.editor.multi.selectBelow')} onClick={onSelectBelow} />
        </div>
    );
};

interface SmartMarkBadgeProps {
    mark: AlignMark;
    /** ✓: keeps the time (an AI suggestion: uses the AI time). */
    onAccept: () => void;
    /** ✕: an AI suggestion keeps your time; otherwise the line becomes the tap target to retime it. */
    onReject: () => void;
}

/**
 * AI timing mark on a row's top-right border: ≈ to check, an estimate the aligner could not place, or the time the
 * aligner hears for your line; ✓ accepts it (Enter) and ✕ rejects it.
 */
export const SmartMarkBadge: React.FC<SmartMarkBadgeProps> = ({ mark, onAccept, onReject }) => {
    const { t } = useTranslation();
    const label = mark.kind === 'check' ? `≈ ${t('lyrics.editor.smartLyrics.markCheck')}`
        : mark.kind === 'needs' ? t('lyrics.editor.smartLyrics.markNeeds')
        : t('lyrics.editor.smartLyrics.markSuggest', { time: formatLineTime(mark.ai) });
    const title = mark.kind === 'check' ? t('lyrics.editor.smartLyrics.markCheckHint')
        : mark.kind === 'needs' ? t('lyrics.editor.smartLyrics.markNeedsHint')
        : t('lyrics.editor.smartLyrics.markSuggestHint');
    const suggest = mark.kind === 'suggest';
    return (
        <div
            data-testid="align-mark"
            data-kind={mark.kind}
            data-no-seek="true"
            style={{
                position: 'absolute', top: '-11px', right: '12px', height: '21px', padding: '0 2px 0 8px', borderRadius: '11px',
                display: 'flex', alignItems: 'center', gap: '2px',
                background: '#2a2312', border: `1px ${mark.kind === 'needs' ? 'dashed' : 'solid'} #e0a040`, color: '#e0a040',
                fontSize: '10px', fontWeight: 700, whiteSpace: 'nowrap', zIndex: 1,
            }}
        >
            <span title={title} style={{ marginRight: '2px' }}>{label}</span>
            <IconButton icon={CheckIcon} size={14} boxSize={19} color="#4ade80" data-testid="align-mark-accept"
                title={suggest ? t('lyrics.editor.review.useAi') : t('lyrics.editor.review.accept')} onClick={onAccept} />
            <IconButton icon={RejectIcon} size={13} boxSize={19} color="#ff6b6b" data-testid="align-mark-reject"
                title={suggest ? t('lyrics.editor.review.keepMine') : t('lyrics.editor.review.retime')} onClick={onReject} />
        </div>
    );
};
