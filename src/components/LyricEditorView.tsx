import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueue } from '../contexts/QueueContext';

import { loadAllSongs, SongMeta } from '../library/songLibrary';
import {
    EditableLyricLine,
    formatLrc,
    linesFromRawText,
    parseLrc,
    readPronunciationOverrides,
    readRawLyrics,
    readSyncedLyrics,
    writePronunciationOverrides,
    writeRawLyrics,
    writeSyncedLyrics,
} from '../library/lyrics';
import type {
    EnrichedLyricLine,
    LinePronunciationOverride,
    RubySegment,
    SongPronunciationOverrides,
} from '../../shared/songTypes';
import { detectLyricLanguage, type LyricLanguage } from '../../shared/lyricsLanguage';
import {
    areRubySegmentsEqual,
    carryOverPronunciationOverride,
    cloneRubySegments,
    deriveRomajiFromRuby,
    isPronunciationOverrideEmpty,
    mergePronunciationOverride,
} from '../../shared/kanaToRomaji';

import LyricsSearchPane from './LyricsSearchPane';

import PlayIcon from '../assets/icons/play.svg';
import PasteIcon from '../assets/icons/paste.svg';
import ImportIcon from '../assets/icons/file_import.svg';
import SearchIcon from '../assets/icons/search.svg';
import EditSongDialog from './EditSongDialog';
import NoticeBanner, { type EditorNotice } from './lyricEditor/NoticeBanner';
import EditorHeader from './lyricEditor/EditorHeader';
import EditorSongList from './lyricEditor/EditorSongList';
import SmartAlignPane from './lyricEditor/SmartAlignPane';
import { useSmartLyrics } from './lyricEditor/useSmartLyrics';
import type { LyricsAlignMode, LyricsAlignOptions } from '../../shared/lyricsAlignTypes';
import LyricsAlignDownloadPrompt from './LyricsAlignDownloadPrompt';
import { useSeparationEnv } from '../contexts/SeparationEnvContext';
import { lrclibGet } from '../library/lyricsSearch';
import { findLyrics } from '../library/lyricsQuery';
import LineToolbar from './lyricEditor/LineToolbar';
import EditorBottomBar from './lyricEditor/EditorBottomBar';
import RawTextPane from './lyricEditor/RawTextPane';
import IconButton from './lyricEditor/IconButton';
import { LineTimeBox, RowActions, SelectActions, SmartMarkBadge } from './lyricEditor/LyricLineRow';
import WaveformStrip from './lyricEditor/WaveformStrip';
import MultiSelectBadge from './lyricEditor/MultiSelectBadge';
import { clearSelectedTimes, clickSelection, deleteSelected, moveSelectedTo, selectThrough, shiftSelected } from './lyricEditor/lineSelection';
import { cursorAfterStep, useEditHistory, type CursorMarks, type EditorDoc } from './lyricEditor/editHistory';
import { applyTextByContent, dropRemovedOverrides } from './lyricEditor/applyTextByContent';
import { formatLineTime } from './lyricEditor/timeInput';
import { nearestMarked, nextMarked, reviewCounts } from './lyricEditor/reviewQueue';
import ReviewPill from './lyricEditor/ReviewPill';
import { findOutOfOrder, sortLinesByTime } from './lyricEditor/lineTiming';
import { useUserData } from '../contexts/UserDataContext';
import { acceleratorFromKeyboardEvent, HOTKEY_ACTIONS, normalizeAccelerator } from '../../shared/hotkeys';


interface LyricEditorViewProps {
    activeSongId?: string;
    initialSongId?: string | null;
    onSongSelectedChange?: (songId: string) => void;
    isPlaying: boolean;
    currentTime: number;
    duration: number;
    onPlayPause: () => void;
    onSeek: (seconds: number) => void;
    // Navigation Blocking Props
    pendingView: string | null;
    setIsDirty: (dirty: boolean) => void;
    onConfirmLeave: () => void;
    onCancelLeave: () => void;
}

type InlineEditTarget =
    | { kind: 'ruby'; lineIdx: number; tokenIdx: number }
    | { kind: 'romaji'; lineIdx: number }
    | { kind: 'text'; lineIdx: number; lineId: string; originalText: string };

interface PendingCarryOver {
    targetText: string;
    oldOverride: LinePronunciationOverride;
    oldBase?: EnrichedLyricLine;
    lang: LyricLanguage;
}

const createEmptyOverrides = (): SongPronunciationOverrides => ({ version: 1, lines: {} });

const serializeOverridesSnapshot = (overrides: SongPronunciationOverrides): string => {
    const entries = Object.entries(overrides.lines)
        .filter(([, val]) => !isPronunciationOverrideEmpty(val))
        .sort(([a], [b]) => a.localeCompare(b));
    return JSON.stringify(entries);
};

const getEnrichCacheKey = (lang: LyricLanguage, text: string) => `${lang}\0${text}`;

const isEditableRubySegment = (seg: RubySegment): boolean =>
    Boolean((seg.furigana && seg.furigana.length > 0) || /[\u4e00-\u9faf\u3400-\u4dbf々]/.test(seg.surface));

let lineIdCounter = 0;
const newLineId = () => `line-${Date.now()}-${lineIdCounter++}`;

const isTypingTarget = (target: EventTarget | null) =>
    target instanceof HTMLElement
    && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** deleteConfirmLineId value while "delete the selected lines" waits for its second click. */
const SELECTION_DELETE_ID = '__selection__';

/** Waveform shown or hidden, remembered for this app session. */
let waveformShownThisSession = true;

/** The line the next tap (J) will time: its border, text and badge use this yellow. */
const TAP_TARGET_COLOR = '#f0c36b';
/** A line Smart Lyrics marked for review: its text and time, like its badge. */
const REVIEW_COLOR = '#e0a040';
const NO_IDS: string[] = [];

