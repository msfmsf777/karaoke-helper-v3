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
import { localizedText, manifestFromDesign, newThemeId, type KthemeManifest } from '../../../shared/ktheme';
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
  importErrorText,
  previewThemeOnDesign,
  useThemeDrop,
  type ThemeChangePreview,
} from './themeLibraryHelpers';
import { FluidDesignSnapshot, type AnyOverlayDesign, type ThemeChoice } from './OverlayThemeUi';
import { displayOverlayDesignName, fieldLabel, hasFieldLabel, layoutLabel, themeLabel } from './overlayUiText';

const CONTROL_BG = '#2a2a2a';
const PANEL_BG = '#252525';
const BORDER = '1px solid #3a3a3a';
const AUTHOR_STORAGE_KEY = 'khelper_theme_author';

const fileNameOf = (filePath: string) => filePath.split(/[\\/]/).pop() ?? filePath;

// ---------------------------------------------------------------------------------------------
// Small building blocks

export const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; width?: number; testId?: string }> = ({ title, onClose, children, footer, width = 560, testId }) => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      role="presentation"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}
    >
      <div role="dialog" aria-label={title} data-testid={testId} style={{ width: `min(${width}px, calc(100vw - 48px))`, maxHeight: 'calc(100vh - 80px)', display: 'flex', flexDirection: 'column', background: '#1f1f1f', border: BORDER, borderRadius: 14, boxShadow: '0 24px 60px rgba(0,0,0,0.5)' }}>
        <div style={{ padding: '14px 16px', borderBottom: BORDER, color: '#fff', fontSize: 15, fontWeight: 800 }}>{title}</div>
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
    style={{
      border: primary ? 'none' : BORDER,
      background: primary ? 'var(--accent-color)' : PANEL_BG,
      color: primary ? '#041014' : danger ? '#ff8b8b' : '#ddd',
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

const inputStyle: React.CSSProperties = { background: '#161616', border: BORDER, borderRadius: 8, color: '#fff', padding: '8px 10px', fontSize: 13, width: '100%', boxSizing: 'border-box' };
const labelStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6, color: '#aaa', fontSize: 12 };

/** Renders its snapshot only once scrolled into view, so a long library stays quick. */
const LazySnapshot: React.FC<{ kind: OverlayKind; design: AnyOverlayDesign }> = ({ kind, design }) => {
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
    <div ref={ref} style={{ width: '100%', aspectRatio: '16 / 9', borderRadius: 8, background: '#1a1a1a' }}>
      {visible && <FluidDesignSnapshot kind={kind} design={design} />}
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
      <div style={{ color: '#ccc', fontSize: 12, lineHeight: 1.6 }}>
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
        ? <div style={{ color: '#ccc', fontSize: 12 }}>{t('overlays.import.nothingAffected')}</div>
        : (
          <>
            <FieldList title={t('overlays.import.kept')} items={preview.kept} tone="#8fd19e" />
            <FieldList title={t('overlays.import.replaced')} items={preview.replaced} tone="#ffcf7a" />
            <FieldList title={t('overlays.import.reset')} items={preview.reset} tone="#ff9b9b" />
          </>
        )}
      {(preview.replaced.length > 0 || preview.reset.length > 0) && (
        <div style={{ color: '#aaa', fontSize: 12 }}>{t('overlays.import.recommendNew')}</div>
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

  const choiceFor = (manifest: KthemeManifest): ThemeChoice => ({ layoutId: manifest.layout.id, themeId: importedChoiceId(manifest.id) });

  const go = () => {
    if (!single || action === 'keep') {
      onClose();
      return;
    }
    if (action === 'new') onNewDesign(single.type, choiceFor(single));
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
              <span style={{ display: 'block', color: '#fff', fontSize: 13, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {result.ok ? themeName(result.manifest, i18n.language) : fileNameOf(result.path)}
              </span>
              <span style={{ display: 'block', color: '#aaa', fontSize: 12, marginTop: 2 }}>
                {result.ok
                  ? `${t(`overlays.import.type_${result.manifest.type}`)} · ${layoutLabel(t, result.manifest.type, result.manifest.layout.id)}${result.manifest.author?.name ? ` · ${t('overlays.library.by', { author: result.manifest.author.name })}` : ''} · ${statusText(result)}`
                  : importErrorText(t, result, expectedType)}
              </span>
              {result.ok && result.ignoredValues.length > 0 && (
                <span style={{ display: 'block', color: '#888', fontSize: 11, marginTop: 2 }}>{t('overlays.import.ignoredValues', { count: result.ignoredValues.length })}</span>
              )}
            </span>
            {!result.ok && result.code === 'wrong_type' && result.actualType && onAddAsOtherType && (
              <Button onClick={() => onAddAsOtherType(result.path, result.actualType!)} testId="import-as-other">
                {t('overlays.import.addAsOther', { type: t(`overlays.import.type_${result.actualType}`) })}
              </Button>
            )}
            {result.ok && added.length > 1 && (
              <Button onClick={() => onNewDesign(result.manifest.type, choiceFor(result.manifest))}>{t('overlays.picker.newTitle')}</Button>
            )}
          </div>
        ))}
      </div>

      {single && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ color: '#fff', fontSize: 13, fontWeight: 800 }}>{t('overlays.import.whatNext')}</div>
          {(['new', 'existing', 'keep'] as const).map((option) => (
            <label key={option} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, color: '#ddd', fontSize: 13, cursor: 'pointer' }}>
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
              <div style={{ color: '#888', fontSize: 12 }}>{t('overlays.import.reviewNote')}</div>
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
      <div style={{ color: '#aaa', fontSize: 12, lineHeight: 1.6 }}>{t('overlays.export.description')}</div>
      {items.map((item, index) => (
        <label key={`${item.kind}:${item.design.id}`} style={labelStyle}>
          {items.length > 1 ? `${t(`overlays.import.type_${item.kind}`)} · ${displayOverlayDesignName(t, item.design)}` : t('overlays.export.name')}
          <input
            value={names[index]}
            disabled={blocked[index]}
            onChange={(event) => setNames((prev) => prev.map((value, i) => (i === index ? event.target.value : value)))}
            style={{ ...inputStyle, opacity: blocked[index] ? 0.5 : 1 }}
          />
          {blocked[index] && <span style={{ color: '#ffcf7a', fontSize: 12 }}>{t('overlays.export.blocked')}</span>}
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
// Theme library tab

interface LibraryEntry {
  key: string;
  kind: OverlayKind;
  layoutId: string;
  choice: ThemeChoice;
  name: string;
  author?: string;
  stored?: StoredThemeInfo;
  design: AnyOverlayDesign;
  usedBy: AnyOverlayDesign[];
}

const builtInEntries = (t: TFunction, config: OverlayTemplatesConfig): LibraryEntry[] => {
  const entries: LibraryEntry[] = [{
    key: `lyrics:${LYRICS_DEFAULT_THEME_ID}`,
    kind: 'lyrics',
    layoutId: LYRICS_LAYOUT_ID,
    choice: { layoutId: LYRICS_LAYOUT_ID, themeId: LYRICS_DEFAULT_THEME_ID },
    name: themeLabel(t, 'lyrics', LYRICS_LAYOUT_ID, LYRICS_DEFAULT_THEME_ID),
    design: createLyricsDesign('builtin-lyrics', ''),
    usedBy: config.lyricsDesigns.filter((design) => !getThemeRef(design.config)),
  }];
  for (const layout of listOverlayLayouts('setlist')) {
    for (const theme of listOverlayThemes('setlist', layout.id)) {
      entries.push({
        key: `setlist:${layout.id}:${theme.id}`,
        kind: 'setlist',
        layoutId: layout.id,
        choice: { layoutId: layout.id, themeId: theme.id },
        name: themeLabel(t, 'setlist', layout.id, theme.id),
        design: { id: `builtin-${layout.id}-${theme.id}`, name: '', config: createSetlistThemeConfig(layout.id as SetlistTemplateId, theme.id) },
        usedBy: config.setlistDesigns.filter((design) => !getThemeRef(design.config) && design.config.templateId === layout.id && design.config.presetId === theme.id),
      });
    }
  }
  return entries;
};

export const ThemeLibraryTab: React.FC<{
  overlayTemplates: OverlayTemplatesConfig;
  onNewDesign: (kind: OverlayKind, choice: ThemeChoice) => void;
  onMessage: (message: string) => void;
}> = ({ overlayTemplates, onNewDesign, onMessage }) => {
  const { t, i18n } = useTranslation();
  const { themes, loaded } = useThemeLibrary();
  const [typeFilter, setTypeFilter] = useState<'all' | OverlayKind>('all');
  const [layoutFilter, setLayoutFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'builtin' | 'imported'>('all');
  const [details, setDetails] = useState<StoredThemeInfo | null>(null);

  const entries = useMemo(() => {
    const imported: LibraryEntry[] = themes.map((theme) => ({
      key: `imported:${theme.id}`,
      kind: theme.manifest.type,
      layoutId: theme.manifest.layout.id,
      choice: { layoutId: theme.manifest.layout.id, themeId: importedChoiceId(theme.id) },
      name: themeName(theme.manifest, i18n.language),
      author: theme.manifest.author?.name,
      stored: theme,
      design: designFromManifest(theme.manifest),
      usedBy: designsUsingTheme(overlayTemplates, theme.id),
    }));
    return [...imported, ...builtInEntries(t, overlayTemplates)];
  }, [themes, overlayTemplates, t, i18n.language]);

  const visible = entries.filter((entry) =>
    (typeFilter === 'all' || entry.kind === typeFilter)
    && (layoutFilter === 'all' || entry.layoutId === layoutFilter)
    && (sourceFilter === 'all' || (sourceFilter === 'imported') === !!entry.stored));

  const layoutOptions = typeFilter === 'all'
    ? [...listOverlayLayouts('lyrics'), ...listOverlayLayouts('setlist')]
    : listOverlayLayouts(typeFilter);

  const exportStored = async (theme: StoredThemeInfo) => {
    try {
      const saved = await exportThemes([{ fileName: themeName(theme.manifest, i18n.language), manifest: theme.manifest, filesFrom: { id: theme.id, version: theme.manifest.version } }]);
      if (saved) onMessage(t('overlays.export.saved', { count: saved.length }));
    } catch {
      onMessage(t('overlays.export.failed'));
    }
  };

  const deleteStored = async (entry: LibraryEntry) => {
    const names = entry.usedBy.map((design) => displayOverlayDesignName(t, design));
    const message = names.length
      ? t('overlays.library.deleteUsedConfirm', { name: entry.name, count: names.length, designs: names.join(', ') })
      : t('overlays.library.deleteConfirm', { name: entry.name });
    if (!window.confirm(message)) return;
    await removeTheme(entry.stored!.id);
    onMessage(t('overlays.library.deleted', { name: entry.name }));
  };

  return (
    <div data-testid="theme-library" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <FilterSelect testId="library-type" value={typeFilter} onChange={(value) => { setTypeFilter(value as 'all' | OverlayKind); setLayoutFilter('all'); }} options={[
          ['all', t('overlays.library.allTypes')],
          ['lyrics', t('overlays.import.type_lyrics')],
          ['setlist', t('overlays.import.type_setlist')],
        ]} />
        <FilterSelect testId="library-layout" value={layoutFilter} onChange={setLayoutFilter} options={[
          ['all', t('overlays.library.allLayouts')],
          ...layoutOptions.map((layout) => [layout.id, layoutLabel(t, layout.kind, layout.id)] as [string, string]),
        ]} />
        <FilterSelect testId="library-source" value={sourceFilter} onChange={(value) => setSourceFilter(value as typeof sourceFilter)} options={[
          ['all', t('overlays.library.allSources')],
          ['builtin', t('overlays.library.builtIn')],
          ['imported', t('overlays.library.imported')],
        ]} />
        <span style={{ color: '#888', fontSize: 12, marginLeft: 'auto' }}>{t('overlays.library.count', { count: visible.length })}</span>
      </div>

      {loaded && !themes.length && sourceFilter !== 'builtin' && (
        <div style={{ color: '#aaa', fontSize: 12, padding: '10px 12px', borderRadius: 10, border: '1px dashed #444' }}>{t('overlays.library.emptyImported')}</div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
        {visible.map((entry) => (
          <div key={entry.key} data-testid="library-card" data-theme-key={entry.key} style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 8, borderRadius: 12, border: BORDER, background: '#222', minWidth: 0 }}>
            <LazySnapshot kind={entry.kind} design={entry.design} />
            <div style={{ minWidth: 0, padding: '0 2px' }}>
              <div style={{ color: '#fff', fontSize: 14, fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{entry.name}</div>
              <div style={{ color: '#aaa', fontSize: 12, marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {t(`overlays.import.type_${entry.kind}`)} · {layoutLabel(t, entry.kind, entry.layoutId)}
              </div>
              <div style={{ color: '#888', fontSize: 11, marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {entry.stored
                  ? `${entry.author ? t('overlays.library.by', { author: entry.author }) : t('overlays.library.imported')} · v${entry.stored.manifest.version}`
                  : t('overlays.library.builtIn')}
                {entry.usedBy.length > 0 && ` · ${t('overlays.library.usedBy', { count: entry.usedBy.length })}`}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <Button onClick={() => onNewDesign(entry.kind, entry.choice)} testId="library-new-design">{t('overlays.picker.newTitle')}</Button>
              {entry.stored && (
                <>
                  <Button onClick={() => setDetails(entry.stored!)}>{t('overlays.library.details')}</Button>
                  <Button
                    onClick={() => exportStored(entry.stored!)}
                    disabled={entry.stored.manifest.license?.redistributable === false}
                    title={entry.stored.manifest.license?.redistributable === false ? t('overlays.export.blocked') : undefined}
                  >
                    {t('overlays.export.short')}
                  </Button>
                  <Button onClick={() => deleteStored(entry)} danger testId="library-delete">{t('common.delete')}</Button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      {details && <ThemeDetails theme={details} onClose={() => setDetails(null)} />}
    </div>
  );
};

const FilterSelect: React.FC<{ value: string; options: [string, string][]; onChange: (value: string) => void; testId?: string }> = ({ value, options, onChange, testId }) => (
  <select data-testid={testId} value={value} onChange={(event) => onChange(event.target.value)} style={{ background: PANEL_BG, border: BORDER, borderRadius: 8, color: '#ddd', padding: '6px 8px', fontSize: 12 }}>
    {options.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
  </select>
);

const ThemeDetails: React.FC<{ theme: StoredThemeInfo; onClose: () => void }> = ({ theme, onClose }) => {
  const { t, i18n } = useTranslation();
  const manifest = theme.manifest;
  const rows: [string, string][] = [
    [t('overlays.library.type'), t(`overlays.import.type_${manifest.type}`)],
    [t('overlays.picker.layouts'), layoutLabel(t, manifest.type, manifest.layout.id)],
    [t('overlays.export.author'), manifest.author?.name ?? '—'],
    [t('overlays.library.version'), theme.versions.join(', ')],
    [t('overlays.library.license'), manifest.license?.redistributable === false ? t('overlays.library.licensePersonal') : t('overlays.library.licenseShareable')],
  ];
  const description = localizedText(manifest.description, i18n.language);
  return (
    <Modal title={themeName(manifest, i18n.language)} onClose={onClose} footer={<Button onClick={onClose} primary>{t('overlays.cards.done')}</Button>} width={520}>
      <FluidDesignSnapshot kind={manifest.type} design={designFromManifest(manifest)} />
      {description && <div style={{ color: '#ccc', fontSize: 13, lineHeight: 1.6 }}>{description}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 14px', fontSize: 12 }}>
        {rows.map(([label, value]) => (
          <React.Fragment key={label}>
            <span style={{ color: '#888' }}>{label}</span>
            <span style={{ color: '#ddd' }}>{value}</span>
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
    if (last) onImported({ layoutId: last.manifest.layout.id, themeId: importedChoiceId(last.manifest.id) });
  };
  const drop = useThemeDrop((files) => { void run({ files }); });
  return (
    <div
      {...drop.props}
      data-testid="picker-import"
      style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 10, border: drop.over ? '1px dashed var(--accent-color)' : '1px dashed #444', background: drop.over ? 'rgba(var(--accent-color-rgb), 0.08)' : 'transparent' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Button onClick={() => { void run({ pick: true }); }} testId="picker-import-button">{t('overlays.import.button')}</Button>
        <span style={{ color: '#888', fontSize: 12 }}>{t('overlays.import.dropHint')}</span>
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
