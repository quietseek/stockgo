import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { BACK_PRIORITY, useBackHandler } from '../../utils/mobileBack';

interface DialogSheetProps {
  open: boolean;
  title?: string;
  maxWidth?: number;
  className?: string;
  hideHeader?: boolean;
  onClose: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Responsive dialog: renders as a MarkGo-style centered modal on desktop
 * and slides up as a native-feel Bottom Sheet on mobile viewports.
 */
export const DialogSheet: React.FC<DialogSheetProps> = ({
  open,
  title,
  maxWidth = 540,
  className = '',
  hideHeader = false,
  onClose,
  footer,
  children,
}) => {
  const dragStartYRef = useRef<number | null>(null);

  useBackHandler(open, onClose, BACK_PRIORITY.MODAL);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleTouchStart = (e: React.TouchEvent) => {
    dragStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const startY = dragStartYRef.current;
    dragStartYRef.current = null;
    const endY = e.changedTouches[0]?.clientY;
    if (startY != null && endY != null && endY - startY > 56) {
      onClose();
    }
  };

  return (
    <div className="modal-backdrop mg-sheet-backdrop" onClick={onClose}>
      <div
        className={`modal-panel mg-sheet-panel ${className}`}
        style={{ maxWidth }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div
          className="mg-sheet-grab-zone"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          <div className="mg-sheet-handle" aria-hidden="true" />
          {!hideHeader && (
            <div className="modal-header">
              <span className="modal-title">{title}</span>
              <button
                type="button"
                className="icon-action mg-sheet-close"
                onClick={onClose}
                title="关闭"
              >
                <X size={15} />
              </button>
            </div>
          )}
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
};
