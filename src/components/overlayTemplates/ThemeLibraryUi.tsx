import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  createLyricsDesign,
  type OverlayKind,
  type OverlayTemplatesConfig,
  type SetlistTemplateId,
} from '../../../shared/overlayTemplates';
import {
  LYRICS_DEFAULT_THEME_ID,
  LYRICS_LAYOUT_ID,
  createSetlistThemeConfig,
  getThemeRef,
  listOverlayLayouts,
  listOverlayThemes,
} from '../../../shared/overlayThemes';
import { createLyricsThemeConfig, lyricsLayoutOf } from '../../../shared/lyricsThemes';
import { localizedText, manifestFromDesign, newThemeId, styleValues, themeStyles } from '../../../shared/ktheme';
import type { StoredThemeInfo, ThemeExportRequestInfo, ThemeImportOutcome } from '../../../shared/overlayThemeApi';
import {
  designThemeStatus,
  exportThemes,
  importedChoiceId,
  importThemes,
  removeTheme,
  themeName,
  useThemeLibrary,
} from '../../utils/overlayThemeLibrary';
import {
  designFromManifest,
  designsUsingTheme,
  importedThemeChoice,
  importErrorText,
  previewThemeOnDesign,
  useThemeDrop,
  type ThemeChangePreview,
} from './themeLibraryHelpers';
import { FluidDesignSnapshot, HOVER_PREVIEW_ATTRIBUTE, type AnyOverlayDesign, type ThemeChoice } from './OverlayThemeUi';
import { displayOverlayDesignName, fieldLabel, hasFieldLabel, layoutLabel, styleLabel, themeLabel } from './overlayUiText';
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
  StyleDots,
  type CardMenuItem,
} from './OverlayCardUi';
import { matchesQuery, starredFirst, useSelection, useStars } from './overlayCardHelpers';
import AddIcon from '../../assets/icons/add.svg';
import StarIcon from '../../assets/icons/star.svg';
import StarFilledIcon from '../../assets/icons/star_filled.svg';
import InfoIcon from '../../assets/icons/about.svg';
import ExportIcon from '../../assets/icons/file_export.svg';
import DeleteIcon from '../../assets/icons/delete.svg';
import FilterIcon from '../../assets/icons/filter.svg';
import SelectAllIcon from '../../assets/icons/multi_select.svg';
import { appConfirm } from '../AppDialog';

const CONTROL_BG = 'var(--n-2a2a2a)';
const PANEL_BG = 'var(--n-252525)';
const BORDER = '1px solid var(--n-3a3a3a)';
const AUTHOR_STORAGE_KEY = 'khelper_theme_author';

const fileNameOf = (filePath: string) => filePath.split(/[\\/]/).pop() ?? filePath;


// ---------------------------------------------------------------------------------------------
// Small building blocks

export const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; width?: number; testId?: string; headerExtra?: React.ReactNode }> = ({ title, onClose, children, footer, width = 560, testId, headerExtra }) => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="kh-backdrop"
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}
    >
      <div className="kh-dialog" role="dialog" aria-label={title} data-testid={testId} style={{ width: `min(${width}px, calc(100vw - 48px))`, maxHeight: 'calc(100vh - 80px)', display: 'flex', flexDirection: 'column', background: 'var(--n-1f1f1f)', border: BORDER, borderRadius: 14, boxShadow: '0 24px 60px rgba(0,0,0,0.5)' }}>
        <div style={{ padding: headerExtra ? '8px 10px 8px 16px' : '14px 16px', borderBottom: BORDER, color: 'var(--n-ffffff)', fontSize: 15, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ marginRight: 'auto' }}>{title}</span>
          {headerExtra}
        </div>
        <div style={{ padding: 16, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>{children}</div>
        {footer && <div style={{ padding: '12px 16px', borderTop: BORDER, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>{footer}</div>}
      </div>
    </div>
  );
};

export const Button: React.FC<{ children: React.ReactNode; onClick: () => void; primary?: boolean; danger?: boolean; disabled?: boolean; title?: string; testId?: string }> = ({ children, onClick, primary, danger, disabled, title, testId }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    title={title}
    data-testid={testId}
    className={primary ? 'kh-btn kh-btn-primary' : undefined}
    style={{
      border: primary ? 'none' : BORDER,
      background: primary ? undefined : PANEL_BG,
      color: primary ? undefined : danger ? 'var(--danger-text)' : 'var(--n-dddddd)',
      borderRadius: 8,
      padding: '7px 12px',
      fontWeight: primary ? 800 : 600,
      fontSize: 13,
      cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.45 : 1,
      whiteSpace: 'nowrap',
    }}
  >
    {children}
  </button>
);

const inputStyle: React.CSSProperties = { background: 'var(--n-161616)', border: BORDER, borderRadius: 8, color: 'var(--n-ffffff)', padding: '8px 10px', fontSize: 13, width: '100%', boxSizing: 'border-box' };
const labelStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6, color: 'var(--n-aaaaaa)', fontSize: 12 };

/** Renders its snapshot only once scrolled into view, so a long library stays quick. */
const LazySnapshot: React.FC<{ kind: OverlayKind; design: AnyOverlayDesign; playOnHover?: boolean }> = ({ kind, design, playOnHover }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || visible) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setVisible(true);
    }, { rootMargin: '200px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [visible]);
  return (
    <div ref={ref} style={{ width: '100%', aspectRatio: '16 / 9', borderRadius: 8, background: 'var(--n-1a1a1a)' }}>
      {visible && <FluidDesignSnapshot kind={kind} design={design} playOnHover={playOnHover} />}
    </div>
  );
};

