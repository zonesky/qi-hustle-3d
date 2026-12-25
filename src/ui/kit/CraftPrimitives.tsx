import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { audioManager } from '../../audio';
import { getAssetEntry, shouldRenderRealAsset } from '../../data';

export type PaperButtonVariant = 'vermilion' | 'gold' | 'wood' | 'washi' | 'jade';

export interface PaperButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: PaperButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  silent?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<PaperButtonVariant, string> = {
  vermilion: 'craft-btn-vermilion',
  gold: 'craft-btn-gold',
  wood: 'craft-btn-wood',
  washi: 'craft-btn-washi',
  jade: 'craft-btn-jade',
};

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'min-h-[32px] px-3 py-1 text-xs',
  md: 'min-h-[40px] px-4 py-2 text-sm',
  lg: 'min-h-[44px] px-5 py-2.5 text-base',
};

export function PaperButton({
  variant = 'gold',
  size = 'md',
  silent = false,
  className = '',
  onClick,
  children,
  ...rest
}: PaperButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      onClick={(e) => {
        if (!silent && !rest.disabled) {
          audioManager.playSfx('sfx_ui_click');
        }
        onClick?.(e);
      }}
      className={`craft-btn ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
    >
      {children}
    </button>
  );
}

export function CraftIcon({
  assetKey,
  alt,
  className = 'h-5 w-5',
  fallback,
}: {
  assetKey: string;
  alt: string;
  className?: string;
  fallback?: string;
}) {
  const entry = getAssetEntry(assetKey);
  if (shouldRenderRealAsset(entry)) {
    return (
      <img
        src={entry.path}
        alt={alt}
        className={`shrink-0 object-contain ${className}`}
        draggable={false}
      />
    );
  }
  return (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center ${className}`}>
      {fallback ?? entry.fallbackEmoji}
    </span>
  );
}

export function WoodPlaque({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`craft-wood-plaque ${className}`}>{children}</div>;
}

export function OrderSlipCard({
  children,
  className = '',
  highlight = false,
}: {
  children: ReactNode;
  className?: string;
  highlight?: boolean;
}) {
  return (
    <div
      className={`craft-order-slip ${highlight ? 'craft-order-slip-ready' : ''} ${className}`}
    >
      {children}
    </div>
  );
}

export function StampBadge({
  children,
  tone = 'vermilion',
  className = '',
}: {
  children: ReactNode;
  tone?: 'vermilion' | 'gold' | 'jade' | 'wood';
  className?: string;
}) {
  const toneClass =
    tone === 'vermilion'
      ? 'craft-stamp-vermilion'
      : tone === 'gold'
      ? 'craft-stamp-gold'
      : tone === 'jade'
      ? 'craft-stamp-jade'
      : 'craft-stamp-wood';
  return <span className={`craft-stamp ${toneClass} ${className}`}>{children}</span>;
}
