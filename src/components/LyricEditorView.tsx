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
import { getAudioStatusLabel, getLyricsStatusLabel, getSongTypeLabel } from '../i18n/domainLabels';

import FitText from './FitText';
import LyricsSearchPane from './LyricsSearchPane';

import TapModeIcon from '../assets/icons/tap_mode.svg';
import SaveLrcIcon from '../assets/icons/save_lrc.svg';
import SmartAlignIcon from '../assets/icons/SmartAlign.svg';
import PlayIcon from '../assets/icons/play.svg';
import AddIcon from '../assets/icons/add.svg';
import DeleteIcon from '../assets/icons/delete.svg';
import EditIcon from '../assets/icons/edit.svg';
import EditSongDialog from './EditSongDialog';
import NoticeStrip from './lyricEditor/NoticeStrip';
import { useEditHistory, type EditorDoc } from './lyricEditor/editHistory';
import { applyTextByContent, dropRemovedOverrides } from './lyricEditor/applyTextByContent';
import { formatLineTime, parseTimeInput } from './lyricEditor/timeInput';
import { findOutOfOrder, sortLinesByTime } from './lyricEditor/lineTiming';
import { useUserData } from '../contexts/UserDataContext';
import { acceleratorFromKeyboardEvent, HOTKEY_ACTIONS, normalizeAccelerator } from '../../shared/hotkeys';

