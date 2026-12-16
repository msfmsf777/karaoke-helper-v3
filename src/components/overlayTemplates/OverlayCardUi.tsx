import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import MoreIcon from '../../assets/icons/more.svg';
import SearchIcon from '../../assets/icons/search.svg';
import StarIcon from '../../assets/icons/star.svg';
import StarFilledIcon from '../../assets/icons/star_filled.svg';
import ChevronLeftIcon from '../../assets/icons/chevron_left.svg';
import ChevronRightIcon from '../../assets/icons/chevron_right.svg';
import CloseIcon from '../../assets/icons/cancel.svg';
import RenameIcon from '../../assets/icons/rename.svg';

/**
 * Building blocks shared by the overlay designs overview and the theme library:
 * icon buttons, the search box that opens from an icon, card rows that scroll sideways,
 * cards with a star and a hover checkbox, and the bar for what is selected.
 */

const BORDER = '1px solid var(--n-3a3a3a)';
const ICON_FILTER = 'brightness(0) invert(1)';

// ---------------------------------------------------------------------------------------------
// Icon buttons: the song table's toolbar look (dim until hovered, tooltip from title).

export const OverlayIconButton: React.FC<{
  icon: string;
  title: string;
  onClick: (event: React.MouseEvent) => void;
  active?: boolean;
  disabled?: boolean;
  /** Keep the icon's own colours (coloured icons such as the OBS logo or the gold star). */
  keepColor?: boolean;
  size?: number;
  showDot?: boolean;
  testId?: string;
  /** Makes the button draggable: dropping it on another app (OBS) hands over this link. */
  dragUrl?: string;
}> = ({ icon, title, onClick, active, disabled, keepColor, size = 18, showDot, testId, dragUrl }) => {
  const [hovered, setHovered] = useState(false);
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      data-testid={testId}
      disabled={disabled}
      draggable={dragUrl ? true : undefined}
      onDragStart={dragUrl ? (event) => {
        event.stopPropagation();
        event.dataTransfer.effectAllowed = 'copy';
        event.dataTransfer.setData('text/uri-list', dragUrl);
        event.dataTransfer.setData('text/plain', dragUrl);
      } : undefined}
      onClick={(event) => { event.stopPropagation(); onClick(event); }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        width: size + 16,
        height: size + 16,
        border: 'none',
        borderRadius: 8,
        background: 'transparent',
        cursor: disabled ? 'not-allowed' : 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        padding: 0,
        flexShrink: 0,
        opacity: disabled ? 0.25 : active || hovered ? 1 : 0.55,
        transition: 'opacity 0.16s ease, transform 0.16s ease',
        transform: hovered && !disabled ? 'scale(1.06)' : 'scale(1)',
      }}
    >
      <img src={icon} alt="" draggable={false} style={{ width: size, height: size, filter: keepColor ? undefined : ICON_FILTER }} />
      {showDot && <span style={{ position: 'absolute', top: 5, right: 5, width: 6, height: 6, borderRadius: 999, background: 'var(--accent-color)' }} />}
    </button>
  );
};

/**
 * "Drag to OBS": a pill with a grip, so it reads as something to drag. Dropping it on OBS adds the design as a
 * browser source; clicking copies the link instead.
 */
