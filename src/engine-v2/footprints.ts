/**
 * src/engine-v2/footprints.ts
 * 隊長引爆形狀計算（純無頭、依盤面尺寸動態裁切）。
 */

import type { CaptainId, Coord, CupTier } from './types';

export function coordKey(coord: Coord): string {
  return `${coord.row},${coord.col}`;
}

export function inBounds(row: number, col: number, rows: number, cols: number): boolean {
  return row >= 0 && row < rows && col >= 0 && col < cols;
}

/**
 * 計算指定隊長與階級在 origin 起爆時的覆蓋格位（已裁切至盤面範圍並去重）。
 * - Lv.1（軟鎖保底單格清除）：僅自身 1 格
 * - 波波（bobo，橫排貫穿）：
 *   - Lv.2：橫排 3 格（左、中、右）
 *   - Lv.3：整條橫排（5×5 為 5 格、6×6 為 6 格）
 *   - Lv.4：整條橫排 ＋ 中心同欄往上 1 格與往下 1 格（5×5 共 7 格、6×6 共 8 格）
 * - 丹尼（danny，九宮格毒爆）：
 *   - Lv.2：十字菱形 5 格（|dr|+|dc| <= 1）
 *   - Lv.3：標準九宮格 9 格（|dr| <= 1 && |dc| <= 1）
 *   - Lv.4：擴散毒爆 13 格（|dr|+|dc| <= 2）
 */
export function getBlastFootprint(
  captainId: CaptainId,
  tier: CupTier,
  origin: Coord,
  rows: number,
  cols: number,
): Coord[] {
  const result: Coord[] = [];
  const seen = new Set<string>();

  const pushIfValid = (row: number, col: number): void => {
    if (!inBounds(row, col, rows, cols)) return;
    const key = `${row},${col}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push({ row, col });
  };

  if (tier === 1) {
    pushIfValid(origin.row, origin.col);
    return result;
  }

  if (captainId === 'bobo') {
    if (tier === 2) {
      pushIfValid(origin.row, origin.col - 1);
      pushIfValid(origin.row, origin.col);
      pushIfValid(origin.row, origin.col + 1);
      return result;
    }
    // Lv.3 與 Lv.4 皆包含整條橫排
    for (let c = 0; c < cols; c++) {
      pushIfValid(origin.row, c);
    }
    if (tier === 4) {
      // Lv.4 追加：中心同欄往上 1 格與往下 1 格
      pushIfValid(origin.row - 1, origin.col);
      pushIfValid(origin.row + 1, origin.col);
    }
    return result;
  }

  // danny（九宮格毒爆）
  if (tier === 2) {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (Math.abs(dr) + Math.abs(dc) <= 1) {
          pushIfValid(origin.row + dr, origin.col + dc);
        }
      }
    }
    return result;
  }

  if (tier === 3) {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        pushIfValid(origin.row + dr, origin.col + dc);
      }
    }
    return result;
  }

  // danny Lv.4：擴散毒爆 13 格（|dr|+|dc| <= 2）
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      if (Math.abs(dr) + Math.abs(dc) <= 2) {
        pushIfValid(origin.row + dr, origin.col + dc);
      }
    }
  }
  return result;
}
