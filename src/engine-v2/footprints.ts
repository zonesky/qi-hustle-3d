/**
 * src/engine-v2/footprints.ts
 * 5 位隊長引爆形狀計算（純無頭、幾何零重疊、依盤面尺寸動態裁切）。
 */

import type { CaptainId, Coord, CupTier } from './types';

export function coordKey(coord: Coord): string {
  return `${coord.row},${coord.col}`;
}

export function inBounds(row: number, col: number, rows: number, cols: number): boolean {
  return row >= 0 && row < rows && col >= 0 && col < cols;
}

/**
 * 計算指定隊長與階級在 origin 起爆時的覆蓋格位（已裁切至盤面範圍並去重）：
 * - Lv.1（軟鎖保底單格清除）：僅自身 1 格
 * - 波波（bobo，橫排貫穿）：
 *   - Lv.2：橫排 3 格（左、中、右）
 *   - Lv.3：整條橫排
 *   - Lv.4：整條橫排 ＋ 中心上下各 1 格
 * - 丹尼（danny，九宮格毒爆）：
 *   - Lv.2：十字 5 格（|dr|+|dc| <= 1）
 *   - Lv.3：標準九宮格 9 格（|dr|<=1 && |dc|<=1）
 *   - Lv.4：擴散菱形 13 格（|dr|+|dc| <= 2）
 * - 阿宏（ahong，直欄貫穿，與波波 90° 鏡像）：
 *   - Lv.2：直欄 3 格（上、中、下）
 *   - Lv.3：整條直欄
 *   - Lv.4：整條直欄 ＋ 中心左右各 1 格
 * - 旦旦（dandan，雙對角線斜向 X）：
 *   - Lv.2：小 X 5 格（中心＋4 斜角）
 *   - Lv.3：全盤雙對角線 X（|dr| === |dc|）
 *   - Lv.4：全盤雙對角線 X ＋ 4 正交護劍
 * - 米米（mimi，緊湊 2×2 → 長十字 → 星芒）：
 *   - Lv.2：緊湊 2×2（4 格，靠右／靠下自動內縮恆維持 4 格）
 *   - Lv.3：長十字 9 格（中心＋上下左右各延伸 2 格）
 *   - Lv.4：星芒 13 格（長十字 9 格＋4 斜角）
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
    for (let c = 0; c < cols; c++) {
      pushIfValid(origin.row, c);
    }
    if (tier === 4) {
      pushIfValid(origin.row - 1, origin.col);
      pushIfValid(origin.row + 1, origin.col);
    }
    return result;
  }

  if (captainId === 'ahong') {
    if (tier === 2) {
      pushIfValid(origin.row - 1, origin.col);
      pushIfValid(origin.row, origin.col);
      pushIfValid(origin.row + 1, origin.col);
      return result;
    }
    for (let r = 0; r < rows; r++) {
      pushIfValid(r, origin.col);
    }
    if (tier === 4) {
      pushIfValid(origin.row, origin.col - 1);
      pushIfValid(origin.row, origin.col + 1);
    }
    return result;
  }

  if (captainId === 'dandan') {
    if (tier === 2) {
      pushIfValid(origin.row, origin.col);
      pushIfValid(origin.row - 1, origin.col - 1);
      pushIfValid(origin.row - 1, origin.col + 1);
      pushIfValid(origin.row + 1, origin.col - 1);
      pushIfValid(origin.row + 1, origin.col + 1);
      return result;
    }
    const maxSpan = Math.max(rows, cols);
    pushIfValid(origin.row, origin.col);
    for (let d = 1; d < maxSpan; d++) {
      pushIfValid(origin.row - d, origin.col - d);
      pushIfValid(origin.row - d, origin.col + d);
      pushIfValid(origin.row + d, origin.col - d);
      pushIfValid(origin.row + d, origin.col + d);
    }
    if (tier === 4) {
      pushIfValid(origin.row - 1, origin.col);
      pushIfValid(origin.row + 1, origin.col);
      pushIfValid(origin.row, origin.col - 1);
      pushIfValid(origin.row, origin.col + 1);
    }
    return result;
  }

  if (captainId === 'mimi') {
    if (tier === 2) {
      // 緊湊 2×2：靠右或靠下邊界時向內縮，確保恆為 4 格
      const topRow = origin.row + 1 < rows ? origin.row : Math.max(0, origin.row - 1);
      const leftCol = origin.col + 1 < cols ? origin.col : Math.max(0, origin.col - 1);
      pushIfValid(topRow, leftCol);
      pushIfValid(topRow, leftCol + 1);
      pushIfValid(topRow + 1, leftCol);
      pushIfValid(topRow + 1, leftCol + 1);
      return result;
    }
    // Lv.3 長十字 9 格（中心＋上下左右各 2 格）
    pushIfValid(origin.row, origin.col);
    for (let d = 1; d <= 2; d++) {
      pushIfValid(origin.row - d, origin.col);
      pushIfValid(origin.row + d, origin.col);
      pushIfValid(origin.row, origin.col - d);
      pushIfValid(origin.row, origin.col + d);
    }
    if (tier === 4) {
      // Lv.4 星芒 13 格（追加 4 斜角）
      pushIfValid(origin.row - 1, origin.col - 1);
      pushIfValid(origin.row - 1, origin.col + 1);
      pushIfValid(origin.row + 1, origin.col - 1);
      pushIfValid(origin.row + 1, origin.col + 1);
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