export const ObsDragPill: React.FC<{ icon: string; title: string; dragUrl: string; onClick: () => void; onDragOut?: () => void; testId?: string }> = ({ icon, title, dragUrl, onClick, onDragOut, testId }) => {
  const { t } = useTranslation();
  const [hovered, setHovered] = useState(false);
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      data-testid={testId}
      draggable
      onDragStart={(event) => {
        event.stopPropagation();
        event.dataTransfer.effectAllowed = 'copy';
        event.dataTransfer.setData('text/uri-list', dragUrl);
        event.dataTransfer.setData('text/plain', dragUrl);
        onDragOut?.();
      }}
      onClick={(event) => { event.stopPropagation(); onClick(); }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        height: 28,
        padding: '0 10px 0 6px',
        borderRadius: 999,
        border: `1px solid ${hovered ? 'var(--accent-color)' : 'var(--n-3a3a3a)'}`,
        background: hovered ? 'rgba(var(--accent-color-rgb), 0.12)' : 'var(--n-232323)',
        color: 'var(--n-e6e6e6)',
        fontSize: 12,
        fontWeight: 600,
        whiteSpace: 'nowrap',
        cursor: 'grab',
        flexShrink: 0,
        transition: 'border-color 0.16s ease, background 0.16s ease',
      }}
    >
      <svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true" style={{ flexShrink: 0, opacity: 0.55 }}>
        {[2, 7, 12].map((y) => [2, 6].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.3" fill="#fff" />))}
      </svg>
      <img src={icon} alt="" draggable={false} style={{ width: 14, height: 14 }} />
      {t('overlays.obs.dragPill')}
    </button>
  );
};

/** A main action that keeps its text, with an icon in front (Save, Use this style). */
export const TextIconButton: React.FC<{
  icon: string;
  children: React.ReactNode;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
  testId?: string;
}> = ({ icon, children, onClick, primary, disabled, testId }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    data-testid={testId}
    className={primary ? 'kh-btn kh-btn-primary' : undefined}
    style={{
      display: 'flex',
      alignItems: 'center',
      gap: 7,
      border: primary ? 'none' : BORDER,
      background: primary ? undefined : 'var(--n-252525)',
      color: primary ? undefined : 'var(--n-dddddd)',
      borderRadius: 8,
      padding: '7px 13px',
      fontWeight: 800,
      fontSize: 13,
      cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.45 : 1,
      whiteSpace: 'nowrap',
    }}
  >
    <img src={icon} alt="" style={{ width: 15, height: 15, filter: primary ? 'brightness(0)' : ICON_FILTER }} />
    {children}
  </button>
);

// ---------------------------------------------------------------------------------------------
// Search that opens from an icon, like the song table's.

const SEARCH_KEYFRAMES_ID = 'kh-overlay-search-keyframes';
const SEARCH_KEYFRAMES = `@keyframes khOverlaySearchExpand {
  from { width: 34px; opacity: 0.45; transform: scaleX(0.55); }
  to { width: 200px; opacity: 1; transform: scaleX(1); }
}`;

export const SearchToggle: React.FC<{ value: string; onChange: (value: string) => void; placeholder: string; title: string; testId?: string }> = ({ value, onChange, placeholder, title, testId }) => {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const shown = open || value.length > 0;

  useEffect(() => {
    if (document.getElementById(SEARCH_KEYFRAMES_ID)) return;
    const style = document.createElement('style');
    style.id = SEARCH_KEYFRAMES_ID;
    style.textContent = SEARCH_KEYFRAMES;
    document.head.appendChild(style);
  }, []);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => inputRef.current?.focus());
    const close = (event: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  if (!shown) return <OverlayIconButton icon={SearchIcon} title={title} onClick={() => setOpen(true)} testId={testId} />;
  return (
    <div ref={boxRef} style={{ position: 'relative', width: 200, animation: 'khOverlaySearchExpand 0.18s ease-out', transformOrigin: 'right center', flexShrink: 0 }}>
      <img src={SearchIcon} alt="" style={{ position: 'absolute', left: 10, top: 8, width: 15, height: 15, filter: ICON_FILTER, opacity: 0.45 }} />
      <input
        ref={inputRef}
        value={value}
        data-testid={testId ? `${testId}-input` : undefined}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          if (value) onChange('');
          else setOpen(false);
        }}
        placeholder={placeholder}
        style={{ width: '100%', height: 31, borderRadius: 16, border: '1px solid var(--n-3f3f3f)', background: 'var(--n-202020)', color: 'var(--n-ffffff)', padding: '0 10px 0 31px', outline: 'none', boxSizing: 'border-box', fontSize: 12 }}
      />
    </div>
  );
};

// ---------------------------------------------------------------------------------------------
// A row of cards that scrolls sideways.