// ---------------------------------------------------------------------------------------------
// Import results and "what do you want to do with it"

const FieldList: React.FC<{ title: string; items: string[]; tone: string }> = ({ title, items, tone }) => {
  const { t } = useTranslation();
  if (!items.length) return null;
  return (
    <div>
      <div style={{ color: tone, fontSize: 12, fontWeight: 800, marginBottom: 4 }}>{title} ({items.length})</div>
      <div style={{ color: 'var(--n-cccccc)', fontSize: 12, lineHeight: 1.6 }}>
        {[
          ...Array.from(new Set(items.filter(hasFieldLabel).map((key) => fieldLabel(t, key)))),
          ...(items.some((key) => !hasFieldLabel(key)) ? [t('overlays.import.otherSettings', { count: items.filter((key) => !hasFieldLabel(key)).length })] : []),
        ].join(' · ')}
      </div>
    </div>
  );
};

export const ThemeChangeSummary: React.FC<{ preview: ThemeChangePreview }> = ({ preview }) => {
  const { t } = useTranslation();
  const nothing = !preview.kept.length && !preview.replaced.length && !preview.reset.length;
  return (
    <div data-testid="theme-change-summary" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 10, border: BORDER, background: CONTROL_BG }}>
      {nothing
        ? <div style={{ color: 'var(--n-cccccc)', fontSize: 12 }}>{t('overlays.import.nothingAffected')}</div>
        : (
          <>
            <FieldList title={t('overlays.import.kept')} items={preview.kept} tone="#8fd19e" />
            <FieldList title={t('overlays.import.replaced')} items={preview.replaced} tone="#ffcf7a" />
            <FieldList title={t('overlays.import.reset')} items={preview.reset} tone="#ff9b9b" />
          </>
        )}
      {(preview.replaced.length > 0 || preview.reset.length > 0) && (
        <div style={{ color: 'var(--n-aaaaaa)', fontSize: 12 }}>{t('overlays.import.recommendNew')}</div>
      )}
    </div>
  );
};

