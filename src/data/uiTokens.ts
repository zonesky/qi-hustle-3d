/**
 * Single Source of Truth for qi-hustle-3d Handcrafted Tea-Shop UI Design System Tokens.
 * Aligned with `docs/UI_ART_DIRECTION.md` and `src/data/art_tokens.json` (v3.0.0-diorama).
 */

export const UI_FONT_FAMILY =
  '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, -apple-system, sans-serif';

export const UI_MIN_FONT_PX = 12;

export const UI_OUTLINE_COLOR = '#4A3525';

export const UI_PALETTE = {
  ink: '#4A3525',
  inkMuted: '#75563E',
  inkSoft: '#96765C',
  washi: '#F7EFE2',
  washiAged: '#EFE2CE',
  washiDeep: '#E4D2B7',
  hinokiLight: '#D8B185',
  hinoki: '#C89B6E',
  cedar: '#7A4E2D',
  cedarDeep: '#5C3820',
  vermilion: '#D94B38',
  vermilionDark: '#B83828',
  spiritGold: '#E8A838',
  spiritGoldBright: '#F4C453',
  jade: '#5FA88F',
  jadeDark: '#3F7D68',
  darkInkBackdrop: 'rgba(46, 30, 19, 0.58)',
} as const;

export const UI_Z_LAYERS = {
  canvas: 0,
  worldAnchors: 10,
  hud: 20,
  overlayMode: 30,
  modalBackdrop: 40,
  modalContent: 45,
  gachaTheater: 55,
  toast: 65,
  debug: 80,
} as const;

export const UI_TYPE_SCALE = {
  display: {
    mobileRem: 1.5, // 24px
    desktopRem: 1.875, // 30px
    weight: 900,
    lineHeight: 1.15,
  },
  title: {
    mobileRem: 1.0625, // 17px
    desktopRem: 1.25, // 20px
    weight: 900,
    lineHeight: 1.2,
  },
  body: {
    mobileRem: 0.875, // 14px
    desktopRem: 0.9375, // 15px
    weight: 700,
    lineHeight: 1.45,
  },
  hudLg: {
    mobileRem: 0.9375, // 15px
    desktopRem: 1, // 16px
    weight: 900,
    lineHeight: 1,
  },
  hudMd: {
    mobileRem: 0.75, // 12px
    desktopRem: 0.875, // 14px
    weight: 900,
    lineHeight: 1,
  },
  tag: {
    mobileRem: 0.75, // 12px
    desktopRem: 0.75, // 12px
    weight: 900,
    lineHeight: 1,
  },
} as const;

export const UI_HEIGHTS = {
  tagMinPx: 24,
  hudPillMinPx: 32,
  primaryBtnMobileMinPx: 40,
  primaryBtnDesktopMinPx: 44,
} as const;

export const UI_ICON_SIZES = {
  tagPx: 16,
  hudMdPx: 18,
  hudLgPx: 20,
} as const;

/** Unified game-feel feedback tiers aligned with `game-feel` skill */
export type FeedbackTier = 'small' | 'medium' | 'large';

export const FEEDBACK_TIERS: Record<
  FeedbackTier,
  { trauma: number; hitStopSec: number; particleCount: number }
> = {
  small: { trauma: 0.14, hitStopSec: 0, particleCount: 4 },
  medium: { trauma: 0.36, hitStopSec: 0.045, particleCount: 10 },
  large: { trauma: 0.78, hitStopSec: 0.11, particleCount: 24 },
};