export const CardRow: React.FC<{ children: React.ReactNode; testId?: string }> = ({ children, testId }) => {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement | null>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const measure = () => {
    const element = ref.current;
    if (!element) return;
    const left = element.scrollLeft > 2;
    const right = element.scrollLeft + element.clientWidth < element.scrollWidth - 2;
    setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  };

  // Cards change with search, stars and edits: measure after every render.
  useLayoutEffect(measure);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    // The plain wheel scrolls the row sideways while there is more to see; at the ends the page scrolls.
    const onWheel = (event: WheelEvent) => {
      if (element.scrollWidth <= element.clientWidth) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      const atStart = element.scrollLeft <= 0;
      const atEnd = element.scrollLeft + element.clientWidth >= element.scrollWidth - 1;
      if ((delta < 0 && atStart) || (delta > 0 && atEnd)) return;
      event.preventDefault();
      element.scrollLeft += delta;
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      observer.disconnect();
      element.removeEventListener('wheel', onWheel);
    };
  }, []);

  const page = (direction: -1 | 1) => {
    const element = ref.current;
    if (element) element.scrollBy({ left: direction * element.clientWidth * 0.8, behavior: 'smooth' });
  };

  const fade = (side: 'left' | 'right'): React.CSSProperties => ({
    position: 'absolute',
    top: 0,
    bottom: 6,
    [side]: 0,
    width: 56,
    display: 'flex',
    alignItems: 'center',
    justifyContent: side === 'left' ? 'flex-start' : 'flex-end',
    background: `linear-gradient(to ${side === 'left' ? 'right' : 'left'}, var(--n-2a2a2a) 25%, rgba(42,42,42,0))`,
    pointerEvents: 'none',
    zIndex: 2,
  });

  return (
    <div style={{ position: 'relative', minWidth: 0 }}>
      <div
        ref={ref}
        data-testid={testId}
        onScroll={measure}
        className="kh-card-row"
        style={{
          display: 'flex',
          gap: 12,
          overflowX: 'auto',
          overflowY: 'hidden',
          paddingBottom: 6,
          scrollbarWidth: 'thin',
          scrollbarColor: 'var(--n-444444) transparent',
        }}
      >
        {/* Three cards fit across; narrow windows keep each card at least 260px and scroll. */}
        {React.Children.map(children, (child) => (
          <div style={{ flex: '0 0 calc((100% - 24px) / 3)', minWidth: 260, display: 'grid' }}>{child}</div>
        ))}
      </div>
      {edges.left && (
        <div style={fade('left')}>
          <span style={{ pointerEvents: 'auto' }}><OverlayIconButton icon={ChevronLeftIcon} title={t('overlays.rows.scrollLeft')} onClick={() => page(-1)} /></span>
        </div>
      )}
      {edges.right && (
        <div style={fade('right')}>
          <span style={{ pointerEvents: 'auto' }}><OverlayIconButton icon={ChevronRightIcon} title={t('overlays.rows.scrollRight')} onClick={() => page(1)} testId={testId ? `${testId}-next` : undefined} /></span>
        </div>
      )}
    </div>
  );
};

/** Cards in a wrapping grid (the "See all" pop-out). */
export const CardGrid: React.FC<{ children: React.ReactNode; testId?: string }> = ({ children, testId }) => (
  <div data-testid={testId} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
    {children}
  </div>
);

export const SelectBar: React.FC<{ count: number; onClear: () => void; children: React.ReactNode; inline?: boolean }> = ({ count, onClear, children, inline }) => {
  const { t } = useTranslation();
  return (
    <div
      data-testid="select-bar"
      style={{
        position: inline ? 'static' : 'sticky',
        bottom: 12,
        marginTop: inline ? 0 : 14,
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        padding: '6px 8px 6px 14px',
        borderRadius: 12,
        border: BORDER,
        background: 'var(--n-1f1f1f)',
        boxShadow: inline ? 'none' : '0 10px 30px rgba(0,0,0,0.4)',
        zIndex: 5,
        width: inline ? '100%' : undefined,
      }}
    >
      <span style={{ color: 'var(--n-dddddd)', fontSize: 13, fontWeight: 700, marginRight: 'auto' }}>{t('overlays.cards.selectedCount', { count })}</span>
      {children}
      <span style={{ width: 1, height: 20, background: 'var(--n-3a3a3a)', margin: '0 4px' }} />
      <OverlayIconButton icon={CloseIcon} title={t('overlays.cards.clearSelection')} onClick={onClear} size={14} testId="select-clear" />
    </div>
  );
};

