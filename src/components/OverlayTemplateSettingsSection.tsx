import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { type TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { useLibrary } from '../contexts/LibraryContext';
import { useQueue } from '../contexts/QueueContext';
import { useUserData } from '../contexts/UserDataContext';
import {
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
import { OverlaySeasonContext } from './overlayTemplates/christmasOverlay';
import { localPathToFileUrl } from '../utils/localFileUrl';
import { displayOverlayDesignName, localizeOverlayDefaultText, overlayUiText, styleLabel, themeLabel } from './overlayTemplates/overlayUiText';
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
  createSetlistThemeConfig,
  isSetlistThemeEdited,
  listOverlayLayouts,
  lyricsConfigFromValues,
  setlistConfigFromValues,
} from '../../shared/overlayThemes';
import type { StoredThemeInfo, ThemeImportOutcome } from '../../shared/overlayThemeApi';
import type { KthemeParams } from '../../shared/ktheme';
import type { OverlayDesignExtras, OverlayMedia, OverlayMediaRef } from '../../shared/overlayExtras';
import {
  designThemeStatus,
  getThemeLibrary,
  importedChoiceId,
  importThemes,
  takeThemeOpens,
  useThemeLibrary,
  usePendingThemeOpens,
} from '../utils/overlayThemeLibrary';
import { ExportDialog, ImportResultDialog, Modal, PickerImportArea, ThemeLibraryTab, type ExportItem } from './overlayTemplates/ThemeLibraryUi';
import { applyThemeChoice, currentThemeChoice, customPickerThemes, importedThemeChoice, useThemeDrop } from './overlayTemplates/themeLibraryHelpers';
import { DesignLookControls } from './overlayTemplates/DesignLookControls';
import { BoxStage } from './overlayTemplates/BoxStage';
import { LINE_OFFSET_MAX, LINE_OFFSET_SLIDER_MAX, LYRICS_ENTRANCES, LYRICS_IDLE_MOTIONS, resolveLyricsEngine } from '../../shared/lyricsEngine';
import { createLyricsThemeConfig, lyricsHiddenBlocks, lyricsLayoutEngine, lyricsLayoutOf, lyricsStyleOf } from '../../shared/lyricsThemes';
import { boxAfterShapeChange, defaultBox, getDesignBox, layoutIdOf, minBox, obsLink, obsSourceSize, scaleBox, STAGE_SIZES, withBox, type OverlayBox, type StageOrientation } from '../../shared/overlayBox';
import {
  CardGrid,
  CardRow,
  EmptyRow,
  OverlayCard,
  OverlayIconButton,
  RowHeader,
  SearchToggle,
  SeeAllButton,
  SelectBar,
  TextIconButton,
  ObsCopiedToast,
  ObsDragPill,
  SaveFailedNotice,
  type CardMenuItem,
} from './overlayTemplates/OverlayCardUi';
import { matchesQuery, starredFirst, useSelection, useStars } from './overlayTemplates/overlayCardHelpers';
import PrevIcon from '../assets/icons/prev.svg';
import NextIcon from '../assets/icons/next.svg';
import ReplayIcon from '../assets/icons/replay.svg';
import PlayIcon from '../assets/icons/play.svg';
import PauseIcon from '../assets/icons/pause.svg';
import ObsLinkIcon from '../assets/icons/obs_link.svg';
import AddIcon from '../assets/icons/add.svg';
import EditIcon from '../assets/icons/edit.svg';
import StarIcon from '../assets/icons/star.svg';
import StarFilledIcon from '../assets/icons/star_filled.svg';
import UpdateIcon from '../assets/icons/update_base.svg';
import ImportIcon from '../assets/icons/file_import.svg';
import ExportIcon from '../assets/icons/file_export.svg';
import CopyIcon from '../assets/icons/copy.svg';
import LinkIcon from '../assets/icons/link.svg';
import UnlinkIcon from '../assets/icons/unlink.svg';
import DeleteIcon from '../assets/icons/delete.svg';
import SelectAllIcon from '../assets/icons/multi_select.svg';
import SaveIcon from '../assets/icons/save_lrc.svg';
import UndoIcon from '../assets/icons/undo.svg';
import RedoIcon from '../assets/icons/redo.svg';
import CloseIcon from '../assets/icons/cancel.svg';
import InfoIcon from '../assets/icons/about.svg';
import ResetIcon from '../assets/icons/reset_times.svg';
import BackIcon from '../assets/icons/arrow_left.svg';
import { appConfirm } from './AppDialog';
import { trackObsLink } from '../utils/obsLinkAnalytics';

const CONTROL_BG = 'var(--n-2a2a2a)';
const BORDER = '1px solid var(--n-3a3a3a)';
const DESIGN_STARS_KEY = 'khelper_overlay_starred_designs';

interface OverlayTemplateSettingsSectionProps {
  onOpenEditor: (kind: OverlayKind, designId?: string, mode?: 'edit' | 'new', options?: OverlayEditorOpenOptions) => void;
}

/** The Overlays page's overview: the person's designs (lyrics and setlist) and the theme library. */
const OverlayTemplateSettingsSection: React.FC<OverlayTemplateSettingsSectionProps> = ({ onOpenEditor }) => {
  const { t } = useTranslation();
  const { overlayTemplates, setOverlayTemplates, settingsSaveFailed } = useUserData();
  const { themes: themeLibrary } = useThemeLibrary();
  const [copied, setCopied] = useState<string | null>(null);
  const [tab, setTab] = useState<'designs' | 'library'>('designs');
  const [importResults, setImportResults] = useState<ThemeImportOutcome[] | null>(null);
  const [exportItems, setExportItems] = useState<ExportItem[] | null>(null);
  const pendingOpens = usePendingThemeOpens();
  const selection = useSelection();
  const stars = useStars(DESIGN_STARS_KEY);
  const [undo, setUndo] = useState<{ message: string; note?: string; previous: OverlayTemplatesConfig } | null>(null);
  const [obsCopied, setObsCopied] = useState<ObsCopied | null>(null);
  const closeObsCopied = useCallback(() => setObsCopied(null), []);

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
    // The newest version, same style (or its first style if the update dropped it).
    const result = applyThemeChoice(kind, { themeId: importedChoiceId(status.stored.id), styleId: status.ref.style ?? status.style?.id ?? '' }, design.config, themeLibrary);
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
    setObsCopied(await copyObsLink(t, kind, designFor(kind, designId)));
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

  /** Renames a design in place. Its id, which OBS links use, stays the same. */
  const renameDesign = (kind: OverlayKind, designId: string, name: string) => {
    updateConfig(kind === 'lyrics'
      ? { ...overlayTemplates, lyricsDesigns: overlayTemplates.lyricsDesigns.map(design => design.id === designId ? { ...design, name } : design) }
      : { ...overlayTemplates, setlistDesigns: overlayTemplates.setlistDesigns.map(design => design.id === designId ? { ...design, name } : design) });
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
    selection.clear();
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
  // Only keys of designs that still exist count (a deleted design can't stay selected).
  const selectedItems = selection.selected.filter(key => allKeys.includes(key)).map(parseSelectionKey);

  const groupProps = (kind: OverlayKind) => ({
    kind,
    selection,
    selecting: selectedItems.length > 0,
    stars,
    onAdd: () => onOpenEditor(kind, undefined, 'new'),
    onEdit: (id: string) => onOpenEditor(kind, id, 'edit'),
    onDuplicate: (id: string) => duplicateDesigns([{ kind, id }]),
    onRename: (id: string, name: string) => renameDesign(kind, id, name),
    onCopy: (id: string) => copyLink(kind, id),
    onDelete: (id: string) => deleteDesigns([{ kind, id }]),
    onExport: (id: string) => setExportItems([{ kind, design: designFor(kind, id) }]),
    onUpdateTheme: (id: string) => updateDesignTheme(kind, id),
    themeLibrary,
  });

  const selectBar = (inline: boolean) => selectedItems.length > 0 && (
    <SelectBar count={selectedItems.length} onClear={selection.clear} inline={inline}>
      <OverlayIconButton icon={SelectAllIcon} title={t('overlays.cards.selectAll')} onClick={() => selection.setSelected(allKeys)} testId="select-all" />
      <OverlayIconButton icon={CopyIcon} title={t('overlays.cards.duplicate')} onClick={() => { duplicateDesigns(selectedItems); selection.clear(); }} testId="select-duplicate" />
      <OverlayIconButton icon={ExportIcon} title={t('overlays.export.short')} onClick={() => setExportItems(selectedItems.map(item => ({ kind: item.kind, design: designFor(item.kind, item.id) })))} testId="select-export" />
      <OverlayIconButton icon={DeleteIcon} keepColor title={t('common.delete')} onClick={() => deleteDesigns(selectedItems)} testId="select-delete" />
    </SelectBar>
  );

  return (
    <section
      id="overlay-template-settings-section"
      {...drop.props}
      style={{ position: 'relative', borderRadius: 12, outline: drop.over ? '2px dashed var(--accent-color)' : 'none', outlineOffset: 6 }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
        <div role="tablist" style={{ display: 'flex', gap: 4 }}>
          {(['designs', 'library'] as const).map(item => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={tab === item}
              data-testid={`tab-${item}`}
              onClick={() => { setTab(item); selection.clear(); }}
              style={{
                border: 'none',
                borderBottom: tab === item ? '2px solid var(--accent-color)' : '2px solid transparent',
                background: 'transparent',
                color: tab === item ? 'var(--n-ffffff)' : 'var(--n-999999)',
                fontWeight: tab === item ? 800 : 600,
                fontSize: 14,
                padding: '6px 10px',
                cursor: 'pointer',
              }}
            >
              {t(item === 'designs' ? 'overlays.library.myDesigns' : 'overlays.library.title')}
              {/* Every theme counts: the imported ones and one per lyrics and setlist layout, as in the built-in row. */}
              {item === 'library' && <span style={{ color: 'var(--n-888888)', marginLeft: 6 }}>{themeLibrary.length + listOverlayLayouts('lyrics').length + listOverlayLayouts('setlist').length}</span>}
            </button>
          ))}
        </div>
        <span style={{ color: 'var(--n-888888)', fontSize: 12, marginLeft: 'auto' }}>{t('overlays.import.dropHint')}</span>
        <OverlayIconButton icon={ImportIcon} title={t('overlays.import.button')} onClick={() => { void runImport({ pick: true }); }} testId="import-button" />
      </div>

      {tab === 'library' && (
        <ThemeLibraryTab overlayTemplates={overlayTemplates} onNewDesign={newDesignFromTheme} onMessage={(message) => flash(message)} />
      )}

      {tab === 'designs' && <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <OverviewGroup
          title={t('overlays.ui.lyricsDesigns')}
          description={t('overlays.ui.lyricsDesignDescription')}
          designs={overlayTemplates.lyricsDesigns}
          selectBar={selectBar(true)}
          {...groupProps('lyrics')}
        />
        <OverviewGroup
          title={t('overlays.ui.setlistDesigns')}
          description={t('overlays.ui.setlistDesignDescription')}
          designs={overlayTemplates.setlistDesigns}
          selectBar={selectBar(true)}
          {...groupProps('setlist')}
        />
      </div>}

      {tab === 'designs' && selectBar(false)}

      {undo && (
        <div data-testid="undo-bar" style={{ position: 'sticky', bottom: 12, marginTop: 12, display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 12, border: BORDER, background: 'var(--n-1f1f1f)', boxShadow: '0 10px 30px rgba(0,0,0,0.4)' }}>
          <span style={{ color: 'var(--n-dddddd)', fontSize: 13, marginRight: 'auto' }}>
            {undo.message}
            {undo.note && <span style={{ color: 'var(--n-999999)' }}> · {undo.note}</span>}
          </span>
          <TextIconButton icon={UndoIcon} onClick={restore} primary>{t('overlays.cards.undo')}</TextIconButton>
        </div>
      )}

      {copied && <div style={{ color: 'var(--accent-color)', fontSize: 12, marginTop: 12 }}>{copied}</div>}
      {obsCopied && <ObsCopiedToast {...obsCopied} onClose={closeObsCopied} />}
      {settingsSaveFailed && <SaveFailedNotice />}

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
          onDone={(message) => { setExportItems(null); selection.clear(); flash(message); }}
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

interface ObsCopied { message: string; width: number; height: number }

/** Copies a design's OBS link; the toast then says what size to give the browser source. */
const copyObsLink = async (t: TFunction, kind: OverlayKind, design: OverviewDesign): Promise<ObsCopied> => {
  await navigator.clipboard.writeText(obsLink(kind, design.id));
  trackObsLink(kind, design, 'copy', 'overlays_page');
  const size = obsSourceSize(design.config);
  return { message: t('overlays.obs.linkCopied'), ...size };
};

/** The link handed to OBS when the design is dragged onto it: OBS names and sizes the new source from it. */
const obsDragLink = (t: TFunction, kind: OverlayKind, design: OverviewDesign) => obsLink(kind, design.id, { name: displayOverlayDesignName(t, design), size: obsSourceSize(design.config) });

const PREVIEW_CANVAS_WIDTH = OVERLAY_CANVAS_WIDTH;
const PREVIEW_CANVAS_HEIGHT = OVERLAY_CANVAS_HEIGHT;

/** "Theme · Style", and "Customized" when the design differs from the designer's look. */
const describeDesignTheme = (t: TFunction, kind: OverlayKind, design: OverviewDesign, library: StoredThemeInfo[]) => {
  const choice = currentThemeChoice(kind, design.config, library);
  const status = designThemeStatus(library, design.config);
  const edited = status ? status.edited : kind === 'setlist' && isSetlistThemeEdited((design as SetlistOverlayDesign).config);
  const style = status && !status.manifest ? '' : ` · ${styleLabel(t, kind, choice.themeId, choice.styleId)}`;
  return `${themeLabel(t, kind, choice.themeId)}${style}${edited ? ` · ${t('overlays.cards.edited')}` : ''}`;
};

interface OverviewGroupProps {
  kind: OverlayKind;
  title: string;
  description: string;
  designs: OverviewDesign[];
  selection: ReturnType<typeof useSelection>;
  selecting: boolean;
  stars: ReturnType<typeof useStars>;
  selectBar: React.ReactNode;
  onAdd: () => void;
  onEdit: (id: string) => void;
  onDuplicate: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onCopy: (id: string) => void;
  onDelete: (id: string) => void;
  onExport: (id: string) => void;
  onUpdateTheme: (id: string) => void;
  themeLibrary: StoredThemeInfo[];
}

const OverviewGroup: React.FC<OverviewGroupProps> = (props) => {
  const { kind, title, description, designs, stars, selectBar, onAdd, themeLibrary } = props;
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [seeAll, setSeeAll] = useState(false);
  const shown = starredFirst(
    designs.filter(design => matchesQuery(query, displayOverlayDesignName(t, design), describeDesignTheme(t, kind, design, themeLibrary))),
    design => stars.isStarred(selectionKey(kind, design.id)),
  );
  const order = shown.map(design => selectionKey(kind, design.id));
  const search = <SearchToggle value={query} onChange={setQuery} placeholder={t('overlays.rows.searchDesigns')} title={t('overlays.rows.searchDesigns')} testId={`search-${kind}`} />;
  const cards = shown.map(design => <DesignCard key={design.id} {...props} design={design} order={order} />);
  return (
    <div data-testid={`overview-${kind}`} style={{ background: CONTROL_BG, border: BORDER, borderRadius: 12, padding: 16 }}>
      <RowHeader title={title} description={description} count={designs.length}>
        {search}
        <OverlayIconButton icon={AddIcon} title={t('overlays.picker.newTitle')} onClick={onAdd} testId={`add-${kind}`} />
        <SeeAllButton onClick={() => setSeeAll(true)} testId={`see-all-${kind}`} />
      </RowHeader>
      {shown.length ? <CardRow testId={`cards-${kind}`}>{cards}</CardRow> : <EmptyRow>{t('overlays.rows.noMatches')}</EmptyRow>}
      {seeAll && (
        <Modal title={title} onClose={() => setSeeAll(false)} width={1100} testId="see-all-dialog" headerExtra={search} footer={selectBar || undefined}>
          {shown.length ? <CardGrid>{cards}</CardGrid> : <EmptyRow>{t('overlays.rows.noMatches')}</EmptyRow>}
        </Modal>
      )}
    </div>
  );
};

const DesignCard: React.FC<OverviewGroupProps & { design: OverviewDesign; order: string[] }> = ({ kind, design, order, selection, selecting, stars, onEdit, onDuplicate, onRename, onCopy, onDelete, onExport, onUpdateTheme, themeLibrary }) => {
  const { t } = useTranslation();
  const themeStatus = designThemeStatus(themeLibrary, design.config);
  const key = selectionKey(kind, design.id);
  const starred = stars.isStarred(key);
  const selected = selection.isSelected(key);

  const menuItems: CardMenuItem[] = [
    { key: 'edit', label: t('common.edit'), icon: EditIcon, onClick: () => onEdit(design.id) },
    { key: 'copy-link', label: t('overlays.ui.copyObsLink'), icon: ObsLinkIcon, onClick: () => { void onCopy(design.id); } },
    { key: 'duplicate', label: t('overlays.cards.duplicate'), icon: CopyIcon, onClick: () => onDuplicate(design.id) },
    { key: 'export', label: t('overlays.export.menu'), icon: ExportIcon, onClick: () => onExport(design.id) },
    ...(themeStatus?.updateAvailable
      ? [{ key: 'update', label: t('overlays.library.updateMenu', { version: themeStatus.stored?.manifest.version }), icon: UpdateIcon, onClick: () => onUpdateTheme(design.id) }]
      : []),
    { key: 'star', label: starred ? t('overlays.cards.unstar') : t('overlays.cards.star'), icon: starred ? StarFilledIcon : StarIcon, onClick: () => stars.toggle(key), divided: true },
    { key: 'select', label: selected ? t('overlays.cards.deselect') : t('overlays.cards.selectItem'), icon: SelectAllIcon, onClick: () => selection.toggle(key, false, order) },
    { key: 'delete', label: t('common.delete'), icon: DeleteIcon, onClick: () => onDelete(design.id), danger: true, disabled: design.id === DEFAULT_OVERLAY_DESIGN_ID, divided: true },
  ];

  return (
    <OverlayCard
      testId="design-card"
      data={{ 'design-id': design.id }}
      snapshot={<FluidDesignSnapshot kind={kind} design={design} />}
      title={displayOverlayDesignName(t, design)}
      subtitle={describeDesignTheme(t, kind, design, themeLibrary)}
      badges={themeStatus && (!themeStatus.stored || themeStatus.updateAvailable) ? (
        <>
          {!themeStatus.stored && <Badge testId="badge-missing" title={t('overlays.library.missingHint')}>{t('overlays.library.missingBadge')}</Badge>}
          {themeStatus.updateAvailable && (
            <Badge testId="badge-update" accent onClick={selecting ? undefined : () => onUpdateTheme(design.id)}>
              {t('overlays.library.updateBadge', { version: themeStatus.stored?.manifest.version })}
            </Badge>
          )}
        </>
      ) : undefined}
      starred={starred}
      onStar={() => stars.toggle(key)}
      onSelect={(shift) => selection.toggle(key, shift, order)}
      selected={selected}
      selecting={selecting}
      onOpen={() => onEdit(design.id)}
      openTitle={t('common.edit')}
      menuItems={menuItems}
      onRename={(name) => onRename(design.id, name)}
      actions={(
        <>
          <OverlayIconButton icon={EditIcon} title={t('common.edit')} onClick={() => onEdit(design.id)} testId="design-edit" />
          <ObsDragPill icon={ObsLinkIcon} title={t('overlays.obs.dragHint')} onClick={() => { void onCopy(design.id); }} testId="design-copy-link" dragUrl={obsDragLink(t, kind, design)} onDragOut={() => trackObsLink(kind, design, 'drag', 'overlays_page')} />
        </>
      )}
    />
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
      border: accent ? '1px solid var(--accent-color)' : '1px solid var(--n-555555)',
      color: accent ? 'var(--accent-color)' : 'var(--n-bbbbbb)',
      background: accent ? 'rgba(var(--accent-color-rgb), 0.10)' : 'transparent',
      cursor: onClick ? 'pointer' : 'default',
      whiteSpace: 'nowrap',
    }}
  >
    {children}
  </span>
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
  /** The app wants to leave the page: ask whether to save, then confirm or cancel. */
  pendingLeave?: boolean;
  onConfirmLeave?: () => void;
  onCancelLeave?: () => void;
  /** Leave this editor for another one (a theme of the other type was imported here). */
  onSwitchEditor?: (kind: OverlayKind, mode: 'edit' | 'new', options?: OverlayEditorOpenOptions) => void;
}

/** The config with an imported theme applied to one design, for review before saving. */
const withThemeApplied = (config: OverlayTemplatesConfig, kind: OverlayKind, designId: string, themeId: string | undefined): OverlayTemplatesConfig => {
  if (!themeId) return config;
  const library = getThemeLibrary();
  const stored = library.find(theme => theme.id === themeId);
  if (!stored || stored.manifest.type !== kind) return config;
  const choice = importedThemeChoice(stored.manifest);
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

export const OverlayTemplateEditor: React.FC<OverlayTemplateEditorProps> = ({ initialKind, initialDesignId, initialMode = 'edit', initialChoice, initialApplyThemeId, onClose, onDirtyChange, pendingLeave = false, onConfirmLeave, onCancelLeave, onSwitchEditor }) => {
  const { t, i18n } = useTranslation();
  const { overlayTemplates, setOverlayTemplates, settingsSaveFailed, overlaySeason } = useUserData();
  const { themes: themeLibrary } = useThemeLibrary();
  const { queue, currentIndex, isStreamWaiting, playbackMode } = useQueue();
  const { getSongById } = useLibrary();
  const editorViewportRef = useRef<HTMLDivElement | null>(null);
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
  const [picker, setPicker] = useState<null | 'new' | 'switch'>(initialMode === 'new' ? 'new' : null);
  const [stageBackground, setStageBackground] = useState<StageBackground>(() => {
    const saved = localStorage.getItem(STAGE_BACKGROUND_KEY);
    return saved === 'dark' || saved === 'light' ? saved : 'checker';
  });
  const [showGuides, setShowGuides] = useState(false);
  // Corner drags and typed sizes keep the box's proportions unless the person unlocks them (remembered for the editor, not the design).
  const [keepRatio, setKeepRatio] = useState(() => localStorage.getItem(BOX_RATIO_KEY) !== 'free');
  const [stageOrientation, setStageOrientation] = useState<StageOrientation>(() => (localStorage.getItem(STAGE_ORIENTATION_KEY) === 'portrait' ? 'portrait' : 'landscape'));
  const [obsCopied, setObsCopied] = useState<ObsCopied | null>(null);
  const closeObsCopied = useCallback(() => setObsCopied(null), []);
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
  // Lowercase family names of the fonts on this computer; null until known.
  const [installedFonts, setInstalledFonts] = useState<Set<string> | null>(null);

  const selectedLyricsDesign = findLyricsOverlayDesign(draft, selectedDesignId);
  const selectedSetlistDesign = findSetlistOverlayDesign(draft, selectedDesignId);
  const selectedDesign = kind === 'lyrics' ? selectedLyricsDesign : selectedSetlistDesign;
  const designBox = getDesignBox(selectedDesign.config);
  const designLayout = layoutIdOf(kind, selectedDesign.config);
  const savedDesign = kind === 'lyrics'
    ? overlayTemplates.lyricsDesigns.find(design => design.id === selectedDesign.id)
    : overlayTemplates.setlistDesigns.find(design => design.id === selectedDesign.id);
  const savedBox = savedDesign ? getDesignBox(savedDesign.config) : null;
  // A source already placed in OBS keeps the size it was made with.
  const boxChangedSinceSave = Boolean(savedDesign && designBox && (savedBox?.width !== designBox.width || savedBox?.height !== designBox.height));
  const isDirty = JSON.stringify(overlayTemplates) !== JSON.stringify(draft);
  // Edit history: every draft change is a step, except changes in quick succession (a slider drag, typing),
  // which join the step before them.
  // A new design starts its own history (baseline), so undo never removes the design being edited.
  const history = useRef({ past: [] as OverlayTemplatesConfig[], future: [] as OverlayTemplatesConfig[], last: draft, at: 0, travelling: false, baseline: false });
  const [, setHistoryVersion] = useState(0);
  // Where to go once the person has answered "save changes?"; null while no one is leaving.
  const [leaveTo, setLeaveTo] = useState<null | (() => void)>(null);
  const sampleLyrics = useMemo(() => getSampleLyrics(), []);
  const lyricsPreview = sampleLyrics;
  const lyricsDuration = Math.max(1, ...lyricsPreview.lines.map(line => Number(line.timeSeconds ?? 0))) + 1.2;

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    const h = history.current;
    if (h.last === draft) return;
    if (h.baseline) {
      h.baseline = false;
      h.past = [];
      h.future = [];
      h.at = 0;
    } else if (h.travelling) {
      h.travelling = false;
    } else {
      const now = Date.now();
      if (now - h.at > 500) h.past = [...h.past, h.last].slice(-100);
      h.future = [];
      h.at = now;
    }
    h.last = draft;
    setHistoryVersion(version => version + 1);
  }, [draft]);

  const travel = (from: 'past' | 'future') => {
    const h = history.current;
    const target = h[from][h[from].length - 1];
    if (!target) return;
    h[from] = h[from].slice(0, -1);
    const other = from === 'past' ? 'future' : 'past';
    h[other] = [...h[other], h.last];
    h.travelling = true;
    h.at = 0;
    setDraft(target);
  };
  const undo = () => travel('past');
  const redo = () => travel('future');
  const undoRef = useRef(undo);
  undoRef.current = undo;
  const redoRef = useRef(redo);
  redoRef.current = redo;
  const canUndo = history.current.past.length > 0;
  const canRedo = history.current.future.length > 0;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const target = event.target as HTMLElement | null;
      // Text fields keep their own undo.
      if (target && (target.isContentEditable || target.tagName === 'TEXTAREA' || (target.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'color'].includes((target as HTMLInputElement).type)))) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) {
        event.preventDefault();
        undoRef.current();
      } else if (key === 'y' || (key === 'z' && event.shiftKey)) {
        event.preventDefault();
        redoRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Ask before leaving with unsaved edits; leave at once otherwise.
  const leave = (go: () => void) => {
    if (isDirty) setLeaveTo(() => go);
    else go();
  };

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
          setFonts(prev => Array.from(new Set([...prev, ...names])));
          setInstalledFonts(new Set(names.map(name => familyName(name).toLowerCase())));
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

  const sampleSetlistState = useMemo<OverlaySetlistState>(() => {
    const currentIndex = Math.max(0, Math.min(
      setlistPreviewMode === 'stream' ? SAMPLE_SETLIST_STATE.queue.length : SAMPLE_SETLIST_STATE.queue.length - 1,
      setlistPreviewIndex
    ));
    return {
      ...SAMPLE_SETLIST_STATE,
      currentIndex,
      playbackMode: setlistPreviewMode === 'stream' ? 'stream' : 'normal',
      isStreamWaiting: setlistPreviewMode === 'stream' && setlistPreviewWaiting,
      // The sample song is always partway through, so the Phone player's progress line shows.
      playback: { songId: SAMPLE_SETLIST_STATE.queue[currentIndex] ?? '', currentTime: 72, isPlaying: true },
    };
  }, [setlistPreviewIndex, setlistPreviewMode, setlistPreviewWaiting]);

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

  const setBox = (box: OverlayBox | null) => {
    if (kind === 'lyrics') updateLyricsDesign(design => ({ ...design, config: withBox(design.config, box) }));
    else updateSetlistDesign(design => ({ ...design, config: withBox(design.config, box) }));
  };

  const currentChoice: ThemeChoice = currentThemeChoice(kind, selectedDesign.config, themeLibrary);
  const themeStatus = designThemeStatus(themeLibrary, selectedDesign.config);
  const inspectorRules = useMemo<InspectorRules>(() => {
    const values = themeStatus?.values;
    return {
      params: themeStatus?.manifest?.params ?? null,
      recommendedFont: typeof values?.fontFamily === 'string' ? values.fontFamily : undefined,
      themeFont: (values?.media as OverlayMedia | undefined)?.font,
      installedFonts,
    };
  }, [themeStatus?.manifest, themeStatus?.values, installedFonts]);

  const pickerPreviewDesign = useCallback((choice: ThemeChoice): AnyOverlayDesign => {
    const base = picker === 'switch' ? selectedDesign : null;
    const result = applyThemeChoice(kind, choice, base ? base.config : null, themeLibrary);
    if (!result) return base ?? (kind === 'lyrics' ? createLyricsDesign('preview', '') : { id: 'preview', name: '', config: createSetlistThemeConfig(choice.themeId as SetlistTemplateId) });
    return { ...(base ?? { id: 'preview', name: '' }), config: result.config } as AnyOverlayDesign;
  }, [kind, picker, selectedDesign, themeLibrary]);

  const customThemes = useMemo(() => customPickerThemes(t, themeLibrary, kind, i18n.language), [t, themeLibrary, kind, i18n.language]);

  const addAsOtherType = async (path: string, otherKind: OverlayKind) => {
    const results = await importThemes({ paths: [path] }, otherKind);
    const added = results?.find((result): result is Extract<ThemeImportOutcome, { ok: true }> => result.ok);
    if (!added || !onSwitchEditor) return;
    leave(() => onSwitchEditor(otherKind, 'new', { choice: importedThemeChoice(added.manifest) }));
  };

  const usePickedTheme = async (choice: ThemeChoice, name: string) => {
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
      history.current.baseline = true;
      setSelectedDesignId(id);
      setPicker(null);
      setPickerSelection(null);
      return;
    }

    const result = applyThemeChoice(kind, choice, selectedDesign.config, themeLibrary);
    if (!result) return;
    const hasTweaks = result.kept.length || result.replaced.length || result.reset.length;
    if (result.layoutChanged && hasTweaks) {
      const lines = [t('overlays.picker.layoutSwitchConfirm', { layout: themeLabel(t, 'setlist', choice.themeId) })];
      if (result.replaced.length) lines.push(t('overlays.picker.themeReplaces', { count: result.replaced.length }));
      if (result.reset.length) lines.push(t('overlays.picker.layoutSwitchReset', { count: result.reset.length }));
      if (!(await appConfirm(lines.join('\n\n')))) return;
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

  const resetDesign = () => {
    // A design on an imported theme goes back to that theme's look.
    if (themeStatus?.values) {
      const values = themeStatus.values;
      const ref = { ...themeStatus.ref };
      if (kind === 'lyrics') {
        updateLyricsDesign(design => ({ ...design, config: withBox({ ...lyricsConfigFromValues(values, lyricsLayoutOf(design.config)), themeRef: ref } as LyricsOverlayDesign['config'], getDesignBox(design.config)) }));
      } else {
        updateSetlistDesign(design => ({ ...design, config: withBox({ ...setlistConfigFromValues(design.config.templateId, values), themeRef: ref } as SetlistOverlayDesign['config'], getDesignBox(design.config)) }));
      }
      return;
    }
    // The box stays: it is where the design sits, not how it looks.
    if (kind === 'lyrics') {
      updateLyricsDesign(design => ({
        ...design,
        config: withBox(createLyricsThemeConfig(lyricsLayoutOf(design.config), lyricsStyleOf(design.config)), getDesignBox(design.config)),
      }));
    } else {
      updateSetlistDesign(design => ({
        ...design,
        config: withBox(createDefaultSetlistConfig(design.config.templateId), getDesignBox(design.config)),
      }));
    }
  };

  const copyLink = async () => {
    setObsCopied(await copyObsLink(t, kind, selectedDesign));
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
      {obsCopied && <ObsCopiedToast {...obsCopied} onClose={closeObsCopied} />}
      {settingsSaveFailed && <SaveFailedNotice />}
      {(leaveTo || pendingLeave) && (
        <UnsavedChangesDialog
          onCancel={() => {
            if (leaveTo) setLeaveTo(null);
            else onCancelLeave?.();
          }}
          onLeave={(save) => {
            if (save) saveDraft();
            const go = leaveTo;
            setLeaveTo(null);
            if (go) go();
            else onConfirmLeave?.();
          }}
        />
      )}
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
          <div style={{ color: 'var(--n-888888)', fontSize: 13, marginBottom: 5, marginLeft: 38 }}>
            {t('overlays.nav.title')} &gt; {kind === 'lyrics' ? t('overlays.ui.lyricsOverlay') : t('overlays.ui.setlistOverlay')} &gt; {picker === 'new' ? t('overlays.picker.newTitle') : displayOverlayDesignName(t, selectedDesign)}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
            <OverlayIconButton icon={BackIcon} title={t('common.back')} onClick={() => leave(onClose)} size={28} testId="editor-back" />
            <h2 style={{ color: 'var(--n-ffffff)', margin: 0, fontSize: 22, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {picker === 'new' ? t('overlays.picker.newTitle') : picker === 'switch' ? t('overlays.picker.changeTitle') : kind === 'lyrics' ? t('overlays.ui.lyricsEditor') : t('overlays.ui.setlistEditor')}
            </h2>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {copied && <span style={{ color: 'var(--accent-color)', fontSize: 12 }}>{copied}</span>}
          {!picker && (
            <>
              <ObsDragPill icon={ObsLinkIcon} title={t('overlays.obs.dragHint')} onClick={() => { void copyLink(); }} testId="editor-copy-link" dragUrl={obsDragLink(t, kind, selectedDesign)} onDragOut={() => trackObsLink(kind, selectedDesign, 'drag', 'overlays_page')} />
              <OverlayIconButton icon={UndoIcon} title={t('overlays.editor.undo')} disabled={!canUndo} onClick={undo} testId="editor-undo" />
              <OverlayIconButton icon={RedoIcon} title={t('overlays.editor.redo')} disabled={!canRedo} onClick={redo} testId="editor-redo" />
              <OverlayIconButton icon={ResetIcon} title={t('overlays.editor.resetToDesigner')} onClick={resetDesign} testId="editor-reset" />
              <TextIconButton icon={SaveIcon} primary disabled={!isDirty} onClick={saveDraft} testId="editor-save">{t('common.save')}</TextIconButton>
            </>
          )}
        </div>
      </div>

      {picker ? (
        <ThemePicker
          key={`${picker}-${selectedDesign.id}-${pickerSelection?.token ?? 0}`}
          kind={kind}
          mode={picker}
          initial={currentChoice}
          initialSelection={pickerSelection?.choice}
          customThemes={customThemes}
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
                  <div style={{ color: 'var(--n-aaaaaa)', fontSize: 12 }}>{t('overlays.ui.sampleLyricsPreview')}</div>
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
              border: '1px solid var(--n-444444)',
              ...STAGE_BACKGROUNDS[stageBackground],
              display: 'grid',
              placeItems: 'center',
              overflow: 'hidden',
            }}>
              <OverlaySeasonContext.Provider value={overlaySeason}>
              {designBox ? (
                <BoxStage
                  orientation={stageOrientation}
                  box={designBox}
                  min={minBox(designLayout)}
                  guides={showGuides ? <SafeAreaGuides /> : null}
                  keepRatio={keepRatio}
                  onResize={setBox}
                >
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
                    <TemplatedSetlistOverlay design={selectedSetlistDesign} state={previewSetlistState} />
                  )}
                </BoxStage>
              ) : (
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
              )}
              </OverlaySeasonContext.Provider>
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
              <label title={t('overlays.look.safeAreaHint')} data-testid="stage-guides-label" style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--n-bbbbbb)', fontSize: 12, cursor: 'pointer' }}>
                <input type="checkbox" data-testid="stage-guides" checked={showGuides} onChange={(event) => setShowGuides(event.target.checked)} style={{ accentColor: 'var(--accent-color)' }} />
                {t('overlays.look.safeArea')}
                <img src={InfoIcon} alt="" style={{ width: 13, height: 13, opacity: 0.6 }} />
              </label>
              <SizeControls
                box={designBox}
                orientation={stageOrientation}
                min={minBox(designLayout)}
                onBox={setBox}
                keepRatio={keepRatio}
                onKeepRatio={(next) => {
                  setKeepRatio(next);
                  localStorage.setItem(BOX_RATIO_KEY, next ? 'locked' : 'free');
                }}
                onDefault={(orientation) => setBox(defaultBox(designLayout, orientation))}
                onOrientation={(orientation) => {
                  setStageOrientation(orientation);
                  localStorage.setItem(STAGE_ORIENTATION_KEY, orientation);
                }}
              />
            </div>
            {boxChangedSinceSave && (
              <div data-testid="box-placed-hint" style={{ color: 'var(--n-999999)', fontSize: 11, marginTop: 6, lineHeight: 1.5 }}>{t('overlays.box.placedHint')}</div>
            )}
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
              choice={currentChoice}
              edited={themeStatus ? themeStatus.edited : kind === 'setlist' && isSetlistThemeEdited(selectedSetlistDesign.config)}
              onChange={() => setPicker('switch')}
            />

            <InspectorContext.Provider value={inspectorRules}>
              {kind === 'lyrics' ? (
                <LyricsInspector design={selectedLyricsDesign} fonts={fonts} onChange={updateLyricsDesign} />
              ) : (
                <SetlistInspector design={selectedSetlistDesign} fonts={fonts} onChange={updateSetlistDesign} />
              )}
            </InspectorContext.Provider>

            <DesignLookControls
              key={selectedDesign.id}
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

/** What the design's imported theme asks of the inspector: hidden settings, ranges, its font. */
interface InspectorRules {
  params: KthemeParams | null;
  /** The font the theme's designer chose. */
  recommendedFont?: string;
  /** A font file the theme brings with it. */
  themeFont?: OverlayMediaRef;
  installedFonts: Set<string> | null;
}

const InspectorContext = createContext<InspectorRules>({ params: null, installedFonts: null });

const useFieldRule = (field?: string) => {
  const { params } = useContext(InspectorContext);
  return {
    hidden: Boolean(field && params?.hidden?.includes(field)),
    range: field ? params?.ranges?.[field] : undefined,
  };
};

/** A theme's range narrows the control's own range, never widens it. */
const ruleRange = (rule: ReturnType<typeof useFieldRule>, min: number, max: number) => {
  const nextMin = Math.max(min, rule.range?.min ?? min);
  const nextMax = Math.min(max, rule.range?.max ?? max);
  return nextMin <= nextMax ? { min: nextMin, max: nextMax } : { min, max };
};

const familyName = (font: string) => font.replace(/["']/g, '').split(',')[0].trim();
const GENERIC_FONT_FAMILIES = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui']);
const THEME_FONT_OPTION = '__theme_font__';

/**
 * Every font on this computer, with the theme's font file and the designer's font listed first.
 * Picking another font only changes this design: the theme's files stay as they are.
 */
const FontControl: React.FC<{
  value: string;
  media?: OverlayMedia;
  fonts: string[];
  onChange: (patch: { fontFamily?: string; media?: OverlayMedia }) => void;
}> = ({ value, media, fonts, onChange }) => {
  const { t } = useTranslation();
  const { recommendedFont, themeFont, installedFonts } = useContext(InspectorContext);
  const rule = useFieldRule('fontFamily');
  if (rule.hidden) return null;
  const usingThemeFont = Boolean(themeFont && media?.font);
  const options: [string, string][] = [];
  if (themeFont) options.push([THEME_FONT_OPTION, t('overlays.font.themeFont', { name: themeFont.name ?? familyName(value) })]);
  if (recommendedFont) options.push([recommendedFont, t('overlays.font.recommended', { name: familyName(recommendedFont) })]);
  for (const font of Array.from(new Set([value, ...fonts]))) {
    if (font !== recommendedFont) options.push([font, familyName(font)]);
  }
  const recommendedName = recommendedFont ? familyName(recommendedFont) : '';
  const missing = Boolean(recommendedFont && !themeFont && installedFonts
    && !GENERIC_FONT_FAMILIES.has(recommendedName.toLowerCase())
    && !installedFonts.has(recommendedName.toLowerCase()));
  const withoutThemeFont = (): OverlayMedia | undefined => {
    if (!media?.font) return media;
    const rest = { ...media };
    delete rest.font;
    return Object.keys(rest).length ? rest : undefined;
  };
  const pick = (next: string) => {
    if (next === THEME_FONT_OPTION) onChange({ media: { ...(media ?? {}), font: themeFont } });
    else onChange({ fontFamily: next, media: withoutThemeFont() });
  };
  return (
    <>
      <label style={controlRowStyle}>
        <span>{t('overlays.font.label')}</span>
        <select data-testid="font-select" value={usingThemeFont ? THEME_FONT_OPTION : value} onChange={(event) => pick(event.target.value)} style={fieldStyle}>
          {options.map(([optionValue, text]) => <option key={optionValue} value={optionValue}>{text}</option>)}
        </select>
      </label>
      {missing && (
        <div data-testid="font-missing" style={{ color: 'var(--warning-text)', fontSize: 11, lineHeight: 1.5 }}>
          {t('overlays.font.notInstalled', { name: recommendedName })}
        </div>
      )}
    </>
  );
};

const LyricsInspector: React.FC<{
  design: LyricsOverlayDesign;
  fonts: string[];
  onChange: (recipe: (design: LyricsOverlayDesign) => LyricsOverlayDesign) => void;
}> = ({ design, fonts, onChange }) => {
  const config = design.config;
  const layoutId = lyricsLayoutOf(config);
  const hidden = lyricsHiddenBlocks(layoutId);
  const shows = (block: string) => !hidden.includes(block);
  const engine = lyricsLayoutEngine(layoutId, resolveLyricsEngine(config));
  const pages = engine.displayMode === 'pages';
  const vertical = engine.direction === 'vertical';
  const updateConfig = (updates: Partial<typeof config>) => {
    // Karaoke lines and Caption box direction change the theme's shape, and a box at its default size follows.
    onChange(current => {
      const next = { ...current.config, ...updates };
      return { ...current, config: withBox(next, boxAfterShapeChange('lyrics', current.config, next)) };
    });
  };
  const display = pages ? `pages_${engine.pageLines}` : 'scroll';

  return (
    <>
      {layoutId === 'caption_box' || layoutId === 'card_pop' || (layoutId === 'classic_scroll' && config.inactiveBlur) ? (
        <ControlGroup title="overlays.lyricsThemes.options">
          {(layoutId === 'caption_box' || layoutId === 'card_pop') && (
            <>
              <ColorControl field="panelColor" label="overlays.lyricsThemes.panelColor" value={config.panelColor ?? '#000000'} allowNone onChange={(panelColor) => updateConfig({ panelColor })} />
              <RangeControl field="panelOpacity" label="overlays.lyricsThemes.panelOpacity" min={0} max={1} step={0.05} value={config.panelOpacity ?? 0.7} onChange={(panelOpacity) => updateConfig({ panelOpacity })} />
              <RangeControl field="panelRadius" label="overlays.lyricsThemes.panelRadius" min={0} max={60} value={Math.min(60, config.panelRadius ?? 12)} onChange={(panelRadius) => updateConfig({ panelRadius })} />
              <CheckboxControl field="panelBlur" label="overlays.lyricsThemes.panelBlur" checked={config.panelBlur === true} onChange={(panelBlur) => updateConfig({ panelBlur })} />
            </>
          )}
          {layoutId === 'classic_scroll' && (
            <RangeControl field="inactiveBlur" label="overlays.lyricsThemes.inactiveBlur" min={0} max={8} step={0.5} value={config.inactiveBlur ?? 0} onChange={(inactiveBlur) => updateConfig({ inactiveBlur })} />
          )}
        </ControlGroup>
      ) : null}

      <ControlGroup title="overlays.lyricsEngine.layout">
        {shows('displayMode') && <SelectControl
          field="displayMode"
          label="overlays.lyricsEngine.display"
          value={display}
          onChange={(value) => updateConfig(value === 'scroll'
            ? { displayMode: 'scroll' }
            : { displayMode: 'pages', pageLines: value === 'pages_1' ? 1 : 2, longLines: engine.longLines })}
          options={[['scroll', 'overlays.lyricsEngine.scroll'], ['pages_1', 'overlays.lyricsEngine.pages1'], ['pages_2', 'overlays.lyricsEngine.pages2']]}
        />}
        {shows('pageReveal') && pages && engine.pageLines === 2 && (
          <SelectControl field="pageReveal" label="overlays.lyricsEngine.pageReveal" value={engine.pageReveal} onChange={(value) => updateConfig({ pageReveal: value as typeof engine.pageReveal })} options={[['follow', 'overlays.lyricsEngine.revealFollow'], ['together', 'overlays.lyricsEngine.revealTogether']]} />
        )}
        {shows('direction') && <SelectControl field="direction" label="overlays.lyricsEngine.direction" value={engine.direction} onChange={(value) => updateConfig({ direction: value as typeof engine.direction })} options={[['horizontal', 'overlays.lyricsEngine.horizontal'], ['vertical', 'overlays.lyricsEngine.vertical']]} />}
        {layoutId !== 'karaoke' && <SelectControl
          field="textAlign"
          label="overlays.lyricsEngine.align"
          value={engine.textAlign}
          onChange={(value) => updateConfig({ textAlign: value as typeof engine.textAlign })}
          options={vertical
            ? [['start', 'overlays.lyricsEngine.alignTop'], ['center', 'overlays.lyricsEngine.alignCenter'], ['end', 'overlays.lyricsEngine.alignBottom']]
            : [['start', 'overlays.lyricsEngine.alignLeft'], ['center', 'overlays.lyricsEngine.alignCenter'], ['end', 'overlays.lyricsEngine.alignRight']]}
        />}
        {shows('lineOffset') && <RangeControl field="lineOffset" label="overlays.lyricsEngine.lineOffset" min={0} max={LINE_OFFSET_SLIDER_MAX} typedMax={LINE_OFFSET_MAX} value={engine.lineOffset} onChange={(lineOffset) => updateConfig({ lineOffset })} />}
        <SelectControl
          field="longLines"
          label="overlays.lyricsEngine.longLines"
          value={engine.longLines === 'next_row' && !(pages && engine.pageLines === 2) ? 'wrap' : engine.longLines}
          onChange={(value) => updateConfig({ longLines: value as typeof engine.longLines })}
          options={[
            ['wrap', 'overlays.lyricsEngine.longWrap'],
            ['shrink', 'overlays.lyricsEngine.longShrink'],
            ...(pages && engine.pageLines === 2 ? [['next_row', 'overlays.lyricsEngine.longNextRow'] as [string, string]] : []),
          ]}
        />
        <CheckboxControl field="estimatedFill" label="overlays.lyricsEngine.estimatedFill" checked={engine.estimatedFill} onChange={(estimatedFill) => updateConfig({ estimatedFill })} />
        <CheckboxControl field="countdownDots" label="overlays.lyricsEngine.countdownDots" checked={engine.countdownDots} onChange={(countdownDots) => updateConfig({ countdownDots })} />
      </ControlGroup>

      <ControlGroup title="overlays.lyricsMotion.title">
        {pages && (
          <>
            <SelectControl
              field="entrance"
              label="overlays.lyricsMotion.entrance"
              value={engine.entrance}
              onChange={(value) => updateConfig({ entrance: value as typeof engine.entrance })}
              options={LYRICS_ENTRANCES.map((value) => [value, `overlays.lyricsMotion.in_${value}`])}
            />
            {engine.entrance !== 'none' && (
              <SelectControl field="motionSpeed" label="overlays.lyricsMotion.speed" value={engine.motionSpeed} onChange={(value) => updateConfig({ motionSpeed: value as typeof engine.motionSpeed })} options={[['slow', 'overlays.lyricsMotion.slow'], ['normal', 'overlays.lyricsMotion.normal'], ['fast', 'overlays.lyricsMotion.fast']]} />
            )}
          </>
        )}
        <SelectControl
          field="idleMotion"
          label="overlays.lyricsMotion.idle"
          value={engine.idleMotion}
          onChange={(value) => updateConfig({ idleMotion: value as typeof engine.idleMotion })}
          options={LYRICS_IDLE_MOTIONS.map((value) => [value, `overlays.lyricsMotion.idle_${value}`])}
        />
        {engine.idleMotion !== 'none' && (
          <>
            <SelectControl field="idleStrength" label="overlays.lyricsMotion.strength" value={engine.idleStrength} onChange={(value) => updateConfig({ idleStrength: value as typeof engine.idleStrength })} options={[['subtle', 'overlays.lyricsMotion.subtle'], ['normal', 'overlays.lyricsMotion.normal']]} />
            <SelectControl field="idleScope" label="overlays.lyricsMotion.scope" value={engine.idleScope} onChange={(value) => updateConfig({ idleScope: value as typeof engine.idleScope })} options={[['active', 'overlays.lyricsMotion.activeOnly'], ['all', 'overlays.lyricsMotion.allLines']]} />
          </>
        )}
      </ControlGroup>

      <ControlGroup title="歌詞">
        <FontControl value={config.fontFamily} media={(config as OverlayDesignExtras).media} fonts={fonts} onChange={updateConfig} />
        {!pages && shows('lineCount') && (
          <>
            <CheckboxControl field="lineMode" label="填滿高度" checked={config.lineMode === 'fill'} onChange={(checked) => updateConfig({ lineMode: checked ? 'fill' : 'count' })} />
            <NumberControl field="lineCount" label="顯示行數" min={1} max={15} value={config.lineCount} disabled={config.lineMode === 'fill'} onChange={(lineCount) => updateConfig({ lineCount })} />
          </>
        )}
        {shows('animation') && <SelectControl field="animation" label="動畫" value={config.animation} onChange={(animation) => updateConfig({ animation: animation as any })} options={[['scroll', '滑動'], ['none', '無'], ['fade', '淡入'], ['slide', '滑入'], ['scale', '縮放']]} />}
        <RangeControl field="activeFontSize" label="高亮大小" min={20} max={96} value={config.activeFontSize} onChange={(activeFontSize) => updateConfig({ activeFontSize })} />
        <RangeControl field="inactiveFontSize" label="一般大小" min={16} max={72} value={config.inactiveFontSize} onChange={(inactiveFontSize) => updateConfig({ inactiveFontSize })} />
        <RangeControl field="lineGap" label="行距" min={0} max={80} value={config.lineGap} onChange={(lineGap) => updateConfig({ lineGap })} />
        <RangeControl field="letterSpacing" label="字距" min={0} max={16} value={config.letterSpacing} onChange={(letterSpacing) => updateConfig({ letterSpacing })} />
      </ControlGroup>

      <ControlGroup title="顏色與可讀性">
        <ColorControl field="activeColor" label="高亮色" value={config.activeColor} onChange={(activeColor) => updateConfig({ activeColor })} />
        <ColorControl field="inactiveColor" label="一般色" value={config.inactiveColor} onChange={(inactiveColor) => updateConfig({ inactiveColor })} />
        <ColorControl field="passedColor" label="已唱色" value={config.passedColor} onChange={(passedColor) => updateConfig({ passedColor })} />
        <ColorControl field="strokeColor" label="描邊色" value={config.strokeColor} allowNone onChange={(strokeColor) => updateConfig({ strokeColor })} />
        <RangeControl field="strokeWidth" label="描邊粗細" min={0} max={8} value={config.strokeWidth} onChange={(strokeWidth) => updateConfig({ strokeWidth })} />
        <ColorControl field="glowColor" label="發光色" value={config.glowColor === 'transparent' || config.glowColor.startsWith('#') ? config.glowColor : '#ff4444'} allowNone onChange={(glowColor) => updateConfig({ glowColor })} />
        <RangeControl field="glowStrength" label="發光強度" min={0} max={1} step={0.05} value={config.glowStrength} onChange={(glowStrength) => updateConfig({ glowStrength })} />
      </ControlGroup>

      <ControlGroup title="標音輔助">
        <SelectControl field="furiganaPolicy" label="字上標音" value={config.furiganaPolicy} onChange={(furiganaPolicy) => updateConfig({ furiganaPolicy: furiganaPolicy as any })} options={[['follow_app', '跟隨 App'], ['show', '顯示'], ['hide', '隱藏']]} />
        {config.furiganaPolicy !== 'hide' && (
          <SelectControl
            field="furiganaSide"
            label="overlays.lyricsEngine.furiganaSide"
            value={engine.furiganaSide}
            onChange={(value) => updateConfig({ furiganaSide: value as typeof engine.furiganaSide })}
            options={vertical
              ? [['over', 'overlays.lyricsEngine.sideRight'], ['under', 'overlays.lyricsEngine.sideLeft']]
              : [['over', 'overlays.lyricsEngine.sideAbove'], ['under', 'overlays.lyricsEngine.sideBelow']]}
          />
        )}
        <SelectControl field="romajiPolicy" label="羅馬拼音" value={config.romajiPolicy} onChange={(romajiPolicy) => updateConfig({ romajiPolicy: romajiPolicy as any })} options={[['follow_app', '跟隨 App'], ['show', '顯示'], ['hide', '隱藏']]} />
        {config.romajiPolicy !== 'hide' && (
          <>
            <SelectControl field="romajiSide" label="overlays.lyricsEngine.romajiSide" value={engine.romajiSide} onChange={(value) => updateConfig({ romajiSide: value as typeof engine.romajiSide })} options={vertical ? [['below', 'overlays.lyricsEngine.sideLeft'], ['above', 'overlays.lyricsEngine.sideRight']] : [['below', 'overlays.lyricsEngine.sideBelow'], ['above', 'overlays.lyricsEngine.sideAbove']]} />
            <RangeControl field="romajiLetterSpacing" label="羅馬拼音字距" min={0} max={16} value={config.romajiLetterSpacing} onChange={(romajiLetterSpacing) => updateConfig({ romajiLetterSpacing })} />
            <RangeControl field="romajiMarginTop" label="羅馬拼音上方間距" min={-20} max={40} value={config.romajiMarginTop} onChange={(romajiMarginTop) => updateConfig({ romajiMarginTop })} />
          </>
        )}
      </ControlGroup>
    </>
  );
};

const PHONE_PLAYER_CAPABILITIES = {
  currentControl: false,
  upcomingControl: true,
  history: false,
  counts: true,
  numbering: false,
  thumbnails: true,
  density: false,
  frame: true,
  scrolling: false,
  gridColumns: false,
  templateOptions: 'phone' as const,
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
  templateOptions: 'pager' | 'cassette' | 'stage' | 'photo' | 'vertical' | 'disk' | 'graphic' | 'phone' | null;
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
  phone_player: PHONE_PLAYER_CAPABILITIES,
};

const SetlistInspector: React.FC<{
  design: SetlistOverlayDesign;
  fonts: string[];
  onChange: (recipe: (design: SetlistOverlayDesign) => SetlistOverlayDesign) => void;
}> = ({ design, fonts, onChange }) => {
  const { t } = useTranslation();
  const config = design.config;
  const strip = config.templateId === 'compact_strip' && config.templateOptions.stripArrangement === 'strip';
  // The slim strip has no room for density or a scrolling list.
  const capabilities = strip
    ? { ...SETLIST_TEMPLATE_CAPABILITIES[config.templateId], density: false, scrolling: false }
    : SETLIST_TEMPLATE_CAPABILITIES[config.templateId];
  const updateConfig = (updates: Partial<typeof config>) => {
    onChange(current => ({ ...current, config: { ...current.config, ...updates } }));
  };
  const updateTemplateOptions = (updates: Partial<typeof config.templateOptions>) => {
    onChange(current => {
      const next = { ...current.config, templateOptions: { ...current.config.templateOptions, ...updates } };
      // The strip arrangement changes the shape, and a box at its default size follows.
      return { ...current, config: withBox(next, boxAfterShapeChange('setlist', current.config, next)) };
    });
  };
  return (
    <>
      <ControlGroup title="歌單">
        <FontControl value={config.fontFamily} media={(config as OverlayDesignExtras).media} fonts={fonts} onChange={updateConfig} />
        <ColorControl field="accentColor" label="主色" value={config.accentColor} onChange={(accentColor) => updateConfig({ accentColor })} />
        <ColorControl field="textColor" label="文字色" value={config.textColor} onChange={(textColor) => updateConfig({ textColor })} />
        <ColorControl field="secondaryColor" label="次要文字" value={config.secondaryColor} onChange={(secondaryColor) => updateConfig({ secondaryColor })} />
      </ControlGroup>

      <ControlGroup title="顯示內容">
        {capabilities.currentControl && (
          <CheckboxControl field="showCurrent" label="目前歌曲" checked={config.showCurrent} onChange={(showCurrent) => updateConfig({ showCurrent })} />
        )}
        {capabilities.upcomingControl && (
          <CheckboxControl label={config.templateId === 'pager_console' ? '底部跑馬' : '待播'} checked={config.showUpcoming} onChange={(showUpcoming) => updateConfig({ showUpcoming })} />
        )}
        {capabilities.history && (
          <CheckboxControl field="showHistory" label="已唱" checked={config.showHistory} onChange={(showHistory) => updateConfig({ showHistory })} />
        )}
        {capabilities.counts && (
          <CheckboxControl field="showCounts" label="數量" checked={config.showCounts} onChange={(showCounts) => updateConfig({ showCounts })} />
        )}
        <CheckboxControl field="showArtist" label="歌手" checked={config.showArtist} onChange={(showArtist) => updateConfig({ showArtist })} />
        {capabilities.numbering && (
          <CheckboxControl field="showNumbering" label="編號" checked={config.showNumbering} onChange={(showNumbering) => updateConfig({ showNumbering })} />
        )}
        {capabilities.thumbnails && (
          <CheckboxControl field="showThumbnails" label="縮圖" checked={config.showThumbnails} onChange={(showThumbnails) => updateConfig({ showThumbnails })} />
        )}
        <CheckboxControl field="showDuration" label="時長" checked={config.showDuration} onChange={(showDuration) => updateConfig({ showDuration })} />
      </ControlGroup>

      <ControlGroup title="標籤與動態">
        <TextControl field="currentLabel" label="目前" value={config.currentLabel} onChange={(currentLabel) => updateConfig({ currentLabel })} />
        {capabilities.upcomingControl && (
          <TextControl label={config.templateId === 'pager_console' ? '待播跑馬標籤' : '待播'} value={config.upcomingLabel} onChange={(upcomingLabel) => updateConfig({ upcomingLabel })} />
        )}
        {capabilities.history && config.templateId !== 'spinning_disk_list' && (
          <TextControl field="historyLabel" label="已唱" value={config.historyLabel} onChange={(historyLabel) => updateConfig({ historyLabel })} />
        )}
        {capabilities.density && (
          <SelectControl field="density" label="密度" value={config.density} onChange={(density) => updateConfig({ density: density as any })} options={[['compact', '緊湊'], ['comfortable', '舒適']]} />
        )}
        {capabilities.frame && (
          <>
            <SelectControl field="frameStyle" label="外框" value={config.frameStyle} onChange={(frameStyle) => updateConfig({ frameStyle: frameStyle as any })} options={[['solid', '實色'], ['glass', '玻璃'], ['neon', '霓虹']]} />
            <RangeControl field="outerRadius" label="外框圓角" min={0} max={48} value={config.outerRadius} onChange={(outerRadius) => updateConfig({ outerRadius })} />
            <RangeControl field="innerRadius" label="內部項目圓角" min={0} max={32} value={config.innerRadius} onChange={(innerRadius) => updateConfig({ innerRadius })} />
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
          <RangeControl field="gridColumns" label="欄數" min={2} max={6} value={config.gridColumns} onChange={(gridColumns) => updateConfig({ gridColumns })} />
        )}
        {capabilities.templateOptions === 'graphic' && (
          <>
            <RangeControl field="templateOptions.decorationIntensity" label="裝飾強度" min={0} max={1} step={0.05} value={config.templateOptions.decorationIntensity} displayValue={`${Math.round(config.templateOptions.decorationIntensity * 100)}%`} onChange={(decorationIntensity) => updateTemplateOptions({ decorationIntensity })} />
            <RangeControl field="templateOptions.textureOpacity" label="材質紋理" min={0} max={1} step={0.05} value={config.templateOptions.textureOpacity} displayValue={`${Math.round(config.templateOptions.textureOpacity * 100)}%`} onChange={(textureOpacity) => updateTemplateOptions({ textureOpacity })} />
            <SelectControl field="templateOptions.motionDetail" label="裝飾動態" value={config.templateOptions.motionDetail} onChange={(motionDetail) => updateTemplateOptions({ motionDetail: motionDetail as any })} options={[['off', '關閉'], ['subtle', '細緻'], ['full', '完整']]} />
          </>
        )}
        {config.templateId === 'compact_strip' && (
          <>
            <SelectControl field="templateOptions.stripArrangement" label="overlays.strip.arrangement" value={config.templateOptions.stripArrangement} onChange={(stripArrangement) => updateTemplateOptions({ stripArrangement: stripArrangement as 'strip' | 'split' })} options={[['strip', 'overlays.strip.strip'], ['split', 'overlays.strip.split']]} />
            {strip && (
              <>
                <SelectControl field="templateOptions.tickerSource" label="跑馬內容" value={config.templateOptions.tickerSource} onChange={(tickerSource) => updateTemplateOptions({ tickerSource: tickerSource as 'upcoming' | 'history' })} options={[['upcoming', '待播清單'], ['history', '已唱清單']]} />
                {config.templateOptions.tickerSource === 'history' && (
                  <TextControl field="historyLabel" label="已唱" value={config.historyLabel} onChange={(historyLabel) => updateConfig({ historyLabel })} />
                )}
                <SelectControl field="templateOptions.tickerMode" label="overlays.strip.tickerMode" value={config.templateOptions.tickerMode} onChange={(tickerMode) => updateTemplateOptions({ tickerMode: tickerMode as 'scroll' | 'still' })} options={[['scroll', 'overlays.strip.tickerScroll'], ['still', 'overlays.strip.tickerStill']]} />
                {config.templateOptions.tickerMode === 'scroll' && (
                  <RangeControl field="templateOptions.tickerSpeed" label="跑馬速度" min={1} max={10} value={config.templateOptions.tickerSpeed} onChange={(tickerSpeed) => updateTemplateOptions({ tickerSpeed })} />
                )}
              </>
            )}
          </>
        )}
        {capabilities.templateOptions === 'pager' && (
          <>
            <SelectControl field="templateOptions.textEffect" label="文字效果" value={config.templateOptions.textEffect} onChange={(textEffect) => updateTemplateOptions({ textEffect: textEffect as any })} options={[['normal', '一般'], ['lcd', 'LCD'], ['pixel', '像素感']]} />
            <SelectControl field="templateOptions.tickerSource" label="跑馬內容" value={config.templateOptions.tickerSource} onChange={(tickerSource) => updateTemplateOptions({ tickerSource: tickerSource as any })} options={[['upcoming', '待播清單'], ['history', '已唱清單']]} />
            {config.templateOptions.tickerSource === 'history' && (
              <TextControl field="historyLabel" label="已唱跑馬標籤" value={config.historyLabel} onChange={(historyLabel) => updateConfig({ historyLabel })} />
            )}
            <TextControl field="templateOptions.footerLabel" label="左下文字" value={config.templateOptions.footerLabel} onChange={(footerLabel) => updateTemplateOptions({ footerLabel })} />
            <RangeControl field="templateOptions.tickerSpeed" label="跑馬速度" min={1} max={10} value={config.templateOptions.tickerSpeed} onChange={(tickerSpeed) => updateTemplateOptions({ tickerSpeed })} />
            <RangeControl field="templateOptions.textureOpacity" label="材質紋理" min={0} max={1} step={0.05} value={config.templateOptions.textureOpacity} displayValue={`${Math.round(config.templateOptions.textureOpacity * 100)}%`} onChange={(textureOpacity) => updateTemplateOptions({ textureOpacity })} />
          </>
        )}
        {capabilities.templateOptions === 'cassette' && (
          <>
            <RangeControl field="templateOptions.cassetteDepth" label="卡帶深度" min={0} max={1} step={0.05} value={config.templateOptions.cassetteDepth} displayValue={`${Math.round(config.templateOptions.cassetteDepth * 100)}%`} onChange={(cassetteDepth) => updateTemplateOptions({ cassetteDepth })} />
            <RangeControl field="templateOptions.textureOpacity" label="材質紋理" min={0} max={1} step={0.05} value={config.templateOptions.textureOpacity} displayValue={`${Math.round(config.templateOptions.textureOpacity * 100)}%`} onChange={(textureOpacity) => updateTemplateOptions({ textureOpacity })} />
            <SelectControl field="templateOptions.diskSpinMode" label="轉盤動畫" value={config.templateOptions.diskSpinMode} onChange={(diskSpinMode) => updateTemplateOptions({ diskSpinMode: diskSpinMode as any })} options={[['off', '關閉'], ['current', '旋轉'], ['all', '旋轉']]} />
            <RangeControl field="templateOptions.diskSpinSpeed" label="轉盤速度" min={1} max={10} value={config.templateOptions.diskSpinSpeed} onChange={(diskSpinSpeed) => updateTemplateOptions({ diskSpinSpeed })} />
          </>
        )}
        {capabilities.templateOptions === 'stage' && (
          <>
            <SelectControl field="templateOptions.lightAnimation" label="燈光動畫" value={config.templateOptions.lightAnimation} onChange={(lightAnimation) => updateTemplateOptions({ lightAnimation: lightAnimation as any })} options={[['off', '關閉'], ['breathe', '呼吸'], ['flash', '閃爍'], ['chase', '追光'], ['rainbow', '彩虹']]} />
            <SelectControl field="templateOptions.lightPalette" label="燈光色" value={config.templateOptions.lightPalette} onChange={(lightPalette) => updateTemplateOptions({ lightPalette: lightPalette as any })} options={[['accent', '主色'], ['warm', '暖色'], ['cool', '冷色'], ['rainbow', '彩虹']]} />
            <RangeControl field="templateOptions.tickerSpeed" label="燈光速度" min={1} max={10} value={config.templateOptions.tickerSpeed} onChange={(tickerSpeed) => updateTemplateOptions({ tickerSpeed })} />
            <RangeControl field="templateOptions.decorationIntensity" label="裝飾強度" min={0} max={1} step={0.05} value={config.templateOptions.decorationIntensity} displayValue={`${Math.round(config.templateOptions.decorationIntensity * 100)}%`} onChange={(decorationIntensity) => updateTemplateOptions({ decorationIntensity })} />
          </>
        )}
        {capabilities.templateOptions === 'photo' && (
          <>
            <RangeControl field="templateOptions.textureOpacity" label="相框質感" min={0} max={1} step={0.05} value={config.templateOptions.textureOpacity} displayValue={`${Math.round(config.templateOptions.textureOpacity * 100)}%`} onChange={(textureOpacity) => updateTemplateOptions({ textureOpacity })} />
            <RangeControl field="templateOptions.decorationIntensity" label="卡片角度" min={0} max={1} step={0.05} value={config.templateOptions.decorationIntensity} displayValue={`${Math.round(config.templateOptions.decorationIntensity * 100)}%`} onChange={(decorationIntensity) => updateTemplateOptions({ decorationIntensity })} />
            <SelectControl field="templateOptions.cardTransition" label="滑卡動畫" value={config.templateOptions.cardTransition} onChange={(cardTransition) => updateTemplateOptions({ cardTransition: cardTransition as any })} options={[['slide', '開啟'], ['none', '關閉']]} />
            <RangeControl field="templateOptions.currentGlow" label="目前發光" min={0} max={1} step={0.05} value={config.templateOptions.currentGlow} displayValue={`${Math.round(config.templateOptions.currentGlow * 100)}%`} onChange={(currentGlow) => updateTemplateOptions({ currentGlow })} />
            <ColorControl allowNone field="templateOptions.noteColor" label="音符色" value={config.templateOptions.noteColor} onChange={(noteColor) => updateTemplateOptions({ noteColor })} />
          </>
        )}
        {capabilities.templateOptions === 'vertical' && (
          <>
            <RangeControl field="templateOptions.contentInset" label="左右留白" min={0} max={28} value={config.templateOptions.contentInset} displayValue={`${config.templateOptions.contentInset}%`} onChange={(contentInset) => updateTemplateOptions({ contentInset })} />
            <RangeControl field="templateOptions.topOffset" label="頂部位置" min={0} max={70} value={config.templateOptions.topOffset} displayValue={`${config.templateOptions.topOffset}%`} onChange={(topOffset) => updateTemplateOptions({ topOffset })} />
            <RangeControl field="templateOptions.rowGap" label="項目間距" min={0} max={28} value={config.templateOptions.rowGap} onChange={(rowGap) => updateTemplateOptions({ rowGap })} />
            <RangeControl field="templateOptions.titleBarOpacity" label="標題底色" min={0} max={1} step={0.05} value={config.templateOptions.titleBarOpacity} displayValue={`${Math.round(config.templateOptions.titleBarOpacity * 100)}%`} onChange={(titleBarOpacity) => updateTemplateOptions({ titleBarOpacity })} />
            <RangeControl field="templateOptions.dividerOpacity" label="分隔線" min={0} max={1} step={0.05} value={config.templateOptions.dividerOpacity} displayValue={`${Math.round(config.templateOptions.dividerOpacity * 100)}%`} onChange={(dividerOpacity) => updateTemplateOptions({ dividerOpacity })} />
            <RangeControl field="templateOptions.currentFontSize" label="目前字級" min={14} max={54} value={config.templateOptions.currentFontSize} onChange={(currentFontSize) => updateTemplateOptions({ currentFontSize })} />
            <RangeControl field="templateOptions.reserveFontSize" label="待播字級" min={9} max={28} value={config.templateOptions.reserveFontSize} onChange={(reserveFontSize) => updateTemplateOptions({ reserveFontSize })} />
          </>
        )}
        {capabilities.templateOptions === 'phone' && (
          <>
            {config.showThumbnails && (
              <SelectControl field="templateOptions.phoneCover" label="overlays.phone.cover" value={config.templateOptions.phoneCover} onChange={(phoneCover) => updateTemplateOptions({ phoneCover: phoneCover as 'replace' | 'label' })} options={[['replace', 'overlays.phone.coverReplace'], ['label', 'overlays.phone.coverLabel']]} />
            )}
            <SelectControl field="templateOptions.diskSpinMode" label="旋轉" value={config.templateOptions.diskSpinMode === 'off' ? 'off' : 'current'} onChange={(diskSpinMode) => updateTemplateOptions({ diskSpinMode: diskSpinMode as 'off' | 'current' })} options={[['off', '關閉'], ['current', '目前歌曲']]} />
            <RangeControl field="templateOptions.diskSpinSpeed" label="旋轉速度" min={1} max={10} value={config.templateOptions.diskSpinSpeed} onChange={(diskSpinSpeed) => updateTemplateOptions({ diskSpinSpeed })} />
          </>
        )}
        {capabilities.templateOptions === 'disk' && (
          <>
            <RangeControl field="templateOptions.rowGap" label="列間距" min={0} max={28} value={config.templateOptions.rowGap} onChange={(rowGap) => updateTemplateOptions({ rowGap })} />
            <RangeControl field="templateOptions.rowOpacity" label="已唱透明度" min={0.1} max={1} step={0.05} value={config.templateOptions.rowOpacity} displayValue={`${Math.round(config.templateOptions.rowOpacity * 100)}%`} onChange={(rowOpacity) => updateTemplateOptions({ rowOpacity })} />
            <RangeControl field="templateOptions.currentGlow" label="目前發光" min={0} max={1} step={0.05} value={config.templateOptions.currentGlow} displayValue={`${Math.round(config.templateOptions.currentGlow * 100)}%`} onChange={(currentGlow) => updateTemplateOptions({ currentGlow })} />
            <RangeControl field="templateOptions.diskSize" label="圓盤大小" min={16} max={64} value={config.templateOptions.diskSize} onChange={(diskSize) => updateTemplateOptions({ diskSize })} />
            <SelectControl field="templateOptions.diskStyle" label="圓盤樣式" value={config.templateOptions.diskStyle} onChange={(diskStyle) => updateTemplateOptions({ diskStyle: diskStyle as any })} options={[['vinyl', '唱片'], ['thumbnail', '縮圖'], ['ring', '圓環'], ['dot', '圓點']]} />
            {config.templateOptions.diskStyle === 'thumbnail' && (
              <RangeControl field="templateOptions.diskBorderWidth" label="縮圖邊框" min={0} max={8} value={config.templateOptions.diskBorderWidth} displayValue={`${config.templateOptions.diskBorderWidth}px`} onChange={(diskBorderWidth) => updateTemplateOptions({ diskBorderWidth })} />
            )}
            <SelectControl field="templateOptions.diskSpinMode" label="旋轉" value={config.templateOptions.diskSpinMode} onChange={(diskSpinMode) => updateTemplateOptions({ diskSpinMode: diskSpinMode as any })} options={[['off', '關閉'], ['current', '目前歌曲'], ['all', '全部']]} />
            <RangeControl field="templateOptions.diskSpinSpeed" label="旋轉速度" min={1} max={10} value={config.templateOptions.diskSpinSpeed} onChange={(diskSpinSpeed) => updateTemplateOptions({ diskSpinSpeed })} />
          </>
        )}
        {capabilities.scrolling && (
          <>
            <CheckboxControl field="autoScroll" label="清單滾動" checked={config.autoScroll} onChange={(autoScroll) => updateConfig({ autoScroll })} />
            <RangeControl field="autoScrollSpeed" label="滾動速度" min={1} max={10} value={config.autoScrollSpeed} onChange={(autoScrollSpeed) => updateConfig({ autoScrollSpeed })} />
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
        <SelectControl field="changeAnimation" label="換歌動畫" value={config.changeAnimation} onChange={(changeAnimation) => updateConfig({ changeAnimation: changeAnimation as any })} options={[['none', '無'], ['fade', '淡入'], ['slide', '滑入']]} />
        <SelectControl field="emptyState" label="空狀態" value={config.emptyState} onChange={(emptyState) => updateConfig({ emptyState: emptyState as any })} options={[['waiting', '顯示等待文字'], ['hide', '隱藏']]} />
        <div style={{ color: 'var(--n-888888)', fontSize: 12, lineHeight: 1.5 }}>
          {t('overlays.ui.emptyStateDescription')}
        </div>
        {config.emptyState === 'waiting' && (
          <>
            <TextControl field="waitingText" label="等待文字" value={config.waitingText} onChange={(waitingText) => updateConfig({ waitingText })} />
            <CheckboxControl field="showWaitingSongTitle" label="顯示待播歌名" checked={config.showWaitingSongTitle} onChange={(showWaitingSongTitle) => updateConfig({ showWaitingSongTitle })} />
          </>
        )}
      </ControlGroup>
    </>
  );
};

type StageBackground = 'checker' | 'dark' | 'light';
const STAGE_BACKGROUND_KEY = 'khelper_overlay_stage_background';
const STAGE_ORIENTATION_KEY = 'khelper_overlay_stage_orientation';
const BOX_RATIO_KEY = 'khelper_overlay_box_ratio';
const STAGE_BACKGROUNDS: Record<StageBackground, React.CSSProperties> = {
  checker: {
    backgroundImage: 'linear-gradient(45deg, var(--n-2a2a2a) 25%, transparent 25%), linear-gradient(-45deg, var(--n-2a2a2a) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, var(--n-2a2a2a) 75%), linear-gradient(-45deg, transparent 75%, var(--n-2a2a2a) 75%)',
    backgroundSize: '20px 20px',
    backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
    backgroundColor: 'var(--n-1b1b1b)',
  },
  dark: { backgroundColor: 'var(--n-0d0d10)' },
  light: { backgroundColor: 'var(--n-e9e9ec)' },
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
      data-keep-motion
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

/**
 * Under the preview: whether the design sits in a box or on the full canvas, the box's size, and the stage shape.
 * The size is what OBS uses for the browser source; the stage shape only changes the preview and the default size.
 */
const SizeControls: React.FC<{
  box: OverlayBox | null;
  orientation: StageOrientation;
  min: OverlayBox;
  keepRatio: boolean;
  onBox: (box: OverlayBox | null) => void;
  onKeepRatio: (keepRatio: boolean) => void;
  onDefault: (orientation: StageOrientation) => void;
  onOrientation: (orientation: StageOrientation) => void;
}> = ({ box, orientation, min, keepRatio, onBox, onKeepRatio, onDefault, onOrientation }) => {
  const { t } = useTranslation();
  const sizeField = (which: 'width' | 'height') => {
    if (!box) return null;
    const low = which === 'width' ? min.width : min.height;
    return (
      <label style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--n-999999)', fontSize: 12 }}>
        {t(which === 'width' ? 'overlays.box.widthShort' : 'overlays.box.heightShort')}
        <SizeNumberInput
          testId={`box-${which}`}
          value={box[which]}
          min={low}
          onCommit={(value) => onBox(keepRatio ? scaleBox(box, value / box[which], min, STAGE_SIZES[orientation]) : { ...box, [which]: value })}
        />
      </label>
    );
  };
  return (
    <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <select
        data-testid="box-mode"
        title={t('overlays.box.modeHint')}
        value={box ? 'box' : 'full'}
        onChange={(event) => (event.target.value === 'box' ? onDefault(orientation) : onBox(null))}
        style={{ ...fieldStyle, width: 'auto', maxWidth: 'none', padding: '5px 8px' }}
      >
        <option value="box">{t('overlays.box.modeBox')}</option>
        <option value="full">{t('overlays.box.modeFull', { width: PREVIEW_CANVAS_WIDTH, height: PREVIEW_CANVAS_HEIGHT })}</option>
      </select>
      {box && (
        <>
          <SegmentedControl
            value={orientation}
            options={[['landscape', t('overlays.box.landscape')], ['portrait', t('overlays.box.portrait')]]}
            onChange={(value) => onOrientation(value as StageOrientation)}
          />
          {sizeField('width')}
          <OverlayIconButton
            icon={keepRatio ? LinkIcon : UnlinkIcon}
            title={t(keepRatio ? 'overlays.box.ratioLocked' : 'overlays.box.ratioFree')}
            active={keepRatio}
            size={14}
            testId="box-ratio"
            onClick={() => onKeepRatio(!keepRatio)}
          />
          {sizeField('height')}
          <OverlayIconButton icon={ResetIcon} title={t('overlays.box.reset')} onClick={() => onDefault(orientation)} size={14} testId="box-reset" />
        </>
      )}
    </div>
  );
};

/** A size in pixels: typed freely, applied on Enter or when leaving the field, kept at the minimum or more. */
const SizeNumberInput: React.FC<{ value: number; min: number; testId: string; onCommit: (value: number) => void }> = ({ value, min, testId, onCommit }) => {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);
  const commit = () => {
    const number = Math.round(Number(text));
    if (!Number.isFinite(number) || number <= 0) { setText(String(value)); return; }
    const next = Math.max(min, Math.min(3840, number));
    setText(String(next));
    if (next !== value) onCommit(next);
  };
  return (
    <input
      data-testid={testId}
      inputMode="numeric"
      value={text}
      onChange={(event) => setText(event.target.value.replace(/[^0-9]/g, ''))}
      onBlur={commit}
      onKeyDown={(event) => { if (event.key === 'Enter') commit(); }}
      style={{ ...fieldStyle, width: 58, maxWidth: 58, padding: '5px 6px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}
    />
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
    <PreviewIconButton icon={playing ? PauseIcon : PlayIcon} title={playing ? '暫停預覽' : '播放預覽'} onClick={onToggle} />
    <input type="range" min={0} max={duration} step={0.1} value={Math.min(time, duration)} onChange={(event) => onTimeChange(Number(event.target.value))} style={{ flex: '1 1 120px', minWidth: 80, accentColor: 'var(--accent-color)' }} />
    <span style={{ color: 'var(--n-aaaaaa)', fontSize: 12, width: 40, textAlign: 'right' }}>{formatTime(time)}</span>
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

const ControlGroup: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => {
  const { t } = useTranslation();
  return (
    <div style={{ borderTop: '1px solid var(--n-3a3a3a)', paddingTop: 12, marginTop: 12, display: 'flex', flexDirection: 'column', gap: 9 }}>
      <div style={{ color: 'var(--n-ffffff)', fontSize: 13, fontWeight: 700 }}>{overlayUiText(t, title)}</div>
      {children}
    </div>
  );
};

/** "Save changes?" before leaving the editor; the same choices and look as the Lyrics Editor's. */
const UnsavedChangesDialog: React.FC<{ onCancel: () => void; onLeave: (save: boolean) => void }> = ({ onCancel, onLeave }) => {
  const { t } = useTranslation();
  const buttonStyle: React.CSSProperties = { padding: '6px 12px', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 13 };
  return (
    <div className="kh-backdrop"
      onClick={onCancel}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
    >
      <div className="kh-dialog"
        role="dialog"
        aria-modal="true"
        data-testid="unsaved-dialog"
        onClick={(event) => event.stopPropagation()}
        style={{ background: 'var(--n-2a2a2a)', padding: 20, borderRadius: 12, border: '1px solid var(--n-444444)', minWidth: 320, maxWidth: '90vw', boxShadow: '0 8px 32px rgba(0,0,0,0.5)', position: 'relative' }}
      >
        <span style={{ position: 'absolute', top: 8, right: 8 }}>
          <OverlayIconButton icon={CloseIcon} title={t('common.cancel')} onClick={onCancel} size={14} />
        </span>
        <h3 style={{ margin: '0 0 12px', color: 'var(--n-ffffff)', fontSize: 16 }}>{t('lyrics.editor.unsaved.title')}</h3>
        <p style={{ color: 'var(--n-aaaaaa)', marginBottom: 20, fontSize: 13 }}>{t('lyrics.editor.unsaved.leavePageMessage')}</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" onClick={onCancel} style={{ ...buttonStyle, background: 'transparent', border: '1px solid var(--n-555555)', color: 'var(--n-cccccc)', marginRight: 'auto' }}>
            {t('common.cancel')}
          </button>
          <button type="button" data-testid="unsaved-discard" onClick={() => onLeave(false)} style={{ ...buttonStyle, background: 'var(--danger)', color: 'var(--n-ffffff)' }}>
            {t('lyrics.editor.unsaved.discard')}
          </button>
          <button type="button" data-testid="unsaved-save" onClick={() => onLeave(true)} style={{ ...buttonStyle, background: 'var(--accent-color)', color: 'var(--n-000000)', fontWeight: 600 }}>
            {t('lyrics.editor.unsaved.saveAndContinue')}
          </button>
        </div>
      </div>
    </div>
  );
};

export const SegmentedControl: React.FC<{ value: string; options: [string, string][]; onChange: (value: string) => void }> = ({ value, options, onChange }) => {
  const { t } = useTranslation();
  return (
  <div style={{ display: 'flex', flexWrap: 'wrap', background: 'var(--n-202020)', borderRadius: 999, padding: 3, border: BORDER, minWidth: 0 }}>
    {options.map(([optionValue, label]) => (
      <button
        key={optionValue}
        onClick={() => onChange(optionValue)}
        style={{
          border: 'none',
          borderRadius: 999,
          background: value === optionValue ? 'var(--accent-color)' : 'transparent',
          color: value === optionValue ? 'var(--n-061014)' : 'var(--n-aaaaaa)',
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

const SelectControl: React.FC<{ label: string; field?: string; value: string; options: [string, string][]; onChange: (value: string) => void }> = ({ label, field, value, options, onChange }) => {
  const { t } = useTranslation();
  const { hidden } = useFieldRule(field);
  if (hidden) return null;
  return (
  <label style={controlRowStyle}>
    <span>{overlayUiText(t, label)}</span>
    <select value={value} onChange={(event) => onChange(event.target.value)} style={fieldStyle}>
      {options.map(([optionValue, labelText]) => <option key={optionValue} value={optionValue}>{overlayUiText(t, labelText)}</option>)}
    </select>
  </label>
  );
};

const TextControl: React.FC<{ label: string; field?: string; value: string; onChange: (value: string) => void }> = ({ label, field, value, onChange }) => {
  const { t } = useTranslation();
  const { hidden } = useFieldRule(field);
  if (hidden) return null;
  return (
  <label style={controlRowStyle}>
    <span>{overlayUiText(t, label)}</span>
    {/* A built-in default (stored in Chinese) shows in the app language until the person types their own text. */}
    <input value={localizeOverlayDefaultText(t, value) ?? value} onChange={(event) => onChange(event.target.value)} style={fieldStyle} />
  </label>
  );
};

const NumberControl: React.FC<{ label: string; field?: string; min: number; max: number; value: number; disabled?: boolean; onChange: (value: number) => void }> = ({ label, field, min: baseMin, max: baseMax, value, disabled, onChange }) => {
  const { t } = useTranslation();
  const rule = useFieldRule(field);
  if (rule.hidden) return null;
  const { min, max } = ruleRange(rule, baseMin, baseMax);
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

/** A slider. With `typedMax`, the value beside it is a small number box that accepts values past the slider's end, up to typedMax. */
const RangeControl: React.FC<{ label: string; field?: string; min: number; max: number; typedMax?: number; value: number; step?: number; displayValue?: string; onChange: (value: number) => void }> = ({ label, field, min: baseMin, max: baseMax, typedMax, value, step = 1, displayValue, onChange }) => {
  const { t } = useTranslation();
  const rule = useFieldRule(field);
  if (rule.hidden) return null;
  const { min, max } = ruleRange(rule, baseMin, baseMax);
  return (
  <label style={{ display: 'flex', flexDirection: 'column', gap: 5, color: 'var(--n-aaaaaa)', fontSize: 12, minWidth: 0 }}>
    <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
      <span>{overlayUiText(t, label)}</span>
      {typedMax !== undefined ? (
        <input
          type="number"
          data-testid={field ? `typed-${field}` : undefined}
          min={min}
          max={typedMax}
          step={step}
          value={value}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (Number.isFinite(next)) onChange(Math.max(min, Math.min(typedMax, next)));
          }}
          style={{ width: 56, padding: '2px 4px', borderRadius: 6, border: '1px solid var(--n-444444)', background: 'var(--n-1b1b1b)', color: 'var(--n-dddddd)', fontSize: 12, textAlign: 'right' }}
        />
      ) : <span>{displayValue ?? value}</span>}
    </span>
    <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} style={{ accentColor: 'var(--accent-color)', width: '100%', minWidth: 0 }} />
  </label>
  );
};

/** A color. With `allowNone` (colors that are not the text itself), a "None" box hides it by saving 'transparent'. */
const ColorControl: React.FC<{ label: string; field?: string; value: string; allowNone?: boolean; onChange: (value: string) => void }> = ({ label, field, value, allowNone = false, onChange }) => {
  const { t } = useTranslation();
  const { hidden } = useFieldRule(field);
  // The last real color, so unticking "None" brings it back.
  const lastColor = useRef(value.startsWith('#') ? value : '#000000');
  if (value.startsWith('#')) lastColor.current = value;
  if (hidden) return null;
  const none = value === 'transparent';
  const picker = <input type="color" value={value.startsWith('#') ? value : lastColor.current} disabled={none} onChange={(event) => onChange(event.target.value)} style={{ width: 44, height: 30, border: 'none', background: 'transparent', cursor: none ? 'default' : 'pointer', justifySelf: 'end', opacity: none ? 0.3 : 1 }} />;
  if (!allowNone) {
    return (
      <label style={controlRowStyle}>
        <span>{overlayUiText(t, label)}</span>
        {picker}
      </label>
    );
  }
  return (
  <div style={controlRowStyle}>
    <span>{overlayUiText(t, label)}</span>
    <span style={{ display: 'flex', alignItems: 'center', gap: 8, justifySelf: 'end' }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--n-999999)', fontSize: 12, cursor: 'pointer' }}>
        <input type="checkbox" data-testid={field ? `none-${field}` : undefined} checked={none} onChange={(event) => onChange(event.target.checked ? 'transparent' : lastColor.current)} style={{ accentColor: 'var(--accent-color)' }} />
        {t('overlays.ui.colorNone')}
      </label>
      {picker}
    </span>
  </div>
  );
};

const CheckboxControl: React.FC<{ label: string; field?: string; checked: boolean; onChange: (value: boolean) => void }> = ({ label, field, checked, onChange }) => {
  const { t } = useTranslation();
  const { hidden } = useFieldRule(field);
  if (hidden) return null;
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
  color: 'var(--n-aaaaaa)',
  fontSize: 12,
  minWidth: 0,
};

const fieldStyle: React.CSSProperties = {
  width: '100%',
  maxWidth: 190,
  minWidth: 0,
  background: 'var(--n-1d1d1d)',
  color: 'var(--n-ffffff)',
  border: BORDER,
  borderRadius: 7,
  padding: '6px 8px',
  fontSize: 12,
  boxSizing: 'border-box',
};

export default OverlayTemplateSettingsSection;
