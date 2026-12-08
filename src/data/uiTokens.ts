/**
 * Single Source of Truth for UI/HUD & PixiJS Design System Tokens.
 * See `docs/05_UI_HUD_DESIGN_SYSTEM.md` for full specification.
 */

export const UI_FONT_FAMILY =
  '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, -apple-system, sans-serif';

export const UI_MIN_FONT_PX = 12;

export const UI_OUTLINE_COLOR = '#4A3525';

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

export const PIXI_TEXT_DEFAULTS = {
  fontFamily: UI_FONT_FAMILY,
  minFontSizePx: UI_MIN_FONT_PX,
  minResolution: 3,
  roundPixels: true,
  outlineColor: UI_OUTLINE_COLOR,
} as const;