// ---------------------------------------------------------------------------------------------
// A card's menu: right-click on the card or its ⋯ button. Same look as the playlist context menu.

export interface CardMenuItem {
  key: string;
  label: string;
  icon: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  /** Draw a divider above this item. */
  divided?: boolean;
}

export const CardMenu: React.FC<{ position: { x: number; y: number }; items: CardMenuItem[]; onClose: () => void }> = ({ position, items, onClose }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [at, setAt] = useState(position);

  // Keep the menu inside the window.
  useLayoutEffect(() => {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    let { x, y } = position;
    if (y + rect.height > window.innerHeight) y -= rect.height;
    if (x + rect.width > window.innerWidth) x = window.innerWidth - rect.width - 10;
    setAt({ x: Math.max(10, x), y: Math.max(10, y) });
  }, [position]);

  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={ref}
      role="menu"
      data-testid="card-menu"
      onClick={(event) => event.stopPropagation()}
      style={{ position: 'fixed', left: at.x, top: at.y, backgroundColor: 'var(--n-2d2d2d)', border: BORDER, borderRadius: 8, padding: '6px 0', zIndex: 10000, boxShadow: '0 4px 12px rgba(0,0,0,0.5)', minWidth: 185, color: 'var(--n-ffffff)', fontSize: 14 }}
    >
      {items.map((item) => (
        <React.Fragment key={item.key}>
          {item.divided && <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', margin: '4px 8px' }} />}
          <button
            type="button"
            role="menuitem"
            data-menu-key={item.key}
            disabled={item.disabled}
            onClick={() => {
              if (item.disabled) return;
              onClose();
              item.onClick();
            }}
            onMouseEnter={(event) => { if (!item.disabled) event.currentTarget.style.backgroundColor = 'var(--n-3d3d3d)'; }}
            onMouseLeave={(event) => { event.currentTarget.style.backgroundColor = 'transparent'; }}
            style={{ width: '100%', border: 'none', background: 'transparent', color: item.danger ? 'var(--danger-text)' : 'var(--n-ffffff)', padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 12, fontSize: 14, textAlign: 'left', opacity: item.disabled ? 0.4 : 1, cursor: item.disabled ? 'not-allowed' : 'pointer' }}
          >
            <img src={item.icon} alt="" style={{ width: 18, height: 18, filter: item.danger ? 'sepia(1) saturate(5) hue-rotate(-50deg)' : ICON_FILTER, opacity: 0.85, flexShrink: 0 }} />
            <span>{item.label}</span>
          </button>
        </React.Fragment>
      ))}
    </div>,
    document.body,
  );
};

// ---------------------------------------------------------------------------------------------
// A card: snapshot with a star and a hover checkbox, a title, a line under it, and icon actions.

