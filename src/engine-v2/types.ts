/**
 * src/engine-v2/types.ts
 * 純無頭核心引擎型別合約（零 React / Three.js / DOM 依賴）
 * 適用於 Gate 1A（2D 灰盒）並預留 Gate 1B（3D <= 3.5s 分波加速演出）完整介面。
 */

export type CaptainId = 'bobo' | 'danny';
export type StageId = 'stage_1_order' | 'stage_2_boss_corruption';

/** 4 種基礎口味，各關可設定 flavorCount: 3 | 4（5×5 預設 3、6×6 預設 4） */
export type CupKind = 'qingcha' | 'boba' | 'mint' | 'oolong';
export type CupTier = 1 | 2 | 3 | 4;
export type FlavorCountPreset = 3 | 4;

/** 盤面尺寸上限鎖定為 5×5 或 6×6，兼顧手機 390px 單格寬度與 3D 辨識度 */
export type BoardSizePreset = 5 | 6;

export interface Coord {
  readonly row: number;
  readonly col: number;
}

export interface PrngState {
  readonly seed: string;
  readonly state: number;
  readonly calls: number;
}

export interface CupEntity {
  readonly id: string;
  readonly kind: CupKind;
  readonly tier: CupTier;
  /**
   * Boss 關卡汙染狀態（附著於杯上，隨重力下沉，被炸彈清除即解汙）：
   * - null: 未汙染
   * - > 0: 倒數中（汙2 / 汙1），不可拖曳，捲入 Lv.2+ 炸彈觸發 3x 黑暗反殺分
   * - 0: 已爆發為鎖盤焦糊（sludge），不可拖曳、不參與 Lv.1 天降連消，僅能被炸彈清除
   */
  readonly corruptionCountdown: number | null;
}

/** 盤面單格：null 表示合併後暫留空格（未補料） */
export type BoardCell = CupEntity | null;

export interface BoardState {
  readonly rows: number;
  readonly cols: number;
  /** rows × cols 二維陣列，[row][col] */
  readonly grid: readonly (readonly BoardCell[])[];
}

export interface PreciseOrderSpec {
  readonly id: string;
  readonly label: string;
  readonly kind: CupKind;
  /** 精準目標階級：合過頭升階不算進度 */
  readonly exactTier: CupTier;
  readonly requiredCount: number;
}

export interface OrderProgressState extends PreciseOrderSpec {
  readonly completedCount: number;
}

export interface CaptainProfile {
  readonly id: CaptainId;
  readonly name: string;
  readonly roleSummary: string;
  /** 隊長單格效率係數（波波精準橫排 1.35 ／ 丹尼廣域九宮格 0.85） */
  readonly captainCellEfficiency: number;
  /** 丹尼專屬對汙染格額外倍率係數（預設 1.0，可熱調） */
  readonly corruptionBonusMult: number;
}

export interface ScoringFormulaConfig {
  /** 各階實心杯被炸時的單格基礎分 */
  readonly tierBaseCellScore: Readonly<Record<CupTier, number>>;
  /** 範圍覆蓋率倍率下限（0.5 -> solidCoverageMult = 0.5 + 0.5 * (solid / totalFootprint)） */
  readonly coverageMultFloor: number;
  /** 滿格加權（範圍內全為實心杯、0 空格時觸發，暫定 0.25 = +25%） */
  readonly fullSolidBonusRate: number;
  /** 每多連環引爆 1 顆額外 Lv.2+ 炸彈杯的連環倍率步進 */
  readonly chainMultStep: number;
  /** Boss 汙染格被 Lv.2+ 炸彈捲入的黑暗反殺倍率（預設 3.0） */
  readonly corruptionCounterMult: number;
  /** 若為 true，僅 countdown === 1（硬扛 1 回合）才享 3x 反殺分；預設 false（任意倒數捲入即給 3x） */
  readonly ripeOnlyForCounterBonus: boolean;
  /** Lv.1 單格保底清除固定得分（不吃滿格加權、無擴散） */
  readonly lv1FallbackScore: number;
  /** 觸發 Lv.1 軟鎖保底的該回合，後續天降連消得分封頂（預設 0，杜絕故意洗盤賺天降） */
  readonly fallbackCascadeScoreCap: number;
  /** 完成一條精準訂單的額外主動得分獎勵 */
  readonly orderLineClearBonus: number;
  /** Lv.1 天降 3+ 連消：單格基礎分、3/4 口味稀有度係數、波次遞減倍率表、超過 3 格每格加權 */
  readonly cascadeBaseCellScore: number;
  readonly cascadeFlavorMult: Readonly<Record<FlavorCountPreset, number>>;
  readonly cascadeWaveMultTable: readonly number[];
  readonly cascadeExtraCellBonus: number;
  readonly maxCascadeWaves: number;
  /** Lv.1 單格保底開放時機（預設 softlock_only，可熱切 always） */
  readonly lv1FallbackMode: 'softlock_only' | 'always';
}

