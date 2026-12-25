import { useEffect, useRef, type ReactNode } from 'react';
import { UI_Z_LAYERS } from '../../data/uiTokens';
import { useModalStack } from './ModalStackContext';

export interface ModalFrameProps {
  id: string;
  open: boolean;
  onClose?: () => void;
  title?: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: ReactNode;
  footer?: ReactNode;
  closeLabel?: string;
  ariaLabel?: string;
  className?: string;
  backdropClassName?: string;
  disableBackdropClose?: boolean;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Handcrafted Washi & Hinoki Modal Frame aligned with `docs/UI_ART_DIRECTION.md` and `game-ui-ux`:
 *  - Registered on `ModalStackProvider` (`Escape` closes topmost modal, restores prior focus)
 *  - Built-in keyboard Focus Trap (`Tab` / `Shift+Tab`)
 *  - Respects `env(safe-area-inset-*)` and `--ui-scale`
 */
export function ModalFrame({
  id,
  open,
  onClose,
  title,
  subtitle,
  maxWidthClass = 'max-w-2xl',
  children,
  footer,
  closeLabel = '關閉',
  ariaLabel,
  className = '',
  backdropClassName = '',
  disableBackdropClose = false,
}: ModalFrameProps) {
  const { depth } = useModalStack(id, open, onClose);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const el = dialogRef.current;
    if (!el) return;

    const focusables = el.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
    if (focusables.length > 0) {
      focusables[0].focus();
    } else {
      el.focus();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const items = el.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    el.addEventListener('keydown', onKeyDown);
    return () => el.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!open) return null;

  const zIndex = UI_Z_LAYERS.modalBackdrop + depth * 2;

  return (
    <div
      className={`fixed inset-0 flex items-center justify-center bg-[#2E1E13]/60 backdrop-blur-[2px] ${backdropClassName}`}
      style={{
        zIndex,
        paddingTop: 'max(12px, env(safe-area-inset-top))',
        paddingBottom: 'max(12px, env(safe-area-inset-bottom))',
        paddingLeft: 'max(12px, env(safe-area-inset-left))',
        paddingRight: 'max(12px, env(safe-area-inset-right))',
      }}
      onClick={(e) => {
        if (!disableBackdropClose && onClose && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel ?? title ?? id}
        tabIndex={-1}
        className={`ui-modal-scale craft-hinoki-modal relative flex w-full flex-col overflow-hidden ${maxWidthClass} ${className}`}
      >
        {(title || onClose) && (
          <div className="craft-hinoki-header flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div className="min-w-0">
              {title && (
                <h2 className="truncate text-lg font-black tracking-wide text-[#FFF7E8] sm:text-xl">
                  {title}
                </h2>
              )}
              {subtitle && (
                <p className="mt-0.5 truncate text-xs font-bold text-[#F3D9B4]">{subtitle}</p>
              )}
            </div>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label={closeLabel}
                className="craft-stamp-close shrink-0 cursor-pointer px-2.5 py-1 text-xs font-black"
              >
                ✕ {closeLabel}
              </button>
            )}
          </div>
        )}
        <div className="craft-washi-surface flex-1 overflow-y-auto p-4 sm:p-5">{children}</div>
        {footer && (
          <div className="craft-hinoki-footer border-t-2 border-[#C89B6E]/55 px-4 py-3 sm:px-5">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