export const OverlayCard: React.FC<{
  testId: string;
  data?: Record<string, string>;
  snapshot: React.ReactNode;
  title: string;
  subtitle?: React.ReactNode;
  meta?: React.ReactNode;
  badges?: React.ReactNode;
  /** Shown under the snapshot, before the text (style dots). */
  extra?: React.ReactNode;
  actions?: React.ReactNode;
  starred: boolean;
  onStar: () => void;
  /** Leave out for cards that can't be selected. */
  onSelect?: (shift: boolean) => void;
  selected?: boolean;
  /** Something is selected: a click on the card selects it instead of opening it. */
  selecting?: boolean;
  onOpen?: () => void;
  openTitle?: string;
  /** The card's menu: opened by right-click and by a ⋯ button after the actions. */
  menuItems?: CardMenuItem[];
  /** Lets the name be renamed in place: double-click it, or Rename in the menu (added after its first item). */
  onRename?: (name: string) => void;
}> = ({ testId, data, snapshot, title, subtitle, meta, badges, extra, actions, starred, onStar, onSelect, selected = false, selecting = false, onOpen, openTitle, menuItems: baseMenuItems, onRename }) => {
  const { t } = useTranslation();
  const [hovered, setHovered] = useState(false);
  const [renaming, setRenaming] = useState(false);
  // Enter or Esc ends the rename once; the blur that follows as the box goes away must not save again.
  const renameOpen = useRef(false);
  const startRename = () => { renameOpen.current = true; setRenaming(true); };
  const finishRename = (value: string | null) => {
    if (!renameOpen.current) return;
    renameOpen.current = false;
    setRenaming(false);
    const name = value?.trim();
    if (onRename && name && name !== title) onRename(name);
  };
  const menuItems = baseMenuItems && onRename
    ? [baseMenuItems[0], { key: 'rename', label: t('overlays.cards.rename'), icon: RenameIcon, onClick: startRename }, ...baseMenuItems.slice(1)]
    : baseMenuItems;
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenuAt(null), []);
  const dataProps = Object.fromEntries(Object.entries(data ?? {}).map(([key, value]) => [`data-${key}`, value]));
  const clickCard = (event: React.MouseEvent) => {
    if (selecting && onSelect) onSelect(event.shiftKey);
    else onOpen?.();
  };
  return (
    <div
      data-testid={testId}
      {...dataProps}
      data-selected={selected ? 'true' : undefined}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onContextMenu={menuItems ? (event) => { event.preventDefault(); setMenuAt({ x: event.clientX, y: event.clientY }); } : undefined}
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        padding: 8,
        borderRadius: 12,
        border: selected ? '2px solid var(--accent-color)' : BORDER,
        margin: selected ? 0 : 1,
        background: selected ? 'rgba(var(--accent-color-rgb), 0.10)' : 'var(--n-222222)',
        minWidth: 0,
      }}
    >
      <div
        role={onOpen || selecting ? 'button' : undefined}
        title={selecting ? undefined : openTitle}
        onClick={clickCard}
        style={{ position: 'relative', cursor: onOpen || selecting ? 'pointer' : 'default' }}
      >
        {snapshot}
        {onSelect && (hovered || selecting) && (
          <input
            type="checkbox"
            data-testid="card-check"
            checked={selected}
            onChange={() => undefined}
            onClick={(event) => { event.stopPropagation(); onSelect(event.shiftKey); }}
            aria-label={t('overlays.cards.selectItem', { name: title })}
            title={t('overlays.cards.selectItem', { name: title })}
            style={{ position: 'absolute', top: 8, left: 8, width: 18, height: 18, margin: 0, accentColor: 'var(--accent-color)', cursor: 'pointer' }}
          />
        )}
        {(hovered || starred) && (
          <span style={{ position: 'absolute', top: 2, right: 2, borderRadius: 8, background: 'rgba(0,0,0,0.45)' }}>
            <OverlayIconButton
              icon={starred ? StarFilledIcon : StarIcon}
              keepColor={starred}
              active={starred}
              size={15}
              title={starred ? t('overlays.cards.unstar') : t('overlays.cards.star')}
              onClick={onStar}
              testId="card-star"
            />
          </span>
        )}
      </div>
      {extra}
      <div style={{ minWidth: 0, padding: '0 2px' }}>
        {renaming ? (
          <input
            data-testid="card-rename"
            defaultValue={title}
            autoFocus
            aria-label={t('overlays.cards.rename')}
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') finishRename(event.currentTarget.value);
              if (event.key === 'Escape') finishRename(null);
            }}
            onBlur={(event) => finishRename(event.currentTarget.value)}
            style={{ width: '100%', boxSizing: 'border-box', margin: '-3px 0', padding: '2px 6px', borderRadius: 6, border: '1px solid var(--accent-color)', background: 'var(--n-1b1b1b)', color: 'var(--n-ffffff)', fontSize: 14, fontWeight: 800, outline: 'none' }}
          />
        ) : (
          <div
            data-testid="card-title"
            title={onRename ? t('overlays.cards.renameHint') : undefined}
            onDoubleClick={onRename ? startRename : undefined}
            style={{ color: 'var(--n-ffffff)', fontSize: 14, fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: onRename ? 'text' : undefined }}
          >
            {title}
          </div>
        )}
        {subtitle && <div style={{ color: 'var(--n-aaaaaa)', fontSize: 12, marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{subtitle}</div>}
        {meta && <div style={{ color: 'var(--n-888888)', fontSize: 11, marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{meta}</div>}
        {badges && <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>{badges}</div>}
      </div>
      {(actions || menuItems) && (
        <div style={{ display: 'flex', gap: 2, alignItems: 'center', marginTop: 'auto' }}>
          {actions}
          {menuItems && (
            <span style={{ marginLeft: 'auto' }}>
              <OverlayIconButton
                icon={MoreIcon}
                title={t('overlays.cards.more')}
                active={Boolean(menuAt)}
                onClick={(event) => {
                  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
                  setMenuAt(menuAt ? null : { x: rect.left, y: rect.bottom + 4 });
                }}
                testId="card-more"
              />
            </span>
          )}
        </div>
      )}
      {menuItems && menuAt && <CardMenu position={menuAt} items={menuItems} onClose={closeMenu} />}
    </div>
  );
};

/** Small round swatches that pick a style (on theme cards). */
export const StyleDots: React.FC<{
  styles: { id: string; label: string; color: string }[];
  value: string;
  onChange: (id: string) => void;
}> = ({ styles, value, onChange }) => (
  <div style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '0 2px', minHeight: 16, flexWrap: 'wrap' }}>
    {styles.map((style) => (
      <button
        key={style.id}
        type="button"
        title={style.label}
        aria-label={style.label}
        aria-pressed={style.id === value}
        data-testid="style-dot"
        onClick={(event) => { event.stopPropagation(); onChange(style.id); }}
        style={{
          width: 14,
          height: 14,
          padding: 0,
          borderRadius: 999,
          background: style.color,
          border: style.id === value ? '2px solid var(--n-ffffff)' : '1px solid rgba(255,255,255,0.35)',
          boxShadow: style.id === value ? '0 0 0 2px var(--accent-color)' : 'none',
          cursor: 'pointer',
        }}
      />
    ))}
  </div>
);