export interface BossCorruptionConfig {
  readonly enabled: boolean;
  /** 每隔幾回合投放一次汙染（預設 2） */
  readonly spawnIntervalTurns: number;
  /** 每次投放格數（預設 2） */
  readonly spawnCount: number;
  /** 初始倒數回合（預設 2 → 顯示「汙2」） */
  readonly initialCountdown: number;
  /** 倒數歸 0 時向正交鄰格擴散的格數（預設 1） */
  readonly spreadCountOnZero: number;
  /** 鎖盤焦糊比例達此上限且無炸彈／可合併時判定失敗 */
  readonly lockFailRatio: number;
}

export interface StageConfig {
  readonly id: StageId;
  readonly name: string;
  readonly description: string;
  readonly defaultBoardSize: BoardSizePreset;
  readonly defaultFlavorCount: FlavorCountPreset;
  readonly maxTurns: number;
  readonly targetScore: number;
  readonly flavorWeights: Readonly<Record<CupKind, number>>;
  readonly orders: readonly PreciseOrderSpec[];
  readonly corruption: BossCorruptionConfig;
}

// ============================================================================
// 玩家動作合約（嚴格禁止 MOVE 與 SWAP）
// ============================================================================

export type V2Action =
  | {
      /** 僅允許全盤同類同階合併：from 合入 to（to 升階、from 留空不補料） */
      readonly type: 'MERGE';
      readonly from: Coord;
      readonly to: Coord;
    }
  | {
      /** 點擊鎖定預覽（嚴禁單點即炸） */
      readonly type: 'SELECT_TARGET';
      readonly target: Coord;
    }
  | {
      /** 取消目前鎖定 */
      readonly type: 'CLEAR_SELECTION';
    }
  | {
      /** 按下實體「出餐引爆」鍵，正式消耗 1 回合並產出完整分波事件流 */
      readonly type: 'DETONATE_SELECTED';
    }
  | {
      /** 1 秒直接重開本關（可選指定新 seed） */
      readonly type: 'RESTART_STAGE';
      readonly seed?: string;
    }
  | {
      readonly type: 'SWITCH_CAPTAIN';
      readonly captainId: CaptainId;
    }
  | {
      readonly type: 'SWITCH_STAGE';
      readonly stageId: StageId;
      readonly seed?: string;
    }
  | {
      /** 裸測熱切盤面尺寸（5×5 / 6×6）並重開本關 */
      readonly type: 'SET_BOARD_SIZE';
      readonly size: BoardSizePreset;
      readonly seed?: string;
    };

// ============================================================================
// 爆炸預覽合約（鎖定目標時即時呈現於盤面與預估得分條）
// ============================================================================

export interface BlastCellPreview {
  readonly coord: Coord;
  readonly waveDepth: number;
  readonly isEmpty: boolean;
  readonly isChainTrigger: boolean;
  readonly isCorruptionCounter: boolean;
  readonly matchesOrderIds: readonly string[];
  readonly cellContributionScore: number;
}

export interface ChainLinkPreview {
  readonly from: Coord;
  readonly to: Coord;
  readonly waveDepth: number;
}

export interface BlastScoreBreakdown {
  readonly rawCellScore: number;
  readonly solidCount: number;
  readonly emptyCount: number;
  readonly coverageRatio: number;
  readonly solidCoverageMult: number;
  readonly captainEfficiency: number;
  readonly fullSolidBonusApplied: boolean;
  readonly fullSolidMult: number;
  readonly chainCount: number;
  readonly chainMult: number;
  readonly corruptionCounterCells: number;
  readonly orderBonusScore: number;
  /** 本次主動引爆確切得分（鎖定預覽 === 實際 BlastWave 得分） */
  readonly totalBlastScore: number;
}

export interface BlastPreview {
  readonly origin: Coord;
  readonly isFallbackSingleClear: boolean;
  /** 所有覆蓋格位明細（聯集去重） */
  readonly cells: readonly BlastCellPreview[];
  /** ⚡ 連環引爆有向連線，供 2D 標記與 Gate 1B 3D 閃電線複用 */
  readonly chainLinks: readonly ChainLinkPreview[];
  /** 預計推進的精準訂單件數（依 orderId 對應） */
  readonly estimatedOrderDeltas: Readonly<Record<string, number>>;
  readonly breakdown: BlastScoreBreakdown;
}

// ============================================================================
// 分波事件流合約（從第 1 天鎖定，直通 Gate 1B 3D <= 3.5s 加速播速）
// ============================================================================

export interface BlastSubWave {
  /** 0 = 起爆主杯，1+ = 連環引爆子波 */
  readonly waveDepth: number;
  readonly sourceCoord: Coord;
  readonly sourceTier: CupTier;
  readonly sourceKind: CupKind;
  readonly coveredCoords: readonly Coord[];
  /** 本子波新觸發的下一層連環炸彈座標 */
  readonly triggeredChainCoords: readonly Coord[];
}

