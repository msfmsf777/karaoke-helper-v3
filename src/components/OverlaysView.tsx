import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUserData } from '../contexts/UserDataContext';
import type { OverlayKind } from '../../shared/overlayTemplates';
import OverlayTemplateSettingsSection, { OverlayTemplateEditor, type OverlayEditorOpenOptions } from './OverlayTemplateSettingsSection';
import { OverlayIconButton } from './overlayTemplates/OverlayCardUi';
import { OverlaysChristmasPanel, OverlaysWhatsNew } from './OverlaysChristmasPanel';
import OverlaysIcon from '../assets/icons/overlays.svg';
import BackIcon from '../assets/icons/arrow_left.svg';

interface OverlaysViewProps {
  /** Shown when the page was opened from Stream Mode: goes back there. */
  onBackToStream?: () => void;
  /** The open design has unsaved edits (the app asks before leaving the page). */
  onDirtyChange: (dirty: boolean) => void;
  /** The app is waiting to leave the page; the editor asks whether to save. */
  pendingLeave: boolean;
  onConfirmLeave: () => void;
  onCancelLeave: () => void;
}

/** The Overlays page: the person's OBS overlay designs, the theme library and the design editor. */
const OverlaysView: React.FC<OverlaysViewProps> = ({ onBackToStream, onDirtyChange, pendingLeave, onConfirmLeave, onCancelLeave }) => {
  const { t } = useTranslation();
  const { overlayTemplates } = useUserData();
  const [editor, setEditor] = useState<{ kind: OverlayKind; designId: string; mode?: 'edit' | 'new'; options?: OverlayEditorOpenOptions } | null>(null);

  const activeDesignId = (kind: OverlayKind) => (kind === 'lyrics' ? overlayTemplates.activeLyricsDesignId : overlayTemplates.activeSetlistDesignId);

  // The editor asks about unsaved edits itself before it calls this.
  const closeEditor = () => {
    onDirtyChange(false);
    setEditor(null);
  };

  if (editor) {
    return (
      <div style={{ height: '100%', overflow: 'hidden' }}>
        <OverlayTemplateEditor
          key={`${editor.kind}-${editor.designId}-${editor.mode ?? 'edit'}-${editor.options?.choice?.themeId ?? ''}-${editor.options?.choice?.styleId ?? ''}`}
          initialKind={editor.kind}
          initialDesignId={editor.designId}
          initialMode={editor.mode}
          initialChoice={editor.options?.choice}
          initialApplyThemeId={editor.options?.applyThemeId}
          onClose={closeEditor}
          onDirtyChange={onDirtyChange}
          pendingLeave={pendingLeave}
          onConfirmLeave={onConfirmLeave}
          onCancelLeave={onCancelLeave}
          onSwitchEditor={(kind, mode, options) => {
            onDirtyChange(false);
            setEditor({ kind, designId: activeDesignId(kind), mode, options });
          }}
        />
      </div>
    );
  }

  return (
    <div data-testid="overlays-view" style={{ height: '100%', overflowY: 'auto', boxSizing: 'border-box', padding: '32px', color: 'var(--n-ffffff)' }}>
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ margin: '0 0 10px 0', fontSize: '28px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '10px' }}>
          {onBackToStream && <OverlayIconButton icon={BackIcon} title={t('overlays.nav.backToStream')} onClick={onBackToStream} size={22} testId="overlays-back-stream" />}
          <img src={OverlaysIcon} alt="" style={{ width: 26, height: 26, opacity: 0.9, flexShrink: 0 }} />
          {t('overlays.nav.title')}
        </h1>
        <div style={{ fontSize: '14px', color: 'var(--n-888888)' }}>{t('overlays.nav.description')}</div>
      </div>
      <OverlaysWhatsNew />
      <OverlaysChristmasPanel />
      <OverlayTemplateSettingsSection
        onOpenEditor={(kind, designId, mode, options) => setEditor({ kind, designId: designId ?? activeDesignId(kind), mode, options })}
      />
    </div>
  );
};

export default OverlaysView;
