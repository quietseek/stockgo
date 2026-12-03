import React, { useEffect } from 'react';
import { X } from 'lucide-react';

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
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop mg-sheet-backdrop" onClick={onClose}>
      <div
        className={`modal-panel mg-sheet-panel ${className}`}
        style={{ maxWidth }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="mg-sheet-handle" aria-hidden="true" />
        {!hideHeader && (
          <div className="modal-header">
            <span className="modal-title">{title}</span>
            <button type="button" className="icon-action" onClick={onClose} title="关闭">
              <X size={15} />
            </button>
          </div>
        )}
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
};