export interface BlastWave {
  readonly origin: Coord;
  readonly isFallbackSingleClear: boolean;
  readonly subWaves: readonly BlastSubWave[];
  readonly clearedCoords: readonly Coord[];
  readonly emptyWastedCoords: readonly Coord[];
  readonly corruptionClearedCoords: readonly Coord[];
  readonly orderDeltas: Readonly<Record<string, number>>;
  readonly breakdown: BlastScoreBreakdown;
  /** 建議 Gate 1B 3D 播速基準時間（ms） */
  readonly suggestedDurationMs: number;
}

export interface DropFallMove {
  readonly cupId: string;
  readonly from: Coord;
  readonly to: Coord;
  readonly tier: CupTier;
}

export interface DropSpawnEntry {
  readonly cupId: string;
  readonly kind: CupKind;
  readonly tier: 1;
  /** 生成於盤面上方第幾格（1-based），供 3D 從上方落入補間 */
  readonly spawnRowOffset: number;
  readonly to: Coord;
}

export interface DropWave {
  readonly falls: readonly DropFallMove[];
  readonly spawns: readonly DropSpawnEntry[];
  readonly suggestedDurationMs: number;
}

export interface CascadeMatchGroup {
  readonly kind: CupKind;
  readonly coords: readonly Coord[];
  readonly groupScore: number;
}

export interface CascadeWave {
  /** 0-based 天降連消波次序號（第 2 波起加速播速） */
  readonly waveIndex: number;
  readonly comboMult: number;
  readonly groups: readonly CascadeMatchGroup[];
  readonly clearedCoords: readonly Coord[];
  readonly waveScore: number;
  /** 本波連消清除後緊接著的重力補料波 */
  readonly followUpDrop: DropWave;
  /** 供 Gate 1B 3D 演出加速（wave 0 = 1.0x，wave 1+ 遞增至上限 2.5x） */
  readonly suggestedPlaybackSpeed: number;
  readonly suggestedDurationMs: number;
}

export interface EndOfTurnCorruptionEvent {
  readonly tickedCoords: readonly Coord[];
  readonly eruptedSludgeCoords: readonly Coord[];
  readonly spreadCoords: readonly Coord[];
  readonly newlyInjectedCoords: readonly Coord[];
}

export interface TurnResolution {
  readonly turnNumber: number;
  readonly blastWave: BlastWave;
  readonly initialDrop: DropWave;
  readonly cascadeWaves: readonly CascadeWave[];
  readonly endOfTurnCorruption: EndOfTurnCorruptionEvent | null;
  readonly activeBlastScoreDelta: number;
  readonly cascadeScoreDelta: number;
  readonly totalTurnScoreDelta: number;
  /** 預估 Gate 1B 總演出毫秒數（供驗證壓在 <= 3500ms 預算內） */
  readonly estimatedTotalPlaybackMs: number;
}

// ============================================================================
// 局狀態、統計與結算差額
// ============================================================================

export type StageOutcome = 'PLAYING' | 'VICTORY' | 'DEFEAT';

export interface DeficitSummary {
  readonly scoreShortfall: number;
  readonly unfinishedOrders: readonly {
    readonly id: string;
    readonly label: string;
    readonly remaining: number;
  }[];
  readonly lockedBySludge: boolean;
  /** 單行直白差額摘要（例：「差 240 分／缺 1 杯 Lv.2 青茶」） */
  readonly headline: string;
}

export interface ScoreBreakdownStats {
  readonly totalScore: number;
  readonly activeBlastScore: number;
  readonly cascadeScore: number;
  /** 0..1，供 Debug 工具列直接顯示「主動 vs 天降」佔比 */
  readonly activeShareRatio: number;
  readonly cascadeShareRatio: number;
  readonly chainDetonationCount: number;
  readonly fullSolidTriggerCount: number;
  readonly corruptionCounterCount: number;
  readonly fallbackClearCount: number;
  readonly totalMergesUsed: number;
}

export interface StageRunState {
  readonly stageId: StageId;
  readonly captainId: CaptainId;
  readonly boardSize: BoardSizePreset;
  readonly flavorCount: FlavorCountPreset;
  readonly board: BoardState;
  readonly prng: PrngState;
  readonly nextCupSeq: number;
  readonly turnIndex: number;
  readonly turnsLeft: number;
  readonly maxTurns: number;
  readonly targetScore: number;
  readonly orders: readonly OrderProgressState[];
  readonly selectedCoord: Coord | null;
  readonly preview: BlastPreview | null;
  readonly isSoftlockFallbackActive: boolean;
  readonly stats: ScoreBreakdownStats;
  readonly outcome: StageOutcome;
  readonly deficit: DeficitSummary | null;
  readonly lastResolution: TurnResolution | null;
  readonly lastError: string | null;
}
