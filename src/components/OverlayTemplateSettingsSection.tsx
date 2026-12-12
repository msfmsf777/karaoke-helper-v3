import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import i18next, { type TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { useLibrary } from '../contexts/LibraryContext';
import { useQueue } from '../contexts/QueueContext';
import { useUserData } from '../contexts/UserDataContext';
import {
  createDefaultLyricsConfig,
  createDefaultSetlistConfig,
  createLyricsDesign,
  createSetlistDesign,
  DEFAULT_OVERLAY_DESIGN_ID,
  DEFAULT_OVERLAY_FONT,
  findLyricsOverlayDesign,
  findSetlistOverlayDesign,
  LyricsOverlayDesign,
  mergeOverlayTemplatesConfig,
  OverlayKind,
  OverlayTemplatesConfig,
  SetlistOverlayDesign,
  SetlistTemplateId,
} from '../../shared/overlayTemplates';
import {
  getSampleLyrics,
  OverlaySetlistState,
  SAMPLE_SETLIST_STATE,
  TemplatedLyricsOverlay,
  TemplatedSetlistOverlay,
} from './overlayTemplates/OverlayTemplateRenderers';
import { localPathToFileUrl } from '../utils/localFileUrl';
import { displayOverlayDesignName, layoutLabel, overlayUiText, themeLabel } from './overlayTemplates/overlayUiText';
import {
  FluidDesignSnapshot,
  OVERLAY_CANVAS_HEIGHT,
  OVERLAY_CANVAS_WIDTH,
  ThemeCard,
  ThemePicker,
  type AnyOverlayDesign,
  type ThemeChoice,
} from './overlayTemplates/OverlayThemeUi';
import {
  LYRICS_DEFAULT_THEME_ID,
  LYRICS_LAYOUT_ID,
  createSetlistThemeConfig,
  isSetlistThemeEdited,
  lyricsConfigFromValues,
  setlistConfigFromValues,
} from '../../shared/overlayThemes';
import type { StoredThemeInfo, ThemeImportOutcome } from '../../shared/overlayThemeApi';
import { localizedText } from '../../shared/ktheme';
import {
  designThemeStatus,
  getThemeLibrary,
  importedChoiceId,
  importedThemesFor,
  importThemes,
  takeThemeOpens,
  themeName,
  useThemeLibrary,
  usePendingThemeOpens,
} from '../utils/overlayThemeLibrary';
import { ExportDialog, ImportResultDialog, PickerImportArea, ThemeLibraryTab, type ExportItem } from './overlayTemplates/ThemeLibraryUi';
import { applyThemeChoice, currentThemeChoice, useThemeDrop } from './overlayTemplates/themeLibraryHelpers';
import { DesignLookControls } from './overlayTemplates/DesignLookControls';
import PrevIcon from '../assets/icons/prev.svg';
import NextIcon from '../assets/icons/next.svg';
import ReplayIcon from '../assets/icons/replay.svg';
import ObsLinkIcon from '../assets/icons/obs_link.svg';

const CONTROL_BG = '#2a2a2a';
const PANEL_BG = '#252525';
const BORDER = '1px solid #3a3a3a';

interface OverlayTemplateSettingsSectionProps {
  onOpenEditor: (kind: OverlayKind, designId?: string, mode?: 'edit' | 'new', options?: OverlayEditorOpenOptions) => void;
}

const OverlayTemplateSettingsSection: React.FC<OverlayTemplateSettingsSectionProps> = ({ onOpenEditor }) => {
  const { t } = useTranslation();
  const { overlayTemplates, setOverlayTemplates } = useUserData();
  const { themes: themeLibrary } = useThemeLibrary();
  const [copied, setCopied] = useState<string | null>(null);
  const [tab, setTab] = useState<'designs' | 'library'>('designs');
  const [importResults, setImportResults] = useState<ThemeImportOutcome[] | null>(null);
  const [exportItems, setExportItems] = useState<ExportItem[] | null>(null);
  const pendingOpens = usePendingThemeOpens();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [undo, setUndo] = useState<{ message: string; note?: string; previous: OverlayTemplatesConfig } | null>(null);

  useEffect(() => {
    if (!undo) return;
    const id = window.setTimeout(() => setUndo(null), 8000);
    return () => window.clearTimeout(id);
  }, [undo]);

  const updateConfig = (config: OverlayTemplatesConfig) => {
    setOverlayTemplates(mergeOverlayTemplatesConfig(config));
  };

  const flash = (message: string, ms = 2400) => {
    setCopied(message);
    window.setTimeout(() => setCopied(null), ms);
  };

  const runImport = async (source: { files?: File[]; paths?: string[]; pick?: boolean }) => {
    const results = await importThemes(source);
    if (results?.length) setImportResults(results);
  };

  // Theme files opened from outside the app (double-click) arrive here.
  useEffect(() => {
    if (!pendingOpens) return;
    const paths = takeThemeOpens();
    if (paths.length) void runImport({ paths });
  }, [pendingOpens]);

  const drop = useThemeDrop((files) => { void runImport({ files }); });

  const newDesignFromTheme = (kind: OverlayKind, choice: ThemeChoice) => {
    setImportResults(null);
    onOpenEditor(kind, undefined, 'new', { choice });
  };

  const applyThemeToDesign = (kind: OverlayKind, designId: string, themeId: string) => {
    setImportResults(null);
    onOpenEditor(kind, designId, 'edit', { applyThemeId: themeId });
  };

  const designFor = (kind: OverlayKind, id: string): OverviewDesign => (kind === 'lyrics'
    ? findLyricsOverlayDesign(overlayTemplates, id)
    : findSetlistOverlayDesign(overlayTemplates, id));

  const updateDesignTheme = (kind: OverlayKind, designId: string) => {
    const design = designFor(kind, designId);
    const status = designThemeStatus(themeLibrary, design.config);
    if (!status?.stored) return;
    const result = applyThemeChoice(kind, { layoutId: status.stored.manifest.layout.id, themeId: importedChoiceId(status.stored.id) }, design.config, themeLibrary);
    if (!result) return;
    const previous = overlayTemplates;
    updateConfig(kind === 'lyrics'
      ? { ...overlayTemplates, lyricsDesigns: overlayTemplates.lyricsDesigns.map(item => item.id === designId ? { ...item, config: result.config as LyricsOverlayDesign['config'] } : item) }
      : { ...overlayTemplates, setlistDesigns: overlayTemplates.setlistDesigns.map(item => item.id === designId ? { ...item, config: result.config as SetlistOverlayDesign['config'] } : item) });
    setUndo({
      message: t('overlays.library.updatedDesign', { name: displayOverlayDesignName(t, design), version: status.stored.manifest.version }),
      previous,
    });
  };

  const copyLink = async (kind: OverlayKind, designId: string) => {
    await navigator.clipboard.writeText(`http://localhost:10001/obs/${kind}?design=${encodeURIComponent(designId)}`);
    setCopied(t(kind === 'lyrics' ? 'overlays.ui.copiedLyricsObs' : 'overlays.ui.copiedSetlistObs'));
    window.setTimeout(() => setCopied(null), 1600);
  };

  const duplicateDesigns = (items: SelectionKey[]) => {
    let next = overlayTemplates;
    items.forEach(({ kind, id: designId }, index) => {
      const newId = `${kind}-${(Date.now() + index).toString(36)}`;
      if (kind === 'lyrics') {
        const source = findLyricsOverlayDesign(next, designId);
        next = { ...next, lyricsDesigns: [...next.lyricsDesigns, createLyricsDesign(newId, t('overlays.ui.copyName', { name: displayOverlayDesignName(t, source) }), source)] };
      } else {
        const source = findSetlistOverlayDesign(next, designId);
        next = { ...next, setlistDesigns: [...next.setlistDesigns, createSetlistDesign(newId, t('overlays.ui.copyName', { name: displayOverlayDesignName(t, source) }), source)] };
      }
    });
    updateConfig(next);
  };

  const deleteDesigns = (items: SelectionKey[]) => {
    const deletable = items.filter(item => item.id !== DEFAULT_OVERLAY_DESIGN_ID);
    const skippedDefault = deletable.length < items.length;
    if (!deletable.length) {
      setUndo(null);
      setCopied(t('overlays.cards.defaultSkipped'));
      window.setTimeout(() => setCopied(null), 2400);
      return;
    }
    const removeLyrics = new Set(deletable.filter(item => item.kind === 'lyrics').map(item => item.id));
    const removeSetlist = new Set(deletable.filter(item => item.kind === 'setlist').map(item => item.id));
    const lyricsDesigns = overlayTemplates.lyricsDesigns.filter(design => !removeLyrics.has(design.id));
    const setlistDesigns = overlayTemplates.setlistDesigns.filter(design => !removeSetlist.has(design.id));
    const previous = overlayTemplates;
    updateConfig({
      ...overlayTemplates,
      activeLyricsDesignId: lyricsDesigns.some(design => design.id === overlayTemplates.activeLyricsDesignId)
        ? overlayTemplates.activeLyricsDesignId
        : lyricsDesigns[0]?.id ?? DEFAULT_OVERLAY_DESIGN_ID,
      activeSetlistDesignId: setlistDesigns.some(design => design.id === overlayTemplates.activeSetlistDesignId)
        ? overlayTemplates.activeSetlistDesignId
        : setlistDesigns[0]?.id ?? DEFAULT_OVERLAY_DESIGN_ID,
      lyricsDesigns,
      setlistDesigns,
    });
    const first = deletable[0];
    const firstDesign = first.kind === 'lyrics'
      ? findLyricsOverlayDesign(previous, first.id)
      : findSetlistOverlayDesign(previous, first.id);
    setUndo({
      message: deletable.length === 1
        ? t('overlays.cards.deleted', { name: displayOverlayDesignName(t, firstDesign) })
        : t('overlays.cards.deletedMany', { count: deletable.length }),
      note: skippedDefault ? t('overlays.cards.defaultSkipped') : undefined,
      previous,
    });
    setSelected([]);
  };

  const restore = () => {
    if (!undo) return;
    updateConfig(undo.previous);
    setUndo(null);
  };

  const allKeys = [
    ...overlayTemplates.lyricsDesigns.map(design => selectionKey('lyrics', design.id)),
    ...overlayTemplates.setlistDesigns.map(design => selectionKey('setlist', design.id)),
  ];
  const selectedItems = selected.map(parseSelectionKey);
  const toggleSelected = (kind: OverlayKind, id: string) => {
    const key = selectionKey(kind, id);
    setSelected(prev => prev.includes(key) ? prev.filter(item => item !== key) : [...prev, key]);
  };
  const stopSelecting = () => {
    setSelecting(false);
    setSelected([]);
  };

  const groupProps = (kind: OverlayKind) => ({
    kind,
    selecting,
    selectedIds: selected.filter(key => key.startsWith(`${kind}:`)).map(key => parseSelectionKey(key).id),
    onToggle: (id: string) => toggleSelected(kind, id),
    onAdd: () => onOpenEditor(kind, undefined, 'new'),
    onEdit: (id: string) => onOpenEditor(kind, id, 'edit'),
    onDuplicate: (id: string) => duplicateDesigns([{ kind, id }]),
    onCopy: (id: string) => copyLink(kind, id),
    onDelete: (id: string) => deleteDesigns([{ kind, id }]),
    onExport: (id: string) => setExportItems([{ kind, design: designFor(kind, id) }]),
    onUpdateTheme: (id: string) => updateDesignTheme(kind, id),
    themeLibrary,
  });

  return (
    <section
      id="overlay-template-settings-section"
      {...drop.props}
      style={{ marginBottom: 40, scrollMarginTop: 24, position: 'relative', borderRadius: 12, outline: drop.over ? '2px dashed var(--accent-color)' : 'none', outlineOffset: 6 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <SectionTitle title="直播覆蓋模板" />
        <div style={{ marginBottom: 12, display: 'flex', gap: 8 }}>
          <SmallButton onClick={() => { void runImport({ pick: true }); }}>{t('overlays.import.button')}</SmallButton>
          {tab === 'designs' && (selecting
            ? <SmallButton onClick={stopSelecting}>{t('overlays.cards.done')}</SmallButton>
            : <SmallButton onClick={() => setSelecting(true)}>{t('overlays.cards.select')}</SmallButton>)}
        </div>
      </div>
      <div style={{ color: '#aaa', fontSize: 13, lineHeight: 1.6, margin: '0 0 12px 16px' }}>
        {t('overlays.ui.description')}
      </div>

      <div role="tablist" style={{ display: 'flex', gap: 4, margin: '0 0 14px 16px' }}>
        {(['designs', 'library'] as const).map(item => (
          <button
            key={item}
            type="button"
            role="tab"
            aria-selected={tab === item}
            data-testid={`tab-${item}`}
            onClick={() => { setTab(item); stopSelecting(); }}
            style={{
              border: 'none',
              borderBottom: tab === item ? '2px solid var(--accent-color)' : '2px solid transparent',
              background: 'transparent',
              color: tab === item ? '#fff' : '#999',
              fontWeight: tab === item ? 800 : 600,
              fontSize: 13,
              padding: '6px 10px',
              cursor: 'pointer',
            }}
          >
            {t(item === 'designs' ? 'overlays.library.myDesigns' : 'overlays.library.title')}
            {item === 'library' && themeLibrary.length > 0 && <span style={{ color: '#888', marginLeft: 6 }}>{themeLibrary.length}</span>}
          </button>
        ))}
      </div>

      {tab === 'library' && (
        <ThemeLibraryTab overlayTemplates={overlayTemplates} onNewDesign={newDesignFromTheme} onMessage={(message) => flash(message)} />
      )}

      {tab === 'designs' && <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <OverviewGroup
          title={t('overlays.ui.lyricsDesigns')}
          description={t('overlays.ui.lyricsDesignDescription')}
          designs={overlayTemplates.lyricsDesigns}
          {...groupProps('lyrics')}
        />
        <OverviewGroup
          title={t('overlays.ui.setlistDesigns')}
          description={t('overlays.ui.setlistDesignDescription')}
          designs={overlayTemplates.setlistDesigns}
          {...groupProps('setlist')}
        />
      </div>}

      {selecting && (
        <div data-testid="select-bar" style={{ position: 'sticky', bottom: 12, marginTop: 14, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: 10, borderRadius: 12, border: BORDER, background: '#1f1f1f', boxShadow: '0 10px 30px rgba(0,0,0,0.4)' }}>
          <span style={{ color: '#ddd', fontSize: 13, fontWeight: 700, marginRight: 'auto' }}>{t('overlays.cards.selectedCount', { count: selected.length })}</span>
          <SmallButton onClick={() => setSelected(selected.length === allKeys.length ? [] : allKeys)}>{t('overlays.cards.selectAll')}</SmallButton>
          <SmallButton onClick={() => { duplicateDesigns(selectedItems); setSelected([]); }} disabled={!selected.length}>{t('overlays.cards.duplicate')}</SmallButton>
          <SmallButton onClick={() => setExportItems(selectedItems.map(item => ({ kind: item.kind, design: designFor(item.kind, item.id) })))} disabled={!selected.length}>{t('overlays.export.short')}</SmallButton>
          <SmallButton onClick={() => deleteDesigns(selectedItems)} disabled={!selected.length} danger>{t('common.delete')}</SmallButton>
          <SmallButton onClick={stopSelecting} primary>{t('overlays.cards.done')}</SmallButton>
        </div>
      )}

      {undo && (
        <div data-testid="undo-bar" style={{ position: 'sticky', bottom: 12, marginTop: 12, display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 12, border: BORDER, background: '#1f1f1f', boxShadow: '0 10px 30px rgba(0,0,0,0.4)' }}>
          <span style={{ color: '#ddd', fontSize: 13, marginRight: 'auto' }}>
            {undo.message}
            {undo.note && <span style={{ color: '#999' }}> · {undo.note}</span>}
          </span>
          <SmallButton onClick={restore} primary>{t('overlays.cards.undo')}</SmallButton>
        </div>
      )}

      {copied && <div style={{ color: 'var(--accent-color)', fontSize: 12, marginTop: 12 }}>{copied}</div>}

      {importResults && (
        <ImportResultDialog
          results={importResults}
          overlayTemplates={overlayTemplates}
          onClose={() => setImportResults(null)}
          onNewDesign={newDesignFromTheme}
          onApplyToDesign={applyThemeToDesign}
        />
      )}
      {exportItems && (
        <ExportDialog
          items={exportItems}
          onClose={() => setExportItems(null)}
          onDone={(message) => { setExportItems(null); stopSelecting(); flash(message); }}
        />
      )}
    </section>
  );
};

type SelectionKey = { kind: OverlayKind; id: string };
const selectionKey = (kind: OverlayKind, id: string) => `${kind}:${id}`;
const parseSelectionKey = (key: string): SelectionKey => {
  const index = key.indexOf(':');
  return { kind: key.slice(0, index) as OverlayKind, id: key.slice(index + 1) };
};

type OverviewDesign = LyricsOverlayDesign | SetlistOverlayDesign;

const PREVIEW_CANVAS_WIDTH = OVERLAY_CANVAS_WIDTH;
const PREVIEW_CANVAS_HEIGHT = OVERLAY_CANVAS_HEIGHT;
const CARD_SNAPSHOT_WIDTH = 236;

const describeDesignTheme = (t: TFunction, kind: OverlayKind, design: OverviewDesign, library: StoredThemeInfo[]) => {
  const status = designThemeStatus(library, design.config);
  if (status) {
    const layoutId = kind === 'lyrics' ? LYRICS_LAYOUT_ID : (design as SetlistOverlayDesign).config.templateId;
    const name = status.manifest
      ? themeName(status.manifest, i18next.language)
      : status.ref.name ? localizedText(status.ref.name, i18next.language) : t('overlays.library.missingTheme');
    return `${layoutLabel(t, kind, layoutId)} · ${name}${status.edited ? ` · ${t('overlays.cards.edited')}` : ''}`;
  }
  if (kind === 'lyrics') {
    const config = (design as LyricsOverlayDesign).config;
    const lines = config.lineMode === 'fill' ? t('overlays.ui.fillHeight') : t('overlays.ui.showLineCount', { count: config.lineCount });
    return `${layoutLabel(t, 'lyrics', LYRICS_LAYOUT_ID)} · ${themeLabel(t, 'lyrics', LYRICS_LAYOUT_ID, LYRICS_DEFAULT_THEME_ID)} · ${lines}`;
  }
  const config = (design as SetlistOverlayDesign).config;
  const edited = isSetlistThemeEdited(config);
  return `${layoutLabel(t, 'setlist', config.templateId)} · ${themeLabel(t, 'setlist', config.templateId, config.presetId)}${edited ? ` · ${t('overlays.cards.edited')}` : ''}`;
};

const OverviewGroup: React.FC<{
  kind: OverlayKind;
  title: string;
  description: string;
  designs: OverviewDesign[];
  selecting: boolean;
  selectedIds: string[];
  onToggle: (id: string) => void;
  onAdd: () => void;
  onEdit: (id: string) => void;
  onDuplicate: (id: string) => void;
  onCopy: (id: string) => void;
  onDelete: (id: string) => void;
  onExport: (id: string) => void;
  onUpdateTheme: (id: string) => void;
  themeLibrary: StoredThemeInfo[];
}> = ({ kind, title, description, designs, selecting, selectedIds, onToggle, onAdd, onEdit, onDuplicate, onCopy, onDelete, onExport, onUpdateTheme, themeLibrary }) => {
  const { t } = useTranslation();
  return (
  <div data-testid={`overview-${kind}`} style={{ background: CONTROL_BG, border: BORDER, borderRadius: 12, padding: 16 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', marginBottom: 14 }}>
      <div>
        <div style={{ color: '#fff', fontSize: 15, fontWeight: 800 }}>{title}</div>
        <div style={{ color: '#888', fontSize: 12, marginTop: 4 }}>{description}</div>
      </div>
      <SmallButton onClick={onAdd} primary>{`+ ${t('overlays.picker.newTitle')}`}</SmallButton>
    </div>

    <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fill, minmax(${CARD_SNAPSHOT_WIDTH + 18}px, 1fr))`, gap: 12 }}>
      {designs.map(design => (
        <DesignCard
          key={design.id}
          kind={kind}
          design={design}
          selecting={selecting}
          selected={selectedIds.includes(design.id)}
          onToggle={() => onToggle(design.id)}
          onEdit={() => onEdit(design.id)}
          onDuplicate={() => onDuplicate(design.id)}
          onCopy={() => onCopy(design.id)}
          onDelete={() => onDelete(design.id)}
          onExport={() => onExport(design.id)}
          onUpdateTheme={() => onUpdateTheme(design.id)}
          themeLibrary={themeLibrary}
          canDelete={design.id !== DEFAULT_OVERLAY_DESIGN_ID}
        />
      ))}
    </div>
  </div>
  );
};

const DesignCard: React.FC<{
  kind: OverlayKind;
  design: OverviewDesign;
  selecting: boolean;
  selected: boolean;
  canDelete: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onCopy: () => void;
  onDelete: () => void;
  onExport: () => void;
  onUpdateTheme: () => void;
  themeLibrary: StoredThemeInfo[];
}> = ({ kind, design, selecting, selected, canDelete, onToggle, onEdit, onDuplicate, onCopy, onDelete, onExport, onUpdateTheme, themeLibrary }) => {
  const { t } = useTranslation();
  const themeStatus = designThemeStatus(themeLibrary, design.config);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [menuOpen]);

  return (
    <div
      data-testid="design-card"
      data-design-id={design.id}
      onClick={selecting ? onToggle : undefined}
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        padding: 8,
        borderRadius: 12,
        border: selected ? '2px solid var(--accent-color)' : BORDER,
        background: selected ? 'rgba(var(--accent-color-rgb), 0.10)' : '#222',
        cursor: selecting ? 'pointer' : 'default',
        minWidth: 0,
      }}
    >
      <div style={{ position: 'relative', cursor: selecting ? 'pointer' : 'pointer' }} onClick={selecting ? undefined : onEdit}>
        <FluidDesignSnapshot kind={kind} design={design} />
        {selecting && (
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggle}
            onClick={(event) => event.stopPropagation()}
            aria-label={displayOverlayDesignName(t, design)}
            style={{ position: 'absolute', top: 8, left: 8, width: 18, height: 18, accentColor: 'var(--accent-color)' }}
          />
        )}
      </div>
      <div style={{ minWidth: 0, padding: '0 2px' }}>
        <div style={{ color: '#fff', fontSize: 14, fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {displayOverlayDesignName(t, design)}
        </div>
        <div style={{ color: '#aaa', fontSize: 12, marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {describeDesignTheme(t, kind, design, themeLibrary)}
        </div>
        {themeStatus && (!themeStatus.stored || themeStatus.updateAvailable) && (
          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            {!themeStatus.stored && <Badge testId="badge-missing" title={t('overlays.library.missingHint')}>{t('overlays.library.missingBadge')}</Badge>}
            {themeStatus.updateAvailable && (
              <Badge testId="badge-update" accent onClick={selecting ? undefined : onUpdateTheme}>
                {t('overlays.library.updateBadge', { version: themeStatus.stored?.manifest.version })}
              </Badge>
            )}
          </div>
        )}
      </div>
      {!selecting && (
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <SmallButton onClick={onEdit}>編輯</SmallButton>
          <SmallButton onClick={onCopy}>複製 OBS 連結</SmallButton>
          <div ref={menuRef} style={{ position: 'relative', marginLeft: 'auto' }}>
            <button
              type="button"
              aria-label={t('overlays.cards.more')}
              title={t('overlays.cards.more')}
              onClick={() => setMenuOpen(open => !open)}
              style={{ border: BORDER, background: PANEL_BG, color: '#ddd', borderRadius: 8, padding: '6px 10px', cursor: 'pointer', fontSize: 14, lineHeight: 1 }}
            >
              ⋯
            </button>
            {menuOpen && (
              <div role="menu" style={{ position: 'absolute', right: 0, bottom: 'calc(100% + 6px)', minWidth: 150, background: '#242424', border: BORDER, borderRadius: 10, padding: 6, boxShadow: '0 16px 38px rgba(0,0,0,0.42)', zIndex: 20, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <MenuItem onClick={() => { setMenuOpen(false); onDuplicate(); }}>{t('overlays.cards.duplicate')}</MenuItem>
                <MenuItem onClick={() => { setMenuOpen(false); onExport(); }}>{t('overlays.export.menu')}</MenuItem>
                {themeStatus?.updateAvailable && (
                  <MenuItem onClick={() => { setMenuOpen(false); onUpdateTheme(); }}>{t('overlays.library.updateMenu', { version: themeStatus.stored?.manifest.version })}</MenuItem>
                )}
                <MenuItem onClick={() => { setMenuOpen(false); onDelete(); }} disabled={!canDelete} danger>{t('common.delete')}</MenuItem>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const Badge: React.FC<{ children: React.ReactNode; accent?: boolean; title?: string; testId?: string; onClick?: () => void }> = ({ children, accent, title, testId, onClick }) => (
  <span
    data-testid={testId}
    title={title}
    role={onClick ? 'button' : undefined}
    onClick={onClick ? (event) => { event.stopPropagation(); onClick(); } : undefined}
    style={{
      fontSize: 11,
      fontWeight: 700,
      padding: '2px 8px',
      borderRadius: 999,
      border: accent ? '1px solid var(--accent-color)' : '1px solid #555',
      color: accent ? 'var(--accent-color)' : '#bbb',
      background: accent ? 'rgba(var(--accent-color-rgb), 0.10)' : 'transparent',
      cursor: onClick ? 'pointer' : 'default',
      whiteSpace: 'nowrap',
    }}
  >
    {children}
  </span>
);

const MenuItem: React.FC<{ children: React.ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean }> = ({ children, onClick, disabled, danger }) => (
  <button
    type="button"
    role="menuitem"
    onClick={onClick}
    disabled={disabled}
    style={{
      textAlign: 'left',
      background: 'transparent',
      border: 'none',
      borderRadius: 6,
      padding: '7px 9px',
      color: danger ? '#ff8b8b' : '#ddd',
      fontSize: 13,
      cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.45 : 1,
    }}
  >
    {children}
  </button>
);

export interface OverlayEditorOpenOptions {
  /** For a new design: the theme to start on (for example one just imported). */
  choice?: ThemeChoice;
  /** For an existing design: apply this imported theme as an unsaved change to review. */
  applyThemeId?: string;
}

interface OverlayTemplateEditorProps {
  initialKind: OverlayKind;
  initialDesignId?: string;
  initialMode?: 'edit' | 'new';
  initialChoice?: ThemeChoice;
  initialApplyThemeId?: string;
  onClose: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  /** Leave this editor for another one (a theme of the other type was imported here). */
  onSwitchEditor?: (kind: OverlayKind, mode: 'edit' | 'new', options?: OverlayEditorOpenOptions) => void;
}

/** The config with an imported theme applied to one design, for review before saving. */
const withThemeApplied = (config: OverlayTemplatesConfig, kind: OverlayKind, designId: string, themeId: string | undefined): OverlayTemplatesConfig => {
  if (!themeId) return config;
  const library = getThemeLibrary();
  const stored = library.find(theme => theme.id === themeId);
  if (!stored || stored.manifest.type !== kind) return config;
  const choice = { layoutId: stored.manifest.layout.id, themeId: importedChoiceId(stored.id) };
  if (kind === 'lyrics') {
    const design = findLyricsOverlayDesign(config, designId);
    const result = applyThemeChoice(kind, choice, design.config, library);
    if (!result) return config;
    return { ...config, lyricsDesigns: config.lyricsDesigns.map(item => item.id === design.id ? { ...item, config: result.config as LyricsOverlayDesign['config'] } : item) };
  }
  const design = findSetlistOverlayDesign(config, designId);
  const result = applyThemeChoice(kind, choice, design.config, library);
  if (!result) return config;
  return { ...config, setlistDesigns: config.setlistDesigns.map(item => item.id === design.id ? { ...item, config: result.config as SetlistOverlayDesign['config'] } : item) };
};

export const OverlayTemplateEditor: React.FC<OverlayTemplateEditorProps> = ({ initialKind, initialDesignId, initialMode = 'edit', initialChoice, initialApplyThemeId, onClose, onDirtyChange, onSwitchEditor }) => {
  const { t, i18n } = useTranslation();
  const { overlayTemplates, setOverlayTemplates } = useUserData();
  const { themes: themeLibrary } = useThemeLibrary();
  const { queue, currentIndex, isStreamWaiting, playbackMode } = useQueue();
  const { getSongById } = useLibrary();
  const editorViewportRef = useRef<HTMLDivElement | null>(null);
  const designMenuRef = useRef<HTMLDivElement | null>(null);
  const [editorViewport, setEditorViewport] = useState({ width: 0, height: 0 });
  const [draft, setDraft] = useState<OverlayTemplatesConfig>(() => withThemeApplied(
    mergeOverlayTemplatesConfig(overlayTemplates),
    initialKind,
    initialDesignId ?? (initialKind === 'lyrics' ? overlayTemplates.activeLyricsDesignId : overlayTemplates.activeSetlistDesignId),
    initialApplyThemeId,
  ));
  const [kind] = useState<OverlayKind>(initialKind);
  const [selectedDesignId, setSelectedDesignId] = useState(
    initialDesignId ?? (initialKind === 'lyrics' ? overlayTemplates.activeLyricsDesignId : overlayTemplates.activeSetlistDesignId)
  );
  const [setlistPreviewDataMode, setSetlistPreviewDataMode] = useState<'sample' | 'current'>('sample');
  const [lyricsPreviewTime, setLyricsPreviewTime] = useState(0);
  const [lyricsPreviewPlaying, setLyricsPreviewPlaying] = useState(false);
  const [setlistPreviewMode, setSetlistPreviewMode] = useState<'normal' | 'stream'>('stream');
  const [setlistPreviewIndex, setSetlistPreviewIndex] = useState(0);
  const [setlistPreviewWaiting, setSetlistPreviewWaiting] = useState(true);
  const [designMenuOpen, setDesignMenuOpen] = useState(false);
  const [picker, setPicker] = useState<null | 'new' | 'switch'>(initialMode === 'new' ? 'new' : null);
  const [stageBackground, setStageBackground] = useState<StageBackground>(() => {
    const saved = localStorage.getItem(STAGE_BACKGROUND_KEY);
    return saved === 'dark' || saved === 'light' ? saved : 'checker';
  });
  const [showGuides, setShowGuides] = useState(false);
  const [copied, setCopied] = useState<string | null>(initialApplyThemeId ? t('overlays.import.appliedReview') : null);
  const [pickerSelection, setPickerSelection] = useState<{ choice: ThemeChoice; token: number } | null>(
    initialChoice ? { choice: initialChoice, token: 0 } : null,
  );
  const [fonts, setFonts] = useState<string[]>([
    DEFAULT_OVERLAY_FONT,
    '"Microsoft JhengHei", sans-serif',
    '"Noto Sans TC", sans-serif',
    '"Segoe UI", sans-serif',
    '"Arial", sans-serif',
  ]);

  const selectedLyricsDesign = findLyricsOverlayDesign(draft, selectedDesignId);
  const selectedSetlistDesign = findSetlistOverlayDesign(draft, selectedDesignId);
  const selectedDesign = kind === 'lyrics' ? selectedLyricsDesign : selectedSetlistDesign;
  const designs = kind === 'lyrics' ? draft.lyricsDesigns : draft.setlistDesigns;
  const isDirty = JSON.stringify(overlayTemplates) !== JSON.stringify(draft);
  const sampleLyrics = useMemo(() => getSampleLyrics(), []);
  const lyricsPreview = sampleLyrics;
  const lyricsDuration = Math.max(1, ...lyricsPreview.lines.map(line => Number(line.timeSeconds ?? 0))) + 1.2;

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    const loadFonts = async () => {
      try {
        const queryLocalFonts = (window as any).queryLocalFonts;
        if (typeof queryLocalFonts !== 'function') return;
        const localFonts = await queryLocalFonts();
        const names = Array.from(new Set(
          localFonts
            .map((font: { family?: string }) => font.family)
            .filter(Boolean)
            .map((name: string) => `"${name}", sans-serif`)
        )) as string[];
        if (names.length) {
          setFonts(prev => Array.from(new Set([...prev, ...names])).slice(0, 80));
        }
      } catch {
        // Optional Chromium API; safe font presets remain available.
      }
    };
    loadFonts();
  }, []);

  useEffect(() => {
    if (kind !== 'lyrics' || !lyricsPreviewPlaying) return;
    const id = window.setInterval(() => {
      setLyricsPreviewTime(prev => {
        const next = prev + 0.25;
        return next > lyricsDuration ? 0 : next;
      });
    }, 250);
    return () => window.clearInterval(id);
  }, [kind, lyricsPreviewPlaying, lyricsDuration]);

  const currentSetlistState = useMemo<OverlaySetlistState>(() => {
    const songs = Object.fromEntries(queue.map(id => {
      const song = getSongById(id);
      if (!song) return [id, { id, title: 'Unknown', artist: '' }];
      return [id, {
        id,
        title: song.title,
        artist: song.artist,
        type: song.type,
        source: song.source.kind,
        duration: song.duration,
        thumbnailUrl: localPathToFileUrl(song.thumbnail_path) || song.thumbnailUrl,
      }];
    }));

    return {
      queue: queue.length ? queue : SAMPLE_SETLIST_STATE.queue,
      currentIndex: queue.length ? currentIndex : SAMPLE_SETLIST_STATE.currentIndex,
      isStreamWaiting: queue.length ? isStreamWaiting : SAMPLE_SETLIST_STATE.isStreamWaiting,
      playbackMode: queue.length ? playbackMode : SAMPLE_SETLIST_STATE.playbackMode,
      songs: queue.length ? songs : SAMPLE_SETLIST_STATE.songs,
    };
  }, [queue, currentIndex, isStreamWaiting, playbackMode, getSongById]);

  const sampleSetlistState = useMemo<OverlaySetlistState>(() => ({
    ...SAMPLE_SETLIST_STATE,
    currentIndex: Math.max(0, Math.min(
      setlistPreviewMode === 'stream' ? SAMPLE_SETLIST_STATE.queue.length : SAMPLE_SETLIST_STATE.queue.length - 1,
      setlistPreviewIndex
    )),
    playbackMode: setlistPreviewMode === 'stream' ? 'stream' : 'normal',
    isStreamWaiting: setlistPreviewMode === 'stream' && setlistPreviewWaiting,
  }), [setlistPreviewIndex, setlistPreviewMode, setlistPreviewWaiting]);

  const previewSetlistState = setlistPreviewDataMode === 'current' ? currentSetlistState : sampleSetlistState;
  const compactEditor = editorViewport.width > 0 && editorViewport.width < 1120;
  const tightEditor = editorViewport.width > 0 && editorViewport.width < 920;
  const editorGap = tightEditor ? 10 : compactEditor ? 12 : 16;
  const editorPanelPadding = tightEditor ? 10 : compactEditor ? 12 : 14;
  const editorGridColumns = tightEditor
    ? 'minmax(0, 1fr) minmax(250px, 260px)'
    : compactEditor
      ? 'minmax(0, 1fr) minmax(270px, 285px)'
      : 'minmax(0, 1fr) minmax(300px, 320px)';

  useEffect(() => {
    const element = editorViewportRef.current;
    if (!element) return;

    const updateSize = () => setEditorViewport({
      width: element.clientWidth,
      height: element.clientHeight,
    });
    updateSize();

    const observer = new ResizeObserver(updateSize);
    observer.observe(element);
    return () => observer.disconnect();
  }, [picker]);

  useEffect(() => {
    if (!designMenuOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      const menu = designMenuRef.current;
      if (menu && !menu.contains(event.target as Node)) {
        setDesignMenuOpen(false);
      }
    };

    window.addEventListener('mousedown', handlePointerDown);
    return () => window.removeEventListener('mousedown', handlePointerDown);
  }, [designMenuOpen]);

  const updateLyricsDesign = (recipe: (design: LyricsOverlayDesign) => LyricsOverlayDesign) => {
    setDraft(prev => ({
      ...prev,
      lyricsDesigns: prev.lyricsDesigns.map(design => design.id === selectedLyricsDesign.id ? recipe(design) : design),
    }));
  };

  const updateSetlistDesign = (recipe: (design: SetlistOverlayDesign) => SetlistOverlayDesign) => {
    setDraft(prev => ({
      ...prev,
      setlistDesigns: prev.setlistDesigns.map(design => design.id === selectedSetlistDesign.id ? recipe(design) : design),
    }));
  };

  const updateName = (name: string) => {
    if (kind === 'lyrics') updateLyricsDesign(design => ({ ...design, name }));
    else updateSetlistDesign(design => ({ ...design, name }));
  };

  const addDesign = () => {
    setPicker('new');
  };

  const currentChoice: ThemeChoice = currentThemeChoice(kind, selectedDesign.config);
  const themeStatus = designThemeStatus(themeLibrary, selectedDesign.config);

  const pickerPreviewDesign = useCallback((choice: ThemeChoice): AnyOverlayDesign => {
    const base = picker === 'switch' ? selectedDesign : null;
    const result = applyThemeChoice(kind, choice, base ? base.config : null, themeLibrary);
    if (!result) return base ?? (kind === 'lyrics' ? createLyricsDesign('preview', '') : { id: 'preview', name: '', config: createSetlistThemeConfig(choice.layoutId as SetlistTemplateId) });
    return { ...(base ?? { id: 'preview', name: '' }), config: result.config } as AnyOverlayDesign;
  }, [kind, picker, selectedDesign, themeLibrary]);

  const pickerExtraThemes = useCallback((layoutId: string) => importedThemesFor(themeLibrary, kind, layoutId).map(theme => ({
    id: importedChoiceId(theme.id),
    label: themeName(theme.manifest, i18n.language),
    author: theme.manifest.author?.name,
  })), [themeLibrary, kind, i18n.language]);

  const addAsOtherType = async (path: string, otherKind: OverlayKind) => {
    const results = await importThemes({ paths: [path] }, otherKind);
    const added = results?.find((result): result is Extract<ThemeImportOutcome, { ok: true }> => result.ok);
    if (!added || !onSwitchEditor) return;
    if (isDirty && !window.confirm(t('settings.overlay.unsavedLeaveConfirm'))) return;
    onSwitchEditor(otherKind, 'new', { choice: { layoutId: added.manifest.layout.id, themeId: importedChoiceId(added.manifest.id) } });
  };

  const usePickedTheme = (choice: ThemeChoice, name: string) => {
    if (picker === 'new') {
      const result = applyThemeChoice(kind, choice, null, themeLibrary);
      if (!result) return;
      const id = `${kind}-${Date.now().toString(36)}`;
      if (kind === 'lyrics') {
        const design: LyricsOverlayDesign = {
          ...createLyricsDesign(id, name || t('overlays.defaults.newLyricsDesign')),
          config: result.config as LyricsOverlayDesign['config'],
        };
        setDraft(prev => ({ ...prev, lyricsDesigns: [...prev.lyricsDesigns, design] }));
      } else {
        const design: SetlistOverlayDesign = {
          id,
          name: name || t('overlays.defaults.newSetlistDesign'),
          config: result.config as SetlistOverlayDesign['config'],
        };
        setDraft(prev => ({ ...prev, setlistDesigns: [...prev.setlistDesigns, design] }));
      }
      setSelectedDesignId(id);
      setPicker(null);
      setPickerSelection(null);
      return;
    }

    const result = applyThemeChoice(kind, choice, selectedDesign.config, themeLibrary);
    if (!result) return;
    const hasTweaks = result.kept.length || result.replaced.length || result.reset.length;
    if (result.layoutChanged && hasTweaks) {
      const lines = [t('overlays.picker.layoutSwitchConfirm', { layout: layoutLabel(t, 'setlist', choice.layoutId) })];
      if (result.replaced.length) lines.push(t('overlays.picker.themeReplaces', { count: result.replaced.length }));
      if (result.reset.length) lines.push(t('overlays.picker.layoutSwitchReset', { count: result.reset.length }));
      if (!window.confirm(lines.join('\n\n'))) return;
    }
    if (kind === 'lyrics') updateLyricsDesign(design => ({ ...design, config: result.config as LyricsOverlayDesign['config'] }));
    else updateSetlistDesign(design => ({ ...design, config: result.config as SetlistOverlayDesign['config'] }));
    setPicker(null);
    setPickerSelection(null);
  };

  const cancelPicker = () => {
    if (picker === 'new' && initialMode === 'new' && !isDirty) {
      onClose();
      return;
    }
    setPicker(null);
    setPickerSelection(null);
  };

  const duplicateDesign = () => {
    const id = `${kind}-${Date.now().toString(36)}`;
    if (kind === 'lyrics') {
      setDraft(prev => ({
        ...prev,
        activeLyricsDesignId: id,
        lyricsDesigns: [...prev.lyricsDesigns, createLyricsDesign(id, t('overlays.ui.copyName', { name: displayOverlayDesignName(t, selectedLyricsDesign) }), selectedLyricsDesign)],
      }));
    } else {
      setDraft(prev => ({
        ...prev,
        activeSetlistDesignId: id,
        setlistDesigns: [...prev.setlistDesigns, createSetlistDesign(id, t('overlays.ui.copyName', { name: displayOverlayDesignName(t, selectedSetlistDesign) }), selectedSetlistDesign)],
      }));
    }
    setSelectedDesignId(id);
  };

  const deleteDesign = () => {
    if (designs.length <= 1 || selectedDesign.id === 'default') return;
    if (!window.confirm(t('overlays.confirm.deleteDesign', { name: displayOverlayDesignName(t, selectedDesign) }))) return;
    if (kind === 'lyrics') {
      const nextDesigns = draft.lyricsDesigns.filter(design => design.id !== selectedDesign.id);
      const nextActive = nextDesigns[0]?.id ?? 'default';
      setDraft(prev => ({ ...prev, lyricsDesigns: nextDesigns, activeLyricsDesignId: nextActive }));
      setSelectedDesignId(nextActive);
    } else {
      const nextDesigns = draft.setlistDesigns.filter(design => design.id !== selectedDesign.id);
      const nextActive = nextDesigns[0]?.id ?? 'default';
      setDraft(prev => ({ ...prev, setlistDesigns: nextDesigns, activeSetlistDesignId: nextActive }));
      setSelectedDesignId(nextActive);
    }
  };

  const selectDesignFromMenu = (designId: string) => {
    setSelectedDesignId(designId);
    setDesignMenuOpen(false);
  };

  const addDesignFromMenu = () => {
    addDesign();
    setDesignMenuOpen(false);
  };

  const duplicateDesignFromMenu = () => {
    duplicateDesign();
    setDesignMenuOpen(false);
  };

  const deleteDesignFromMenu = () => {
    deleteDesign();
    setDesignMenuOpen(false);
  };

  const saveDraft = () => {
    const withActive = kind === 'lyrics'
      ? { ...draft, activeLyricsDesignId: selectedLyricsDesign.id }
      : { ...draft, activeSetlistDesignId: selectedSetlistDesign.id };
    const merged = mergeOverlayTemplatesConfig(withActive);
    setOverlayTemplates(merged);
    setDraft(merged);
    setCopied(t('overlays.ui.savedObs'));
    window.setTimeout(() => setCopied(null), 1800);
  };

  const revertDraft = () => {
    const restored = mergeOverlayTemplatesConfig(overlayTemplates);
    setDraft(restored);
    const exists = kind === 'lyrics'
      ? restored.lyricsDesigns.some(design => design.id === selectedDesignId)
      : restored.setlistDesigns.some(design => design.id === selectedDesignId);
    setSelectedDesignId(exists ? selectedDesignId : (kind === 'lyrics' ? restored.activeLyricsDesignId : restored.activeSetlistDesignId));
  };

  const resetDesign = () => {
    // A design on an imported theme goes back to that theme's look.
    if (themeStatus?.manifest) {
      const values = themeStatus.manifest.values;
      const ref = { ...themeStatus.ref };
      if (kind === 'lyrics') {
        updateLyricsDesign(design => ({ ...design, config: { ...lyricsConfigFromValues(values), themeRef: ref } as LyricsOverlayDesign['config'] }));
      } else {
        updateSetlistDesign(design => ({ ...design, config: { ...setlistConfigFromValues(design.config.templateId, values), themeRef: ref } as SetlistOverlayDesign['config'] }));
      }
      return;
    }
    if (kind === 'lyrics') {
      updateLyricsDesign(design => ({
        ...design,
        config: createDefaultLyricsConfig(),
      }));
    } else {
      updateSetlistDesign(design => ({
        ...design,
        config: createDefaultSetlistConfig(design.config.templateId),
      }));
    }
  };

  const copyLink = async () => {
    await navigator.clipboard.writeText(`http://localhost:10001/obs/${kind}?design=${encodeURIComponent(selectedDesign.id)}`);
    setCopied(t(kind === 'lyrics' ? 'overlays.ui.copiedLyricsObs' : 'overlays.ui.copiedSetlistObs'));
    window.setTimeout(() => setCopied(null), 1600);
  };

  const resetSetlistPreview = () => {
    setSetlistPreviewIndex(0);
    setSetlistPreviewWaiting(setlistPreviewMode === 'stream');
  };

  const moveSetlistPreview = (direction: -1 | 1) => {
    if (setlistPreviewMode !== 'stream') {
      setSetlistPreviewWaiting(false);
      setSetlistPreviewIndex(prev => Math.max(0, Math.min(SAMPLE_SETLIST_STATE.queue.length - 1, prev + direction)));
      return;
    }

    if (direction < 0) {
      setSetlistPreviewWaiting(false);
      setSetlistPreviewIndex(prev => Math.max(0, prev - 1));
      return;
    }

    if (setlistPreviewWaiting) {
      setSetlistPreviewWaiting(false);
      return;
    }

    setSetlistPreviewWaiting(true);
    setSetlistPreviewIndex(prev => Math.min(SAMPLE_SETLIST_STATE.queue.length, prev + 1));
  };

  return (
    <div
      style={{
        height: '100%',
        boxSizing: 'border-box',
        padding: '18px 22px',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        minWidth: 0,
      }}
    >
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 16,
        marginBottom: 14,
        flexShrink: 0,
        flexWrap: 'wrap',
      }}>
        <div style={{ minWidth: 0, flex: '1 1 260px' }}>
          <div style={{ color: '#888', fontSize: 13, marginBottom: 5 }}>
            {t('common.settings')} &gt; {t('overlays.ui.title')} &gt; {kind === 'lyrics' ? t('overlays.ui.lyricsOverlay') : t('overlays.ui.setlistOverlay')} &gt; {picker === 'new' ? t('overlays.picker.newTitle') : displayOverlayDesignName(t, selectedDesign)}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
            <h2 style={{ color: '#fff', margin: 0, fontSize: 22, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {picker === 'new' ? t('overlays.picker.newTitle') : picker === 'switch' ? t('overlays.picker.changeTitle') : kind === 'lyrics' ? t('overlays.ui.lyricsEditor') : t('overlays.ui.setlistEditor')}
            </h2>
            {!picker && <div ref={designMenuRef} style={{ position: 'relative', minWidth: 0 }}>
              <button
                type="button"
                onClick={() => setDesignMenuOpen(open => !open)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  maxWidth: 280,
                  minWidth: 0,
                  padding: '7px 10px',
                  borderRadius: 999,
                  border: BORDER,
                  background: designMenuOpen ? '#303030' : PANEL_BG,
                  color: '#ddd',
                  cursor: 'pointer',
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                <span style={{ color: '#999', flex: '0 0 auto' }}>{t('overlays.ui.design')}</span>
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayOverlayDesignName(t, selectedDesign)}</span>
                <span style={{ color: '#aaa', flex: '0 0 auto' }}>⌄</span>
              </button>
              {designMenuOpen && (
                <div
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 8px)',
                    left: 0,
                    width: 280,
                    maxWidth: 'calc(100vw - 48px)',
                    background: '#242424',
                    border: BORDER,
                    borderRadius: 12,
                    padding: 8,
                    boxShadow: '0 16px 38px rgba(0,0,0,0.42)',
                    zIndex: 1000,
                  }}
                >
                  <div style={{ maxHeight: 220, overflowY: 'auto', overflowX: 'hidden', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {designs.map(design => (
                      <button
                        key={design.id}
                        type="button"
                        onClick={() => selectDesignFromMenu(design.id)}
                        style={{
                          background: design.id === selectedDesign.id ? 'rgba(var(--accent-color-rgb), 0.18)' : 'transparent',
                          border: design.id === selectedDesign.id ? '1px solid var(--accent-color)' : '1px solid transparent',
                          color: design.id === selectedDesign.id ? '#fff' : '#bbb',
                          borderRadius: 8,
                          padding: '8px 9px',
                          textAlign: 'left',
                          cursor: 'pointer',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          fontSize: 13,
                          fontWeight: design.id === selectedDesign.id ? 800 : 600,
                        }}
                      >
                        {displayOverlayDesignName(t, design)}
                      </button>
                    ))}
                  </div>
                  <div style={{ borderTop: '1px solid #383838', marginTop: 8, paddingTop: 8, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <SmallButton onClick={addDesignFromMenu}>新增</SmallButton>
                    <SmallButton onClick={duplicateDesignFromMenu}>複製</SmallButton>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <SmallButton onClick={deleteDesignFromMenu} disabled={designs.length <= 1 || selectedDesign.id === 'default'} danger>刪除目前設計</SmallButton>
                    </div>
                  </div>
                </div>
              )}
            </div>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {copied && <span style={{ color: 'var(--accent-color)', fontSize: 12 }}>{copied}</span>}
          {!picker && <SmallButton onClick={copyLink}>複製 OBS 連結</SmallButton>}
          {!picker && <SmallButton onClick={saveDraft} primary disabled={!isDirty}>儲存</SmallButton>}
          {!picker && <SmallButton onClick={revertDraft} disabled={!isDirty}>還原</SmallButton>}
          {!picker && <SmallButton onClick={resetDesign}>重設此設計</SmallButton>}
          <SmallButton onClick={onClose}>返回</SmallButton>
        </div>
      </div>

      {picker ? (
        <ThemePicker
          key={`${picker}-${selectedDesign.id}-${pickerSelection?.token ?? 0}`}
          kind={kind}
          mode={picker}
          initial={currentChoice}
          initialSelection={pickerSelection?.choice}
          extraThemes={pickerExtraThemes}
          sideTop={(
            <PickerImportArea
              kind={kind}
              onImported={(choice) => setPickerSelection({ choice, token: Date.now() })}
              onAddAsOtherType={onSwitchEditor ? addAsOtherType : undefined}
            />
          )}
          initialName=""
          namePlaceholder={kind === 'lyrics' ? t('overlays.defaults.newLyricsDesign') : t('overlays.defaults.newSetlistDesign')}
          previewDesign={pickerPreviewDesign}
          onUse={usePickedTheme}
          onCancel={cancelPicker}
        />
      ) : (
      <div ref={editorViewportRef} style={{
        flex: 1,
        minHeight: 0,
        overflow: 'hidden',
        display: 'grid',
        gridTemplateAreas: '"preview inspector"',
        gridTemplateColumns: editorGridColumns,
        gridTemplateRows: 'minmax(0, 1fr)',
        gap: editorGap,
        alignItems: 'stretch',
        minWidth: 0,
      }}>
          <div style={{
            ...editorPanelStyle,
            gridArea: 'preview',
            padding: editorPanelPadding,
            overflow: 'hidden',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 12, flexShrink: 0, alignItems: 'center', flexWrap: 'wrap' }}>
              {kind === 'lyrics' ? (
                <>
                  <div style={{ color: '#aaa', fontSize: 12 }}>{t('overlays.ui.sampleLyricsPreview')}</div>
                  <LyricsPreviewControls
                    playing={lyricsPreviewPlaying}
                    onToggle={() => setLyricsPreviewPlaying(prev => !prev)}
                    time={lyricsPreviewTime}
                    duration={lyricsDuration}
                    onTimeChange={setLyricsPreviewTime}
                  />
                </>
              ) : (
                <>
                  <SegmentedControl
                    value={setlistPreviewDataMode}
                    options={[['sample', t('overlays.ui.sampleData')], ['current', t('overlays.ui.currentQueue')]]}
                    onChange={(value) => setSetlistPreviewDataMode(value as 'sample' | 'current')}
                  />
                  <SetlistPreviewControls
                    mode={setlistPreviewMode}
                    disabled={setlistPreviewDataMode === 'current'}
                    onModeChange={(mode) => {
                      setSetlistPreviewMode(mode);
                      setSetlistPreviewWaiting(mode === 'stream');
                      if (mode === 'normal') {
                        setSetlistPreviewIndex(prev => Math.min(prev, SAMPLE_SETLIST_STATE.queue.length - 1));
                      }
                    }}
                    onPrev={() => moveSetlistPreview(-1)}
                    onNext={() => moveSetlistPreview(1)}
                    onReset={resetSetlistPreview}
                  />
                </>
              )}
            </div>
            <div style={{
              flex: 1,
              minHeight: 0,
              borderRadius: 12,
              border: '1px solid #444',
              ...STAGE_BACKGROUNDS[stageBackground],
              display: 'grid',
              placeItems: 'center',
              overflow: 'hidden',
            }}>
              <PreviewStage guides={showGuides}>
                {kind === 'lyrics' ? (
                  <TemplatedLyricsOverlay
                    design={selectedLyricsDesign}
                    status={lyricsPreview.status}
                    lines={lyricsPreview.lines}
                    currentTime={lyricsPreviewTime}
                    enrichedLines={lyricsPreview.enrichedLines}
                    furiganaEnabled={true}
                    romajiEnabled={true}
                  />
                ) : (
                  <TemplatedSetlistOverlay design={selectedSetlistDesign} state={previewSetlistState} preview />
                )}
              </PreviewStage>
            </div>
            <div data-testid="stage-bar" style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, flexShrink: 0, flexWrap: 'wrap' }}>
              <SegmentedControl
                value={stageBackground}
                options={[['checker', t('overlays.look.stageChecker')], ['dark', t('overlays.look.stageDark')], ['light', t('overlays.look.stageLight')]]}
                onChange={(value) => {
                  setStageBackground(value as StageBackground);
                  localStorage.setItem(STAGE_BACKGROUND_KEY, value);
                }}
              />
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#bbb', fontSize: 12, cursor: 'pointer' }}>
                <input type="checkbox" data-testid="stage-guides" checked={showGuides} onChange={(event) => setShowGuides(event.target.checked)} style={{ accentColor: 'var(--accent-color)' }} />
                {t('overlays.look.safeArea')}
              </label>
              <span style={{ marginLeft: 'auto', color: '#777', fontSize: 12 }}>{t('overlays.look.canvasSize', { width: PREVIEW_CANVAS_WIDTH, height: PREVIEW_CANVAS_HEIGHT })}</span>
            </div>
          </div>

          <div style={{ ...editorPanelStyle, gridArea: 'inspector', padding: editorPanelPadding }}>
            <input
              value={selectedDesign.name}
              onChange={(event) => updateName(event.target.value)}
              style={{ ...fieldStyle, width: '100%', maxWidth: 'none', marginBottom: 12 }}
            />

            <ThemeCard
              kind={kind}
              design={selectedDesign}
              layoutId={currentChoice.layoutId}
              themeId={currentChoice.themeId}
              edited={themeStatus ? themeStatus.edited : kind === 'setlist' && isSetlistThemeEdited(selectedSetlistDesign.config)}
              onChange={() => setPicker('switch')}
            />

            {kind === 'lyrics' ? (
              <LyricsInspector design={selectedLyricsDesign} fonts={fonts} onChange={updateLyricsDesign} />
            ) : (
              <SetlistInspector design={selectedSetlistDesign} fonts={fonts} onChange={updateSetlistDesign} />
            )}

            <DesignLookControls
              key={`${selectedDesign.id}:${(selectedDesign.config as { customCss?: string }).customCss ?? ''}`}
              config={selectedDesign.config}
              themeManifest={themeStatus?.manifest}
              onChange={(patch) => {
                if (kind === 'lyrics') updateLyricsDesign(design => ({ ...design, config: { ...design.config, ...patch } }));
                else updateSetlistDesign(design => ({ ...design, config: { ...design.config, ...patch } }));
              }}
            />
          </div>
        </div>
      )}
      </div>
  );
};

const LyricsInspector: React.FC<{
  design: LyricsOverlayDesign;
  fonts: string[];
  onChange: (recipe: (design: LyricsOverlayDesign) => LyricsOverlayDesign) => void;
}> = ({ design, fonts, onChange }) => {
  const config = design.config;
  const updateConfig = (updates: Partial<typeof config>) => {
    onChange(current => ({ ...current, config: { ...current.config, ...updates } }));
  };

  return (
    <>
      <ControlGroup title="歌詞">
        <SelectControl label="字體" value={config.fontFamily} onChange={(fontFamily) => updateConfig({ fontFamily })} options={fonts.map(font => [font, font.replace(/["]/g, '').split(',')[0]])} />
        <CheckboxControl label="填滿高度" checked={config.lineMode === 'fill'} onChange={(checked) => updateConfig({ lineMode: checked ? 'fill' : 'count' })} />
        <NumberControl label="顯示行數" min={1} max={15} value={config.lineCount} disabled={config.lineMode === 'fill'} onChange={(lineCount) => updateConfig({ lineCount })} />
        <SelectControl label="動畫" value={config.animation} onChange={(animation) => updateConfig({ animation: animation as any })} options={[['scroll', '滑動'], ['none', '無'], ['fade', '淡入'], ['slide', '滑入'], ['scale', '縮放']]} />
        <RangeControl label="高亮大小" min={20} max={96} value={config.activeFontSize} onChange={(activeFontSize) => updateConfig({ activeFontSize })} />
        <RangeControl label="一般大小" min={16} max={72} value={config.inactiveFontSize} onChange={(inactiveFontSize) => updateConfig({ inactiveFontSize })} />
        <RangeControl label="行距" min={0} max={80} value={config.lineGap} onChange={(lineGap) => updateConfig({ lineGap })} />
        <RangeControl label="字距" min={0} max={16} value={config.letterSpacing} onChange={(letterSpacing) => updateConfig({ letterSpacing })} />
      </ControlGroup>

      <ControlGroup title="顏色與可讀性">
        <ColorControl label="高亮色" value={config.activeColor} onChange={(activeColor) => updateConfig({ activeColor })} />
        <ColorControl label="一般色" value={config.inactiveColor} onChange={(inactiveColor) => updateConfig({ inactiveColor })} />
        <ColorControl label="已唱色" value={config.passedColor} onChange={(passedColor) => updateConfig({ passedColor })} />
        <ColorControl label="描邊色" value={config.strokeColor} onChange={(strokeColor) => updateConfig({ strokeColor })} />
        <RangeControl label="描邊粗細" min={0} max={8} value={config.strokeWidth} onChange={(strokeWidth) => updateConfig({ strokeWidth })} />
        <ColorControl label="發光色" value={config.glowColor.startsWith('#') ? config.glowColor : '#ff4444'} onChange={(glowColor) => updateConfig({ glowColor })} />
        <RangeControl label="發光強度" min={0} max={1} step={0.05} value={config.glowStrength} onChange={(glowStrength) => updateConfig({ glowStrength })} />
      </ControlGroup>

      <ControlGroup title="標音輔助">
        <SelectControl label="字上標音" value={config.furiganaPolicy} onChange={(furiganaPolicy) => updateConfig({ furiganaPolicy: furiganaPolicy as any })} options={[['follow_app', '跟隨 App'], ['show', '顯示'], ['hide', '隱藏']]} />
        <SelectControl label="羅馬拼音" value={config.romajiPolicy} onChange={(romajiPolicy) => updateConfig({ romajiPolicy: romajiPolicy as any })} options={[['follow_app', '跟隨 App'], ['show', '顯示'], ['hide', '隱藏']]} />
        {config.romajiPolicy !== 'hide' && (
          <>
            <RangeControl label="羅馬拼音字距" min={0} max={16} value={config.romajiLetterSpacing} onChange={(romajiLetterSpacing) => updateConfig({ romajiLetterSpacing })} />
            <RangeControl label="羅馬拼音上方間距" min={-20} max={40} value={config.romajiMarginTop} onChange={(romajiMarginTop) => updateConfig({ romajiMarginTop })} />
          </>
        )}
      </ControlGroup>
    </>
  );
};

const SETLIST_TEMPLATE_CAPABILITIES: Record<SetlistTemplateId, {
  currentControl: boolean;
  upcomingControl: boolean;
  history: boolean;
  counts: boolean;
  numbering: boolean;
  thumbnails: boolean;
  density: boolean;
  frame: boolean;
  scrolling: boolean;
  gridColumns: boolean;
  templateOptions: 'pager' | 'cassette' | 'stage' | 'photo' | 'vertical' | 'disk' | 'graphic' | null;
}> = {
  classic_list: {
    currentControl: true,
    upcomingControl: true,
    history: true,
    counts: true,
    numbering: true,
    thumbnails: true,
    density: true,
    frame: true,
    scrolling: true,
    gridColumns: false,
    templateOptions: null,
  },
  record_card: {
    currentControl: true,
    upcomingControl: true,
    history: false,
    counts: true,
    numbering: false,
    thumbnails: true,
    density: true,
    frame: true,
    scrolling: true,
    gridColumns: false,
    templateOptions: null,
  },
  compact_strip: {
    currentControl: true,
    upcomingControl: true,
    history: false,
    counts: true,
    numbering: false,
    thumbnails: true,
    density: true,
    frame: true,
    scrolling: true,
    gridColumns: false,
    templateOptions: null,
  },
  neon_signboard: {
    currentControl: true,
    upcomingControl: true,
    history: true,
    counts: true,
    numbering: true,
    thumbnails: false,
    density: true,
    frame: true,
    scrolling: true,
    gridColumns: false,
    templateOptions: null,
  },
  countdown_counter: {
    currentControl: true,
    upcomingControl: true,
    history: false,
    counts: true,
    numbering: true,
    thumbnails: false,
    density: true,
    frame: true,
    scrolling: true,
    gridColumns: false,
    templateOptions: null,
  },
  index_grid: {
    currentControl: true,
    upcomingControl: true,
    history: false,
    counts: true,
    numbering: true,
    thumbnails: false,
    density: true,
    frame: true,
    scrolling: true,
    gridColumns: true,
    templateOptions: null,
  },
  pager_console: {
    currentControl: true,
    upcomingControl: true,
    history: false,
    counts: false,
    numbering: true,
    thumbnails: false,
    density: false,
    frame: false,
    scrolling: true,
    gridColumns: false,
    templateOptions: 'pager',
  },
  cassette_deck: {
    currentControl: false,
    upcomingControl: false,
    history: false,
    counts: false,
    numbering: false,
    thumbnails: true,
    density: false,
    frame: false,
    scrolling: false,
    gridColumns: false,
    templateOptions: 'cassette',
  },
  stage_marquee: {
    currentControl: true,
    upcomingControl: true,
    history: true,
    counts: true,
    numbering: true,
    thumbnails: false,
    density: true,
    frame: true,
    scrolling: true,
    gridColumns: false,
    templateOptions: 'stage',
  },
  photo_stack: {
    currentControl: false,
    upcomingControl: false,
    history: false,
    counts: false,
    numbering: false,
    thumbnails: true,
    density: false,
    frame: false,
    scrolling: false,
    gridColumns: false,
    templateOptions: 'photo',
  },
  vertical_column: {
    currentControl: true,
    upcomingControl: true,
    history: false,
    counts: false,
    numbering: false,
    thumbnails: false,
    density: false,
    frame: false,
    scrolling: true,
    gridColumns: false,
    templateOptions: 'vertical',
  },
  spinning_disk_list: {
    currentControl: false,
    upcomingControl: false,
    history: true,
    counts: false,
    numbering: false,
    thumbnails: false,
    density: false,
    frame: false,
    scrolling: true,
    gridColumns: false,
    templateOptions: 'disk',
  },
};

const SetlistInspector: React.FC<{
  design: SetlistOverlayDesign;
  fonts: string[];
  onChange: (recipe: (design: SetlistOverlayDesign) => SetlistOverlayDesign) => void;
}> = ({ design, fonts, onChange }) => {
  const { t } = useTranslation();
  const config = design.config;
  const capabilities = SETLIST_TEMPLATE_CAPABILITIES[config.templateId];
  const updateConfig = (updates: Partial<typeof config>) => {
    onChange(current => ({ ...current, config: { ...current.config, ...updates } }));
  };
  const updateTemplateOptions = (updates: Partial<typeof config.templateOptions>) => {
    onChange(current => ({
      ...current,
      config: {
        ...current.config,
        templateOptions: { ...current.config.templateOptions, ...updates },
      },
    }));
  };
  return (
    <>
      <ControlGroup title="歌單">
        <SelectControl label="字體" value={config.fontFamily} onChange={(fontFamily) => updateConfig({ fontFamily })} options={fonts.map(font => [font, font.replace(/["]/g, '').split(',')[0]])} />
        <ColorControl label="主色" value={config.accentColor} onChange={(accentColor) => updateConfig({ accentColor })} />
        <ColorControl label="文字色" value={config.textColor} onChange={(textColor) => updateConfig({ textColor })} />
        <ColorControl label="次要文字" value={config.secondaryColor} onChange={(secondaryColor) => updateConfig({ secondaryColor })} />
      </ControlGroup>

      <ControlGroup title="顯示內容">
        {capabilities.currentControl && (
          <CheckboxControl label="目前歌曲" checked={config.showCurrent} onChange={(showCurrent) => updateConfig({ showCurrent })} />
        )}
        {capabilities.upcomingControl && (
          <CheckboxControl label={config.templateId === 'pager_console' ? '底部跑馬' : '待播'} checked={config.showUpcoming} onChange={(showUpcoming) => updateConfig({ showUpcoming })} />
        )}
        {capabilities.history && (
          <CheckboxControl label="已唱" checked={config.showHistory} onChange={(showHistory) => updateConfig({ showHistory })} />
        )}
        {capabilities.counts && (
          <CheckboxControl label="數量" checked={config.showCounts} onChange={(showCounts) => updateConfig({ showCounts })} />
        )}
        <CheckboxControl label="歌手" checked={config.showArtist} onChange={(showArtist) => updateConfig({ showArtist })} />
        {capabilities.numbering && (
          <CheckboxControl label="編號" checked={config.showNumbering} onChange={(showNumbering) => updateConfig({ showNumbering })} />
        )}
        {capabilities.thumbnails && (
          <CheckboxControl label="縮圖" checked={config.showThumbnails} onChange={(showThumbnails) => updateConfig({ showThumbnails })} />
        )}
        <CheckboxControl label="時長" checked={config.showDuration} onChange={(showDuration) => updateConfig({ showDuration })} />
      </ControlGroup>

      <ControlGroup title="標籤與動態">
        <TextControl label="目前" value={config.currentLabel} onChange={(currentLabel) => updateConfig({ currentLabel })} />
        {capabilities.upcomingControl && (
          <TextControl label={config.templateId === 'pager_console' ? '待播跑馬標籤' : '待播'} value={config.upcomingLabel} onChange={(upcomingLabel) => updateConfig({ upcomingLabel })} />
        )}
        {capabilities.history && config.templateId !== 'spinning_disk_list' && (
          <TextControl label="已唱" value={config.historyLabel} onChange={(historyLabel) => updateConfig({ historyLabel })} />
        )}
        {capabilities.density && (
          <SelectControl label="密度" value={config.density} onChange={(density) => updateConfig({ density: density as any })} options={[['compact', '緊湊'], ['comfortable', '舒適']]} />
        )}
        {capabilities.frame && (
          <>
            <SelectControl label="外框" value={config.frameStyle} onChange={(frameStyle) => updateConfig({ frameStyle: frameStyle as any })} options={[['solid', '實色'], ['glass', '玻璃'], ['neon', '霓虹']]} />
            <RangeControl label="外框圓角" min={0} max={48} value={config.outerRadius} onChange={(outerRadius) => updateConfig({ outerRadius })} />
            <RangeControl label="內部項目圓角" min={0} max={32} value={config.innerRadius} onChange={(innerRadius) => updateConfig({ innerRadius })} />
          </>
        )}
        <RangeControl
          label="overlays.ui.overallOpacity"
          min={0}
          max={1}
          step={0.05}
          value={config.overallOpacity}
          displayValue={`${Math.round(config.overallOpacity * 100)}%`}
          onChange={(overallOpacity) => updateConfig({ overallOpacity })}
        />
        {capabilities.gridColumns && (
          <RangeControl label="欄數" min={2} max={6} value={config.gridColumns} onChange={(gridColumns) => updateConfig({ gridColumns })} />
        )}
        {capabilities.templateOptions === 'graphic' && (
          <>
            <RangeControl label="裝飾強度" min={0} max={1} step={0.05} value={config.templateOptions.decorationIntensity} displayValue={`${Math.round(config.templateOptions.decorationIntensity * 100)}%`} onChange={(decorationIntensity) => updateTemplateOptions({ decorationIntensity })} />
            <RangeControl label="材質紋理" min={0} max={1} step={0.05} value={config.templateOptions.textureOpacity} displayValue={`${Math.round(config.templateOptions.textureOpacity * 100)}%`} onChange={(textureOpacity) => updateTemplateOptions({ textureOpacity })} />
            <SelectControl label="裝飾動態" value={config.templateOptions.motionDetail} onChange={(motionDetail) => updateTemplateOptions({ motionDetail: motionDetail as any })} options={[['off', '關閉'], ['subtle', '細緻'], ['full', '完整']]} />
          </>
        )}
        {capabilities.templateOptions === 'pager' && (
          <>
            <SelectControl label="文字效果" value={config.templateOptions.textEffect} onChange={(textEffect) => updateTemplateOptions({ textEffect: textEffect as any })} options={[['normal', '一般'], ['lcd', 'LCD'], ['pixel', '像素感']]} />
            <SelectControl label="跑馬內容" value={config.templateOptions.tickerSource} onChange={(tickerSource) => updateTemplateOptions({ tickerSource: tickerSource as any })} options={[['upcoming', '待播清單'], ['history', '已唱清單']]} />
            {config.templateOptions.tickerSource === 'history' && (
              <TextControl label="已唱跑馬標籤" value={config.historyLabel} onChange={(historyLabel) => updateConfig({ historyLabel })} />
            )}
            <TextControl label="左下文字" value={config.templateOptions.footerLabel} onChange={(footerLabel) => updateTemplateOptions({ footerLabel })} />
            <RangeControl label="跑馬速度" min={1} max={10} value={config.templateOptions.tickerSpeed} onChange={(tickerSpeed) => updateTemplateOptions({ tickerSpeed })} />
            <RangeControl label="材質紋理" min={0} max={1} step={0.05} value={config.templateOptions.textureOpacity} displayValue={`${Math.round(config.templateOptions.textureOpacity * 100)}%`} onChange={(textureOpacity) => updateTemplateOptions({ textureOpacity })} />
          </>
        )}
        {capabilities.templateOptions === 'cassette' && (
          <>
            <RangeControl label="卡帶深度" min={0} max={1} step={0.05} value={config.templateOptions.cassetteDepth} displayValue={`${Math.round(config.templateOptions.cassetteDepth * 100)}%`} onChange={(cassetteDepth) => updateTemplateOptions({ cassetteDepth })} />
            <RangeControl label="材質紋理" min={0} max={1} step={0.05} value={config.templateOptions.textureOpacity} displayValue={`${Math.round(config.templateOptions.textureOpacity * 100)}%`} onChange={(textureOpacity) => updateTemplateOptions({ textureOpacity })} />
            <SelectControl label="轉盤動畫" value={config.templateOptions.diskSpinMode} onChange={(diskSpinMode) => updateTemplateOptions({ diskSpinMode: diskSpinMode as any })} options={[['off', '關閉'], ['current', '旋轉'], ['all', '旋轉']]} />
            <RangeControl label="轉盤速度" min={1} max={10} value={config.templateOptions.diskSpinSpeed} onChange={(diskSpinSpeed) => updateTemplateOptions({ diskSpinSpeed })} />
          </>
        )}
        {capabilities.templateOptions === 'stage' && (
          <>
            <SelectControl label="燈光動畫" value={config.templateOptions.lightAnimation} onChange={(lightAnimation) => updateTemplateOptions({ lightAnimation: lightAnimation as any })} options={[['off', '關閉'], ['breathe', '呼吸'], ['flash', '閃爍'], ['chase', '追光'], ['rainbow', '彩虹']]} />
            <SelectControl label="燈光色" value={config.templateOptions.lightPalette} onChange={(lightPalette) => updateTemplateOptions({ lightPalette: lightPalette as any })} options={[['accent', '主色'], ['warm', '暖色'], ['cool', '冷色'], ['rainbow', '彩虹']]} />
            <RangeControl label="燈光速度" min={1} max={10} value={config.templateOptions.tickerSpeed} onChange={(tickerSpeed) => updateTemplateOptions({ tickerSpeed })} />
            <RangeControl label="裝飾強度" min={0} max={1} step={0.05} value={config.templateOptions.decorationIntensity} displayValue={`${Math.round(config.templateOptions.decorationIntensity * 100)}%`} onChange={(decorationIntensity) => updateTemplateOptions({ decorationIntensity })} />
          </>
        )}
        {capabilities.templateOptions === 'photo' && (
          <>
            <RangeControl label="相框質感" min={0} max={1} step={0.05} value={config.templateOptions.textureOpacity} displayValue={`${Math.round(config.templateOptions.textureOpacity * 100)}%`} onChange={(textureOpacity) => updateTemplateOptions({ textureOpacity })} />
            <RangeControl label="卡片角度" min={0} max={1} step={0.05} value={config.templateOptions.decorationIntensity} displayValue={`${Math.round(config.templateOptions.decorationIntensity * 100)}%`} onChange={(decorationIntensity) => updateTemplateOptions({ decorationIntensity })} />
            <SelectControl label="滑卡動畫" value={config.templateOptions.cardTransition} onChange={(cardTransition) => updateTemplateOptions({ cardTransition: cardTransition as any })} options={[['slide', '開啟'], ['none', '關閉']]} />
            <RangeControl label="目前發光" min={0} max={1} step={0.05} value={config.templateOptions.currentGlow} displayValue={`${Math.round(config.templateOptions.currentGlow * 100)}%`} onChange={(currentGlow) => updateTemplateOptions({ currentGlow })} />
            <ColorControl label="音符色" value={config.templateOptions.noteColor} onChange={(noteColor) => updateTemplateOptions({ noteColor })} />
          </>
        )}
        {capabilities.templateOptions === 'vertical' && (
          <>
            <RangeControl label="左右留白" min={0} max={28} value={config.templateOptions.contentInset} displayValue={`${config.templateOptions.contentInset}%`} onChange={(contentInset) => updateTemplateOptions({ contentInset })} />
            <RangeControl label="頂部位置" min={0} max={70} value={config.templateOptions.topOffset} displayValue={`${config.templateOptions.topOffset}%`} onChange={(topOffset) => updateTemplateOptions({ topOffset })} />
            <RangeControl label="項目間距" min={0} max={28} value={config.templateOptions.rowGap} onChange={(rowGap) => updateTemplateOptions({ rowGap })} />
            <RangeControl label="標題底色" min={0} max={1} step={0.05} value={config.templateOptions.titleBarOpacity} displayValue={`${Math.round(config.templateOptions.titleBarOpacity * 100)}%`} onChange={(titleBarOpacity) => updateTemplateOptions({ titleBarOpacity })} />
            <RangeControl label="分隔線" min={0} max={1} step={0.05} value={config.templateOptions.dividerOpacity} displayValue={`${Math.round(config.templateOptions.dividerOpacity * 100)}%`} onChange={(dividerOpacity) => updateTemplateOptions({ dividerOpacity })} />
            <RangeControl label="目前字級" min={14} max={54} value={config.templateOptions.currentFontSize} onChange={(currentFontSize) => updateTemplateOptions({ currentFontSize })} />
            <RangeControl label="待播字級" min={9} max={28} value={config.templateOptions.reserveFontSize} onChange={(reserveFontSize) => updateTemplateOptions({ reserveFontSize })} />
          </>
        )}
        {capabilities.templateOptions === 'disk' && (
          <>
            <RangeControl label="列間距" min={0} max={28} value={config.templateOptions.rowGap} onChange={(rowGap) => updateTemplateOptions({ rowGap })} />
            <RangeControl label="已唱透明度" min={0.1} max={1} step={0.05} value={config.templateOptions.rowOpacity} displayValue={`${Math.round(config.templateOptions.rowOpacity * 100)}%`} onChange={(rowOpacity) => updateTemplateOptions({ rowOpacity })} />
            <RangeControl label="目前發光" min={0} max={1} step={0.05} value={config.templateOptions.currentGlow} displayValue={`${Math.round(config.templateOptions.currentGlow * 100)}%`} onChange={(currentGlow) => updateTemplateOptions({ currentGlow })} />
            <RangeControl label="圓盤大小" min={16} max={64} value={config.templateOptions.diskSize} onChange={(diskSize) => updateTemplateOptions({ diskSize })} />
            <SelectControl label="圓盤樣式" value={config.templateOptions.diskStyle} onChange={(diskStyle) => updateTemplateOptions({ diskStyle: diskStyle as any })} options={[['vinyl', '唱片'], ['thumbnail', '縮圖'], ['ring', '圓環'], ['dot', '圓點']]} />
            {config.templateOptions.diskStyle === 'thumbnail' && (
              <RangeControl label="縮圖邊框" min={0} max={8} value={config.templateOptions.diskBorderWidth} displayValue={`${config.templateOptions.diskBorderWidth}px`} onChange={(diskBorderWidth) => updateTemplateOptions({ diskBorderWidth })} />
            )}
            <SelectControl label="旋轉" value={config.templateOptions.diskSpinMode} onChange={(diskSpinMode) => updateTemplateOptions({ diskSpinMode: diskSpinMode as any })} options={[['off', '關閉'], ['current', '目前歌曲'], ['all', '全部']]} />
            <RangeControl label="旋轉速度" min={1} max={10} value={config.templateOptions.diskSpinSpeed} onChange={(diskSpinSpeed) => updateTemplateOptions({ diskSpinSpeed })} />
          </>
        )}
        {capabilities.scrolling && (
          <>
            <CheckboxControl label="清單滾動" checked={config.autoScroll} onChange={(autoScroll) => updateConfig({ autoScroll })} />
            <RangeControl label="滾動速度" min={1} max={10} value={config.autoScrollSpeed} onChange={(autoScrollSpeed) => updateConfig({ autoScrollSpeed })} />
            <RangeControl
              label="停留時間"
              min={0}
              max={5}
              step={0.1}
              value={Number((config.autoScrollPauseMs / 1000).toFixed(1))}
              displayValue={`${(config.autoScrollPauseMs / 1000).toFixed(1)}s`}
              onChange={(seconds) => updateConfig({ autoScrollPauseMs: Math.round(seconds * 1000) })}
            />
          </>
        )}
        <SelectControl label="換歌動畫" value={config.changeAnimation} onChange={(changeAnimation) => updateConfig({ changeAnimation: changeAnimation as any })} options={[['none', '無'], ['fade', '淡入'], ['slide', '滑入']]} />
        <SelectControl label="空狀態" value={config.emptyState} onChange={(emptyState) => updateConfig({ emptyState: emptyState as any })} options={[['waiting', '顯示等待文字'], ['hide', '隱藏']]} />
        <div style={{ color: '#888', fontSize: 12, lineHeight: 1.5 }}>
          {t('overlays.ui.emptyStateDescription')}
        </div>
        {config.emptyState === 'waiting' && (
          <>
            <TextControl label="等待文字" value={config.waitingText} onChange={(waitingText) => updateConfig({ waitingText })} />
            <CheckboxControl label="顯示待播歌名" checked={config.showWaitingSongTitle} onChange={(showWaitingSongTitle) => updateConfig({ showWaitingSongTitle })} />
          </>
        )}
      </ControlGroup>
    </>
  );
};

type StageBackground = 'checker' | 'dark' | 'light';
const STAGE_BACKGROUND_KEY = 'khelper_overlay_stage_background';
const STAGE_BACKGROUNDS: Record<StageBackground, React.CSSProperties> = {
  checker: {
    backgroundImage: 'linear-gradient(45deg, #2a2a2a 25%, transparent 25%), linear-gradient(-45deg, #2a2a2a 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2a2a 75%), linear-gradient(-45deg, transparent 75%, #2a2a2a 75%)',
    backgroundSize: '20px 20px',
    backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
    backgroundColor: '#1b1b1b',
  },
  dark: { backgroundColor: '#0d0d10' },
  light: { backgroundColor: '#e9e9ec' },
};

/** Broadcast safe areas: 5% (action safe) and 10% (title safe) in from each edge, plus the center lines. */
const SafeAreaGuides: React.FC = () => (
  <div data-testid="safe-area-guides" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 10 }}>
    <div style={{ position: 'absolute', inset: '5%', border: '3px dashed rgba(255, 196, 0, 0.85)' }} />
    <div style={{ position: 'absolute', inset: '10%', border: '3px dotted rgba(0, 229, 255, 0.85)' }} />
    <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, borderLeft: '2px solid rgba(255,255,255,0.35)' }} />
    <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, borderTop: '2px solid rgba(255,255,255,0.35)' }} />
  </div>
);

const PreviewStage: React.FC<{ children: React.ReactNode; guides?: boolean }> = ({ children, guides = false }) => {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const element = frameRef.current;
    if (!element) return;

    const updateSize = () => setFrameSize({
      width: element.clientWidth,
      height: element.clientHeight,
    });
    updateSize();

    const observer = new ResizeObserver(updateSize);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const scale = frameSize.width > 0 && frameSize.height > 0
    ? Math.min(frameSize.width / PREVIEW_CANVAS_WIDTH, frameSize.height / PREVIEW_CANVAS_HEIGHT)
    : 0.5;
  const scaledWidth = PREVIEW_CANVAS_WIDTH * scale;
  const scaledHeight = PREVIEW_CANVAS_HEIGHT * scale;

  return (
    <div
      ref={frameRef}
      style={{
        width: '100%',
        height: '100%',
        maxWidth: '100%',
        maxHeight: '100%',
        border: '1px solid rgba(255,255,255,0.12)',
        overflow: 'hidden',
        position: 'relative',
        display: 'grid',
        placeItems: 'center',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          width: scaledWidth,
          height: scaledHeight,
          position: 'relative',
          overflow: 'hidden',
          flex: '0 0 auto',
        }}
      >
        <div
          style={{
            width: PREVIEW_CANVAS_WIDTH,
            height: PREVIEW_CANVAS_HEIGHT,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
            position: 'absolute',
            inset: 0,
            overflow: 'hidden',
          }}
        >
          {children}
          {guides && <SafeAreaGuides />}
        </div>
      </div>
    </div>
  );
};

const LyricsPreviewControls: React.FC<{
  playing: boolean;
  time: number;
  duration: number;
  onToggle: () => void;
  onTimeChange: (time: number) => void;
}> = ({ playing, time, duration, onToggle, onTimeChange }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: '1 1 230px' }}>
    <SmallButton onClick={onToggle}>{playing ? '暫停預覽' : '播放預覽'}</SmallButton>
    <input type="range" min={0} max={duration} step={0.1} value={Math.min(time, duration)} onChange={(event) => onTimeChange(Number(event.target.value))} style={{ flex: '1 1 120px', minWidth: 80, accentColor: 'var(--accent-color)' }} />
    <span style={{ color: '#aaa', fontSize: 12, width: 40, textAlign: 'right' }}>{formatTime(time)}</span>
  </div>
);

const SetlistPreviewControls: React.FC<{
  mode: 'normal' | 'stream';
  disabled: boolean;
  onModeChange: (mode: 'normal' | 'stream') => void;
  onPrev: () => void;
  onNext: () => void;
  onReset: () => void;
}> = ({ mode, disabled, onModeChange, onPrev, onNext, onReset }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 8, opacity: disabled ? 0.45 : 1, pointerEvents: disabled ? 'none' : 'auto', flexWrap: 'wrap', minWidth: 0 }}>
    <SegmentedControl
      value={mode}
      options={[['normal', '一般模式'], ['stream', '直播模式']]}
      onChange={(value) => onModeChange(value as 'normal' | 'stream')}
    />
    <PreviewIconButton icon={PrevIcon} title="預覽上一首" onClick={onPrev} />
    <PreviewIconButton icon={NextIcon} title="預覽下一首" onClick={onNext} />
    <PreviewIconButton icon={ReplayIcon} title="重設預覽狀態" onClick={onReset} />
  </div>
);

const PreviewIconButton: React.FC<{ icon: string; title: string; onClick: () => void }> = ({ icon, title, onClick }) => {
  const { t } = useTranslation();
  return (
  <button
    type="button"
    title={overlayUiText(t, title)}
    onClick={onClick}
    style={{
      width: 28,
      height: 28,
      border: 'none',
      background: 'transparent',
      borderRadius: 6,
      padding: 5,
      cursor: 'pointer',
      opacity: 0.68,
      display: 'grid',
      placeItems: 'center',
      transition: 'opacity 160ms ease, background-color 160ms ease',
    }}
    onMouseEnter={(event) => {
      event.currentTarget.style.opacity = '1';
      event.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.08)';
    }}
    onMouseLeave={(event) => {
      event.currentTarget.style.opacity = '0.68';
      event.currentTarget.style.backgroundColor = 'transparent';
    }}
  >
    <img src={icon} alt="" style={{ width: 16, height: 16, filter: 'brightness(0) invert(1)' }} />
  </button>
  );
};

const formatTime = (seconds: number) => {
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
};

const editorPanelStyle: React.CSSProperties = {
  background: CONTROL_BG,
  border: BORDER,
  borderRadius: 12,
  padding: 14,
  display: 'flex',
  flexDirection: 'column',
  minWidth: 0,
  minHeight: 0,
  overflowY: 'auto',
  overflowX: 'hidden',
};

const SectionTitle: React.FC<{ title: string }> = ({ title }) => {
  const { t } = useTranslation();
  return (
    <h2 style={{ margin: '0 0 12px 0', fontSize: 18, color: '#fff', borderLeft: '4px solid var(--accent-color)', paddingLeft: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
      <img
        src={ObsLinkIcon}
        alt=""
        aria-hidden="true"
        style={{ width: 18, height: 18, filter: 'brightness(0) invert(1)', opacity: 0.9, flexShrink: 0 }}
      />
      <span>{overlayUiText(t, title)}</span>
    </h2>
  );
};

const ControlGroup: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => {
  const { t } = useTranslation();
  return (
    <div style={{ borderTop: '1px solid #3a3a3a', paddingTop: 12, marginTop: 12, display: 'flex', flexDirection: 'column', gap: 9 }}>
      <div style={{ color: '#fff', fontSize: 13, fontWeight: 700 }}>{overlayUiText(t, title)}</div>
      {children}
    </div>
  );
};

const SmallButton: React.FC<{ children: React.ReactNode; onClick: () => void; primary?: boolean; disabled?: boolean; danger?: boolean }> = ({ children, onClick, primary, disabled, danger }) => {
  const { t } = useTranslation();
  return (
  <button
    onClick={onClick}
    disabled={disabled}
    style={{
      border: primary ? 'none' : BORDER,
      background: primary ? 'var(--accent-color)' : PANEL_BG,
      color: primary ? '#041014' : danger ? '#ff8b8b' : '#ddd',
      borderRadius: 8,
      padding: '8px 10px',
      cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.45 : 1,
      fontWeight: primary ? 800 : 600,
      fontSize: 13,
      whiteSpace: 'nowrap',
      minWidth: 0,
    }}
  >
    {typeof children === 'string' ? overlayUiText(t, children) : children}
  </button>
  );
};

const SegmentedControl: React.FC<{ value: string; options: [string, string][]; onChange: (value: string) => void }> = ({ value, options, onChange }) => {
  const { t } = useTranslation();
  return (
  <div style={{ display: 'flex', flexWrap: 'wrap', background: '#202020', borderRadius: 999, padding: 3, border: BORDER, minWidth: 0 }}>
    {options.map(([optionValue, label]) => (
      <button
        key={optionValue}
        onClick={() => onChange(optionValue)}
        style={{
          border: 'none',
          borderRadius: 999,
          background: value === optionValue ? 'var(--accent-color)' : 'transparent',
          color: value === optionValue ? '#061014' : '#aaa',
          padding: '6px 10px',
          cursor: 'pointer',
          fontSize: 12,
          fontWeight: 700,
          whiteSpace: 'nowrap',
        }}
      >
        {overlayUiText(t, label)}
      </button>
    ))}
  </div>
  );
};

const SelectControl: React.FC<{ label: string; value: string; options: [string, string][]; onChange: (value: string) => void }> = ({ label, value, options, onChange }) => {
  const { t } = useTranslation();
  return (
  <label style={controlRowStyle}>
    <span>{overlayUiText(t, label)}</span>
    <select value={value} onChange={(event) => onChange(event.target.value)} style={fieldStyle}>
      {options.map(([optionValue, labelText]) => <option key={optionValue} value={optionValue}>{overlayUiText(t, labelText)}</option>)}
    </select>
  </label>
  );
};

const TextControl: React.FC<{ label: string; value: string; onChange: (value: string) => void }> = ({ label, value, onChange }) => {
  const { t } = useTranslation();
  return (
  <label style={controlRowStyle}>
    <span>{overlayUiText(t, label)}</span>
    <input value={value} onChange={(event) => onChange(event.target.value)} style={fieldStyle} />
  </label>
  );
};

const NumberControl: React.FC<{ label: string; min: number; max: number; value: number; disabled?: boolean; onChange: (value: number) => void }> = ({ label, min, max, value, disabled, onChange }) => {
  const { t } = useTranslation();
  return (
  <label style={{ ...controlRowStyle, opacity: disabled ? 0.45 : 1 }}>
    <span>{overlayUiText(t, label)}</span>
    <input
      type="number"
      min={min}
      max={max}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(Math.max(min, Math.min(max, Number(event.target.value) || min)))}
      style={{ ...fieldStyle, width: 82 }}
    />
  </label>
  );
};

const RangeControl: React.FC<{ label: string; min: number; max: number; value: number; step?: number; displayValue?: string; onChange: (value: number) => void }> = ({ label, min, max, value, step = 1, displayValue, onChange }) => {
  const { t } = useTranslation();
  return (
  <label style={{ display: 'flex', flexDirection: 'column', gap: 5, color: '#aaa', fontSize: 12, minWidth: 0 }}>
    <span style={{ display: 'flex', justifyContent: 'space-between' }}><span>{overlayUiText(t, label)}</span><span>{displayValue ?? value}</span></span>
    <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} style={{ accentColor: 'var(--accent-color)', width: '100%', minWidth: 0 }} />
  </label>
  );
};

const ColorControl: React.FC<{ label: string; value: string; onChange: (value: string) => void }> = ({ label, value, onChange }) => {
  const { t } = useTranslation();
  return (
  <label style={controlRowStyle}>
    <span>{overlayUiText(t, label)}</span>
    <input type="color" value={value.startsWith('#') ? value : '#ffffff'} onChange={(event) => onChange(event.target.value)} style={{ width: 44, height: 30, border: 'none', background: 'transparent', cursor: 'pointer', justifySelf: 'end' }} />
  </label>
  );
};

const CheckboxControl: React.FC<{ label: string; checked: boolean; onChange: (value: boolean) => void }> = ({ label, checked, onChange }) => {
  const { t } = useTranslation();
  return (
  <label style={controlRowStyle}>
    <span>{overlayUiText(t, label)}</span>
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} style={{ width: 17, height: 17, accentColor: 'var(--accent-color)', justifySelf: 'end' }} />
  </label>
  );
};

const controlRowStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(72px, 0.6fr) minmax(0, 1fr)',
  gap: 10,
  alignItems: 'center',
  color: '#aaa',
  fontSize: 12,
  minWidth: 0,
};

const fieldStyle: React.CSSProperties = {
  width: '100%',
  maxWidth: 190,
  minWidth: 0,
  background: '#1d1d1d',
  color: '#fff',
  border: BORDER,
  borderRadius: 7,
  padding: '6px 8px',
  fontSize: 12,
  boxSizing: 'border-box',
};

export default OverlayTemplateSettingsSection;