export const ImportResultDialog: React.FC<{
  results: ThemeImportOutcome[];
  overlayTemplates: OverlayTemplatesConfig;
  expectedType?: OverlayKind;
  onClose: () => void;
  onNewDesign: (kind: OverlayKind, choice: ThemeChoice) => void;
  onApplyToDesign: (kind: OverlayKind, designId: string, themeId: string) => void;
  onAddAsOtherType?: (path: string, kind: OverlayKind) => void;
}> = ({ results, overlayTemplates, expectedType, onClose, onNewDesign, onApplyToDesign, onAddAsOtherType }) => {
  const { t, i18n } = useTranslation();
  const { themes } = useThemeLibrary();
  const added = results.filter((result): result is Extract<ThemeImportOutcome, { ok: true }> => result.ok);
  const single = added.length === 1 ? added[0].manifest : null;
  const [action, setAction] = useState<'new' | 'existing' | 'keep'>('new');
  const designs: AnyOverlayDesign[] = single
    ? (single.type === 'lyrics' ? overlayTemplates.lyricsDesigns : overlayTemplates.setlistDesigns)
    : [];
  const [designId, setDesignId] = useState(designs[0]?.id ?? '');
  const target = designs.find((design) => design.id === designId) ?? null;
  const preview = useMemo(
    () => (single && target ? previewThemeOnDesign(single.type, target, single, themes) : null),
    [single, target, themes],
  );

  const statusText = (result: Extract<ThemeImportOutcome, { ok: true }>) => {
    if (result.status === 'updated') return t('overlays.import.updated', { version: result.manifest.version });
    if (result.status === 'already') return t('overlays.import.already');
    return t('overlays.import.added');
  };

  const go = () => {
    if (!single || action === 'keep') {
      onClose();
      return;
    }
    if (action === 'new') onNewDesign(single.type, importedThemeChoice(single));
    else if (target) onApplyToDesign(single.type, target.id, single.id);
  };

  return (
    <Modal
      title={t('overlays.import.title')}
      onClose={onClose}
      testId="import-dialog"
      footer={single
        ? (
          <>
            <Button onClick={onClose}>{t('common.cancel')}</Button>
            <Button onClick={go} primary testId="import-continue" disabled={action === 'existing' && !target}>
              {action === 'existing' ? t('overlays.import.applyAndReview') : action === 'new' ? t('overlays.import.makeDesign') : t('overlays.cards.done')}
            </Button>
          </>
        )
        : <Button onClick={onClose} primary testId="import-done">{t('overlays.cards.done')}</Button>}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {results.map((result) => (
          <div key={result.path} data-testid="import-row" data-ok={result.ok} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 10, border: BORDER, background: CONTROL_BG }}>
            <span style={{ fontSize: 16, color: result.ok ? '#8fd19e' : '#ff9b9b' }}>{result.ok ? '✓' : '✕'}</span>
            <span style={{ minWidth: 0, flex: 1 }}>
              <span style={{ display: 'block', color: 'var(--n-ffffff)', fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {result.ok ? themeName(result.manifest, i18n.language) : fileNameOf(result.path)}
              </span>
              <span style={{ display: 'block', color: 'var(--n-aaaaaa)', fontSize: 12, marginTop: 2 }}>
                {result.ok
                  ? `${t(`overlays.import.type_${result.manifest.type}`)} · ${t('overlays.library.basedOn', { layout: layoutLabel(t, result.manifest.type, result.manifest.layout.id) })} · ${t('overlays.library.styleCount', { count: themeStyles(result.manifest).length })}${result.manifest.author?.name ? ` · ${t('overlays.library.by', { author: result.manifest.author.name })}` : ''} · ${statusText(result)}`
                  : importErrorText(t, result, expectedType)}
              </span>
              {result.ok && result.ignoredValues.length > 0 && (
                <span style={{ display: 'block', color: 'var(--n-888888)', fontSize: 11, marginTop: 2 }}>{t('overlays.import.ignoredValues', { count: result.ignoredValues.length })}</span>
              )}
            </span>
            {!result.ok && result.code === 'wrong_type' && result.actualType && onAddAsOtherType && (
              <Button onClick={() => onAddAsOtherType(result.path, result.actualType!)} testId="import-as-other">
                {t('overlays.import.addAsOther', { type: t(`overlays.import.type_${result.actualType}`) })}
              </Button>
            )}
            {result.ok && added.length > 1 && (
              <Button onClick={() => onNewDesign(result.manifest.type, importedThemeChoice(result.manifest))}>{t('overlays.picker.newTitle')}</Button>
            )}
          </div>
        ))}
      </div>

      {single && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ color: 'var(--n-ffffff)', fontSize: 13, fontWeight: 800 }}>{t('overlays.import.whatNext')}</div>
          {(['new', 'existing', 'keep'] as const).map((option) => (
            <label key={option} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, color: 'var(--n-dddddd)', fontSize: 13, cursor: 'pointer' }}>
              <input type="radio" name="theme-import-action" data-testid={`import-action-${option}`} checked={action === option} onChange={() => setAction(option)} disabled={option === 'existing' && !designs.length} style={{ accentColor: 'var(--accent-color)', marginTop: 2 }} />
              <span>
                {t(`overlays.import.action_${option}`)}
                {option === 'new' && <span style={{ color: '#8fd19e', fontSize: 11, marginLeft: 6 }}>{t('overlays.import.recommended')}</span>}
              </span>
            </label>
          ))}
          {action === 'existing' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginLeft: 22 }}>
              <select data-testid="import-target" value={designId} onChange={(event) => setDesignId(event.target.value)} style={inputStyle}>
                {designs.map((design) => <option key={design.id} value={design.id}>{displayOverlayDesignName(t, design)}</option>)}
              </select>
              {preview && <ThemeChangeSummary preview={preview} />}
              <div style={{ color: 'var(--n-888888)', fontSize: 12 }}>{t('overlays.import.reviewNote')}</div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};

// ---------------------------------------------------------------------------------------------
// Export

export interface ExportItem {
  kind: OverlayKind;
  design: AnyOverlayDesign;
}

