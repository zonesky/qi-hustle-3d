import { useEffect, useRef, type ReactNode } from 'react';
import { UI_Z_LAYERS } from '../../data/uiTokens';
import { useModalStack } from './ModalStackContext';

export interface ModalFrameProps {
  id: string;
  open: boolean;
  onClose?: () => void;
  title?: string;
  subtitle?: string;
  headerIcon?: ReactNode;
  headerAccessory?: ReactNode;
  maxWidthClass?: string;
  children: ReactNode;
  footer?: ReactNode;
  closeLabel?: string;
  ariaLabel?: string;
  className?: string;
  bodyClassName?: string;
  backdropClassName?: string;
  disableBackdropClose?: boolean;
  disableEscapeClose?: boolean;
  dialogTestId?: string;
  closeButtonTestId?: string;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Handcrafted Washi & Hinoki Modal Frame aligned with `docs/UI_ART_DIRECTION.md` and `game-ui-ux`:
 *  - Registered on `ModalStackProvider` (`Escape` closes topmost modal, restores prior focus)
 *  - Built-in keyboard Focus Trap (`Tab` / `Shift+Tab`)
 *  - >= 44x44px vermilion seal close hit target & warm-gold `:focus-visible`
 *  - Respects `env(safe-area-inset-*)` and `--ui-scale`
 */
export function ModalFrame({
  id,
  open,
  onClose,
  title,
  subtitle,
  headerIcon,
  headerAccessory,
  maxWidthClass = 'max-w-2xl',
  children,
  footer,
  closeLabel = '關閉',
  ariaLabel,
  className = '',
  bodyClassName = '',
  backdropClassName = '',
  disableBackdropClose = false,
  disableEscapeClose = false,
  dialogTestId,
  closeButtonTestId,
}: ModalFrameProps) {
  const { depth } = useModalStack(id, open, disableEscapeClose ? undefined : onClose);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const titleId = title ? `${id}-title` : undefined;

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
      if (items.length === 0) {
        e.preventDefault();
        el.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || active === el || !el.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !el.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    el.addEventListener('keydown', onKeyDown);
    return () => el.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!open) return null;

  const zIndex = UI_Z_LAYERS.modalBackdrop + depth * 2;
  const showHeader = Boolean(title || subtitle || headerIcon || headerAccessory || onClose);

  return (
    <div
      className={`fixed inset-0 flex items-end justify-center bg-[#2B1B11]/68 sm:items-center sm:p-3 ${backdropClassName}`}
      style={{
        zIndex,
        paddingTop: 'max(10px, env(safe-area-inset-top))',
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
        aria-label={ariaLabel ?? (titleId ? undefined : id)}
        aria-labelledby={ariaLabel ? undefined : titleId}
        data-testid={dialogTestId}
        tabIndex={-1}
        className={`ui-modal-scale craft-hinoki-modal craft-washi-surface craft-sheet-in relative flex w-full flex-col overflow-hidden rounded-t-[22px] rounded-b-none border-b-0 sm:rounded-[18px] sm:border-b-[3px] ${maxWidthClass} ${className}`}
        style={{
          maxHeight:
            'min(calc(92dvh / var(--ui-scale)), calc(100dvh - max(14px, env(safe-area-inset-top))))',
          paddingBottom: footer ? undefined : 'env(safe-area-inset-bottom)',
        }}
      >
        {showHeader && (
          <div className="craft-hinoki-header flex shrink-0 flex-col">
            {/* Tactile mobile bottom-sheet handle bar */}
            <div className="flex justify-center pt-1.5 sm:hidden" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-[#F3D9B4]/55" />
            </div>
            <div className="flex items-center justify-between gap-2.5 px-3.5 py-2 sm:gap-3 sm:px-5 sm:py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                {headerIcon && <div className="shrink-0">{headerIcon}</div>}
                <div className="min-w-0">
                  {title && (
                    <h2
                      id={titleId}
                      className="truncate text-base font-black tracking-wide text-[#FFF7E8] sm:text-xl"
                    >
                      {title}
                    </h2>
                  )}
                  {subtitle && (
                    <p className="mt-0.5 truncate text-xs font-bold text-[#F3D9B4]">{subtitle}</p>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {headerAccessory}
                {onClose && (
                  <button
                    type="button"
                    data-testid={closeButtonTestId}
                    onClick={onClose}
                    aria-label={closeLabel}
                    className="craft-stamp-close craft-press craft-focus-ring inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center gap-1 px-3 py-1.5 text-sm font-black"
                  >
                    <span aria-hidden="true">✕</span>
                    <span>{closeLabel}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
        <div
          className={`craft-scroll-body flex-1 overflow-y-auto p-3.5 sm:p-5 ${bodyClassName}`}
        >
          {children}
        </div>
        {footer && (
          <div
            className="craft-hinoki-footer shrink-0 border-t-2 border-[#C89B6E]/55 px-3.5 py-2.5 sm:px-5 sm:py-3"
            style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