/** A row's header: title and description on the left, tools on the right. */
export const RowHeader: React.FC<{ title: React.ReactNode; description?: string; count?: number; children?: React.ReactNode }> = ({ title, description, count, children }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', marginBottom: 12 }}>
    <div style={{ minWidth: 0 }}>
      <div style={{ color: 'var(--n-ffffff)', fontSize: 15, fontWeight: 800 }}>
        {title}
        {count !== undefined && <span style={{ color: 'var(--n-777777)', fontWeight: 600, marginLeft: 8, fontSize: 13 }}>{count}</span>}
      </div>
      {description && <div style={{ color: 'var(--n-888888)', fontSize: 12, marginTop: 4 }}>{description}</div>}
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>{children}</div>
  </div>
);

export const SeeAllButton: React.FC<{ onClick: () => void; testId?: string }> = ({ onClick, testId }) => {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      style={{ border: 'none', background: 'transparent', color: 'var(--n-aaaaaa)', fontSize: 12, fontWeight: 700, cursor: 'pointer', padding: '6px 8px', borderRadius: 8, whiteSpace: 'nowrap' }}
      onMouseEnter={(event) => { event.currentTarget.style.color = 'var(--n-ffffff)'; }}
      onMouseLeave={(event) => { event.currentTarget.style.color = 'var(--n-aaaaaa)'; }}
    >
      {t('overlays.rows.seeAll')}
    </button>
  );
};