export const ExportDialog: React.FC<{ items: ExportItem[]; onClose: () => void; onDone: (message: string) => void }> = ({ items, onClose, onDone }) => {
  const { t } = useTranslation();
  const { themes } = useThemeLibrary();
  const [names, setNames] = useState(() => items.map((item) => displayOverlayDesignName(t, item.design)));
  const [author, setAuthor] = useState(() => localStorage.getItem(AUTHOR_STORAGE_KEY) ?? '');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const blocked = items.map((item) => designThemeStatus(themes, item.design.config)?.manifest?.license?.redistributable === false);
  const exportable = items.filter((_, index) => !blocked[index]);

  const run = async () => {
    setBusy(true);
    setError(null);
    localStorage.setItem(AUTHOR_STORAGE_KEY, author.trim());
    const now = Date.now();
    const requests: ThemeExportRequestInfo[] = [];
    items.forEach((item, index) => {
      if (blocked[index]) return;
      const name = names[index].trim() || displayOverlayDesignName(t, item.design);
      const manifest = manifestFromDesign(item.kind, item.design.config, {
        id: newThemeId(name, now + index),
        version: '1.0.0',
        name,
        description: description.trim() || undefined,
        author: author.trim() || undefined,
        appVersion: '',
      });
      const status = designThemeStatus(themes, item.design.config);
      requests.push({ fileName: name, manifest, filesFrom: status?.stored ? { id: status.ref.id, version: status.ref.version } : undefined });
    });
    try {
      const saved = await exportThemes(requests);
      if (saved) onDone(t('overlays.export.saved', { count: saved.length }));
      else setBusy(false);
    } catch (reason) {
      console.error('[OverlayThemes] Export failed', reason);
      setError(t('overlays.export.failed'));
      setBusy(false);
    }
  };

  return (
    <Modal
      title={t('overlays.export.title', { count: items.length })}
      onClose={onClose}
      testId="export-dialog"
      footer={(
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button onClick={run} primary disabled={busy || !exportable.length} testId="export-run">{t('overlays.export.run')}</Button>
        </>
      )}
    >
      <div style={{ color: 'var(--n-aaaaaa)', fontSize: 12, lineHeight: 1.6 }}>{t('overlays.export.description')}</div>
      {items.map((item, index) => (
        <label key={`${item.kind}:${item.design.id}`} style={labelStyle}>
          {items.length > 1 ? `${t(`overlays.import.type_${item.kind}`)} · ${displayOverlayDesignName(t, item.design)}` : t('overlays.export.name')}
          <input
            value={names[index]}
            disabled={blocked[index]}
            onChange={(event) => setNames((prev) => prev.map((value, i) => (i === index ? event.target.value : value)))}
            style={{ ...inputStyle, opacity: blocked[index] ? 0.5 : 1 }}
          />
          {blocked[index] && <span style={{ color: 'var(--warning-text)', fontSize: 12 }}>{t('overlays.export.blocked')}</span>}
        </label>
      ))}
      <label style={labelStyle}>
        {t('overlays.export.author')}
        <input value={author} onChange={(event) => setAuthor(event.target.value)} placeholder={t('overlays.export.authorPlaceholder')} style={inputStyle} />
      </label>
      <label style={labelStyle}>
        {t('overlays.export.descriptionLabel')}
        <textarea value={description} onChange={(event) => setDescription(event.target.value)} rows={2} style={{ ...inputStyle, resize: 'vertical' }} />
      </label>
      {error && <div style={{ color: '#ff9b9b', fontSize: 12 }}>{error}</div>}
    </Modal>
  );
};

// ---------------------------------------------------------------------------------------------
// Theme library tab: themes, never styles. Custom (imported) themes first, then built-in ones.

interface LibraryTheme {
  key: string;
  kind: OverlayKind;
  /** The picker's theme id: a layout id, or `@<id>` for a custom theme. */
  themeId: string;
  name: string;
  /** Custom themes: the built-in layout they are based on. */
  base?: string;
  author?: string;
  stored?: StoredThemeInfo;
  styles: { id: string; label: string; color: string }[];
  designFor: (styleId: string) => AnyOverlayDesign;
  usedBy: AnyOverlayDesign[];
}

const THEME_STARS_KEY = 'khelper_overlay_starred_themes';
const swatch = (values: Record<string, unknown>) => String(values.accentColor ?? values.activeColor ?? '#888888');

const builtInLibraryThemes = (t: TFunction, config: OverlayTemplatesConfig): LibraryTheme[] => {
  const entries: LibraryTheme[] = listOverlayLayouts('lyrics').map((layout) => ({
    key: `builtin:lyrics:${layout.id}`,
    kind: 'lyrics',
    themeId: layout.id,
    name: themeLabel(t, 'lyrics', layout.id),
    styles: listOverlayThemes('lyrics', layout.id).map((preset) => ({
      id: preset.id,
      label: styleLabel(t, 'lyrics', layout.id, preset.id),
      color: createLyricsThemeConfig(layout.id, preset.id).activeColor,
    })),
    // Classic scroll's default style is the lyrics overlay as it always was.
    designFor: (styleId) => (layout.id === LYRICS_LAYOUT_ID && styleId === LYRICS_DEFAULT_THEME_ID
      ? createLyricsDesign('builtin-lyrics', '')
      : { id: `builtin-${layout.id}-${styleId}`, name: '', config: createLyricsThemeConfig(layout.id, styleId) }),
    usedBy: config.lyricsDesigns.filter((design) => !getThemeRef(design.config) && lyricsLayoutOf(design.config) === layout.id),
  }));
  for (const layout of listOverlayLayouts('setlist')) {
    const layoutId = layout.id as SetlistTemplateId;
    entries.push({
      key: `builtin:setlist:${layout.id}`,
      kind: 'setlist',
      themeId: layout.id,
      name: themeLabel(t, 'setlist', layout.id),
      styles: listOverlayThemes('setlist', layout.id).map((preset) => {
        const config = createSetlistThemeConfig(layoutId, preset.id);
        return { id: preset.id, label: styleLabel(t, 'setlist', layout.id, preset.id), color: config.accentColor };
      }),
      designFor: (styleId) => ({ id: `builtin-${layout.id}-${styleId}`, name: '', config: createSetlistThemeConfig(layoutId, styleId) }),
      usedBy: config.setlistDesigns.filter((design) => !getThemeRef(design.config) && design.config.templateId === layout.id),
    });
  }
  return entries;
};

