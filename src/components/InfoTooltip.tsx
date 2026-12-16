import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

interface InfoTooltipProps {
  text: string;
  label?: string;
  size?: number;
  maxWidth?: number;
  disabled?: boolean;
}

/** Compact circular (i) badge with viewport-clamped hover/focus tooltip via portal. */
const InfoTooltip: React.FC<InfoTooltipProps> = ({
  text,
  label,
  size = 15,
  maxWidth = 260,
  disabled = false,
}) => {
  const triggerRef = useRef<HTMLSpanElement>(null);
  const tooltipId = useId();
  const [coords, setCoords] = useState<{ left: number; top: number; placement: 'top' | 'bottom' } | null>(null);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el || disabled) {
      setCoords(null);
      return;
    }
    const rect = el.getBoundingClientRect();
    const halfMax = maxWidth / 2;
    const center = rect.left + rect.width / 2;
    const clampedLeft = Math.max(halfMax + 10, Math.min(window.innerWidth - halfMax - 10, center));
    const showBelow = rect.top < (label ? window.innerHeight / 2 : 84);
    setCoords({
      left: clampedLeft,
      top: showBelow ? rect.bottom + 8 : rect.top - 8,
      placement: showBelow ? 'bottom' : 'top',
    });
  }, [disabled, label, maxWidth]);

  useEffect(() => {
    if (!coords) return;
    const handleScrollOrResize = () => updatePosition();
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [coords, updatePosition]);

  useEffect(() => {
    if (disabled) setCoords(null);
  }, [disabled]);

  return (
    <>
      <span
        ref={triggerRef}
        role={label ? 'button' : 'img'}
        aria-label={label ?? text}
        aria-describedby={label || coords ? tooltipId : undefined}
        tabIndex={disabled ? -1 : 0}
        onClick={(event) => {
          event.stopPropagation();
          if (label) updatePosition();
        }}
        onKeyDown={label ? (event) => {
          if (event.key === 'Escape' && coords) {
            event.stopPropagation();
            setCoords(null);
          }
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            updatePosition();
          }
        } : undefined}
        onMouseEnter={updatePosition}
        onMouseLeave={() => {
          if (!label || document.activeElement !== triggerRef.current) setCoords(null);
        }}
        onFocus={updatePosition}
        onBlur={() => setCoords(null)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: `${size}px`,
          height: `${size}px`,
          borderRadius: '50%',
          border: '1px solid rgba(255,255,255,0.28)',
          backgroundColor: coords ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.06)',
          color: coords ? 'var(--n-ffffff)' : 'var(--n-a1a1aa)',
          fontSize: `${Math.max(9, Math.round(size * 0.68))}px`,
          fontWeight: 700,
          lineHeight: 1,
          fontStyle: 'normal',
          cursor: disabled ? 'not-allowed' : 'help',
          flexShrink: 0,
          userSelect: 'none',
          transition: 'background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease',
        }}
      >
        i
      </span>

      {label && !coords && <span id={tooltipId} hidden>{text}</span>}
      {coords && createPortal(
        <div
          id={tooltipId}
          role="tooltip"
          style={{
            position: 'fixed',
            left: `${coords.left}px`,
            top: `${coords.top}px`,
            transform: coords.placement === 'top' ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
            maxWidth: `${maxWidth}px`,
            padding: '8px 11px',
            borderRadius: '8px',
            backgroundColor: 'var(--n-141414)',
            border: '1px solid rgba(255,255,255,0.18)',
            boxShadow: '0 8px 24px rgba(0,0,0,0.68)',
            color: 'var(--n-e5e7eb)',
            fontSize: '12px',
            fontWeight: 400,
            lineHeight: 1.45,
            zIndex: 10050,
            pointerEvents: 'none',
            whiteSpace: 'pre-line',
            textAlign: 'left',
          }}
        >
          {text}
        </div>,
        document.body
      )}
    </>
  );
};

export default InfoTooltip;
