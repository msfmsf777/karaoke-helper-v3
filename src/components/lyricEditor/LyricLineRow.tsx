import React from 'react';
import { useTranslation } from 'react-i18next';
import IconButton from './IconButton';
import { formatLineTime, parseTimeInput } from './timeInput';
import type { OrderFlag } from './lineTiming';

import PlayFromHereIcon from '../../assets/icons/play_from_here.svg';
import SetToNowIcon from '../../assets/icons/set_to_now.svg';
import EditIcon from '../../assets/icons/edit.svg';
import AddIcon from '../../assets/icons/add.svg';
import DeleteIcon from '../../assets/icons/delete.svg';
import ResetIcon from '../../assets/icons/reset_times.svg';
import SelectAboveIcon from '../../assets/icons/select_above.svg';
import SelectBelowIcon from '../../assets/icons/select_below.svg';

interface LineTimeBoxProps {
    time: number | null;
    orderFlag: OrderFlag;
    duration: number;
    onCommit: (time: number) => void;
}

/**
 * A row's time: plain text until hovered, then a box you can click and type into. Digits fill from the right
 * ("1234" → 00:12.34); m:ss.xx and plain seconds also work. Enter or leaving commits, Esc cancels.
 */
export const LineTimeBox: React.FC<LineTimeBoxProps> = ({ time, orderFlag, duration, onCommit }) => {
    const { t } = useTranslation();
    const shown = formatLineTime(time);
    return (
        <input
            type="text"
            key={time ?? 'untimed'}
            defaultValue={shown}
            data-no-seek="true"
            className={`lyric-editor-time-box${orderFlag ? ' out-of-order' : ''}`}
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