type SourceFilter = 'all' | 'builtin' | 'custom';

export const ThemeLibraryTab: React.FC<{
  overlayTemplates: OverlayTemplatesConfig;
  onNewDesign: (kind: OverlayKind, choice: ThemeChoice) => void;
  onMessage: (message: string) => void;
}> = ({ overlayTemplates, onNewDesign, onMessage }) => {
  const { t, i18n } = useTranslation();
  const { themes, loaded } = useThemeLibrary();
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | OverlayKind>('all');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [starredOnly, setStarredOnly] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement | null>(null);
  const [seeAll, setSeeAll] = useState<'custom' | 'builtin' | null>(null);
  const [details, setDetails] = useState<StoredThemeInfo | null>(null);
  const [shownStyle, setShownStyle] = useState<Record<string, string>>({});
  const stars = useStars(THEME_STARS_KEY);
  const selection = useSelection();

  useEffect(() => {
    if (!filterOpen) return;
    const close = (event: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(event.target as Node)) setFilterOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [filterOpen]);

  const custom = useMemo<LibraryTheme[]>(() => themes.map((theme) => ({
    key: `custom:${theme.id}`,
    kind: theme.manifest.type,
    themeId: importedChoiceId(theme.id),
    name: themeName(theme.manifest, i18n.language),
    base: layoutLabel(t, theme.manifest.type, theme.manifest.layout.id),
    author: theme.manifest.author?.name,
    stored: theme,
    styles: themeStyles(theme.manifest).map((style) => ({
      id: style.id,
      label: localizedText(style.name, i18n.language, style.id),
      color: swatch(styleValues(theme.manifest, style.id)),
    })),
    designFor: (styleId) => designFromManifest(theme.manifest, styleId),
    usedBy: designsUsingTheme(overlayTemplates, theme.id),
  })), [themes, overlayTemplates, t, i18n.language]);
  const builtIn = useMemo(() => builtInLibraryThemes(t, overlayTemplates), [t, overlayTemplates]);

  // Selected keys can outlive a theme that was deleted; only ones still in the library count.
  const selectedThemes = custom.filter((entry) => selection.isSelected(entry.key));
  const selecting = selectedThemes.length > 0;

  const visible = (entries: LibraryTheme[]) => starredFirst(entries.filter((entry) =>
    (typeFilter === 'all' || entry.kind === typeFilter)
    && (!starredOnly || stars.isStarred(entry.key))
    && matchesQuery(query, entry.name, entry.base, entry.author, ...entry.styles.map((style) => style.label))), (entry) => stars.isStarred(entry.key));
  const visibleCustom = sourceFilter === 'builtin' ? [] : visible(custom);
  const visibleBuiltIn = sourceFilter === 'custom' ? [] : visible(builtIn);
  const filtersActive = typeFilter !== 'all' || sourceFilter !== 'all' || starredOnly;

  const exportStored = async (entries: LibraryTheme[]) => {
    const shareable = entries.filter((entry) => entry.stored && entry.stored.manifest.license?.redistributable !== false);
    if (!shareable.length) {
      onMessage(t('overlays.export.blocked'));
      return;
    }
    try {
      const saved = await exportThemes(shareable.map((entry) => ({
        fileName: entry.name,
        manifest: entry.stored!.manifest,
        filesFrom: { id: entry.stored!.id, version: entry.stored!.manifest.version },
      })));
      if (saved) {
        const skipped = entries.length - shareable.length;
        onMessage(`${t('overlays.export.saved', { count: saved.length })}${skipped ? ` · ${t('overlays.export.skippedPersonal', { count: skipped })}` : ''}`);
        selection.clear();
      }
    } catch {
      onMessage(t('overlays.export.failed'));
    }
  };

  const deleteStored = async (entries: LibraryTheme[]) => {
    const used = entries.flatMap((entry) => entry.usedBy.map((design) => displayOverlayDesignName(t, design)));
    const message = entries.length === 1
      ? used.length
        ? t('overlays.library.deleteUsedConfirm', { name: entries[0].name, count: used.length, designs: used.join(', ') })
        : t('overlays.library.deleteConfirm', { name: entries[0].name })
      : used.length
        ? t('overlays.library.deleteManyUsedConfirm', { count: entries.length, used: used.length, designs: used.join(', ') })
        : t('overlays.library.deleteManyConfirm', { count: entries.length });
    if (!(await appConfirm(message, { confirmLabel: t('common.delete'), danger: true }))) return;
    for (const entry of entries) await removeTheme(entry.stored!.id);
    selection.clear();
    onMessage(entries.length === 1 ? t('overlays.library.deleted', { name: entries[0].name }) : t('overlays.library.deletedMany', { count: entries.length }));
  };

  const card = (entry: LibraryTheme, order: string[]) => {
    const styleId = shownStyle[entry.key] && entry.styles.some((style) => style.id === shownStyle[entry.key]) ? shownStyle[entry.key] : entry.styles[0]?.id ?? '';
    const newDesign = () => onNewDesign(entry.kind, { themeId: entry.themeId, styleId });
    const meta = [
      entry.stored
        ? `${entry.author ? t('overlays.library.by', { author: entry.author }) : t('overlays.library.custom')} · v${entry.stored.manifest.version}`
        : t('overlays.library.builtIn'),
      entry.usedBy.length > 0 ? t('overlays.library.usedBy', { count: entry.usedBy.length }) : '',
    ].filter(Boolean).join(' · ');
    const styleName = entry.styles.find((style) => style.id === styleId)?.label ?? '';
    const starred = stars.isStarred(entry.key);
    const blocked = entry.stored?.manifest.license?.redistributable === false;
    const menuItems: CardMenuItem[] = [
      { key: 'new-design', label: t('overlays.library.newDesignWith', { style: styleName }), icon: AddIcon, onClick: newDesign },
      ...(entry.stored ? [
        { key: 'details', label: t('overlays.library.details'), icon: InfoIcon, onClick: () => setDetails(entry.stored!) },
        { key: 'export', label: blocked ? t('overlays.export.blocked') : t('overlays.export.short'), icon: ExportIcon, onClick: () => { void exportStored([entry]); }, disabled: blocked },
      ] : []),
      { key: 'star', label: starred ? t('overlays.cards.unstar') : t('overlays.cards.star'), icon: starred ? StarFilledIcon : StarIcon, onClick: () => stars.toggle(entry.key), divided: true },
      ...(entry.stored ? [
        { key: 'select', label: selection.isSelected(entry.key) ? t('overlays.cards.deselect') : t('overlays.cards.selectItem'), icon: SelectAllIcon, onClick: () => selection.toggle(entry.key, false, order) },
        { key: 'delete', label: t('common.delete'), icon: DeleteIcon, onClick: () => { void deleteStored([entry]); }, danger: true, divided: true },
      ] : []),
    ];
    return (
      <OverlayCard
        key={entry.key}
        menuItems={menuItems}
        testId="library-card"
        data={{ 'theme-key': entry.key, [HOVER_PREVIEW_ATTRIBUTE.slice('data-'.length)]: '' }}
        snapshot={<LazySnapshot kind={entry.kind} design={entry.designFor(styleId)} playOnHover />}
        title={entry.name}
        subtitle={`${t(`overlays.import.type_${entry.kind}`)} · ${entry.base ? t('overlays.library.basedOn', { layout: entry.base }) : t('overlays.library.styleCount', { count: entry.styles.length })}`}
        meta={meta}
        extra={entry.styles.length > 1
          ? <StyleDots styles={entry.styles} value={styleId} onChange={(id) => setShownStyle((prev) => ({ ...prev, [entry.key]: id }))} />
          : undefined}
        starred={stars.isStarred(entry.key)}
        onStar={() => stars.toggle(entry.key)}
        onSelect={entry.stored ? (shift) => selection.toggle(entry.key, shift, order) : undefined}
        selected={selection.isSelected(entry.key)}
        selecting={selecting && !!entry.stored}
        onOpen={newDesign}
        openTitle={t('overlays.picker.newTitle')}
        actions={(
          <>
            <OverlayIconButton icon={AddIcon} title={t('overlays.library.newDesignWith', { style: styleName })} onClick={newDesign} testId="library-new-design" />
            {entry.stored && (
              <>
                <OverlayIconButton icon={InfoIcon} keepColor title={t('overlays.library.details')} onClick={() => setDetails(entry.stored!)} testId="library-details" />
                <OverlayIconButton
                  icon={ExportIcon}
                  title={blocked ? t('overlays.export.blocked') : t('overlays.export.short')}
                  disabled={blocked}
                  onClick={() => { void exportStored([entry]); }}
                  testId="library-export"
                />
              </>
            )}
          </>
        )}
      />
    );
  };

  const row = (which: 'custom' | 'builtin', entries: LibraryTheme[]) => {
    const order = entries.map((entry) => entry.key);
    return (
      <div data-testid={`library-row-${which}`} style={{ background: CONTROL_BG, border: BORDER, borderRadius: 12, padding: 16 }}>
        <RowHeader title={t(which === 'custom' ? 'overlays.library.custom' : 'overlays.library.builtIn')} description={t(which === 'custom' ? 'overlays.library.customDescription' : 'overlays.library.builtInDescription')} count={entries.length}>
          {entries.length > 0 && <SeeAllButton onClick={() => setSeeAll(which)} testId={`library-see-all-${which}`} />}
        </RowHeader>
        {entries.length
          ? <CardRow testId={`library-cards-${which}`}>{entries.map((entry) => card(entry, order))}</CardRow>
          : <EmptyRow>{which === 'custom' && !themes.length && loaded ? t('overlays.library.emptyImported') : t('overlays.rows.noMatches')}</EmptyRow>}
      </div>
    );
  };

  const selectBar = (inline: boolean) => selecting && (
    <SelectBar count={selectedThemes.length} onClear={selection.clear} inline={inline}>
      <OverlayIconButton icon={SelectAllIcon} title={t('overlays.cards.selectAll')} onClick={() => selection.setSelected(visibleCustom.map((entry) => entry.key))} testId="select-all" />
      <OverlayIconButton icon={ExportIcon} title={t('overlays.export.short')} onClick={() => { void exportStored(selectedThemes); }} testId="select-export" />
      <OverlayIconButton icon={DeleteIcon} keepColor title={t('common.delete')} onClick={() => { void deleteStored(selectedThemes); }} testId="select-delete" />
    </SelectBar>
  );

  const seeAllEntries = seeAll === 'custom' ? visibleCustom : seeAll === 'builtin' ? visibleBuiltIn : [];

  return (
    <div data-testid="theme-library" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'flex-end' }}>
        <span style={{ color: 'var(--n-888888)', fontSize: 12, marginRight: 'auto' }}>{t('overlays.library.count', { count: visibleCustom.length + visibleBuiltIn.length })}</span>
        <SearchToggle value={query} onChange={setQuery} placeholder={t('overlays.library.searchPlaceholder')} title={t('overlays.library.search')} testId="library-search" />
        <div ref={filterRef} style={{ position: 'relative' }}>
          <OverlayIconButton icon={FilterIcon} title={t('overlays.library.filter')} active={filterOpen || filtersActive} showDot={filtersActive} onClick={() => setFilterOpen((open) => !open)} testId="library-filter" />
          {filterOpen && (
            <div data-testid="library-filter-menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', width: 260, background: 'var(--n-242424)', border: BORDER, borderRadius: 12, padding: 10, boxShadow: '0 16px 38px rgba(0,0,0,0.42)', zIndex: 30, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ color: 'var(--n-ffffff)', fontSize: 13, fontWeight: 800 }}>{t('overlays.library.filter')}</div>
              <FilterSelect label={t('overlays.library.type')} testId="library-type" value={typeFilter} onChange={(value) => setTypeFilter(value as 'all' | OverlayKind)} options={[
                ['all', t('overlays.library.allTypes')],
                ['lyrics', t('overlays.import.type_lyrics')],
                ['setlist', t('overlays.import.type_setlist')],
              ]} />
              <FilterSelect label={t('overlays.library.source')} testId="library-source" value={sourceFilter} onChange={(value) => setSourceFilter(value as SourceFilter)} options={[
                ['all', t('overlays.library.allSources')],
                ['custom', t('overlays.library.custom')],
                ['builtin', t('overlays.library.builtIn')],
              ]} />
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--n-cccccc)', fontSize: 12, cursor: 'pointer', padding: '2px 0' }}>
                <input type="checkbox" data-testid="library-starred" checked={starredOnly} onChange={(event) => setStarredOnly(event.target.checked)} style={{ accentColor: 'var(--accent-color)' }} />
                {t('overlays.library.starredOnly')}
              </label>
            </div>
          )}
        </div>
      </div>

      {sourceFilter !== 'builtin' && row('custom', visibleCustom)}
      {sourceFilter !== 'custom' && row('builtin', visibleBuiltIn)}
      {!seeAll && selectBar(false)}

      {seeAll && (
        <Modal
          title={t(seeAll === 'custom' ? 'overlays.library.custom' : 'overlays.library.builtIn')}
          onClose={() => setSeeAll(null)}
          width={1100}
          testId="see-all-dialog"
          headerExtra={<SearchToggle value={query} onChange={setQuery} placeholder={t('overlays.library.searchPlaceholder')} title={t('overlays.library.search')} />}
          footer={selecting && seeAll === 'custom' ? selectBar(true) : undefined}
        >
          {seeAllEntries.length
            ? <CardGrid>{seeAllEntries.map((entry) => card(entry, seeAllEntries.map((item) => item.key)))}</CardGrid>
            : <EmptyRow>{t('overlays.rows.noMatches')}</EmptyRow>}
        </Modal>
      )}
      {details && <ThemeDetails theme={details} onClose={() => setDetails(null)} />}
    </div>
  );
};