const LyricEditorView: React.FC<LyricEditorViewProps> = ({
    activeSongId,
    initialSongId,
    onSongSelectedChange,
    isPlaying,
    currentTime,
    duration,
    onPlayPause,
    onSeek,
    pendingView,
    setIsDirty,
    onConfirmLeave,
    onCancelLeave,
}) => {
    const { t } = useTranslation();
    const trackLyricsAction = useCallback((
        action: 'raw_save' | 'lrc_save' | 'tap_sync' | 'smart_align' | 'pronunciation_edit' | 'waveform_used' | 'multi_select',
    ) => {
        void window.khelper?.analytics.track({ type: 'Feature.LyricsActionUsed', action });
    }, []);
    const tapTrackedForSongRef = useRef<string | null>(null);
    const [songs, setSongs] = useState<SongMeta[]>([]);
    const [loadingSongs, setLoadingSongs] = useState(false);
    const [loadingLyrics, setLoadingLyrics] = useState(false);
    const [selectedSongId, setSelectedSongId] = useState<string | null>(null);
    const [rawTextDraft, setRawTextDraft] = useState('');
    const [lastSavedRawText, setLastSavedRawText] = useState('');
    const [tapIndex, setTapIndex] = useState(0);
    const [tapMode, setTapMode] = useState(true);

    // Short notices (saved, loaded, why a switch is held) show in the notice strip for 3 s.
    const [noticeMessage, setNoticeMessage] = useState<{ id: number; message: string } | null>(null);
    const noticeIdRef = useRef(0);
    const [orderNoticeDismissed, setOrderNoticeDismissed] = useState(false);
    // The right-side slot holds either the raw text pane or the lyrics search (search opened from the raw pane can go back).
    const [rawPaneOpen, setRawPaneOpen] = useState(false);
    const [showSearchPane, setShowSearchPane] = useState(false);
    const [searchFromRawPane, setSearchFromRawPane] = useState(false);
    const [loopLineId, setLoopLineId] = useState<string | null>(null);
    const [resetArmed, setResetArmed] = useState(false);
    const resetArmTimeoutRef = useRef<NodeJS.Timeout | null>(null);

    // Smart Align State
    const [smartAlignStep, setSmartAlignStep] = useState<0 | 1 | 2>(0);
    const [smartAlignPaneOpen, setSmartAlignPaneOpen] = useState(false);
    // Snapshot of lines before any alignment (to revert on cancel)
    const [linesSnapshot, setLinesSnapshot] = useState<EditableLyricLine[]>([]);
    // We only need to store the start time set in Step 1
    const [smartAlignStartTime, setSmartAlignStartTime] = useState<number | null>(null);

    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [savingRaw, setSavingRaw] = useState(false);
    const [savingLrc, setSavingLrc] = useState(false);
    const initialSelectDone = useRef(false);
    const lyricsLoadTokenRef = useRef(0);
    const lineRefs = useRef<Record<string, HTMLDivElement | null>>({});
    const queue = useQueue();

    // UX Enhancements
    const [hoveredLineIndex, setHoveredLineIndex] = useState<number | null>(null);
    const [originalLinesSnapshot, setOriginalLinesSnapshot] = useState<string>(JSON.stringify([]));

    // Pronunciation & Inline Edit State
    const [originalPronunciationSnapshot, setOriginalPronunciationSnapshot] = useState<string>(
        serializeOverridesSnapshot(createEmptyOverrides()),
    );
    const [autoEnrichedMap, setAutoEnrichedMap] = useState<Record<string, EnrichedLyricLine>>({});
    const [showPronunciation, setShowPronunciation] = useState(true);
    const [editingTarget, setEditingTarget] = useState<InlineEditTarget | null>(null);
    const [editingDraft, setEditingDraft] = useState('');
    const [hoveredRubyChip, setHoveredRubyChip] = useState<{ lineIdx: number; tokenIdx: number } | null>(null);
    const [hoveredRomajiLineIdx, setHoveredRomajiLineIdx] = useState<number | null>(null);
    const ignoreBlurRef = useRef(false);
    const pendingCarryOversRef = useRef<Record<string, PendingCarryOver>>({});

    // Round 2 Enhancements
    const [pendingSongId, setPendingSongId] = useState<string | null>(null);
    const [deleteConfirmLineId, setDeleteConfirmLineId] = useState<string | null>(null);
    const deleteConfirmTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const [showEditSongDialog, setShowEditSongDialog] = useState(false);
    // An action held until unsaved edits are saved or discarded (player song switch, Edit Song).
    const [pendingContinue, setPendingContinue] = useState<{ kind: 'switch' | 'editSong'; run: () => void } | null>(null);

    // Dirty Check State - Exposed for internal logic
    const [isDirtyInternal, setIsDirtyInternal] = useState(false);

    // Lines and pronunciation overrides live in one undo history. Every user action is one step;
    // during Smart Align the in-between previews change the present without adding steps.
    const editHistory = useEditHistory({ lines: [], overrides: createEmptyOverrides() });
    const { commit, amend, reset: resetHistory, undo, redo, getDoc } = editHistory;
    // Lyrics imports remember the tap cursor on both sides, so undo/redo of an import puts it back too.
    const importCursorsRef = useRef<CursorMarks>(new WeakMap());
    const lines = editHistory.doc.lines;
    const reviewedMarks = editHistory.doc.resolved ?? NO_IDS;
    const pronunciationOverrides = editHistory.doc.overrides;
    const smartAlignStepRef = useRef(smartAlignStep);
    smartAlignStepRef.current = smartAlignStep;
    const editLines = useCallback((fn: (prev: EditableLyricLine[]) => EditableLyricLine[], mergeKey?: string) => {
        const update = (d: EditorDoc) => {
            const next = fn(d.lines);
            return next === d.lines ? d : { ...d, lines: next };
        };
        if (smartAlignStepRef.current > 0) amend(update);
        else commit(update, mergeKey);
    }, [amend, commit]);
    const editOverrides = useCallback((fn: (prev: SongPronunciationOverrides) => SongPronunciationOverrides) => {
        commit((d) => {
            const next = fn(d.overrides);
            return serializeOverridesSnapshot(next) === serializeOverridesSnapshot(d.overrides) ? d : { ...d, overrides: next };
        });
    }, [commit]);
    const [clickedIndex, setClickedIndex] = useState<number | null>(null);
    // Multi-select: rows toggle in and out of the selection; toolbar actions apply to all selected lines.
    const [multiSelect, setMultiSelect] = useState(false);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
    const selectAnchorRef = useRef<string | null>(null);
    const [showWaveform, setShowWaveform] = useState(waveformShownThisSession);
    const outOfOrderWarnedRef = useRef(false);

    // Dirty Check Effect
    useEffect(() => {
        const currentSnapshot = JSON.stringify(lines.map(l => ({ text: l.text, timeSeconds: l.timeSeconds })));
        const currentOverridesSnapshot = serializeOverridesSnapshot(pronunciationOverrides);
        const isDirty = (
            currentSnapshot !== originalLinesSnapshot
            || currentOverridesSnapshot !== originalPronunciationSnapshot
            || Boolean(reviewedMarks.length) // reviewed Smart Lyrics marks are saved with the song
        );
        setIsDirty(isDirty);
        setIsDirtyInternal(isDirty);
    }, [lines, originalLinesSnapshot, pronunciationOverrides, originalPronunciationSnapshot, reviewedMarks, setIsDirty]);

    const detectedLang = useMemo(
        () => detectLyricLanguage(lines.map((l) => l.text).join('\n')),
        [lines],
    );

    useEffect(() => {
        ignoreBlurRef.current = false;
    }, [editingTarget]);

    // Fetch baseline (un-overridden) CJK enrichment cleanly with short debounce
    useEffect(() => {
        if (!selectedSongId || detectedLang === 'none' || !window.khelper?.lyrics?.enrichLyrics) {
            return;
        }
        const uniqueTexts = Array.from(
            new Set(lines.map((l) => l.text).filter((text) => text.trim().length > 0)),
        );
        const missingTexts = uniqueTexts.filter(
            (text) => !autoEnrichedMap[getEnrichCacheKey(detectedLang, text)],
        );
        if (missingTexts.length === 0) return;

        let cancelled = false;
        const timer = setTimeout(() => {
            window.khelper!.lyrics.enrichLyrics!(missingTexts, detectedLang)
                .then((enriched) => {
                    if (cancelled || !Array.isArray(enriched)) return;
                    setAutoEnrichedMap((prev) => {
                        let changed = false;
                        const next = { ...prev };
                        for (let i = 0; i < missingTexts.length; i += 1) {
                            const item = enriched[i];
                            const sourceText = missingTexts[i];
                            if (item && sourceText !== undefined) {
                                const key = getEnrichCacheKey(detectedLang, sourceText);
                                next[key] = item;
                                changed = true;
                            }
                        }
                        return changed ? next : prev;
                    });
                })
                .catch((err) => {
                    console.error('[Lyrics] Editor CJK enrichment failed', err);
                });
        }, 160);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [selectedSongId, lines, detectedLang, autoEnrichedMap]);

    // Resolve any pending token-level carry-over after lyric text edits
    useEffect(() => {
        const pendingEntries = Object.entries(pendingCarryOversRef.current);
        if (pendingEntries.length === 0) return;

        const updates: Array<{ lineKey: string; override: LinePronunciationOverride | null }> = [];
        const activeKeys = new Set(lines.map((l) => l.text.trim()).filter(Boolean));
        for (const [lineKey, pending] of pendingEntries) {
            if (!activeKeys.has(lineKey)) {
                delete pendingCarryOversRef.current[lineKey];
                continue;
            }
            const newBase = autoEnrichedMap[getEnrichCacheKey(pending.lang, pending.targetText)];
            if (!newBase) continue;

            const carried = carryOverPronunciationOverride(
                pending.oldOverride,
                pending.oldBase,
                newBase,
                pending.lang,
            );
            updates.push({ lineKey, override: carried });
            delete pendingCarryOversRef.current[lineKey];
        }

        if (updates.length > 0) {
            // Part of the text edit that queued it, so it joins that undo step.
            amend((d) => {
                const nextLines = { ...d.overrides.lines };
                for (const { lineKey, override } of updates) {
                    if (override && !isPronunciationOverrideEmpty(override)) {
                        nextLines[lineKey] = override;
                    } else {
                        delete nextLines[lineKey];
                    }
                }
                return { ...d, overrides: { version: 1, lines: nextLines } };
            });
        }
    }, [autoEnrichedMap, lines, amend]);

    const selectedSong = useMemo(() => songs.find((s) => s.id === selectedSongId) ?? null, [songs, selectedSongId]);

    // Smart Lyrics (Beta). Saving and importing go through refs: those handlers are defined further down.
    const smartSaveRef = useRef<() => Promise<boolean>>(async () => false);
    const smartImportRef = useRef<(content: string, type: 'lrc' | 'txt') => void>(() => undefined);
    const applySmartLines = useCallback((next: EditableLyricLine[]) => commit((d) => ({ lines: next, overrides: dropRemovedOverrides(d.overrides, d.lines, next), resolved: [] })), [commit]);
    const importSmartLyrics = useCallback((content: string, type: 'lrc' | 'txt') => smartImportRef.current(content, type), []);
    const openSmartSearch = useCallback(() => {
        setSmartAlignPaneOpen(false);
        setSearchFromRawPane(false);
        setShowSearchPane(true);
    }, []);
    const smart = useSmartLyrics({
        song: selectedSong,
        lines,
        resolved: reviewedMarks,
        dirty: isDirtyInternal,
        save: () => smartSaveRef.current(),
        applyLines: applySmartLines,
        importLyrics: importSmartLyrics,
        openSearch: openSmartSearch,
        t,
    });
    const { loadForSong: loadSmartLyrics, saveMarks: saveSmartMarks } = smart;
    const [findingLyrics, setFindingLyrics] = useState(false);
    const { isReady: separationReady, isInstalling: separationInstalling, openSetupModal } = useSeparationEnv();
    // A task that separates first offers the engine setup when it is missing (the task waits for it).
    const runSmartLyrics = (mode: LyricsAlignMode, options?: LyricsAlignOptions) => {
        if (selectedSong?.type === '原曲' && selectedSong.audio_status !== 'separated' && selectedSong.audio_status !== 'streaming' && !separationReady && !separationInstalling) openSetupModal();
        void smart.run(mode, options);
    };

    const showTempMessage = useCallback((msg: string) => {
        // The banner hides info notices by itself after a few seconds.
        noticeIdRef.current += 1;
        setNoticeMessage({ id: noticeIdRef.current, message: msg });
    }, []);

    const refreshSongs = useCallback(async () => {
        setLoadingSongs(true);
        try {
            const list = (await loadAllSongs()).filter((s) => s.type !== 'BGM');
            setSongs(list);
            console.log('[Lyrics] Loaded songs for editor', list.length);
        } catch (err) {
            console.error('[Lyrics] Failed to load songs', err);
        } finally {
            setLoadingSongs(false);
        }
    }, []);

    useEffect(() => {
        refreshSongs();
    }, [refreshSongs]);

    // The tap cursor moves only by taps, clicks and keys; keep it inside the list when lines are removed.
    useEffect(() => {
        setTapIndex((idx) => Math.min(idx, lines.length));
    }, [lines.length]);

    // The raw text follows the lines' text (row edits, undo); timing-only changes leave an unapplied draft alone.
    const linesText = useMemo(() => lines.map((l) => l.text).join('\n'), [lines]);
    useEffect(() => {
        setRawTextDraft(linesText);
    }, [linesText]);

    // Raw text autosaves (as before) only while the song has no timing at all.
    const rawAutosaves = selectedSong?.lyrics_status !== 'synced' && !lines.some((l) => l.timeSeconds !== null);

    const updateSongMetaInList = useCallback((meta: SongMeta) => {
        setSongs((prev) => prev.map((s) => (s.id === meta.id ? meta : s)));
    }, []);

    const loadLyricsForSong = useCallback(async (song: SongMeta, token = ++lyricsLoadTokenRef.current) => {
        setLoadingLyrics(true);
        setErrorMessage(null);
        try {
            const [synced, raw, overrides] = await Promise.all([
                readSyncedLyrics(song.id),
                readRawLyrics(song.id),
                readPronunciationOverrides(song.id),
            ]);
            if (token !== lyricsLoadTokenRef.current) return;

            let nextLines: EditableLyricLine[] = [];
            let computedStatus: SongMeta['lyrics_status'] = 'none';

            if (synced?.content) {
                nextLines = parseLrc(synced.content);
                computedStatus = 'synced';
                console.log('[Lyrics] Loaded synced LRC', { songId: song.id, path: synced.path });
            } else if (raw?.content) {
                nextLines = linesFromRawText(raw.content);
                if (raw.content.trim()) computedStatus = 'text_only';
                console.log('[Lyrics] Loaded raw lyrics', { songId: song.id, path: raw.path });
            }

            // Always update status based on what we found
            if (song.lyrics_status !== computedStatus) {
                updateSongMetaInList({ ...song, lyrics_status: computedStatus });
            }

            if (nextLines.length === 0) {
                nextLines = [{ id: `line-${Date.now()}`, text: '', timeSeconds: null }];
            }
            const loadedOverrides = overrides ?? createEmptyOverrides();
            pendingCarryOversRef.current = {};
            setEditingTarget(null);
            resetHistory({ lines: nextLines, overrides: loadedOverrides });
            void loadSmartLyrics(song.id, nextLines);
            const firstUntimed = nextLines.findIndex((l) => l.timeSeconds === null);
            setTapIndex(firstUntimed === -1 ? nextLines.length : firstUntimed);
            setClickedIndex(null);
            outOfOrderWarnedRef.current = false;
            setOrderNoticeDismissed(false);
            setSmartAlignPaneOpen(false);
            setMultiSelect(false);
            setSelectedIds(new Set());
            setRawTextDraft(nextLines.map((l) => l.text).join('\n'));
            setLastSavedRawText(nextLines.map((l) => l.text).join('\n'));

            // Take snapshot for dirty check
            setOriginalLinesSnapshot(JSON.stringify(nextLines.map(l => ({ text: l.text, timeSeconds: l.timeSeconds }))));
            setOriginalPronunciationSnapshot(serializeOverridesSnapshot(loadedOverrides));

            showTempMessage(synced ? t('lyrics.editor.messages.loadedLrc') : raw ? t('lyrics.editor.messages.loadedPlain') : t('lyrics.editor.messages.noLyrics'));

        } catch (err) {
            if (token !== lyricsLoadTokenRef.current) return;
            console.error('[Lyrics] Failed to load lyrics', song.id, err);
            setErrorMessage(t('lyrics.editor.errors.readFailed'));
            const emptyOverrides = createEmptyOverrides();
            resetHistory({ lines: [{ id: `line-${Date.now()}`, text: '', timeSeconds: null }], overrides: emptyOverrides });
            setTapIndex(0);
            setRawTextDraft('');
            setLastSavedRawText('');
            setOriginalPronunciationSnapshot(serializeOverridesSnapshot(emptyOverrides));
        } finally {
            if (token === lyricsLoadTokenRef.current) {
                setLoadingLyrics(false);
            }
        }
    }, [t, updateSongMetaInList, showTempMessage, resetHistory, loadSmartLyrics]);

    const performSongSelection = useCallback(async (songId: string) => {
        const song = songs.find(s => s.id === songId);
        if (!song) return;
        const token = ++lyricsLoadTokenRef.current;

        setSelectedSongId(songId);
        onSongSelectedChange?.(songId);
        setErrorMessage(null);
        setTapMode(true);
        setPendingSongId(null);
        setDeleteConfirmLineId(null); // Reset delete state

        try {
            if (songId !== activeSongId) {
                // Use queue.loadImmediate to load but NOT play
                await queue.loadImmediate(songId);
                if (token !== lyricsLoadTokenRef.current) return;
            }

            await loadLyricsForSong(song, token);
        } catch (err) {
            if (token !== lyricsLoadTokenRef.current) return;
            console.error('[Lyrics] Failed to load song for lyrics', songId, err);
            setErrorMessage(t('lyrics.editor.errors.loadFailed'));
            setLoadingLyrics(false);
        }
    }, [songs, onSongSelectedChange, activeSongId, queue, loadLyricsForSong, t]);

    const handleSelectSong = useCallback(
        async (song: SongMeta) => {
            // Unsaved Changes Interception
            if (isDirtyInternal && song.id !== selectedSongId) {
                setPendingSongId(song.id);
                return;
            }
            // Proceed if not dirty or same song (or confirmed via modal logic below)
            performSongSelection(song.id);
        },
        [isDirtyInternal, selectedSongId, performSongSelection]
    );

    // Unified selection logic: Handle external requests (initialSongId) or default to active song
    useEffect(() => {
        if (!songs.length) return;

        // Priority 1: External 'initialSongId' matches a known song and differs from current selection
        // This handles "Edit Lyrics" from context menu or manual navigation
        if (initialSongId && initialSongId !== selectedSongId) {
            const target = songs.find((s) => s.id === initialSongId);
            if (target) {
                // Use performSongSelection to fully load the song context
                performSongSelection(target.id);
                initialSelectDone.current = true;
                return;
            }
        }

        // Priority 2: Initial Mount - Default to Active Song if nothing specified
        if (!initialSelectDone.current && !selectedSongId) {
            if (activeSongId) {
                const target = songs.find((s) => s.id === activeSongId);
                if (target) {
                    performSongSelection(target.id);
                }
            }
            initialSelectDone.current = true;
        }
    }, [songs, initialSongId, selectedSongId, activeSongId, performSongSelection]);

    // Follow the player: when its song changes (footer, queue, mini player), open that song here.
    // Only reacts to a change, so the moment between picking a song here and the player loading it is ignored.
    // Song switches are held while there are unsaved edits (guard below), so none are lost here.
    const prevActiveSongIdRef = useRef(activeSongId);
    useEffect(() => {
        const changed = activeSongId !== prevActiveSongIdRef.current;
        prevActiveSongIdRef.current = activeSongId;
        if (!changed || !activeSongId || activeSongId === selectedSongId) return;
        if (!songs.some((s) => s.id === activeSongId)) return;
        void performSongSelection(activeSongId);
    }, [activeSongId, selectedSongId, songs, performSongSelection]);

    // While there are unsaved edits, player song switches ask first; skips from the mini player
    // or global hotkeys are ignored with a short note.
    const { setSongSwitchGuard } = queue;
    useEffect(() => {
        if (!isDirtyInternal) return;
        setSongSwitchGuard({
            confirm: (proceed) => setPendingContinue({ kind: 'switch', run: proceed }),
            blocked: () => showTempMessage(t('lyrics.editor.unsaved.skipLocked')),
        });
        return () => setSongSwitchGuard(null);
    }, [isDirtyInternal, setSongSwitchGuard, showTempMessage, t]);

    const cancelPendingAction = () => {
        onCancelLeave();
        setPendingSongId(null);
        setPendingContinue(null);
    };

    // Drop unsaved edits by reloading the song's saved lyrics.
    const discardEdits = () => (selectedSong ? loadLyricsForSong(selectedSong) : Promise.resolve());

    /** Replace the lines' text by content (times stay on the right lines) as one undo step. */
    const applyText = useCallback((text: string, message: string) => {
        const { lines: nextLines, edited } = applyTextByContent(lines, text, newLineId);
        const unchanged = nextLines.length === lines.length
            && nextLines.every((l, i) => l.id === lines[i].id && l.text === lines[i].text);
        if (unchanged) {
            showTempMessage(message);
            return;
        }
        // Custom readings follow a line whose words were fixed in place, once the new words are enriched.
        for (const { from, to } of edited) {
            const oldOverride = pronunciationOverrides.lines[from.trim()];
            if (to.trim() && oldOverride?.ruby?.length) {
                pendingCarryOversRef.current[to.trim()] = {
                    targetText: to,
                    oldOverride,
                    oldBase: autoEnrichedMap[getEnrichCacheKey(detectedLang, from)],
                    lang: detectedLang,
                };
            }
        }
        commit((d) => ({ lines: nextLines, overrides: dropRemovedOverrides(d.overrides, d.lines, nextLines) }));
        showTempMessage(message);
    }, [lines, pronunciationOverrides.lines, autoEnrichedMap, detectedLang, commit, showTempMessage]);

    const updateLineTime = useCallback((index: number, time: number | null) => {
        editLines((prev) => (
            !prev[index] || prev[index].timeSeconds === time
                ? prev
                : prev.map((line, idx) => (idx === index ? { ...line, timeSeconds: time } : line))
        ));
    }, [editLines]);

    const adjustLineTime = useCallback((index: number, delta: number) => {
        const line = lines[index];
        if (!line || line.timeSeconds === null) return;
        // Repeated nudges on one line within a second are one undo step.
        editLines((prev) => prev.map((l, idx) => (
            idx === index && l.timeSeconds !== null ? { ...l, timeSeconds: Math.max(0, l.timeSeconds + delta) } : l
        )), `nudge:${line.id}`);
    }, [lines, editLines]);

    // Tap stamps the line at the tap cursor (even if it already has a time) and moves the cursor down.
    const handleTap = useCallback(() => {
        if (!selectedSongId) return;
        if (tapIndex >= lines.length) {
            console.log('[Lyrics] Tap ignored: past the last line');
            return;
        }
        if (tapTrackedForSongRef.current !== selectedSongId) {
            tapTrackedForSongRef.current = selectedSongId;
            trackLyricsAction('tap_sync');
        }
        const timestamp = currentTime;
        editLines((prev) => prev.map((line, idx) => (idx === tapIndex ? { ...line, timeSeconds: timestamp } : line)));
        setTapIndex(Math.min(tapIndex + 1, lines.length));
        console.log('[Lyrics] Tap captured', { lineIndex: tapIndex, time: timestamp, text: lines[tapIndex]?.text });
    }, [currentTime, lines, selectedSongId, tapIndex, trackLyricsAction, editLines]);

    const currentLineIndex = useMemo(() => {
        if (lines.length === 0) return -1;
        let idx = -1;
        for (let i = 0; i < lines.length; i++) {
            const t = lines[i].timeSeconds;
            if (t !== null && t <= currentTime) {
                idx = i;
            }
        }
        if (idx !== -1) return idx;
        const firstTimed = lines.findIndex((l) => l.timeSeconds !== null);
        if (firstTimed !== -1) return firstTimed;
        const firstUntimed = lines.findIndex((l) => l.timeSeconds === null);
        return firstUntimed;
    }, [currentTime, lines]);

    // Auto-scroll logic (Standard)
    useEffect(() => {
        if (smartAlignStep > 0) return; // Disable standard auto-scroll in smart align
        if (editingTarget !== null) return;
        if (currentLineIndex < 0) return;
        const line = lines[currentLineIndex];
        if (!line) return;
        const el = lineRefs.current[line.id];
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }, [currentLineIndex, lines, smartAlignStep, editingTarget]);

    // The focused line, which keyboard nudges act on: the tap cursor in tap mode; otherwise the playing line
    // while playing, and the clicked line while paused.
    const focusIndex = lines.length === 0
        ? -1
        : tapMode
            ? Math.min(tapIndex, lines.length - 1)
            : (isPlaying || clickedIndex === null ? currentLineIndex : Math.min(clickedIndex, lines.length - 1));

    const scrollToLine = useCallback((idx: number) => {
        setTimeout(() => {
            document.querySelector(`[data-editor-line-index="${idx}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 50);
    }, []);

    const moveFocus = useCallback((delta: number) => {
        if (lines.length === 0) return;
        const next = Math.max(0, Math.min(lines.length - 1, (focusIndex < 0 ? 0 : focusIndex) + delta));
        if (tapMode) setTapIndex(next);
        setClickedIndex(next);
        scrollToLine(next);
    }, [lines.length, focusIndex, tapMode, scrollToLine]);

    // Undo/redo select the first changed line; undoing a tap puts the tap cursor back on that line, and undoing or
    // redoing a lyrics import puts it back where it was on that side of the import.
    const stepHistory = useCallback((direction: 'undo' | 'redo') => {
        const leaving = getDoc();
        const changed = direction === 'undo' ? undo() : redo();
        if (changed === null) return;
        setEditingTarget(null);
        const importCursor = cursorAfterStep(importCursorsRef.current, direction, leaving, getDoc());
        if (importCursor !== undefined) setTapIndex(importCursor);
        if (changed < 0) return;
        if (importCursor === undefined && tapMode && direction === 'undo') setTapIndex(changed);
        setClickedIndex(changed);
        scrollToLine(changed);
    }, [undo, redo, getDoc, tapMode, scrollToLine]);

    const toggleMultiSelect = useCallback(() => {
        if (multiSelect) {
            setMultiSelect(false);
            setSelectedIds(new Set());
            return;
        }
        // Selecting is a paused activity; start with the focused line selected.
        if (isPlaying) onPlayPause();
        const focused = lines[focusIndex];
        setSelectedIds(new Set(focused ? [focused.id] : []));
        selectAnchorRef.current = focused?.id ?? null;
        setMultiSelect(true);
        trackLyricsAction('multi_select');
    }, [multiSelect, isPlaying, onPlayPause, lines, focusIndex, trackLyricsAction]);

    const selectRow = useCallback((idx: number, shift: boolean) => {
        const line = lines[idx];
        if (!line) return;
        setSelectedIds((prev) => clickSelection(lines, prev, selectAnchorRef.current, line.id, shift));
        if (!shift) selectAnchorRef.current = line.id;
    }, [lines]);

    // Editor keys. Inactive while typing, during Smart Align or a prompt, and for keys bound as app hotkeys.
    const { hotkeys, separationQuality } = useUserData();
    const { marks: smartMarks } = smart;
    // Lines still to review, in order: the ↑ / ↓ pills, the header count and N step through them.
    const markedLines = useMemo(() => lines.flatMap((l, i) => (smartMarks[l.id] ? [i] : [])), [lines, smartMarks]);
    /** Dismisses marks (the user has seen those lines) as one undo step. */
    const resolveMarks = useCallback((ids: string[]) => {
        if (ids.length) commit((d) => ({ ...d, resolved: [...(d.resolved ?? []), ...ids] }));
    }, [commit]);
    const dismissMark = useCallback((idx: number) => {
        const line = lines[idx];
        if (line && smartMarks[line.id]) resolveMarks([line.id]);
    }, [lines, smartMarks, resolveMarks]);
    /** Uses an AI suggestion's time (a new time clears the mark by itself; one undo step). */
    const applyAiTime = useCallback((idx: number) => {
        const line = lines[idx];
        const ai = line ? smartMarks[line.id]?.ai : undefined;
        if (ai === undefined || ai === null) return;
        if (ai !== line.timeSeconds) updateLineTime(idx, ai);
        else dismissMark(idx);
    }, [lines, smartMarks, updateLineTime, dismissMark]);
    const goToLine = useCallback((idx: number) => {
        if (idx < 0) return;
        if (tapMode) setTapIndex(idx);
        setClickedIndex(idx);
        scrollToLine(idx);
        const time = lines[idx]?.timeSeconds;
        if (time !== null && time !== undefined) onSeek(time);
    }, [tapMode, scrollToLine, lines, onSeek]);
    // The ↑ / ↓ pills count the marked lines above and below what the lyric list shows (measured once per frame).
    const lyricListRef = useRef<HTMLDivElement | null>(null);
    const [shownRows, setShownRows] = useState<[number, number]>([0, -1]);
    const measureFrameRef = useRef(0);
    const measureShownRows = useCallback(() => {
        cancelAnimationFrame(measureFrameRef.current);
        measureFrameRef.current = requestAnimationFrame(() => {
            const list = lyricListRef.current;
            if (!list) return;
            const box = list.getBoundingClientRect();
            let first = -1;
            let last = -1;
            list.querySelectorAll<HTMLElement>('[data-editor-line-index]').forEach((row) => {
                const r = row.getBoundingClientRect();
                if (r.bottom <= box.top || r.top >= box.bottom) return;
                const i = Number(row.dataset.editorLineIndex);
                if (first < 0) first = i;
                last = i;
            });
            setShownRows((prev) => (prev[0] === first && prev[1] === last ? prev : [first, last]));
        });
    }, []);
    useEffect(() => {
        measureShownRows();
        return () => cancelAnimationFrame(measureFrameRef.current);
    }, [markedLines, measureShownRows]);
    const reviewLeft = reviewCounts(markedLines, shownRows[0], shownRows[1]);
    const editorKeysBlocked = smartAlignStep > 0 || Boolean(pendingView || pendingSongId || pendingContinue) || showEditSongDialog;
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.defaultPrevented || editorKeysBlocked || isTypingTarget(event.target)) return;
            const accelerator = normalizeAccelerator(acceleratorFromKeyboardEvent(event));
            if (accelerator && HOTKEY_ACTIONS.some(({ action }) => normalizeAccelerator(hotkeys.bindings[action].local) === accelerator)) return;

            const ctrl = event.ctrlKey || event.metaKey;
            if (ctrl && !event.altKey && (event.code === 'KeyZ' || event.code === 'KeyY')) {
                event.preventDefault();
                stepHistory(event.code === 'KeyY' || event.shiftKey ? 'redo' : 'undo');
                return;
            }
            if (ctrl || event.altKey) return;
            switch (event.code) {
                case 'Escape':
                    if (!multiSelect) return;
                    event.preventDefault();
                    toggleMultiSelect();
                    return;
                case 'KeyJ':
                    if (!tapMode || multiSelect) return;
                    event.preventDefault();
                    handleTap();
                    return;
                case 'ArrowUp':
                case 'ArrowDown':
                    event.preventDefault();
                    moveFocus(event.code === 'ArrowUp' ? -1 : 1);
                    return;
                case 'KeyN': {
                    // Lines marked by AI timing: N goes to the next one, Shift+N to the previous one.
                    if (multiSelect || markedLines.length === 0) return;
                    event.preventDefault();
                    goToLine(nextMarked(markedLines, focusIndex, event.shiftKey ? -1 : 1));
                    return;
                }
                case 'Enter':
                case 'NumpadEnter': {
                    // Enter: the marked line has been seen.
                    const line = lines[focusIndex];
                    if (multiSelect || !line || !smartMarks[line.id]) return;
                    event.preventDefault();
                    dismissMark(focusIndex);
                    return;
                }
                case 'KeyA': {
                    // A: use the AI time for the marked line.
                    const line = lines[focusIndex];
                    const mark = line ? smartMarks[line.id] : undefined;
                    if (multiSelect || !mark || mark.ai === null) return;
                    event.preventDefault();
                    applyAiTime(focusIndex);
                    return;
                }
                case 'BracketLeft':
                case 'BracketRight': {
                    if (focusIndex < 0) return;
                    event.preventDefault();
                    const step = (event.shiftKey ? 0.01 : 0.05) * (event.code === 'BracketLeft' ? -1 : 1);
                    if (multiSelect) editLines((prev) => shiftSelected(prev, selectedIds, step), 'nudge:selection');
                    else adjustLineTime(focusIndex, step);
                    return;
                }
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [editorKeysBlocked, hotkeys, stepHistory, tapMode, handleTap, moveFocus, focusIndex, adjustLineTime, multiSelect, toggleMultiSelect, editLines, selectedIds,
        lines, smartMarks, markedLines, goToLine, dismissMark, applyAiTime]);

    const orderFlags = useMemo(() => findOutOfOrder(lines), [lines]);
    const hasOutOfOrder = orderFlags.some(Boolean);
    const sortByTime = useCallback(() => {
        editLines((prev) => sortLinesByTime(prev));
    }, [editLines]);
    const editorNotice: EditorNotice | null = smartAlignStep > 0
        ? null
        : noticeMessage
            ? { id: noticeMessage.id, message: noticeMessage.message }
            : smart.notice
            ? smart.notice
            : hasOutOfOrder && !orderNoticeDismissed
                ? { id: 'out-of-order', message: t('lyrics.editor.timing.outOfOrder'), tone: 'warning', actionLabel: t('lyrics.editor.timing.sortByTime'), onAction: sortByTime }
                : null;
    const closeNotice = () => {
        if (noticeMessage) setNoticeMessage(null);
        else if (smart.notice) smart.closeNotice();
        else setOrderNoticeDismissed(true);
    };

    // Loop line: while playing, jump back to the line's start when playback reaches the next timed line.
    const loopLine = loopLineId ? lines.find((l) => l.id === loopLineId) : undefined;
    const loopStart = loopLine?.timeSeconds ?? null;
    const loopEnd = loopStart === null
        ? null
        : (lines.find((l) => l.timeSeconds !== null && l.timeSeconds > loopStart)?.timeSeconds ?? Math.min(duration, loopStart + 8));
    useEffect(() => {
        if (loopLineId && loopStart === null) setLoopLineId(null);
    }, [loopLineId, loopStart]);
    useEffect(() => {
        if (!isPlaying || loopStart === null || loopEnd === null) return;
        if (currentTime >= loopEnd || currentTime < loopStart - 0.25) onSeek(loopStart);
    }, [isPlaying, currentTime, loopStart, loopEnd, onSeek]);
    const toggleLoop = useCallback(() => {
        const line = lines[focusIndex];
        if (!line || line.timeSeconds === null) return;
        if (loopLineId === line.id) {
            setLoopLineId(null);
            return;
        }
        setLoopLineId(line.id);
        onSeek(line.timeSeconds);
        if (!isPlaying) onPlayPause();
    }, [lines, focusIndex, loopLineId, onSeek, isPlaying, onPlayPause]);

    const startTextEdit = useCallback((idx: number) => {
        const line = lines[idx];
        if (!line) return;
        setEditingTarget({ kind: 'text', lineIdx: idx, lineId: line.id, originalText: line.text });
        setEditingDraft(line.text);
    }, [lines]);

    const playFromLine = useCallback((idx: number) => {
        const time = lines[idx]?.timeSeconds;
        if (time === null || time === undefined) return;
        onSeek(Math.max(0, time - 1));
        if (!isPlaying) onPlayPause();
    }, [lines, onSeek, isPlaying, onPlayPause]);

    // Reset all times asks for a second click within 3 s; it is one undo step.
    const handleResetAlignment = useCallback(() => {
        if (resetArmTimeoutRef.current) clearTimeout(resetArmTimeoutRef.current);
        if (!resetArmed) {
            setResetArmed(true);
            resetArmTimeoutRef.current = setTimeout(() => setResetArmed(false), 3000);
            return;
        }
        setResetArmed(false);
        if (multiSelect) {
            editLines((prev) => clearSelectedTimes(prev, selectedIds));
            return;
        }
        if (isPlaying) {
            onPlayPause();
        }
        onSeek(0);
        editLines((prev) => prev.map((line) => ({ ...line, timeSeconds: null })));
        setTapIndex(0);
        showTempMessage(t('lyrics.editor.messages.timesReset'));
    }, [resetArmed, multiSelect, selectedIds, isPlaying, onPlayPause, onSeek, showTempMessage, t, editLines]);


    const handleSaveRawLyrics = useCallback(async (isAuto = false) => {
        if (!selectedSongId) return;

        // Autosave only songs without timing; for timed songs the raw edits are line edits saved with Save
        // (writing raw text alone would also downgrade a synced song's status).
        if (isAuto && !rawAutosaves) return;

        // Only save if content changed
        if (rawTextDraft === lastSavedRawText) return;

        setSavingRaw(true);
        if (!isAuto) setErrorMessage(null);
        try {
            const result = await writeRawLyrics(selectedSongId, rawTextDraft);
            // Intentionally avoid flashing a saved message during autosave.

            let newStatus = result.meta.lyrics_status;
            if (selectedSong?.lyrics_status === 'synced') {
                newStatus = 'synced';
            } else if (rawTextDraft.trim().length > 0) {
                newStatus = 'text_only';
            } else {
                newStatus = 'none';
            }

            updateSongMetaInList({ ...result.meta, lyrics_status: newStatus });
            setLastSavedRawText(rawTextDraft);
            if (!isAuto) {
                trackLyricsAction('raw_save');
            }
        } catch (err) {
            console.error('[Lyrics] Failed to save raw lyrics', err);
            if (!isAuto) setErrorMessage(t('lyrics.editor.errors.saveFailed'));
        } finally {
            setSavingRaw(false);
        }
    }, [rawTextDraft, lastSavedRawText, selectedSongId, updateSongMetaInList, selectedSong, t, trackLyricsAction, rawAutosaves]);

    // Auto-save effect
    useEffect(() => {
        if (!selectedSongId || !rawTextDraft || savingLrc) return;
        const timer = setTimeout(() => {
            handleSaveRawLyrics(true);
        }, 1000);
        return () => clearTimeout(timer);
    }, [rawTextDraft, selectedSongId, handleSaveRawLyrics, savingLrc]);

    // Without timing, lines whose text is autosaved count as saved, so leaving does not ask about them.
    useEffect(() => {
        if (!rawAutosaves || linesText !== lastSavedRawText) return;
        setOriginalLinesSnapshot(JSON.stringify(lines.map((l) => ({ text: l.text, timeSeconds: l.timeSeconds }))));
    }, [rawAutosaves, linesText, lastSavedRawText, lines]);

    // Closing the raw text pane applies its text to the lines by content, as one undo step.
    const closeRawPane = useCallback(() => {
        setRawPaneOpen(false);
        if (rawTextDraft !== linesText) applyText(rawTextDraft, t('lyrics.editor.messages.appliedText'));
    }, [rawTextDraft, linesText, applyText, t]);

    // Removes blank lines; the other lines keep their times.
    const handleClearEmptyLines = useCallback(() => {
        const nonEmpty = rawTextDraft
            .replace(/\r\n/g, '\n')
            .split('\n')
            .filter((line) => line.trim().length > 0)
            .join('\n');
        setRawTextDraft(nonEmpty);
        applyText(nonEmpty, t('lyrics.editor.messages.emptyLinesCleared'));
    }, [rawTextDraft, applyText, t]);

    const commitRubyEdit = useCallback((lineIdx: number, tokenIdx: number, rawValue: string) => {
        const line = lines[lineIdx];
        const lineKey = line?.text.trim() ?? '';
        if (!line || !lineKey) return;
        const base = autoEnrichedMap[getEnrichCacheKey(detectedLang, line.text)];
        const trimmed = rawValue.trim();

        editOverrides((prev) => {
            const existingOverride = prev.lines[lineKey];
            const resolved = base
                ? mergePronunciationOverride(base, existingOverride, detectedLang)
                : { original: line.text, romaji: '', ruby: existingOverride?.ruby ? cloneRubySegments(existingOverride.ruby) : [] };
            if (tokenIdx < 0 || tokenIdx >= resolved.ruby.length) return prev;

            const nextRuby = cloneRubySegments(resolved.ruby);
            nextRuby[tokenIdx] = {
                ...nextRuby[tokenIdx],
                furigana: trimmed.length > 0 ? trimmed : null,
            };

            const matchesBase = Boolean(base && areRubySegmentsEqual(nextRuby, base.ruby));
            const nextOverride: LinePronunciationOverride = existingOverride ? { ...existingOverride } : {};
            if (matchesBase) {
                delete nextOverride.ruby;
            } else {
                nextOverride.ruby = nextRuby;
            }

            if (!nextOverride.romajiCustom) {
                if (detectedLang === 'ja' && !matchesBase) {
                    nextOverride.romaji = deriveRomajiFromRuby(nextRuby);
                } else {
                    delete nextOverride.romaji;
                }
            }

            const nextLines = { ...prev.lines };
            if (isPronunciationOverrideEmpty(nextOverride)) {
                delete nextLines[lineKey];
            } else {
                nextLines[lineKey] = nextOverride;
            }
            return { version: 1, lines: nextLines };
        });
    }, [lines, autoEnrichedMap, detectedLang, editOverrides]);

    const commitRomajiEdit = useCallback((lineIdx: number, rawValue: string) => {
        const line = lines[lineIdx];
        const lineKey = line?.text.trim() ?? '';
        if (!line || !lineKey) return;
        const base = autoEnrichedMap[getEnrichCacheKey(detectedLang, line.text)];
        const trimmed = rawValue.trim();

        editOverrides((prev) => {
            const existingOverride = prev.lines[lineKey];
            const nextOverride: LinePronunciationOverride = existingOverride ? { ...existingOverride } : {};
            const autoFallback = nextOverride.ruby && detectedLang === 'ja'
                ? deriveRomajiFromRuby(nextOverride.ruby)
                : (base?.romaji ?? '');

            if (!trimmed || trimmed === autoFallback) {
                delete nextOverride.romajiCustom;
                if (nextOverride.ruby && detectedLang === 'ja') {
                    nextOverride.romaji = deriveRomajiFromRuby(nextOverride.ruby);
                } else {
                    delete nextOverride.romaji;
                }
            } else {
                nextOverride.romaji = trimmed;
                nextOverride.romajiCustom = true;
            }

            const nextLines = { ...prev.lines };
            if (isPronunciationOverrideEmpty(nextOverride)) {
                delete nextLines[lineKey];
            } else {
                nextLines[lineKey] = nextOverride;
            }
            return { version: 1, lines: nextLines };
        });
    }, [lines, autoEnrichedMap, detectedLang, editOverrides]);

    const commitTextEdit = useCallback((lineIdx: number, lineId: string, originalText: string, rawValue: string) => {
        const nextText = rawValue.replace(/\r?\n/g, '');
        if (nextText === originalText) return;

        const oldKey = originalText.trim();
        const nextKey = nextText.trim();
        const oldOverride = oldKey ? pronunciationOverrides.lines[oldKey] : undefined;
        const oldBase = autoEnrichedMap[getEnrichCacheKey(detectedLang, originalText)];
        const oldStillUsedElsewhere = Boolean(
            oldKey && lines.some((l, i) => i !== lineIdx && l.text.trim() === oldKey),
        );
        const dropOld = Boolean(oldOverride && oldKey && !oldStillUsedElsewhere && oldKey !== nextKey);

        // The text and its pronunciation change together as one undo step.
        let carried: LinePronunciationOverride | null = null;
        if (nextKey && oldKey !== nextKey && oldOverride?.ruby && oldOverride.ruby.length > 0) {
            const newBase = autoEnrichedMap[getEnrichCacheKey(detectedLang, nextText)];
            if (newBase) {
                delete pendingCarryOversRef.current[nextKey];
                carried = carryOverPronunciationOverride(oldOverride, oldBase, newBase, detectedLang);
            } else {
                pendingCarryOversRef.current[nextKey] = {
                    targetText: nextText,
                    oldOverride,
                    oldBase,
                    lang: detectedLang,
                };
            }
        }

        commit((d) => {
            const nextOverrides = { ...d.overrides.lines };
            if (dropOld) delete nextOverrides[oldKey];
            if (carried && !isPronunciationOverrideEmpty(carried)) nextOverrides[nextKey] = carried;
            return {
                lines: d.lines.map((line) => (line.id === lineId ? { ...line, text: nextText } : line)),
                overrides: dropOld || carried ? { version: 1, lines: nextOverrides } : d.overrides,
            };
        });
    }, [autoEnrichedMap, detectedLang, lines, pronunciationOverrides.lines, commit]);

    const resetLinePronunciationOverride = useCallback((lineIdx: number) => {
        const lineKey = lines[lineIdx]?.text.trim() ?? '';
        if (!lineKey) return;
        delete pendingCarryOversRef.current[lineKey];
        editOverrides((prev) => {
            if (!prev.lines[lineKey]) return prev;
            const nextLines = { ...prev.lines };
            delete nextLines[lineKey];
            return { version: 1, lines: nextLines };
        });
    }, [lines, editOverrides]);

    const handleInsertLineBelow = useCallback((idx: number) => {
        editLines((prev) => [...prev.slice(0, idx + 1), { id: newLineId(), text: '', timeSeconds: null }, ...prev.slice(idx + 1)]);
    }, [editLines]);

    const handleDeleteLine = useCallback((idx: number) => {
        const removedKey = lines[idx]?.text.trim() ?? '';
        const stillUsed = Boolean(removedKey && lines.some((l, i) => i !== idx && l.text.trim() === removedKey));
        // The line and its pronunciation override go in one undo step.
        commit((d) => {
            const nextOverrides = { ...d.overrides.lines };
            const dropOverride = Boolean(removedKey && !stillUsed && nextOverrides[removedKey]);
            if (dropOverride) delete nextOverrides[removedKey];
            return {
                lines: d.lines.filter((_, i) => i !== idx),
                overrides: dropOverride ? { version: 1, lines: nextOverrides } : d.overrides,
            };
        });
    }, [lines, commit]);

    // Delete (row or toolbar) asks for a second click within 3 s on the same line.
    const armOrDeleteLine = useCallback((idx: number) => {
        const line = lines[idx];
        if (!line) return;
        if (deleteConfirmTimeoutRef.current) clearTimeout(deleteConfirmTimeoutRef.current);
        if (deleteConfirmLineId === line.id) {
            setDeleteConfirmLineId(null);
            handleDeleteLine(idx);
            return;
        }
        setDeleteConfirmLineId(line.id);
        deleteConfirmTimeoutRef.current = setTimeout(() => setDeleteConfirmLineId(null), 3000);
    }, [lines, deleteConfirmLineId, handleDeleteLine]);

    // Delete selected asks for a second click within 3 s; lines and their unused overrides go in one undo step.
    const armOrDeleteSelected = useCallback(() => {
        if (deleteConfirmTimeoutRef.current) clearTimeout(deleteConfirmTimeoutRef.current);
        if (deleteConfirmLineId === SELECTION_DELETE_ID) {
            setDeleteConfirmLineId(null);
            commit((d) => {
                const next = deleteSelected(d.lines, selectedIds);
                return { lines: next, overrides: dropRemovedOverrides(d.overrides, d.lines, next) };
            });
            setSelectedIds(new Set());
            return;
        }
        setDeleteConfirmLineId(SELECTION_DELETE_ID);
        deleteConfirmTimeoutRef.current = setTimeout(() => setDeleteConfirmLineId(null), 3000);
    }, [deleteConfirmLineId, commit, selectedIds]);

    const handleSaveLrc = useCallback(async () => {
        if (!selectedSongId || !selectedSong || savingLrc) return false;
        const hasTimed = lines.some((line) => line.timeSeconds !== null);
        const rawText = lines.map((l) => l.text).join('\n');
        const hasAnyText = rawText.trim().length > 0;
        const hasAnyOverride = serializeOverridesSnapshot(pronunciationOverrides) !== serializeOverridesSnapshot(createEmptyOverrides());
        if (!hasTimed && !hasAnyText && !hasAnyOverride) {
            setErrorMessage(t('lyrics.editor.errors.tapFirst'));
            return false;
        }
        setSavingLrc(true);
        setErrorMessage(null);
        try {
            // Save raw TXT first so synced LRC write keeps lyrics_status = 'synced' on disk
            const rawResult = await writeRawLyrics(selectedSongId, rawText);
            let finalMeta = rawResult.meta;

            if (hasTimed) {
                const lrcText = formatLrc(lines, { title: selectedSong.title, artist: selectedSong.artist });
                const syncedResult = await writeSyncedLyrics(selectedSongId, lrcText);
                finalMeta = { ...syncedResult.meta, lyrics_status: 'synced' };
            }

            const savedOverrides = await writePronunciationOverrides(selectedSongId, pronunciationOverrides);
            const didEditPronunciation = serializeOverridesSnapshot(savedOverrides) !== originalPronunciationSnapshot;
            amend((d) => ({ ...d, overrides: savedOverrides }));

            // Out-of-order times are saved as they are; say so once per song.
            const warnOrder = hasTimed && !outOfOrderWarnedRef.current && findOutOfOrder(lines).some(Boolean);
            if (warnOrder) outOfOrderWarnedRef.current = true;
            showTempMessage(
                warnOrder
                    ? t('lyrics.editor.timing.savedOutOfOrder')
                    : hasTimed
                    ? t('lyrics.editor.messages.savedLrc')
                    : t('lyrics.editor.messages.savedLyricsAndPronunciation', { defaultValue: '已儲存歌詞與注音設定' }),
            );
            updateSongMetaInList(finalMeta);

            // Update snapshots
            setOriginalLinesSnapshot(JSON.stringify(lines.map(l => ({ text: l.text, timeSeconds: l.timeSeconds }))));
            setOriginalPronunciationSnapshot(serializeOverridesSnapshot(savedOverrides));
            setLastSavedRawText(rawText);
            saveSmartMarks(lines);
            amend((d) => ({ ...d, resolved: [] }));
            if (hasTimed) {
                trackLyricsAction('lrc_save');
            }
            if (didEditPronunciation) {
                trackLyricsAction('pronunciation_edit');
            }
            return true;
        } catch (err) {
            console.error('[Lyrics] Failed to save synced lyrics', err);
            setErrorMessage(t('lyrics.editor.errors.saveFailed'));
            return false;
        } finally {
            setSavingLrc(false);
        }
    }, [lines, pronunciationOverrides, originalPronunciationSnapshot, selectedSong, selectedSongId, updateSongMetaInList, showTempMessage,
        t, trackLyricsAction, savingLrc, amend, saveSmartMarks]);
    smartSaveRef.current = handleSaveLrc;

    // A picked search result or imported file replaces the lines in one undo step (text by content); Save writes it.
    const handleLyricsImport = useCallback((content: string, type: 'lrc' | 'txt') => {
        setShowSearchPane(false);
        if (searchFromRawPane) setRawPaneOpen(true);
        const before = getDoc();
        let cursorAfter = tapIndex;
        if (type === 'lrc') {
            const parsed = parseLrc(content);
            if (parsed.length === 0) {
                setErrorMessage(t('lyrics.editor.errors.importFailed'));
                return;
            }
            commit((d) => ({ lines: parsed, overrides: dropRemovedOverrides(d.overrides, d.lines, parsed) }));
            const firstUntimed = parsed.findIndex((l) => l.timeSeconds === null);
            cursorAfter = firstUntimed === -1 ? parsed.length : firstUntimed;
            setTapIndex(cursorAfter);
            showTempMessage(t('lyrics.editor.messages.importedLrc'));
        } else {
            applyText(content, t('lyrics.editor.messages.importedPlain'));
        }
        const after = getDoc();
        if (after !== before) importCursorsRef.current.set(after, { before: tapIndex, after: cursorAfter });
    }, [searchFromRawPane, commit, getDoc, tapIndex, applyText, showTempMessage, t]);
    smartImportRef.current = handleLyricsImport;

    // Smart Lyrics, song without lyrics: a best match is imported (one undo step); otherwise the results open.
    const handleFindLyrics = useCallback(async () => {
        if (!selectedSong) return;
        setFindingLyrics(true);
        try {
            const ranked = await findLyrics(lrclibGet, selectedSong.title, selectedSong.artist ?? '', selectedSong.duration);
            const best = ranked[0]?.bestMatch ? ranked[0].track : null;
            const content = best?.syncedLyrics || best?.plainLyrics;
            if (best && content) {
                handleLyricsImport(content, best.syncedLyrics ? 'lrc' : 'txt');
                return;
            }
        } catch (err) {
            console.warn('[Lyrics] Smart Lyrics search failed', err);
        } finally {
            setFindingLyrics(false);
        }
        setSmartAlignPaneOpen(false);
        setSearchFromRawPane(false);
        setShowSearchPane(true);
    }, [selectedSong, handleLyricsImport]);

    // Smart Alignment Logic
    const startSmartAlign = useCallback(() => {
        if (!selectedSong) return;
        setLinesSnapshot(lines);
        setSmartAlignStep(1);
        setTapMode(false);

        // Find first valid line to scroll to
        const firstValidIdx = lines.findIndex(l => l.timeSeconds !== null);
        const targetIdx = firstValidIdx >= 0 ? firstValidIdx : 0;

        // Seek to it
        const targetTime = lines[targetIdx]?.timeSeconds ?? 0;
        onSeek(targetTime);

        // Force scroll with timeout to ensure UI is ready
        setTimeout(() => {
            const id = lines[targetIdx]?.id;
            if (id && lineRefs.current[id]) {
                lineRefs.current[id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }, 100);

    }, [lines, onSeek, selectedSong]);

    const cancelSmartAlign = useCallback(() => {
        amend((d) => ({ ...d, lines: linesSnapshot })); // Revert
        setSmartAlignStep(0);
        setSmartAlignStartTime(null);
        setTapMode(true);
    }, [linesSnapshot, amend]);

    const confirmSmartAlignStep1 = useCallback(() => {
        // 1. Find the Anchor (First Valid Line) in Snapshot
        // We look up valid index from snapshot to be consistent with how we determine "first"
        const firstValidIndex = linesSnapshot.findIndex(l => l.timeSeconds !== null);
        if (firstValidIndex === -1) {
            setErrorMessage(t('lyrics.editor.errors.noValidMarkers'));
            return;
        }

        const firstLineSnap = linesSnapshot[firstValidIndex];
        const oldStartTime = firstLineSnap.timeSeconds!; // Safe due to check above

        // 2. Determine Start Time -> ALWAYS from the visual line
        // The user must set the time on the line itself (using 'Set to Current' or +/-)
        // The "Confirm" button just commits what is on screen.
        const currentLineTime = lines[firstValidIndex]?.timeSeconds;

        // Fallback to currentTime ONLY if for some reason the line time is null (shouldn't happen given valid index logic)
        const newStartTime = currentLineTime ?? currentTime;

        setSmartAlignStartTime(newStartTime);

        const offset = newStartTime - oldStartTime;

        // 3. Apply Offset Visually
        editLines(() => linesSnapshot.map(l => ({
            ...l,
            timeSeconds: l.timeSeconds !== null ? Math.max(0, l.timeSeconds + offset) : null
        })));

        setSmartAlignStep(2);

        // 4. Find Last Anchor for Step 2
        // Find last valid line
        let lastValidIndex = -1;
        for (let i = linesSnapshot.length - 1; i >= 0; i--) {
            if (linesSnapshot[i].timeSeconds !== null) {
                lastValidIndex = i;
                break;
            }
        }

        const lastLineSnap = linesSnapshot[lastValidIndex];

        // Auto seek to last line (shifted)
        if (lastLineSnap && lastLineSnap.timeSeconds !== null) {
            const newLastLineTime = Math.max(0, lastLineSnap.timeSeconds + offset);
            onSeek(newLastLineTime);

            // Imperative Scroll to Bottom Logic
            setTimeout(() => {
                const id = lastLineSnap.id;
                if (id && lineRefs.current[id]) {
                    lineRefs.current[id]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
            }, 100);
        } else {
            onSeek(currentTime);
        }
    }, [currentTime, lines, linesSnapshot, onSeek, t, editLines]);


    const confirmSmartAlignStep2 = useCallback(() => {
        // Step 2: Set End (Stretch) and Apply Final
        if (smartAlignStartTime === null) return;

        // 1. Find Anchors in Snapshot
        const firstValidIndex = linesSnapshot.findIndex(l => l.timeSeconds !== null);
        let lastValidIndex = -1;
        for (let i = linesSnapshot.length - 1; i >= 0; i--) {
            if (linesSnapshot[i].timeSeconds !== null) {
                lastValidIndex = i;
                break;
            }
        }

        if (firstValidIndex === -1 || lastValidIndex === -1 || firstValidIndex >= lastValidIndex) {
            setErrorMessage(t('lyrics.editor.errors.invalidTimeline'));
            setSmartAlignStep(0);
            return;
        }

        const firstLineOld = linesSnapshot[firstValidIndex];
        const lastLineOld = linesSnapshot[lastValidIndex];

        const oldStartTime = firstLineOld.timeSeconds!;
        const oldEndTime = lastLineOld.timeSeconds!;
        const oldDuration = oldEndTime - oldStartTime;



        // 2. Determine End Time -> ALWAYS from the visual line
        const currentLineTime = lines[lastValidIndex]?.timeSeconds;
        const newEndTime = currentLineTime ?? currentTime;

        const newDuration = newEndTime - smartAlignStartTime;

        if (oldDuration <= 0.1) {
            // Protect against zero division or extremely short songs
            setSmartAlignStep(0);
            return;
        }

        const ratio = newDuration / oldDuration;

        console.log('[SmartAlign] Applying', {
            oldStart: oldStartTime,
            oldEnd: oldEndTime,
            newStart: smartAlignStartTime,
            newEnd: newEndTime,
            ratio
        });

        // Apply Transform: t_new = t_new_start + (t_old - t_old_start) * ratio
        // This ensures the first line is exactly t_new_start
        // One undo step from before Smart Align to the result.
        amend((d) => ({ ...d, lines: linesSnapshot }));
        commit((d) => ({ ...d, lines: linesSnapshot.map(line => {
            if (line.timeSeconds === null) return line;
            const offsetFromStart = line.timeSeconds - oldStartTime;
            const newTime = smartAlignStartTime + (offsetFromStart * ratio);
            return { ...line, timeSeconds: Math.max(0, newTime) };
        }) }));

        setSmartAlignStep(0);
        showTempMessage(t('lyrics.editor.messages.smartAlignDone'));
        setTapMode(true);
        trackLyricsAction('smart_align');
    }, [currentTime, lines, linesSnapshot, smartAlignStartTime, showTempMessage, t, trackLyricsAction, amend, commit]);


    const isEmptySong = lines.length === 0 || (lines.length === 1 && !lines[0].text.trim() && lines[0].timeSeconds === null);

    const openEditSong = () => {
        // Edit Song reloads the lyrics when it closes, so unsaved edits are settled first.
        if (isDirtyInternal) setPendingContinue({ kind: 'editSong', run: () => setShowEditSongDialog(true) });
        else setShowEditSongDialog(true);
    };

    return (
        <div style={{ display: 'flex', height: '100%', overflow: 'hidden' }}>
            <div
                style={{
                    width: '180px',
                    borderRight: '1px solid var(--n-242424)',
                    background: 'var(--n-131313)',
                    overflowY: 'auto',
                    padding: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                }}
            >
                <EditorSongList
                    songs={songs}
                    loading={loadingSongs}
                    selectedSongId={selectedSongId}
                    locked={smartAlignStep > 0}
                    onSelect={handleSelectSong}
                />
            </div>

            {/* Main Content Area */}
            {!selectedSong ? (
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--n-555555)', fontSize: '14px' }}>
                    {t('lyrics.editor.selectSong')}
                </div>
            ) : (
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', padding: '15px', gap: '10px', position: 'relative' }}>
                    {/* Floating notices over the header, left of its actions; they take no layout space. */}
                    <div style={{ position: 'absolute', top: '14px', left: '15px', right: '320px', display: 'flex', justifyContent: 'center', pointerEvents: 'none', zIndex: 900 }}>
                        <NoticeBanner notice={editorNotice} onClose={closeNotice} />
                    </div>

                    <EditorHeader
                        song={selectedSong}
                        locked={smartAlignStep > 0}
                        canUndo={editHistory.canUndo}
                        canRedo={editHistory.canRedo}
                        onUndo={() => stepHistory('undo')}
                        onRedo={() => stepHistory('redo')}
                        onEditSong={openEditSong}
                        onSearch={() => {
                            setSearchFromRawPane(false);
                            setShowSearchPane(true);
                        }}
                        onToggleRawText={() => {
                            if (rawPaneOpen) {
                                closeRawPane();
                            } else {
                                setShowSearchPane(false);
                                setRawPaneOpen(true);
                            }
                        }}
                        rawTextOpen={rawPaneOpen}
                        saveState={savingLrc ? 'saving' : isDirtyInternal ? 'dirty' : 'clean'}
                        saveTitle={lines.some((line) => line.timeSeconds !== null) ? t('lyrics.editor.saveLrc') : t('lyrics.editor.saveLyrics')}
                        onSave={() => void handleSaveLrc()}
                        toReview={markedLines.length}
                        onReview={() => goToLine(nextMarked(markedLines, focusIndex))}
                        onDismissAll={() => resolveMarks(markedLines.map((i) => lines[i].id))}
                    />

                    {smartAlignStep > 0 ? (
                        <div style={{ background: 'var(--n-1e1e1e)', borderRadius: '10px', border: '1px solid var(--accent-color)', padding: '10px 14px', flexShrink: 0 }}>
                            <div style={{ color: 'var(--accent-color)', fontWeight: 700, fontSize: '14px' }}>
                                {smartAlignStep === 1 ? t('lyrics.editor.smartAlign.startTitle') : t('lyrics.editor.smartAlign.endTitle')}
                            </div>
                            <div style={{ color: 'var(--n-cccccc)', fontSize: '12px', lineHeight: 1.5 }}>
                                {smartAlignStep === 1 ? t('lyrics.editor.smartAlign.startDescription') : t('lyrics.editor.smartAlign.endDescription')}
                            </div>
                        </div>
                    ) : (
                        <LineToolbar
                            focusIndex={focusIndex}
                            focusTimed={multiSelect
                                ? lines.some((l) => selectedIds.has(l.id) && l.timeSeconds !== null)
                                : (lines[focusIndex]?.timeSeconds ?? null) !== null}
                            lineText={lines[focusIndex]?.text ?? ''}
                            onCommitText={(text) => {
                                const line = lines[focusIndex];
                                if (line) commitTextEdit(focusIndex, line.id, line.text, text);
                            }}
                            disabled={loadingLyrics}
                            onNudge={(delta) => (multiSelect
                                ? editLines((prev) => shiftSelected(prev, selectedIds, delta), 'nudge:selection')
                                : adjustLineTime(focusIndex, delta))}
                            onSetToNow={() => (multiSelect
                                ? editLines((prev) => moveSelectedTo(prev, selectedIds, currentTime))
                                : updateLineTime(focusIndex, currentTime))}
                            looping={Boolean(loopLineId) && loopLineId === lines[focusIndex]?.id}
                            onToggleLoop={toggleLoop}
                            onEditText={() => startTextEdit(focusIndex)}
                            onAddBelow={() => {
                                if (isEmptySong) {
                                    // An empty song's blank placeholder line becomes its first line.
                                    if (lines.length === 0) handleInsertLineBelow(-1);
                                    setClickedIndex(0);
                                    if (tapMode) setTapIndex(0);
                                    return;
                                }
                                handleInsertLineBelow(focusIndex);
                                setClickedIndex(focusIndex + 1);
                                if (tapMode) setTapIndex(focusIndex + 1);
                            }}
                            deleteArmed={multiSelect
                                ? deleteConfirmLineId === SELECTION_DELETE_ID
                                : Boolean(lines[focusIndex]) && deleteConfirmLineId === lines[focusIndex]?.id}
                            onDelete={() => (multiSelect ? armOrDeleteSelected() : armOrDeleteLine(focusIndex))}
                            pronunciationGlyph={detectedLang === 'ja' ? 'あ' : detectedLang === 'zh' ? '拼' : detectedLang === 'ko' ? '가' : null}
                            showPronunciation={showPronunciation}
                            onTogglePronunciation={() => setShowPronunciation((prev) => !prev)}
                            resetArmed={resetArmed}
                            onResetAll={handleResetAlignment}
                            multiSelect={multiSelect}
                            selectedCount={lines.filter((l) => selectedIds.has(l.id)).length}
                            onToggleMultiSelect={toggleMultiSelect}
                            hasLines={!isEmptySong}
                        />
                    )}


                    {/* Lyric Lines List */}
                    <div
                        ref={lyricListRef}
                        onScroll={measureShownRows}
                        style={{
                            flex: 1,
                            background: 'var(--n-0f0f0f)',
                            borderRadius: '12px',
                            border: '1px solid var(--n-1f1f1f)',
                            padding: '12px',
                            overflowY: 'auto',
                        }}
                    >
                        {loadingLyrics ? (
                            <div style={{ color: 'var(--n-b3b3b3)' }}>{t('lyrics.editor.loadingLyrics')}</div>
                        ) : isEmptySong && !rawPaneOpen ? (
                            // No lyrics yet: every action opens the raw text pane (or the search).
                            <div data-testid="no-lyrics" style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '12px', color: 'var(--n-999999)' }}>
                                <div style={{ fontSize: '15px', fontWeight: 700, color: 'var(--n-dddddd)' }}>{t('lyrics.editor.empty.title')}</div>
                                <div style={{ display: 'flex', gap: '8px' }}>
                                    <IconButton icon={PasteIcon} title={t('lyrics.editor.rawPane.paste')} onClick={() => setRawPaneOpen(true)}>{t('lyrics.editor.rawPane.paste')}</IconButton>
                                    <IconButton icon={ImportIcon} title={t('lyrics.editor.rawPane.importTitle')} onClick={() => setRawPaneOpen(true)}>{t('lyrics.editor.rawPane.import')}</IconButton>
                                    <IconButton icon={SearchIcon} title={t('lyrics.search.title')} onClick={() => { setSearchFromRawPane(false); setShowSearchPane(true); }}>{t('common.search')}</IconButton>
                                </div>
                            </div>
                        ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                {reviewLeft.above > 0 && (
                                    <ReviewPill direction="up" count={reviewLeft.above} onClick={() => goToLine(nearestMarked(markedLines, shownRows[0], -1))} />
                                )}

                                {lines.map((line, idx) => {
                                    const isCurrent = idx === currentLineIndex;
                                    const isNextTap = idx === tapIndex && tapMode && !multiSelect;
                                    const isSelected = multiSelect && selectedIds.has(line.id);
                                    const toReview = Boolean(smartMarks[line.id]);
                                    const lyricColor = isNextTap ? TAP_TARGET_COLOR : toReview ? REVIEW_COLOR : isCurrent ? 'var(--n-ffffff)' : 'var(--n-e4e4e7)';

                                    // Smart Align Visibility Logic
                                    let isDimmed = false;
                                    let showControls = false;

                                    if (smartAlignStep === 1) {
                                        // Show controls for first VALID line
                                        const firstValidIdx = lines.findIndex(l => l.timeSeconds !== null);
                                        const targetIdx = firstValidIdx >= 0 ? firstValidIdx : 0;
                                        if (idx === targetIdx) showControls = true;
                                        else isDimmed = true;
                                    } else if (smartAlignStep === 2) {
                                        // Show controls for last VALID line
                                        let lastValidIdx = -1;
                                        for (let i = lines.length - 1; i >= 0; i--) {
                                            if (lines[i].timeSeconds !== null) {
                                                lastValidIdx = i;
                                                break;
                                            }
                                        }
                                        if (lastValidIdx === -1) lastValidIdx = lines.length - 1;
                                        if (idx === lastValidIdx) showControls = true;
                                        else isDimmed = true;
                                    }

                                    if (showControls) {
                                        // Render Highlighted Control Row for Smart Align
                                        return (
                                            <div
                                                key={line.id}
                                                style={{
                                                    display: 'grid',
                                                    gridTemplateColumns: '40px 1fr auto', // Play, Text+Controls, Time
                                                    gap: '12px',
                                                    padding: '16px',
                                                    borderRadius: '12px',
                                                    background: 'var(--n-2a2a2a)',
                                                    border: '2px solid var(--accent-color)',
                                                    boxShadow: '0 4px 20px rgba(0,0,0,0.5)',
                                                    alignItems: 'center',
                                                    zIndex: 10
                                                }}
                                                ref={(el) => (lineRefs.current[line.id] = el)}
                                            >
                                                {/* Play Button */}
                                                <button
                                                    onClick={() => {
                                                        onSeek(line.timeSeconds ?? 0);
                                                        if (!isPlaying) onPlayPause();
                                                    }}
                                                    className="kh-btn kh-btn-primary"
                                                    style={{
                                                        width: '48px', height: '48px', borderRadius: '50%',
                                                        border: 'none',
                                                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                        cursor: 'pointer'
                                                    }}
                                                >
                                                    <img src={PlayIcon} alt="Play" style={{ width: '18px', height: '18px', filter: 'brightness(0)' }} />
                                                </button>

                                                {/* Text and Time Controls */}
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                                    <div style={{ color: 'var(--n-ffffff)', fontSize: '16px', fontWeight: 700 }}>{line.text}</div>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                        <button
                                                            onClick={() => adjustLineTime(idx, -0.1)}
                                                            className="kh-btn kh-btn-secondary"
                                                            style={{ padding: '4px 10px', cursor: 'pointer' }}
                                                        >
                                                            -0.1s
                                                        </button>
                                                        <button
                                                            onClick={() => updateLineTime(idx, currentTime)}
                                                            className="kh-btn kh-btn-primary"
                                                            style={{ padding: '4px 12px', border: 'none', cursor: 'pointer', fontWeight: 600 }}
                                                        >
                                                            {t('lyrics.editor.setToCurrentTime')}
                                                        </button>
                                                        <button
                                                            onClick={() => adjustLineTime(idx, 0.1)}
                                                            className="kh-btn kh-btn-secondary"
                                                            style={{ padding: '4px 10px', cursor: 'pointer' }}
                                                        >
                                                            +0.1s
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* Time Display */}
                                                <div style={{ fontSize: '20px', fontFamily: 'monospace', color: 'var(--n-ffffff)', fontWeight: 700 }}>
                                                    {formatLineTime(line.timeSeconds)}
                                                </div>
                                            </div>
                                        );
                                    }

                                    const lineKey = line.text.trim();
                                    const lineOverride = lineKey ? pronunciationOverrides.lines[lineKey] : undefined;
                                    const hasLineOverride = !isPronunciationOverrideEmpty(lineOverride);
                                    const baseEnriched = detectedLang !== 'none' && line.text.trim().length > 0
                                        ? autoEnrichedMap[getEnrichCacheKey(detectedLang, line.text)]
                                        : undefined;
                                    const mergedEnriched = baseEnriched
                                        ? mergePronunciationOverride(baseEnriched, lineOverride, detectedLang)
                                        : (hasLineOverride
                                            ? {
                                                original: line.text,
                                                romaji: lineOverride?.romaji ?? '',
                                                ruby: lineOverride?.ruby ?? [],
                                            }
                                            : undefined);
                                    const isEditingText = editingTarget?.kind === 'text' && editingTarget.lineIdx === idx;
                                    const isEditingRomaji = editingTarget?.kind === 'romaji' && editingTarget.lineIdx === idx;
                                    const showRubyRow = (detectedLang === 'ja' || detectedLang === 'zh')
                                        && showPronunciation
                                        && Boolean(mergedEnriched?.ruby && mergedEnriched.ruby.length > 0);
                                    const showRomajiRow = (detectedLang === 'ja' || detectedLang === 'ko')
                                        && showPronunciation
                                        && line.text.trim().length > 0
                                        && Boolean(mergedEnriched?.romaji || isEditingRomaji || hoveredLineIndex === idx || hasLineOverride);

                                    const handleRubyTabKey = (tokenIdx: number, reverse: boolean, currentValue: string) => {
                                        if (!mergedEnriched?.ruby) return;
                                        ignoreBlurRef.current = true;
                                        commitRubyEdit(idx, tokenIdx, currentValue);
                                        const step = reverse ? -1 : 1;
                                        let nextIdx = -1;
                                        for (let j = tokenIdx + step; j >= 0 && j < mergedEnriched.ruby.length; j += step) {
                                            if (isEditableRubySegment(mergedEnriched.ruby[j])) {
                                                nextIdx = j;
                                                break;
                                            }
                                        }
                                        if (nextIdx !== -1) {
                                            setEditingTarget({ kind: 'ruby', lineIdx: idx, tokenIdx: nextIdx });
                                            setEditingDraft(mergedEnriched.ruby[nextIdx].furigana ?? '');
                                        } else {
                                            setEditingTarget(null);
                                        }
                                    };

                                    return (
                                        <div
                                            key={line.id}
                                            data-editor-line-index={idx}
                                            ref={(el) => (lineRefs.current[line.id] = el)}
                                            onMouseEnter={() => setHoveredLineIndex(idx)}
                                            onMouseLeave={() => {
                                                setHoveredLineIndex(null);
                                                setHoveredRubyChip((prev) => (prev?.lineIdx === idx ? null : prev));
                                                setHoveredRomajiLineIdx((prev) => (prev === idx ? null : prev));
                                            }}
                                            onClick={(e) => {
                                                if (smartAlignStep > 0) return; // Disable seek click in smart align
                                                const target = e.target as HTMLElement;
                                                if (target.closest('input, button, [data-no-seek="true"]')) return;
                                                if (multiSelect) {
                                                    selectRow(idx, e.shiftKey);
                                                    return;
                                                }
                                                // A click focuses the line and, in tap mode, moves the tap cursor here; it also
                                                // dismisses the line's Smart Lyrics mark (the user has seen it).
                                                dismissMark(idx);
                                                setClickedIndex(idx);
                                                if (tapMode) setTapIndex(idx);
                                                if (line.timeSeconds !== null) {
                                                    onSeek(line.timeSeconds);
                                                }
                                            }}
                                            style={{
                                                position: 'relative',
                                                display: 'grid',
                                                gridTemplateColumns: '28px 88px 1fr',
                                                gap: '8px',
                                                padding: '6px 12px 6px 6px',
                                                borderRadius: '10px',
                                                background: isSelected ? 'rgba(var(--accent-color-rgb), 0.10)' : isNextTap ? 'rgba(240, 195, 107, 0.06)' : isCurrent ? 'var(--n-1e1e1e)' : 'var(--n-151515)',
                                                border: isSelected ? '1px solid rgba(var(--accent-color-rgb), 0.6)' : isNextTap ? `1px solid ${TAP_TARGET_COLOR}` : isCurrent ? '1px solid var(--accent-color)' : '1px solid var(--n-1f1f1f)',
                                                userSelect: multiSelect ? 'none' : undefined,
                                                boxShadow: idx === focusIndex ? 'inset 3px 0 0 var(--accent-color)' : undefined,
                                                cursor: (line.timeSeconds !== null && smartAlignStep === 0) ? 'pointer' : 'default',
                                                opacity: isDimmed ? 0.2 : 1,
                                                pointerEvents: isDimmed ? 'none' : 'auto',
                                                transition: 'opacity 0.3s, background-color 0.25s, border-color 0.25s'
                                            }}
                                        >
                                            {isNextTap && (
                                                // Sits on the row's top border like a legend, so it takes no space.
                                                <span
                                                    data-testid="tap-cursor"
                                                    title={t('lyrics.editor.nextTapLine')}
                                                    style={{
                                                        position: 'absolute',
                                                        top: '-9px',
                                                        left: '40px',
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        gap: '5px',
                                                        height: '17px',
                                                        padding: '0 7px 0 3px',
                                                        borderRadius: '9px',
                                                        background: 'var(--warning-tint)',
                                                        border: `1px solid ${TAP_TARGET_COLOR}`,
                                                        color: TAP_TARGET_COLOR,
                                                        fontSize: '10px',
                                                        fontWeight: 700,
                                                        whiteSpace: 'nowrap',
                                                        pointerEvents: 'none',
                                                        zIndex: 1,
                                                    }}
                                                >
                                                    <span style={{ minWidth: '12px', height: '12px', borderRadius: '3px', background: TAP_TARGET_COLOR, color: 'var(--n-1a1a1a)', fontSize: '9px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>J</span>
                                                    {t('lyrics.editor.tapBadge')}
                                                </span>
                                            )}
                                            <div
                                                data-testid="line-number"
                                                style={{ alignSelf: 'center', textAlign: 'right', fontFamily: 'monospace', fontSize: '11px', color: idx === focusIndex ? 'var(--accent-color)' : 'var(--n-5a5a5a)', userSelect: 'none' }}
                                            >
                                                {isSelected ? '✓' : idx + 1}
                                            </div>
                                            {smartMarks[line.id] && (
                                                <SmartMarkBadge
                                                    mark={smartMarks[line.id]}
                                                    onClick={() => (smartMarks[line.id].kind === 'suggest' ? applyAiTime(idx) : dismissMark(idx))}
                                                />
                                            )}
                                            <div
                                                data-testid={smartMarks[line.id]?.kind === 'needs' ? 'needs-timing' : undefined}
                                                style={{ display: 'flex', alignItems: 'center', borderRadius: '5px', outline: smartMarks[line.id]?.kind === 'needs' ? '1px dashed var(--warning)' : undefined }}
                                            >
                                                <LineTimeBox
                                                    time={line.timeSeconds}
                                                    orderFlag={orderFlags[idx]}
                                                    review={toReview}
                                                    duration={duration}
                                                    onCommit={(time) => updateLineTime(idx, time)}
                                                />
                                            </div>
                                            <div
                                                style={{
                                                    minWidth: 0,
                                                    minHeight: '40px',
                                                    display: 'flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'space-between',
                                                    gap: '12px',
                                                }}
                                            >
                                                {/* Center-aligned Lyric + Pronunciation Stack */}
                                                <div
                                                    style={{
                                                        flex: 1,
                                                        minWidth: 0,
                                                        display: 'flex',
                                                        flexDirection: 'column',
                                                        justifyContent: 'center',
                                                        gap: '4px',
                                                    }}
                                                >
                                                    {isEditingText ? (
                                                        <input
                                                            autoFocus
                                                            value={editingDraft}
                                                            onClick={(e) => e.stopPropagation()}
                                                            onChange={(e) => setEditingDraft(e.target.value)}
                                                            onKeyDown={(e) => {
                                                                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                                                if (e.key === 'Enter') {
                                                                    e.preventDefault();
                                                                    ignoreBlurRef.current = true;
                                                                    commitTextEdit(idx, line.id, editingTarget.originalText, e.currentTarget.value);
                                                                    setEditingTarget(null);
                                                                } else if (e.key === 'Escape') {
                                                                    e.preventDefault();
                                                                    ignoreBlurRef.current = true;
                                                                    setEditingTarget(null);
                                                                }
                                                            }}
                                                            onBlur={(e) => {
                                                                if (ignoreBlurRef.current) return;
                                                                commitTextEdit(idx, line.id, editingTarget.originalText, e.currentTarget.value);
                                                                setEditingTarget(null);
                                                            }}
                                                            style={{
                                                                width: '100%',
                                                                background: 'var(--n-101014)',
                                                                color: 'var(--n-ffffff)',
                                                                border: '1px solid var(--accent-color)',
                                                                borderRadius: '6px',
                                                                padding: '5px 10px',
                                                                fontSize: '19px',
                                                                fontWeight: 700,
                                                                lineHeight: 1.3,
                                                                boxSizing: 'border-box',
                                                                outline: 'none',
                                                            }}
                                                        />
                                                    ) : (
                                                        <div
                                                            onDoubleClick={(e) => {
                                                                e.stopPropagation();
                                                                if (multiSelect) return;
                                                                setEditingTarget({
                                                                    kind: 'text',
                                                                    lineIdx: idx,
                                                                    lineId: line.id,
                                                                    originalText: line.text,
                                                                });
                                                                setEditingDraft(line.text);
                                                            }}
                                                            style={{
                                                                display: 'flex',
                                                                flexWrap: 'wrap',
                                                                alignItems: 'flex-end',
                                                                gap: '2px',
                                                                padding: '2px 0',
                                                                userSelect: 'none',
                                                            }}
                                                        >
                                                            {showRubyRow && mergedEnriched ? (
                                                                mergedEnriched.ruby.map((seg, segIdx) => {
                                                                    const canEditChip = isEditableRubySegment(seg);
                                                                    const isEditingChip = (
                                                                        editingTarget?.kind === 'ruby'
                                                                        && editingTarget.lineIdx === idx
                                                                        && editingTarget.tokenIdx === segIdx
                                                                    );
                                                                    const baseSeg = baseEnriched?.ruby?.[segIdx];
                                                                    const isTokenOverridden = Boolean(
                                                                        lineOverride?.ruby
                                                                        && baseSeg
                                                                        && (seg.furigana ?? null) !== (baseSeg.furigana ?? null),
                                                                    );
                                                                    const isChipHovered = (
                                                                        hoveredRubyChip?.lineIdx === idx
                                                                        && hoveredRubyChip?.tokenIdx === segIdx
                                                                    );
                                                                    const showChipButton = canEditChip
                                                                        && !isEditingChip
                                                                        && (Boolean(seg.furigana) || hoveredLineIndex === idx);

                                                                    return (
                                                                        <span
                                                                            key={segIdx}
                                                                            style={{
                                                                                display: 'inline-flex',
                                                                                flexDirection: 'column',
                                                                                alignItems: 'center',
                                                                                justifyContent: 'flex-end',
                                                                                marginRight: seg.furigana ? '2px' : undefined,
                                                                            }}
                                                                        >
                                                                            {canEditChip && (
                                                                                isEditingChip ? (
                                                                                    <input
                                                                                        key={`ruby-input-${idx}-${segIdx}`}
                                                                                        autoFocus
                                                                                        value={editingDraft}
                                                                                        data-no-seek="true"
                                                                                        onClick={(e) => e.stopPropagation()}
                                                                                        onChange={(e) => setEditingDraft(e.target.value)}
                                                                                        onKeyDown={(e) => {
                                                                                            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                                                                            if (e.key === 'Tab') {
                                                                                                e.preventDefault();
                                                                                                handleRubyTabKey(segIdx, e.shiftKey, e.currentTarget.value);
                                                                                            } else if (e.key === 'Enter') {
                                                                                                e.preventDefault();
                                                                                                ignoreBlurRef.current = true;
                                                                                                commitRubyEdit(idx, segIdx, e.currentTarget.value);
                                                                                                setEditingTarget(null);
                                                                                            } else if (e.key === 'Escape') {
                                                                                                e.preventDefault();
                                                                                                ignoreBlurRef.current = true;
                                                                                                setEditingTarget(null);
                                                                                            }
                                                                                        }}
                                                                                        onBlur={(e) => {
                                                                                            if (ignoreBlurRef.current) return;
                                                                                            commitRubyEdit(idx, segIdx, e.currentTarget.value);
                                                                                            setEditingTarget(null);
                                                                                        }}
                                                                                        style={{
                                                                                            width: `${Math.max(40, editingDraft.length * 13 + 18)}px`,
                                                                                            fontSize: '12px',
                                                                                            fontWeight: 600,
                                                                                            lineHeight: 1.25,
                                                                                            textAlign: 'center',
                                                                                            padding: '1px 4px',
                                                                                            marginBottom: '3px',
                                                                                            borderRadius: '4px',
                                                                                            border: '1px solid var(--accent-color)',
                                                                                            background: '#0d1820',
                                                                                            color: 'var(--n-ffffff)',
                                                                                            outline: 'none',
                                                                                        }}
                                                                                    />
                                                                                ) : showChipButton ? (
                                                                                    <button
                                                                                        type="button"
                                                                                        data-no-seek="true"
                                                                                        onMouseEnter={() => setHoveredRubyChip({ lineIdx: idx, tokenIdx: segIdx })}
                                                                                        onMouseLeave={() => setHoveredRubyChip((prev) => (
                                                                                            prev?.lineIdx === idx && prev?.tokenIdx === segIdx ? null : prev
                                                                                        ))}
                                                                                        onClick={(e) => {
                                                                                            e.stopPropagation();
                                                                                            setEditingTarget({
                                                                                                kind: 'ruby',
                                                                                                lineIdx: idx,
                                                                                                tokenIdx: segIdx,
                                                                                            });
                                                                                            setEditingDraft(seg.furigana ?? '');
                                                                                        }}
                                                                                        style={{
                                                                                            fontSize: '12px',
                                                                                            fontWeight: 500,
                                                                                            lineHeight: 1.25,
                                                                                            padding: '1px 4px',
                                                                                            marginBottom: '3px',
                                                                                            borderRadius: '4px',
                                                                                            border: isChipHovered
                                                                                                ? (isTokenOverridden
                                                                                                    ? '1px solid rgba(0, 229, 255, 0.5)'
                                                                                                    : '1px solid rgba(255, 255, 255, 0.28)')
                                                                                                : '1px solid transparent',
                                                                                            background: isChipHovered
                                                                                                ? (isTokenOverridden
                                                                                                    ? 'rgba(0, 229, 255, 0.18)'
                                                                                                    : 'rgba(255, 255, 255, 0.12)')
                                                                                                : 'transparent',
                                                                                            color: isTokenOverridden
                                                                                                ? '#7df9ff'
                                                                                                : (isChipHovered ? 'var(--n-ffffff)' : 'var(--n-b4b4be)'),
                                                                                            cursor: 'pointer',
                                                                                            whiteSpace: 'nowrap',
                                                                                            transition: 'background-color 0.15s, border-color 0.15s, color 0.15s',
                                                                                        }}
                                                                                    >
                                                                                        {seg.furigana || '+'}
                                                                                    </button>
                                                                                ) : null
                                                                            )}
                                                                            <span
                                                                                style={{
                                                                                    fontSize: '19px',
                                                                                    fontWeight: 700,
                                                                                    lineHeight: 1.3,
                                                                                    color: lyricColor,
                                                                                    whiteSpace: 'pre-wrap',
                                                                                }}
                                                                            >
                                                                                {seg.surface}
                                                                            </span>
                                                                        </span>
                                                                    );
                                                                })
                                                            ) : (
                                                                <span
                                                                    style={{
                                                                        fontSize: '19px',
                                                                        fontWeight: 700,
                                                                        lineHeight: 1.3,
                                                                        color: line.text
                                                                            ? lyricColor
                                                                            : 'var(--n-555555)',
                                                                        whiteSpace: 'pre-wrap',
                                                                    }}
                                                                >
                                                                    {line.text || t('lyrics.editor.emptyLinePlaceholder', {
                                                                        defaultValue: '（空白行 — 雙擊輸入歌詞）',
                                                                    })}
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}

                                                    {!isEditingText && showRomajiRow && (
                                                        isEditingRomaji ? (
                                                            <input
                                                                key={`romaji-input-${idx}`}
                                                                autoFocus
                                                                value={editingDraft}
                                                                data-no-seek="true"
                                                                onClick={(e) => e.stopPropagation()}
                                                                onChange={(e) => setEditingDraft(e.target.value)}
                                                                onKeyDown={(e) => {
                                                                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                                                    if (e.key === 'Enter') {
                                                                        e.preventDefault();
                                                                        ignoreBlurRef.current = true;
                                                                        commitRomajiEdit(idx, e.currentTarget.value);
                                                                        setEditingTarget(null);
                                                                    } else if (e.key === 'Escape') {
                                                                        e.preventDefault();
                                                                        ignoreBlurRef.current = true;
                                                                        setEditingTarget(null);
                                                                    }
                                                                }}
                                                                onBlur={(e) => {
                                                                    if (ignoreBlurRef.current) return;
                                                                    commitRomajiEdit(idx, e.currentTarget.value);
                                                                    setEditingTarget(null);
                                                                }}
                                                                style={{
                                                                    width: '100%',
                                                                    maxWidth: '560px',
                                                                    fontSize: '12px',
                                                                    fontWeight: 500,
                                                                    padding: '2px 8px',
                                                                    borderRadius: '4px',
                                                                    border: '1px solid var(--accent-color)',
                                                                    background: '#0d1820',
                                                                    color: 'var(--n-ffffff)',
                                                                    outline: 'none',
                                                                    boxSizing: 'border-box',
                                                                }}
                                                            />
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                data-no-seek="true"
                                                                onMouseEnter={() => setHoveredRomajiLineIdx(idx)}
                                                                onMouseLeave={() => setHoveredRomajiLineIdx((prev) => (prev === idx ? null : prev))}
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setEditingTarget({ kind: 'romaji', lineIdx: idx });
                                                                    setEditingDraft(mergedEnriched?.romaji ?? '');
                                                                }}
                                                                style={{
                                                                    alignSelf: 'flex-start',
                                                                    background: hoveredRomajiLineIdx === idx
                                                                        ? (lineOverride?.romajiCustom
                                                                            ? 'rgba(0, 229, 255, 0.16)'
                                                                            : 'rgba(255, 255, 255, 0.10)')
                                                                        : 'transparent',
                                                                    border: hoveredRomajiLineIdx === idx
                                                                        ? (lineOverride?.romajiCustom
                                                                            ? '1px solid rgba(0, 229, 255, 0.45)'
                                                                            : '1px solid rgba(255, 255, 255, 0.24)')
                                                                        : '1px solid transparent',
                                                                    borderRadius: '4px',
                                                                    padding: '1px 4px',
                                                                    fontSize: '12px',
                                                                    fontWeight: 500,
                                                                    lineHeight: 1.35,
                                                                    color: lineOverride?.romajiCustom
                                                                        ? '#7df9ff'
                                                                        : hoveredRomajiLineIdx === idx
                                                                            ? 'var(--n-ffffff)'
                                                                            : (mergedEnriched?.romaji ? 'var(--n-a1a1aa)' : 'var(--n-666666)'),
                                                                    textDecoration: 'none',
                                                                    cursor: 'pointer',
                                                                    textAlign: 'left',
                                                                    transition: 'background-color 0.15s, border-color 0.15s, color 0.15s',
                                                                }}
                                                            >
                                                                {mergedEnriched?.romaji || t('lyrics.editor.pronunciation.addRomaji', {
                                                                    defaultValue: '+ 羅馬字',
                                                                })}
                                                            </button>
                                                        )
                                                    )}
                                                </div>

                                                {multiSelect ? (
                                                    <SelectActions
                                                        visible={hoveredLineIndex === idx}
                                                        onSelectAbove={() => setSelectedIds((prev) => selectThrough(lines, prev, idx, 'above'))}
                                                        onSelectBelow={() => setSelectedIds((prev) => selectThrough(lines, prev, idx, 'below'))}
                                                    />
                                                ) : (
                                                <RowActions
                                                    visible={hoveredLineIndex === idx}
                                                    timed={line.timeSeconds !== null}
                                                    hasOverride={hasLineOverride}
                                                    deleteArmed={deleteConfirmLineId === line.id}
                                                    onPlayFromHere={() => playFromLine(idx)}
                                                    onSetToNow={() => updateLineTime(idx, currentTime)}
                                                    onEditText={() => startTextEdit(idx)}
                                                    onAddBelow={() => handleInsertLineBelow(idx)}
                                                    onDelete={() => armOrDeleteLine(idx)}
                                                    onResetReadings={() => resetLinePronunciationOverride(idx)}
                                                />
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                                {reviewLeft.below > 0 && (
                                    <ReviewPill direction="down" count={reviewLeft.below} onClick={() => goToLine(nearestMarked(markedLines, shownRows[1], 1))} />
                                )}
                            </div>
                        )}
                    </div>

                    {showWaveform && !multiSelect && smartAlignStep === 0 && selectedSongId && !isEmptySong && (
                        <WaveformStrip
                            songId={selectedSongId}
                            trimStart={selectedSong.trimStart ?? 0}
                            trimEnd={selectedSong.trimEnd}
                            currentTime={currentTime}
                            lines={lines}
                            focusIndex={focusIndex}
                            onSeek={onSeek}
                            onSetLineTime={(index, time) => updateLineTime(index, time)}
                            tapPreview={tapMode && lines[tapIndex] && lines[tapIndex].timeSeconds === null
                                ? { index: tapIndex, text: lines[tapIndex].text, color: TAP_TARGET_COLOR }
                                : null}
                        />
                    )}

                    <div style={{ position: 'relative', flexShrink: 0 }}>
                    {smartAlignPaneOpen && selectedSong && (
                        <div style={{ position: 'absolute', bottom: 'calc(100% + 12px)', right: 0, zIndex: 900 }}>
                            <SmartAlignPane
                                song={selectedSong}
                                sungCount={lines.filter((l) => l.text.trim()).length}
                                timedSungCount={lines.filter((l) => l.text.trim() && l.timeSeconds !== null).length}
                                timedCount={lines.filter((l) => l.timeSeconds !== null).length}
                                dirty={isDirtyInternal}
                                job={smart.job}
                                defaultQuality={separationQuality}
                                finding={findingLyrics}
                                onRun={runSmartLyrics}
                                onFindLyrics={() => void handleFindLyrics()}
                                onCancelJob={(jobId) => void window.khelper?.lyricsAlign.cancel(jobId)}
                                onClose={() => setSmartAlignPaneOpen(false)}
                                onManual={() => {
                                    setSmartAlignPaneOpen(false);
                                    startSmartAlign();
                                }}
                            />
                        </div>
                    )}
                    {multiSelect && (
                        <div style={{ position: 'absolute', bottom: 'calc(100% + 12px)', left: 0, right: 0, display: 'flex', justifyContent: 'center', pointerEvents: 'none', zIndex: 900 }}>
                            <MultiSelectBadge
                                count={lines.filter((l) => selectedIds.has(l.id)).length}
                                total={lines.length}
                                onSelectAll={() => setSelectedIds(new Set(lines.map((l) => l.id)))}
                                onDeselectAll={() => setSelectedIds(new Set())}
                                onDone={toggleMultiSelect}
                            />
                        </div>
                    )}
                    <EditorBottomBar
                        currentTime={currentTime}
                        tapMode={tapMode}
                        onToggleTapMode={() => setTapMode((p) => !p)}
                        canTap={Boolean(selectedSong)}
                        onTap={handleTap}
                        smartAlignStep={smartAlignStep}
                        canSmartAlign={Boolean(selectedSong)}
                        onStartSmartAlign={() => setSmartAlignPaneOpen((open) => !open)}
                        smartAlignOpen={smartAlignPaneOpen}
                        onConfirmSmartAlign={smartAlignStep === 1 ? confirmSmartAlignStep1 : confirmSmartAlignStep2}
                        onCancelSmartAlign={cancelSmartAlign}
                        showWaveform={showWaveform}
                        onToggleWaveform={() => {
                            const next = !showWaveform;
                            waveformShownThisSession = next;
                            setShowWaveform(next);
                            if (next) {
                                trackLyricsAction('waveform_used');
                            }
                        }}
                        locked={multiSelect}
                    />
                    </div>

                    {errorMessage && <div style={{ color: 'var(--danger-text)', fontSize: '13px' }}>{errorMessage}</div>}
                </div>
            )}

            {/* Unsaved Changes Modal */}
            {(pendingView || pendingSongId || pendingContinue) && (
                <div className="kh-backdrop"
                    onClick={cancelPendingAction} // Click outside to cancel
                    style={{
                        position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
                        background: 'rgba(0,0,0,0.7)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center'
                    }}
                >
                    <div className="kh-dialog"
                        onClick={(e) => e.stopPropagation()} // Prevent closing when clicking content
                        style={{
                            background: 'var(--n-2a2a2a)', padding: '20px', borderRadius: '12px',
                            border: '1px solid var(--n-444444)',
                            minWidth: '320px', // Reduced width
                            maxWidth: '90vw',
                            boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                            position: 'relative'
                        }}
                    >
                        {/* Cross Button */}
                        <button
                            onClick={cancelPendingAction}
                            style={{
                                position: 'absolute', top: '12px', right: '12px',
                                background: 'transparent', border: 'none', color: 'var(--n-888888)',
                                fontSize: '16px', cursor: 'pointer', padding: '4px'
                            }}
                        >
                            ✕
                        </button>

                        <h3 style={{ margin: '0 0 12px', color: 'var(--n-ffffff)', fontSize: '16px' }}>{t('lyrics.editor.unsaved.title')}</h3>
                        <p style={{ color: 'var(--n-aaaaaa)', marginBottom: '20px', fontSize: '13px' }}>
                            {pendingContinue?.kind === 'editSong'
                                ? t('lyrics.editor.unsaved.editSongMessage')
                                : (pendingSongId || pendingContinue)
                                    ? t('lyrics.editor.unsaved.switchSongMessage')
                                    : t('lyrics.editor.unsaved.leavePageMessage')}
                        </p>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {/* Left Aligned Cancel */}
                            <button
                                onClick={cancelPendingAction}
                                style={{
                                    padding: '6px 12px', background: 'transparent', border: '1px solid var(--n-555555)',
                                    color: 'var(--n-cccccc)', borderRadius: '6px', cursor: 'pointer', fontSize: '13px',
                                    marginRight: 'auto' // Push other buttons to right
                                }}
                            >
                                {t('common.cancel')}
                            </button>

                            <button
                                onClick={() => {
                                    if (pendingContinue) {
                                        // Player switch or Edit Song - reload the saved lyrics, then continue
                                        const { run } = pendingContinue;
                                        setPendingContinue(null);
                                        void discardEdits().then(run);
                                    } else if (pendingSongId) {
                                        // Internal Switch - Don't Save
                                        setIsDirtyInternal(false); // Reset dirty so interceptor doesn't block again
                                        // Wait a tick for state update
                                        setTimeout(() => performSongSelection(pendingSongId), 0);
                                    } else {
                                        // External Navigation
                                        onConfirmLeave(); // App.tsx handles clearing dirty
                                    }
                                }}
                                className="kh-btn kh-btn-danger"
                                style={{
                                    padding: '6px 12px', border: 'none',
                                    cursor: 'pointer', fontSize: '13px'
                                }}
                            >
                                {t('lyrics.editor.unsaved.discard')}
                            </button>
                            <button
                                disabled={savingLrc}
                                onClick={() => {
                                    void handleSaveLrc().then((saved) => {
                                        if (!saved) return;
                                        if (pendingContinue) {
                                            // Player switch or Edit Song - Save Done
                                            setPendingContinue(null);
                                            pendingContinue.run();
                                        } else if (pendingSongId) {
                                            // Internal Switch - Save Done
                                            setIsDirtyInternal(false);
                                            setTimeout(() => performSongSelection(pendingSongId), 0);
                                        } else {
                                            // External Navigation
                                            onConfirmLeave();
                                        }
                                    });
                                }}
                                className="kh-btn kh-btn-primary"
                                style={{
                                    padding: '6px 12px', border: 'none',
                                    cursor: 'pointer', fontWeight: 600, fontSize: '13px'
                                }}
                            >
                                {t('lyrics.editor.unsaved.saveAndContinue')}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {showSearchPane && selectedSong && (
                <LyricsSearchPane
                    isOpen={showSearchPane}
                    onClose={() => setShowSearchPane(false)}
                    onBack={searchFromRawPane ? () => { setShowSearchPane(false); setRawPaneOpen(true); } : undefined}
                    song={{ title: selectedSong.title, artist: selectedSong.artist, duration: selectedSong.duration }}
                    onSelect={(content, type) => {
                        handleLyricsImport(content, type);
                        smart.picked();
                    }}
                    mode="overlay"
                />
            )}

            {rawPaneOpen && selectedSong && (
                <RawTextPane
                    text={rawTextDraft}
                    onChange={setRawTextDraft}
                    onClose={closeRawPane}
                    onImport={handleLyricsImport}
                    onSearch={() => {
                        closeRawPane();
                        setSearchFromRawPane(true);
                        setShowSearchPane(true);
                    }}
                    onRemoveBlank={handleClearEmptyLines}
                    saveNote={rawAutosaves
                        ? (savingRaw || rawTextDraft !== lastSavedRawText ? t('lyrics.editor.saving') : t('lyrics.editor.rawPane.savedAutomatically'))
                        : t('lyrics.editor.rawPane.savedWithSave')}
                />
            )}

            {smart.prompt && (
                <LyricsAlignDownloadPrompt bytes={smart.prompt.bytes} onDownload={smart.confirmPrompt} onCancel={smart.cancelPrompt} />
            )}

            {showEditSongDialog && selectedSong && (
                <EditSongDialog
                    song={selectedSong}
                    onClose={async () => {
                        setShowEditSongDialog(false);
                        const list = (await loadAllSongs()).filter((s) => s.type !== 'BGM');
                        setSongs(list);
                        const updated = list.find((s) => s.id === selectedSong.id);
                        // Only a new trim start rewrites the LRC (its times shift); otherwise keep the editor as it is,
                        // undo history included.
                        if (updated && (updated.trimStart ?? 0) !== (selectedSong.trimStart ?? 0)) {
                            await loadLyricsForSong(updated);
                        }
                    }}
                />
            )}
        </div>
    );
};

export default LyricEditorView;