export const EmptyRow: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ color: 'var(--n-888888)', fontSize: 12, padding: '18px 12px', borderRadius: 10, border: '1px dashed var(--n-3d3d3d)', textAlign: 'center' }}>{children}</div>
);

// ---------------------------------------------------------------------------------------------
// A slim notice that slides down from the top of the window, like the app's other top notices (Stream mode).

const TOP_NOTICE_CSS = '@keyframes khTopNoticeIn { from { opacity: 0; transform: translate(-50%, -16px); } to { opacity: 1; transform: translate(-50%, 0); } }';

export const TopNotice: React.FC<{ tone?: 'ok' | 'error'; testId?: string; children: React.ReactNode }> = ({ tone = 'ok', testId, children }) => createPortal(
  <div data-testid={testId} role={tone === 'error' ? 'alert' : 'status'} style={{
    position: 'fixed',
    top: 24,
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: 10000,
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '8px 16px',
    borderRadius: 999,
    border: `1px solid ${tone === 'error' ? '#f87171' : 'var(--accent-color, #00e5ff)'}`,
    background: 'rgba(20, 20, 20, 0.92)',
    backdropFilter: 'blur(8px)',
    boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
    color: 'var(--n-ffffff)',
    fontSize: 13,
    fontWeight: 500,
    maxWidth: 'calc(100vw - 48px)',
    animation: 'khTopNoticeIn 0.3s cubic-bezier(0.16, 1, 0.3, 1)',
  }}>
    <style>{TOP_NOTICE_CSS}</style>
    {tone === 'error' ? (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10" /><line x1="12" y1="7" x2="12" y2="13" /><line x1="12" y1="17" x2="12" y2="17" /></svg>
    ) : (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--accent-color, #00e5ff)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><polyline points="20 6 9 17 4 12" /></svg>
    )}
    {children}
  </div>,
  document.body,
);

/** Shown on the Overlays page and in the editor while saving settings fails, since OBS only sees saved designs. */
export const SaveFailedNotice: React.FC = () => {
  const { t } = useTranslation();
  return <TopNotice tone="error" testId="save-failed">{t('overlays.ui.saveFailed')}</TopNotice>;
};

// ---------------------------------------------------------------------------------------------
// After copying an OBS link: the size to give the browser source, since a pasted link can't set it.

export const ObsCopiedToast: React.FC<{ message: string; width: number; height: number; onClose: () => void }> = ({ message, width, height, onClose }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState<'width' | 'height' | null>(null);
  const [hovered, setHovered] = useState<'width' | 'height' | null>(null);
  useEffect(() => {
    const id = window.setTimeout(onClose, 10000);
    return () => window.clearTimeout(id);
  }, [onClose, message, width, height]);
  const copy = (which: 'width' | 'height') => {
    void navigator.clipboard.writeText(String(which === 'width' ? width : height));
    setCopied(which);
  };
  // The numbers are plain text; clicking one copies it (underlined on hover, in the accent color once copied).
  const value = (which: 'width' | 'height', number: number) => (
    <span
      role="button"
      tabIndex={0}
      data-testid={`obs-copy-${which}`}
      onClick={() => copy(which)}
      onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); copy(which); } }}
      onMouseEnter={() => setHovered(which)}
      onMouseLeave={() => setHovered(null)}
      title={t(which === 'width' ? 'overlays.obs.copyWidth' : 'overlays.obs.copyHeight')}
      style={{ cursor: 'pointer', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: copied === which ? 'var(--accent-color)' : 'var(--n-ffffff)', textDecoration: hovered === which ? 'underline' : 'none', textUnderlineOffset: 3 }}
    >
      {number}
    </span>
  );
  return (
    <TopNotice testId="obs-copied">
      <span>{message}</span>
      <span style={{ whiteSpace: 'nowrap' }}>{value('width', width)}<span style={{ color: 'var(--n-999999)' }}> × </span>{value('height', height)}</span>
      <OverlayIconButton icon={CloseIcon} title={t('common.close')} onClick={onClose} size={10} testId="obs-copied-close" />
    </TopNotice>
  );
};