const SearchIcon = (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="11" cy="11" r="8"></circle>
        <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
    </svg>
);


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
    const trackLyricsAction = useCallback((action: 'raw_save' | 'lrc_save' | 'tap_sync' | 'smart_align') => {
        void window.khelper?.analytics.track({ type: 'Feature.LyricsActionUsed', action });
    }, []);
    const [songs, setSongs] = useState<SongMeta[]>([]);
    const [loadingSongs, setLoadingSongs] = useState(false);
    const [loadingLyrics, setLoadingLyrics] = useState(false);
    const [selectedSongId, setSelectedSongId] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [rawTextDraft, setRawTextDraft] = useState('');
    const [lastSavedRawText, setLastSavedRawText] = useState('');
    const [tapIndex, setTapIndex] = useState(0);
    const [tapMode, setTapMode] = useState(true);

    const [headerTitle, setHeaderTitle] = useState('');
    const headerTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const [showSearchPane, setShowSearchPane] = useState(false);

    // Smart Align State
    const [smartAlignStep, setSmartAlignStep] = useState<0 | 1 | 2>(0);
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
    const { commit, amend, reset: resetHistory, undo, redo } = editHistory;
    const lines = editHistory.doc.lines;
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
    const outOfOrderWarnedRef = useRef(false);

    // Dirty Check Effect
    useEffect(() => {
        const currentSnapshot = JSON.stringify(lines.map(l => ({ text: l.text, timeSeconds: l.timeSeconds })));
        const currentOverridesSnapshot = serializeOverridesSnapshot(pronunciationOverrides);
        const isDirty = (
            currentSnapshot !== originalLinesSnapshot
            || currentOverridesSnapshot !== originalPronunciationSnapshot
        );
        setIsDirty(isDirty);
        setIsDirtyInternal(isDirty);
    }, [lines, originalLinesSnapshot, pronunciationOverrides, originalPronunciationSnapshot, setIsDirty]);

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

    const showTempMessage = useCallback((msg: string) => {
        if (headerTimeoutRef.current) clearTimeout(headerTimeoutRef.current);
        setHeaderTitle(msg);
        headerTimeoutRef.current = setTimeout(() => {
            setHeaderTitle('');
        }, 3000);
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
            const firstUntimed = nextLines.findIndex((l) => l.timeSeconds === null);
            setTapIndex(firstUntimed === -1 ? nextLines.length : firstUntimed);
            setClickedIndex(null);
            outOfOrderWarnedRef.current = false;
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
    }, [t, updateSongMetaInList, showTempMessage, resetHistory]);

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

    const applyDraftToLines = useCallback(() => {
        applyText(rawTextDraft, t('lyrics.editor.messages.appliedText'));
    }, [applyText, rawTextDraft, t]);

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
        if (tapIndex === 0) {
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

    // Undo/redo select the first changed line; undoing a tap puts the tap cursor back on that line.
    const stepHistory = useCallback((direction: 'undo' | 'redo') => {
        const changed = direction === 'undo' ? undo() : redo();
        if (changed === null) return;
        setEditingTarget(null);
        if (changed < 0) return;
        if (tapMode && direction === 'undo') setTapIndex(changed);
        setClickedIndex(changed);
        scrollToLine(changed);
    }, [undo, redo, tapMode, scrollToLine]);

    // Editor keys. Inactive while typing, during Smart Align or a prompt, and for keys bound as app hotkeys.
    const { hotkeys } = useUserData();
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
                case 'KeyJ':
                    if (!tapMode) return;
                    event.preventDefault();
                    handleTap();
                    return;
                case 'ArrowUp':
                case 'ArrowDown':
                    event.preventDefault();
                    moveFocus(event.code === 'ArrowUp' ? -1 : 1);
                    return;
                case 'BracketLeft':
                case 'BracketRight': {
                    if (focusIndex < 0) return;
                    event.preventDefault();
                    const step = event.shiftKey ? 0.01 : 0.05;
                    adjustLineTime(focusIndex, event.code === 'BracketLeft' ? -step : step);
                    return;
                }
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [editorKeysBlocked, hotkeys, stepHistory, tapMode, handleTap, moveFocus, focusIndex, adjustLineTime]);

    const orderFlags = useMemo(() => findOutOfOrder(lines), [lines]);
    const hasOutOfOrder = orderFlags.some(Boolean);
    const sortByTime = useCallback(() => {
        editLines((prev) => sortLinesByTime(prev));
    }, [editLines]);

    const handleResetAlignment = useCallback(() => {
        if (!window.confirm(t('lyrics.editor.confirmResetTimes'))) return;
        if (isPlaying) {
            onPlayPause();
        }
        onSeek(0);
        editLines((prev) => prev.map((line) => ({ ...line, timeSeconds: null })));
        setTapIndex(0);
        showTempMessage(t('lyrics.editor.messages.timesReset'));
    }, [isPlaying, onPlayPause, onSeek, showTempMessage, t, editLines]);

    const handleSaveRawLyrics = useCallback(async (isAuto = false) => {
        if (!selectedSongId) return;

        // Prevent background autosave from downgrading synced status in meta.json
        if (isAuto && selectedSong?.lyrics_status === 'synced') return;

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
    }, [rawTextDraft, lastSavedRawText, selectedSongId, updateSongMetaInList, selectedSong, t, trackLyricsAction]);

    // Auto-save effect
    useEffect(() => {
        if (!selectedSongId || !rawTextDraft || savingLrc) return;
        const timer = setTimeout(() => {
            handleSaveRawLyrics(true);
        }, 1000);
        return () => clearTimeout(timer);
    }, [rawTextDraft, selectedSongId, handleSaveRawLyrics, savingLrc]);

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
            if (hasTimed) {
                trackLyricsAction('lrc_save');
            }
            return true;
        } catch (err) {
            console.error('[Lyrics] Failed to save synced lyrics', err);
            setErrorMessage(t('lyrics.editor.errors.saveFailed'));
            return false;
        } finally {
            setSavingLrc(false);
        }
    }, [lines, pronunciationOverrides, selectedSong, selectedSongId, updateSongMetaInList, showTempMessage,
        t, trackLyricsAction, savingLrc, amend]);

    const handleLyricsImport = useCallback(async (content: string, type: 'lrc' | 'txt') => {
        if (!selectedSongId || !selectedSong) return;

        // Check if current song has lyrics
        const hasExistingLyrics = selectedSong.lyrics_status !== 'none' || lines.length > 1 || (lines.length === 1 && lines[0].text.trim().length > 0);

        if (hasExistingLyrics) {
            if (!window.confirm(t('lyrics.editor.confirmOverwrite'))) {
                return;
            }
        }

        try {
            setLoadingLyrics(true);
            let result;
            if (type === 'lrc') {
                result = await writeSyncedLyrics(selectedSongId, content);
                updateSongMetaInList({ ...result.meta, lyrics_status: 'synced' });
                showTempMessage(t('lyrics.editor.messages.importedLrc'));
            } else {
                result = await writeRawLyrics(selectedSongId, content);
                updateSongMetaInList({ ...result.meta, lyrics_status: 'text_only' });
                showTempMessage(t('lyrics.editor.messages.importedPlain'));
            }
            setShowSearchPane(false);

            // Reload lyrics
            await loadLyricsForSong(selectedSong);

        } catch (err) {
            console.error('[Lyrics] Failed to import lyrics', err);
            setErrorMessage(t('lyrics.editor.errors.importFailed'));
        } finally {
            setLoadingLyrics(false);
        }
    }, [selectedSongId, selectedSong, lines, updateSongMetaInList, showTempMessage, loadLyricsForSong, t]);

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


    const isRawChanged = rawTextDraft !== lastSavedRawText;
    const displayHeaderTitle = headerTitle || t('lyrics.editor.title');

    return (
        <div style={{ display: 'flex', height: '100%', overflow: 'hidden' }}>
            <div
                style={{
                    width: '180px',
                    borderRight: '1px solid #242424',
                    background: '#131313',
                    overflowY: 'auto',
                    padding: '12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                }}
            >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h2 style={{ margin: 0, color: '#fff', fontSize: '16px' }}>{t('lyrics.editor.songList')}</h2>
                    <span style={{ color: '#888', fontSize: '11px' }}>{loadingSongs ? '...' : `${songs.length}`}</span>
                </div>

                <input
                    type="text"
                    placeholder={t('common.search')}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    style={{
                        width: '100%',
                        padding: '6px 10px',
                        borderRadius: '6px',
                        border: '1px solid #333',
                        background: '#1a1a1a',
                        color: '#fff',
                        fontSize: '12px',
                        boxSizing: 'border-box',
                    }}
                />

                {songs.length === 0 ? (
                    <div style={{ color: '#777', fontSize: '12px' }}>{t('songList.empty')}</div>
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                        {songs
                            .filter(
                                (s) =>
                                    s.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
                                    (s.artist && s.artist.toLowerCase().includes(searchQuery.toLowerCase())),
                            )
                            .map((song) => {
                                const active = song.id === selectedSongId;
                                const lyricLabel = getLyricsStatusLabel(t, song.lyrics_status, true);
                                const songTypeLabel = getSongTypeLabel(t, song.type);
                                const artist = song.artist || t('songManagement.unknownArtist');
                                return (
                                    <div
                                        key={song.id}
                                        onClick={() => smartAlignStep === 0 && handleSelectSong(song)}
                                        style={{
                                            padding: '8px',
                                            borderRadius: '8px',
                                            background: active ? '#1f1f1f' : '#161616',
                                            border: active ? '1px solid var(--accent-color)' : '1px solid #222',
                                            cursor: smartAlignStep > 0 ? 'not-allowed' : 'pointer',
                                            overflow: 'hidden',
                                            opacity: smartAlignStep > 0 && !active ? 0.3 : 1
                                        }}
                                    >
                                        <div
                                            title={song.title}
                                            style={{
                                                color: '#fff',
                                                fontWeight: 700,
                                                marginBottom: '2px',
                                                fontSize: '13px',
                                                whiteSpace: 'nowrap',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis'
                                            }}
                                        >
                                            {song.title}
                                        </div>
                                        <div
                                            title={`${artist} ・ ${songTypeLabel}`}
                                            style={{
                                                color: '#aaa',
                                                fontSize: '11px',
                                                marginBottom: '4px',
                                                whiteSpace: 'nowrap',
                                                overflow: 'hidden',
                                                textOverflow: 'ellipsis'
                                            }}
                                        >
                                            {artist} ・ {songTypeLabel}
                                        </div>
                                        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', fontSize: '11px', color: '#888', whiteSpace: 'nowrap', overflow: 'hidden' }}>
                                            <span>{getAudioStatusLabel(t, song.audio_status)}</span>
                                            <span>| {lyricLabel}</span>
                                        </div>
                                    </div>
                                );
                            })}
                    </div>
                )}
            </div>

            {/* Main Content Area */}
            {!selectedSong ? (
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#555', fontSize: '14px' }}>
                    {t('lyrics.editor.selectSong')}
                </div>
            ) : (
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', padding: '15px', gap: '10px' }}>

                    {/* Main Content Grid with 2 Columns */}
                    <div
                        style={{
                            display: 'grid',
                            gridTemplateColumns: '260px 1fr',
                            gap: '16px',
                            height: '230px', // Fixed height restored to ensure gap
                            flexShrink: 0,
                        }}
                    >
                        {/* Left Column: Header Info + Alignment Control */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', height: '100%' }}>
                            {/* Header Info */}
                            <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', minHeight: '50px' }}>
                                <div style={{ fontSize: '12px', transition: 'color 0.2s', color: headerTitle ? 'var(--accent-color)' : '#999' }}>
                                    {displayHeaderTitle}
                                </div>
                                <div
                                    title={selectedSong.title}
                                    style={{
                                        color: '#fff',
                                        fontSize: '18px',
                                        fontWeight: 800,
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '4px',
                                        width: '100%' // Ensure full width
                                    }}
                                >
                                    <div style={{
                                        whiteSpace: 'nowrap',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        flex: 1, // Take remaining space
                                        minWidth: 0 // Allow shrinking below content size
                                    }}>
                                        {selectedSong.title}
                                    </div>
                                    <button
                                        onClick={() => setShowSearchPane(true)}
                                        title={t('lyrics.search.title')}
                                        style={{
                                            flexShrink: 0, // Prevent shrinking
                                            background: 'transparent',
                                            border: 'none',
                                            color: smartAlignStep > 0 ? '#555' : 'var(--accent-color)',
                                            cursor: smartAlignStep > 0 ? 'not-allowed' : 'pointer',
                                            padding: '4px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            opacity: 0.7,
                                            transition: 'opacity 0.2s',
                                        }}
                                        onMouseEnter={(e) => e.currentTarget.style.opacity = '1'}
                                        onMouseLeave={(e) => e.currentTarget.style.opacity = '0.7'}
                                    >
                                        {SearchIcon}
                                    </button>
                                </div>
                                <div
                                    title={`${selectedSong.artist || t('songManagement.unknownArtist')} ・ ${selectedSong.type ? getSongTypeLabel(t, selectedSong.type) : '-'}`}
                                    style={{
                                        color: '#aaa',
                                        fontSize: '12px',
                                        marginTop: '2px',
                                        whiteSpace: 'nowrap',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis'
                                    }}
                                >
                                    {selectedSong.artist || t('songManagement.unknownArtist')} ・ {selectedSong.type ? getSongTypeLabel(t, selectedSong.type) : '-'}
                                </div>
                                <div style={{ color: '#aaa', fontSize: '12px', marginTop: '2px' }}>
                                    {getLyricsStatusLabel(t, selectedSong.lyrics_status, true)}
                                </div>
                            </div>

                            {/* Alignment Control / Smart Align Header */}
                            {smartAlignStep > 0 ? (
                                <div style={{ background: '#1e1e1e', borderRadius: '12px', border: '1px solid var(--accent-color)', padding: '12px', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                                    <div style={{ color: 'var(--accent-color)', fontWeight: 700, marginBottom: '8px', fontSize: '16px' }}>
                                        {smartAlignStep === 1 ? t('lyrics.editor.smartAlign.startTitle') : t('lyrics.editor.smartAlign.endTitle')}
                                    </div>
                                    <div style={{ color: '#ccc', fontSize: '13px', lineHeight: 1.5 }}>
                                        {smartAlignStep === 1
                                            ? t('lyrics.editor.smartAlign.startDescription')
                                            : t('lyrics.editor.smartAlign.endDescription')}
                                    </div>
                                </div>
                            ) : (
                                /* Alignment Control */
                                <div style={{ background: '#141414', borderRadius: '12px', border: '1px solid #222', padding: '12px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', flex: 1 }}>
                                    <div>
                                        <div style={{ color: '#fff', fontWeight: 700, marginBottom: '4px' }}>{t('lyrics.editor.alignControls')}</div>
                                        <div style={{ color: '#888', fontSize: '12px', lineHeight: 1.4 }}>
                                            {t('lyrics.editor.alignDescription')}
                                        </div>
                                    </div>

                                    <button
                                        onClick={handleResetAlignment}
                                        style={{
                                            width: '100%',
                                            padding: '4px 0',
                                            background: '#3a1a1a',
                                            color: '#ff6b6b',
                                            border: '1px solid #5a2a2a',
                                            borderRadius: '6px',
                                            cursor: 'pointer',
                                            fontSize: '12px',
                                            marginTop: '8px'
                                        }}
                                    >
                                        {t('lyrics.editor.resetAllTimes')}
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* Right Column: Raw Text Block (Full Height) */}
                        <div style={{ background: '#141414', borderRadius: '12px', border: '1px solid #222', padding: '12px', display: 'flex', flexDirection: 'column' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <div style={{ color: '#fff', fontWeight: 700 }}>{t('lyrics.editor.lyricsText')}</div>
                                    {/* Auto-save Badge */}
                                    <div style={{
                                        fontSize: '10px',
                                        padding: '2px 6px',
                                        borderRadius: '4px',
                                        background: (savingRaw || isRawChanged) ? '#3a2a1a' : '#1a2a1a',
                                        color: (savingRaw || isRawChanged) ? '#ffcc00' : '#4caf50',
                                        border: `1px solid ${(savingRaw || isRawChanged) ? '#5a4a2a' : '#2a3a2a'}`
                                    }}>
                                        {(savingRaw || isRawChanged) ? t('lyrics.editor.saving') : t('lyrics.editor.saved')}
                                    </div>
                                </div>
                                <div style={{ display: 'flex', gap: '8px' }}>
                                    <button
                                        onClick={handleClearEmptyLines}
                                        style={{
                                            padding: '4px 8px',
                                            background: '#2a2a2a',
                                            color: '#aaa',
                                            border: '1px solid #333',
                                            borderRadius: '6px',
                                            cursor: 'pointer',
                                            fontSize: '12px',
                                        }}
                                    >
                                        {t('lyrics.editor.clearBlank')}
                                    </button>
                                    <button
                                        onClick={applyDraftToLines}
                                        style={{
                                            padding: '4px 10px',
                                            background: '#2a2a2a',
                                            color: '#fff',
                                            border: '1px solid #333',
                                            borderRadius: '6px',
                                            cursor: 'pointer',
                                            fontSize: '12px',
                                        }}
                                    >
                                        {t('lyrics.editor.apply')}
                                    </button>
                                </div>
                            </div>
                            <textarea
                                value={rawTextDraft}
                                onChange={(e) => setRawTextDraft(e.target.value)}
                                placeholder={t('lyrics.editor.lyricsPlaceholder')}
                                style={{
                                    flex: 1,
                                    width: '100%',
                                    background: '#0f0f0f',
                                    border: '1px solid #222',
                                    color: '#fff',
                                    borderRadius: '8px',
                                    padding: '8px',
                                    resize: 'none',
                                    fontSize: '13px',
                                    lineHeight: 1.5,
                                    boxSizing: 'border-box',
                                    opacity: smartAlignStep > 0 ? 0.5 : 1,
                                    pointerEvents: smartAlignStep > 0 ? 'none' : 'auto'
                                }}
                            />
                        </div>
                    </div>

                    {hasOutOfOrder && smartAlignStep === 0 && (
                        <NoticeStrip
                            message={t('lyrics.editor.timing.outOfOrder')}
                            actionLabel={t('lyrics.editor.timing.sortByTime')}
                            onAction={sortByTime}
                        />
                    )}

                    {/* Lyric Lines List */}
                    <div
                        style={{
                            flex: 1,
                            background: '#0f0f0f',
                            borderRadius: '12px',
                            border: '1px solid #1f1f1f',
                            padding: '12px',
                            overflowY: 'auto',
                        }}
                    >
                        {loadingLyrics ? (
                            <div style={{ color: '#b3b3b3' }}>{t('lyrics.editor.loadingLyrics')}</div>
                        ) : lines.length === 0 ? (
                            <div style={{ color: '#777' }}>{t('lyrics.editor.noLyricsHelp')}</div>
                        ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>

                                {lines.map((line, idx) => {
                                    const isCurrent = idx === currentLineIndex;
                                    const isNextTap = idx === tapIndex && tapMode;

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
                                                    background: '#2a2a2a',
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
                                                    style={{
                                                        width: '48px', height: '48px', borderRadius: '50%',
                                                        background: 'var(--accent-color)', border: 'none',
                                                        color: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                                        cursor: 'pointer'
                                                    }}
                                                >
                                                    <img src={PlayIcon} alt="Play" style={{ width: '18px', height: '18px', filter: 'brightness(0)' }} />
                                                </button>

                                                {/* Text and Time Controls */}
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                                    <div style={{ color: '#fff', fontSize: '16px', fontWeight: 700 }}>{line.text}</div>
                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                        <button
                                                            onClick={() => adjustLineTime(idx, -0.1)}
                                                            style={{ padding: '4px 10px', background: '#333', border: '1px solid #444', color: '#fff', borderRadius: '6px', cursor: 'pointer' }}
                                                        >
                                                            -0.1s
                                                        </button>
                                                        <button
                                                            onClick={() => updateLineTime(idx, currentTime)}
                                                            style={{ padding: '4px 12px', background: 'var(--accent-color)', border: 'none', color: '#000', borderRadius: '6px', cursor: 'pointer', fontWeight: 600 }}
                                                        >
                                                            {t('lyrics.editor.setToCurrentTime')}
                                                        </button>
                                                        <button
                                                            onClick={() => adjustLineTime(idx, 0.1)}
                                                            style={{ padding: '4px 10px', background: '#333', border: '1px solid #444', color: '#fff', borderRadius: '6px', cursor: 'pointer' }}
                                                        >
                                                            +0.1s
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* Time Display */}
                                                <div style={{ fontSize: '20px', fontFamily: 'monospace', color: '#fff', fontWeight: 700 }}>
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
                                                // A click focuses the line and, in tap mode, moves the tap cursor here.
                                                setClickedIndex(idx);
                                                if (tapMode) setTapIndex(idx);
                                                if (line.timeSeconds !== null) {
                                                    onSeek(line.timeSeconds);
                                                }
                                            }}
                                            style={{
                                                display: 'grid',
                                                gridTemplateColumns: '140px 1fr', // Reverted to 2 columns
                                                gap: '12px',
                                                padding: '10px 12px',
                                                borderRadius: '10px',
                                                background: isCurrent ? '#1e1e1e' : '#151515',
                                                border: isCurrent ? '1px solid var(--accent-color)' : '1px solid #1f1f1f',
                                                boxShadow: idx === focusIndex ? 'inset 3px 0 0 var(--accent-color)' : undefined,
                                                cursor: (line.timeSeconds !== null && smartAlignStep === 0) ? 'pointer' : 'default',
                                                opacity: isDimmed ? 0.2 : 1,
                                                pointerEvents: isDimmed ? 'none' : 'auto',
                                                transition: 'opacity 0.3s, background-color 0.25s, border-color 0.25s'
                                            }}
                                        >
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#fff' }}>
                                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px' }}>
                                                    <input
                                                        type="text"
                                                        defaultValue={formatLineTime(line.timeSeconds)}
                                                        key={line.timeSeconds} // Force re-render on time change
                                                        data-no-seek="true"
                                                        title={orderFlags[idx]
                                                            ? t(`lyrics.editor.timing.${orderFlags[idx]}`)
                                                            : t('lyrics.editor.timing.inputHint')}
                                                        onBlur={(e) => {
                                                            const original = formatLineTime(line.timeSeconds);
                                                            const val = e.target.value.trim();
                                                            if (val === original) return;
                                                            // Digits fill from the right ("1234" → 00:12.34); past the song end is rejected.
                                                            const newTime = parseTimeInput(val);
                                                            if (newTime !== null && newTime <= duration) {
                                                                updateLineTime(idx, newTime);
                                                            } else {
                                                                e.target.value = original;
                                                            }
                                                        }}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter') e.currentTarget.blur();
                                                            if (e.key === 'Escape') {
                                                                e.currentTarget.value = formatLineTime(line.timeSeconds);
                                                                e.currentTarget.blur();
                                                            }
                                                        }}
                                                        style={{
                                                            width: '80px', background: 'transparent',
                                                            border: orderFlags[idx] ? '1px solid #ff6b6b' : '1px solid #333',
                                                            color: orderFlags[idx] ? '#ff6b6b' : '#fff',
                                                            borderRadius: '4px', padding: '2px 4px', fontFamily: 'monospace', fontSize: '12px',
                                                            textAlign: 'center'
                                                        }}
                                                    />
                                                    <button
                                                        onClick={() => updateLineTime(idx, currentTime)}
                                                        style={{
                                                            padding: '2px 6px', background: '#2a2a2a', color: '#fff', border: '1px solid #333',
                                                            borderRadius: '4px', cursor: 'pointer', fontSize: '10px', width: '100%'
                                                        }}
                                                        title={t('lyrics.editor.applyCurrentTimeTitle')}
                                                    >
                                                        {t('lyrics.editor.applyCurrentTime')}
                                                    </button>
                                                </div>
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>

                                                    <button
                                                        onClick={() => adjustLineTime(idx, -0.05)}
                                                        disabled={line.timeSeconds === null}
                                                        style={{
                                                            padding: '4px 6px',
                                                            background: '#262626',
                                                            color: '#fff',
                                                            border: '1px solid #333',
                                                            borderRadius: '6px',
                                                            cursor: line.timeSeconds === null ? 'not-allowed' : 'pointer',
                                                            fontSize: '12px',
                                                        }}
                                                    >
                                                        {t('lyrics.editor.earlier')}
                                                    </button>
                                                    <button
                                                        onClick={() => adjustLineTime(idx, 0.05)}
                                                        disabled={line.timeSeconds === null}
                                                        style={{
                                                            padding: '4px 6px',
                                                            background: '#262626',
                                                            color: '#fff',
                                                            border: '1px solid #333',
                                                            borderRadius: '6px',
                                                            cursor: line.timeSeconds === null ? 'not-allowed' : 'pointer',
                                                            fontSize: '12px',
                                                        }}
                                                    >
                                                        {t('lyrics.editor.later')}
                                                    </button>
                                                </div>
                                            </div>
                                            <div
                                                style={{
                                                    minWidth: 0,
                                                    minHeight: '54px',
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
                                                                background: '#101014',
                                                                color: '#fff',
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
                                                                                            color: '#fff',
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
                                                                                                : (isChipHovered ? '#ffffff' : '#b4b4be'),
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
                                                                                    color: isCurrent ? '#ffffff' : '#e4e4e7',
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
                                                                            ? (isCurrent ? '#ffffff' : '#e4e4e7')
                                                                            : '#555555',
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
                                                                    color: '#fff',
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
                                                                            ? '#ffffff'
                                                                            : (mergedEnriched?.romaji ? '#a1a1aa' : '#666'),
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

                                                    {isNextTap && (
                                                        <div style={{ color: '#f0c36b', fontSize: '12px', marginTop: '2px' }}>
                                                            {t('lyrics.editor.nextTapLine')}
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Right-Side Row Action Cluster */}
                                                <div
                                                    style={{
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        gap: '6px',
                                                        flexShrink: 0,
                                                    }}
                                                >
                                                    {hasLineOverride && (
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                resetLinePronunciationOverride(idx);
                                                            }}
                                                            title={t('lyrics.editor.pronunciation.resetLine', {
                                                                defaultValue: '重設此行讀音為自動產生',
                                                            })}
                                                            style={{
                                                                padding: '4px 7px',
                                                                background: 'rgba(0, 229, 255, 0.12)',
                                                                border: '1px solid rgba(0, 229, 255, 0.35)',
                                                                color: '#7df9ff',
                                                                borderRadius: '5px',
                                                                cursor: 'pointer',
                                                                fontSize: '12px',
                                                                fontWeight: 600,
                                                                lineHeight: 1,
                                                            }}
                                                        >
                                                            ↺
                                                        </button>
                                                    )}

                                                    <div
                                                        style={{
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: '4px',
                                                            opacity: hoveredLineIndex === idx || deleteConfirmLineId === line.id ? 1 : 0,
                                                            pointerEvents: hoveredLineIndex === idx || deleteConfirmLineId === line.id ? 'auto' : 'none',
                                                            transition: 'opacity 0.2s',
                                                        }}
                                                    >
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                setEditingTarget({
                                                                    kind: 'text',
                                                                    lineIdx: idx,
                                                                    lineId: line.id,
                                                                    originalText: line.text,
                                                                });
                                                                setEditingDraft(line.text);
                                                            }}
                                                            style={{
                                                                padding: '4px',
                                                                background: 'transparent',
                                                                border: 'none',
                                                                cursor: 'pointer',
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                borderRadius: '4px',
                                                                opacity: 0.75,
                                                            }}
                                                            onMouseEnter={(e) => (e.currentTarget.style.opacity = '1')}
                                                            onMouseLeave={(e) => (e.currentTarget.style.opacity = '0.75')}
                                                            title={t('lyrics.editor.editLineText', { defaultValue: '編輯此行歌詞' })}
                                                        >
                                                            <img src={EditIcon} style={{ width: '15px', height: '15px' }} />
                                                        </button>

                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleInsertLineBelow(idx);
                                                            }}
                                                            style={{
                                                                padding: '4px', background: 'transparent', border: 'none', cursor: 'pointer',
                                                                display: 'flex', alignItems: 'center',
                                                                borderRadius: '4px',
                                                                transition: 'opacity 0.2s',
                                                                opacity: 0.6 // Initial opacity
                                                            }}
                                                            onMouseEnter={(e) => e.currentTarget.style.opacity = '1'}
                                                            onMouseLeave={(e) => e.currentTarget.style.opacity = '0.6'}
                                                            title={t('lyrics.editor.addLineBelow')}
                                                        >
                                                            <img src={AddIcon} style={{ width: '16px', height: '16px' }} />
                                                        </button>

                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                if (deleteConfirmLineId === line.id) {
                                                                    // Confirmed Delete
                                                                    handleDeleteLine(idx);
                                                                    setDeleteConfirmLineId(null);
                                                                    if (deleteConfirmTimeoutRef.current) clearTimeout(deleteConfirmTimeoutRef.current);
                                                                } else {
                                                                    // First Click
                                                                    setDeleteConfirmLineId(line.id);
                                                                    if (deleteConfirmTimeoutRef.current) clearTimeout(deleteConfirmTimeoutRef.current);
                                                                    deleteConfirmTimeoutRef.current = setTimeout(() => {
                                                                        setDeleteConfirmLineId(null);
                                                                    }, 3000); // 3s timeout
                                                                }
                                                            }}
                                                            style={{
                                                                padding: '4px 8px',
                                                                background: 'transparent', // No background change
                                                                border: 'none',
                                                                borderRadius: '4px',
                                                                cursor: 'pointer',
                                                                display: 'flex', alignItems: 'center',
                                                                color: deleteConfirmLineId === line.id ? '#ff4444' : '#ffffff', // White for trash icon, Red for text
                                                                fontSize: '12px',
                                                                fontWeight: 600,
                                                                transition: 'all 0.2s',
                                                                opacity: deleteConfirmLineId === line.id ? 1 : 0.6 // Full opacity for confirm, partial for trash
                                                            }}
                                                            onMouseEnter={(e) => {
                                                                e.currentTarget.style.opacity = '1';
                                                                if (deleteConfirmLineId === line.id) {
                                                                    e.currentTarget.style.color = '#ff6666'; // Brighter red
                                                                }
                                                            }}
                                                            onMouseLeave={(e) => {
                                                                e.currentTarget.style.opacity = deleteConfirmLineId === line.id ? '1' : '0.6';
                                                                if (deleteConfirmLineId === line.id) {
                                                                    e.currentTarget.style.color = '#ff4444'; // Normal red
                                                                }
                                                            }}
                                                            title={deleteConfirmLineId === line.id ? t('lyrics.editor.clickAgainDelete') : t('common.delete')}
                                                        >
                                                            {deleteConfirmLineId === line.id ? (
                                                                <span>{t('common.confirm')}?</span>
                                                            ) : (
                                                                <img src={DeleteIcon} style={{ width: '16px', height: '16px' }} />
                                                            )}
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Bottom Control Bar */}
                    <div
                        style={{
                            background: '#121212',
                            border: '1px solid #1f1f1f',
                            borderRadius: '12px',
                            padding: '8px 16px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '16px',
                            position: 'relative' // For absolute centering
                        }}
                    >
                        {/* Time Display & Quick Edit Song Button */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div style={{ color: '#fff', fontSize: '16px', fontFamily: 'monospace', fontWeight: 700, minWidth: '80px' }}>
                                {formatLineTime(currentTime)}
                            </div>
                            {selectedSong && (
                                <button
                                    onClick={() => {
                                        // Edit Song reloads the lyrics when it closes, so unsaved edits are settled first.
                                        if (isDirtyInternal) {
                                            setPendingContinue({ kind: 'editSong', run: () => setShowEditSongDialog(true) });
                                        } else {
                                            setShowEditSongDialog(true);
                                        }
                                    }}
                                    title={t('songManagement.editDetails', { defaultValue: 'Edit Song Details' })}
                                    style={{
                                        background: 'transparent',
                                        border: '1px solid #333',
                                        borderRadius: '8px',
                                        padding: '2px 10px',
                                        minWidth: '56px',
                                        color: '#aaa',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        transition: 'all 0.2s',
                                    }}
                                    onMouseEnter={(e) => {
                                        e.currentTarget.style.color = '#fff';
                                        e.currentTarget.style.borderColor = '#666';
                                    }}
                                    onMouseLeave={(e) => {
                                        e.currentTarget.style.color = '#aaa';
                                        e.currentTarget.style.borderColor = '#333';
                                    }}
                                >
                                    <img src={EditIcon} alt="" style={{ width: '20px', height: '20px' }} />
                                    <FitText
                                        text={t('lyrics.editor.editSong', { defaultValue: '編輯歌曲' })}
                                        baseFontSize={9}
                                        minFontSize={7}
                                        style={{
                                            fontWeight: 600,
                                            marginTop: '2px',
                                            lineHeight: 1,
                                            textAlign: 'center',
                                            width: '44px',
                                        }}
                                    />
                                </button>
                            )}
                        </div>

                        {/* Center: Tap Button / Smart Align Action */}
                        <div style={{
                            position: 'absolute',
                            left: '50%',
                            transform: 'translateX(-50%)',
                            display: 'flex',
                            alignItems: 'center'
                        }}>
                            {/* Toggle (Absolute relative to this centered container) - Hidden in Smart Align */}
                            {smartAlignStep === 0 && (
                                <div style={{
                                    position: 'absolute',
                                    right: '100%',
                                    top: '50%',
                                    transform: 'translateY(-50%)',
                                    paddingRight: '12px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '8px'
                                }}>
                                    <div
                                        onClick={() => setTapMode(p => !p)}
                                        style={{
                                            cursor: 'pointer',
                                            color: tapMode ? 'var(--accent-color)' : '#444',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            padding: '2px 6px',
                                            borderRadius: '8px',
                                            background: tapMode ? 'rgba(var(--accent-color-rgb), 0.1)' : 'transparent',
                                            transition: 'all 0.2s',
                                            border: tapMode ? '1px solid rgba(var(--accent-color-rgb), 0.3)' : '1px solid transparent',
                                            whiteSpace: 'nowrap'
                                        }}
                                        title={t('lyrics.editor.tapModeTitle')}
                                    >
                                        <img src={TapModeIcon} alt="Tap Mode" style={{ width: '20px', height: '20px', filter: tapMode ? 'none' : 'grayscale(100%) opacity(0.3)' }} />
                                        <span style={{ fontSize: '9px', fontWeight: 600, marginTop: '2px' }}>{t('lyrics.editor.tapMode')}</span>
                                    </div>
                                </div>
                            )}

                            {/* Smart Align Icon - Moved to Right of Tap Button */}
                            {smartAlignStep === 0 && lines.length > 1 && (
                                <div style={{
                                    position: 'absolute',
                                    left: '100%',
                                    top: '50%',
                                    transform: 'translateY(-50%)',
                                    paddingLeft: '12px',
                                }}>
                                    <button
                                        onClick={startSmartAlign}
                                        style={{
                                            background: 'transparent',
                                            border: '1px solid #333',
                                            borderRadius: '8px',
                                            padding: '2px 12px', /* Increased horizontal padding */
                                            minWidth: '60px', /* Minimum width to ensure text fits */
                                            color: '#aaa',
                                            cursor: 'pointer',
                                            display: 'flex',
                                            flexDirection: 'column',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            transition: 'all 0.2s',
                                        }}
                                        title={t('lyrics.editor.smartAlign.tooltip')}
                                        onMouseEnter={e => {
                                            e.currentTarget.style.color = '#fff';
                                            e.currentTarget.style.borderColor = '#666';
                                        }}
                                        onMouseLeave={e => {
                                            e.currentTarget.style.color = '#aaa';
                                            e.currentTarget.style.borderColor = '#333';
                                        }}
                                    >
                                        <img src={SmartAlignIcon} alt="Smart Align" style={{ width: '20px', height: '20px' }} />
                                        <FitText
                                            text={t('lyrics.editor.smartAlign.label')}
                                            baseFontSize={9}
                                            minFontSize={7}
                                            style={{
                                                fontWeight: 600,
                                                marginTop: '2px',
                                                lineHeight: 1,
                                                textAlign: 'center',
                                                width: '42px',
                                            }}
                                        />
                                    </button>
                                </div>
                            )}

                            {/* Big Action Button */}
                            {smartAlignStep === 0 ? (
                                <button
                                    onClick={handleTap}
                                    disabled={!tapMode || !selectedSong}
                                    style={{
                                        padding: '8px 32px',
                                        background: tapMode ? 'var(--accent-color)' : '#333',
                                        color: tapMode ? '#000' : '#888',
                                        border: 'none',
                                        borderRadius: '8px',
                                        fontSize: '14px',
                                        fontWeight: 800,
                                        cursor: tapMode ? 'pointer' : 'not-allowed',
                                        transition: 'transform 0.1s',
                                        opacity: tapMode ? 1 : 0.5,
                                        height: '40px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: '8px'
                                    }}
                                    onMouseDown={(e) => e.currentTarget.style.transform = 'scale(0.95)'}
                                    onMouseUp={(e) => e.currentTarget.style.transform = 'scale(1)'}
                                    onMouseLeave={(e) => e.currentTarget.style.transform = 'scale(1)'}
                                >
                                    <span>{t('lyrics.editor.tap')}</span>
                                    <span style={{
                                        background: 'rgba(0,0,0,0.2)',
                                        color: tapMode ? '#000' : '#888',
                                        padding: '2px 6px',
                                        borderRadius: '4px',
                                        fontSize: '11px',
                                        fontWeight: 700
                                    }}>J</span>
                                </button>
                            ) : (
                                <button
                                    onClick={smartAlignStep === 1 ? confirmSmartAlignStep1 : confirmSmartAlignStep2}
                                    style={{
                                        padding: '8px 32px',
                                        background: 'var(--accent-color)',
                                        color: '#000',
                                        border: 'none',
                                        borderRadius: '8px',
                                        fontSize: '14px',
                                        fontWeight: 800,
                                        cursor: 'pointer',
                                        height: '40px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: '8px',
                                        boxShadow: '0 0 15px rgba(var(--accent-color-rgb), 0.4)'
                                    }}
                                >
                                    {smartAlignStep === 1 ? t('lyrics.editor.smartAlign.setStart') : t('lyrics.editor.smartAlign.setEnd')}
                                </button>
                            )}
                        </div>

                        {/* Right: Pronunciation Toggles + Save / Cancel Button */}
                        {smartAlignStep > 0 ? (
                            <button
                                onClick={cancelSmartAlign}
                                style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '8px',
                                    padding: '8px 16px',
                                    background: '#333',
                                    border: '1px solid #444',
                                    borderRadius: '8px',
                                    color: '#fff',
                                    cursor: 'pointer',
                                    fontSize: '13px',
                                    fontWeight: 600
                                }}
                            >
                                {t('common.cancel')}
                            </button>
                        ) : (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                {(detectedLang === 'ja' || detectedLang === 'zh' || detectedLang === 'ko') && (
                                    // One toggle for all pronunciation help: furigana + romaji (JA), pinyin (ZH), romanization (KO).
                                    <button
                                        type="button"
                                        title={t('lyrics.editor.pronunciation.toggle')}
                                        aria-label={t('lyrics.editor.pronunciation.toggle')}
                                        aria-pressed={showPronunciation}
                                        onClick={() => setShowPronunciation((prev) => !prev)}
                                        style={{
                                            width: '34px',
                                            height: '34px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            borderRadius: '8px',
                                            fontWeight: 700,
                                            fontSize: '14px',
                                            lineHeight: 1,
                                            cursor: 'pointer',
                                            padding: 0,
                                            boxSizing: 'border-box',
                                            transition: 'all 0.2s',
                                            backgroundColor: showPronunciation ? '#2a2a2a' : '#1a1a1a',
                                            color: showPronunciation ? '#fff' : '#888',
                                            border: showPronunciation ? '1px solid var(--accent-color)' : '1px solid #333',
                                        }}
                                    >
                                        {detectedLang === 'ja' ? 'あ' : detectedLang === 'zh' ? '拼' : '가'}
                                    </button>
                                )}
                                <button
                                    onClick={handleSaveLrc}
                                    disabled={savingLrc}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '8px',
                                        padding: '8px 16px',
                                        background: '#2a2a2a',
                                        border: '1px solid #333',
                                        borderRadius: '8px',
                                        color: '#fff',
                                        cursor: 'pointer',
                                        fontSize: '13px',
                                        fontWeight: 600
                                    }}
                                >
                                    <img src={SaveLrcIcon} alt="Save" style={{ width: '16px', height: '16px' }} />
                                    {savingLrc
                                        ? t('lyrics.editor.saving')
                                        : (lines.some((line) => line.timeSeconds !== null)
                                            ? t('lyrics.editor.saveLrc')
                                            : t('lyrics.editor.saveLyrics', { defaultValue: '儲存歌詞與注音' }))}
                                </button>
                            </div>
                        )}
                    </div>

                    {errorMessage && <div style={{ color: '#ff8b8b', fontSize: '13px' }}>{errorMessage}</div>}
                </div>
            )}

            {/* Unsaved Changes Modal */}
            {(pendingView || pendingSongId || pendingContinue) && (
                <div
                    onClick={cancelPendingAction} // Click outside to cancel
                    style={{
                        position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
                        background: 'rgba(0,0,0,0.7)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center'
                    }}
                >
                    <div
                        onClick={(e) => e.stopPropagation()} // Prevent closing when clicking content
                        style={{
                            background: '#2a2a2a', padding: '20px', borderRadius: '12px',
                            border: '1px solid #444',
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
                                background: 'transparent', border: 'none', color: '#888',
                                fontSize: '16px', cursor: 'pointer', padding: '4px'
                            }}
                        >
                            ✕
                        </button>

                        <h3 style={{ margin: '0 0 12px', color: '#fff', fontSize: '16px' }}>{t('lyrics.editor.unsaved.title')}</h3>
                        <p style={{ color: '#aaa', marginBottom: '20px', fontSize: '13px' }}>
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
                                    padding: '6px 12px', background: 'transparent', border: '1px solid #555',
                                    color: '#ccc', borderRadius: '6px', cursor: 'pointer', fontSize: '13px',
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
                                style={{
                                    padding: '6px 12px', background: '#d32f2f', border: 'none',
                                    color: '#fff', borderRadius: '6px', cursor: 'pointer', fontSize: '13px'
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
                                style={{
                                    padding: '6px 12px', background: 'var(--accent-color)', border: 'none',
                                    color: '#000', borderRadius: '6px', cursor: 'pointer', fontWeight: 600, fontSize: '13px'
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
                    initialQuery={`${selectedSong.title} ${selectedSong.artist || ''}`.trim()}
                    onSelect={handleLyricsImport}
                    mode="overlay"
                />
            )}

            {showEditSongDialog && selectedSong && (
                <EditSongDialog
                    song={selectedSong}
                    onClose={async () => {
                        setShowEditSongDialog(false);
                        const list = (await loadAllSongs()).filter((s) => s.type !== 'BGM');
                        setSongs(list);
                        const updated = list.find((s) => s.id === selectedSong.id);
                        if (updated) {
                            await loadLyricsForSong(updated);
                        }
                    }}
                />
            )}
        </div>
    );
};

export default LyricEditorView;