const FilterSelect: React.FC<{ label: string; value: string; options: [string, string][]; onChange: (value: string) => void; testId?: string }> = ({ label, value, options, onChange, testId }) => (
  <label style={{ display: 'grid', gridTemplateColumns: '64px minmax(0, 1fr)', alignItems: 'center', gap: 8 }}>
    <span style={{ color: 'var(--n-aaaaaa)', fontSize: 12 }}>{label}</span>
    <select data-testid={testId} value={value} onChange={(event) => onChange(event.target.value)} style={{ background: 'var(--n-202020)', border: '1px solid var(--n-3f3f3f)', borderRadius: 6, color: 'var(--n-dddddd)', padding: '5px 8px', fontSize: 12 }}>
      {options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
    </select>
  </label>
);

const ThemeDetails: React.FC<{ theme: StoredThemeInfo; onClose: () => void }> = ({ theme, onClose }) => {
  const { t, i18n } = useTranslation();
  const manifest = theme.manifest;
  const rows: [string, string][] = [
    [t('overlays.library.type'), t(`overlays.import.type_${manifest.type}`)],
    [t('overlays.library.base'), layoutLabel(t, manifest.type, manifest.layout.id)],
    [t('overlays.picker.styles'), themeStyles(manifest).map((style) => localizedText(style.name, i18n.language, style.id)).join(', ')],
    [t('overlays.export.author'), manifest.author?.name ?? '—'],
    [t('overlays.library.version'), theme.versions.join(', ')],
    [t('overlays.library.license'), manifest.license?.redistributable === false ? t('overlays.library.licensePersonal') : t('overlays.library.licenseShareable')],
  ];
  const description = localizedText(manifest.description, i18n.language);
  return (
    <Modal title={themeName(manifest, i18n.language)} onClose={onClose} footer={<Button onClick={onClose} primary>{t('overlays.cards.done')}</Button>} width={520}>
      <FluidDesignSnapshot kind={manifest.type} design={designFromManifest(manifest)} />
      {description && <div style={{ color: 'var(--n-cccccc)', fontSize: 13, lineHeight: 1.6 }}>{description}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 14px', fontSize: 12 }}>
        {rows.map(([label, value]) => (
          <React.Fragment key={label}>
            <span style={{ color: 'var(--n-888888)' }}>{label}</span>
            <span style={{ color: 'var(--n-dddddd)' }}>{value}</span>
          </React.Fragment>
        ))}
      </div>
    </Modal>
  );
};

// ---------------------------------------------------------------------------------------------
// Import inside the picker: only themes of the picker's type are accepted here.

export const PickerImportArea: React.FC<{
  kind: OverlayKind;
  onImported: (choice: ThemeChoice) => void;
  onAddAsOtherType?: (path: string, kind: OverlayKind) => void;
}> = ({ kind, onImported, onAddAsOtherType }) => {
  const { t } = useTranslation();
  const [failures, setFailures] = useState<Extract<ThemeImportOutcome, { ok: false }>[]>([]);
  const run = async (source: { files?: File[]; pick?: boolean }) => {
    const results = await importThemes(source, kind);
    if (!results) return;
    setFailures(results.filter((result): result is Extract<ThemeImportOutcome, { ok: false }> => !result.ok));
    const last = [...results].reverse().find((result): result is Extract<ThemeImportOutcome, { ok: true }> => result.ok);
    if (last) onImported(importedThemeChoice(last.manifest));
  };
  const drop = useThemeDrop((files) => { void run({ files }); });
  return (
    <div
      {...drop.props}
      data-testid="picker-import"
      style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 10, border: drop.over ? '1px dashed var(--accent-color)' : '1px dashed var(--n-444444)', background: drop.over ? 'rgba(var(--accent-color-rgb), 0.08)' : 'transparent' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Button onClick={() => { void run({ pick: true }); }} testId="picker-import-button">{t('overlays.import.button')}</Button>
        <span style={{ color: 'var(--n-888888)', fontSize: 12 }}>{t('overlays.import.dropHint')}</span>
      </div>
      {failures.map((failure) => (
        <div key={failure.path} data-testid="picker-import-error" style={{ display: 'flex', flexDirection: 'column', gap: 6, color: '#ffb3b3', fontSize: 12, lineHeight: 1.5 }}>
          <span><strong>{fileNameOf(failure.path)}</strong>: {importErrorText(t, failure, kind)}</span>
          {failure.code === 'wrong_type' && failure.actualType && onAddAsOtherType && (
            <span>
              <Button onClick={() => onAddAsOtherType(failure.path, failure.actualType!)} testId="import-as-other">
                {t('overlays.import.addAsOther', { type: t(`overlays.import.type_${failure.actualType}`) })}
              </Button>
            </span>
          )}
        </div>
      ))}
    </div>
  );
};
