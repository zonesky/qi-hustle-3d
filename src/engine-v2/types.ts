/**
 * src/engine-v2/types.ts
 * 純無頭核心引擎型別合約（零 React / Three.js / DOM 依賴）
 * Phase 2B-1：完整支援三池計分護欄、5 隊長／副手、12 法寶、首章 5 關（碎冰／浮空炮台／Boss 雙核破盾）與中段三軸 3 選 1。
 */

export type CaptainId = 'bobo' | 'danny' | 'ahong' | 'dandan' | 'mimi';
export type AssistantId = CaptainId;

export type StageId =
  | 'stage_1_order'
  | 'stage_2_ice'
  | 'stage_3_grand_order'
  | 'stage_4_floating_turret'
  | 'stage_5_boss_landlady';

export type JokerId =
  | 'joker_bobo_smile'
  | 'joker_red_plastic_stool'
  | 'joker_ahong_bento'
  | 'joker_shaker_soul'
  | 'joker_danny_cats'
  | 'joker_neon_talisman'
  | 'joker_dandan_cheercup'
  | 'joker_ahong_old_broom'
  | 'joker_mimi_thermos'
  | 'joker_mimi_silver_needle'
  | 'joker_dandan_blackcard'
  | 'joker_abacus_turtle';

export type JokerSlotKind = 'base_add' | 'build_mult' | 'conditional_mult';

export type DraftAxis = 'conditional_payoff' | 'rule_twist' | 'board_intervention';

export type DraftOptionId =
  | 'draft_payoff_full_solid'
  | 'draft_payoff_order_sniper'
  | 'draft_payoff_high_tier'
  | 'draft_twist_refresh_assistant'
  | 'draft_twist_chain_overclock'
  | 'draft_twist_greedy_sludge'
  | 'draft_board_promote_lv2'
  | 'draft_board_crack_cleanse'
  | 'draft_board_twin_bomb';

/** 4 種基礎口味，各關可設定 flavorCount: 3 | 4（5×5 預設 3、6×6 預設 4） */
export type CupKind = 'qingcha' | 'boba' | 'mint' | 'oolong';
export type CupTier = 1 | 2 | 3 | 4;
export type FlavorCountPreset = 3 | 4;
export type IceLayerCount = 0 | 1 | 2;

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
   * - > 0: 倒數中（汙2 / 汙1），不可拖曳，捲入 Lv.2+ 炸彈觸發 3x 黑暗反殺分（第 5 關限 汙1）
   * - 0: 已爆發為鎖盤焦糊（sludge），不可拖曳、不參與 Lv.1 天降連消，僅能被炸彈清除
   */
  readonly corruptionCountdown: number | null;
  /**
   * 第 2 關碎冰障礙：
   * - 0: 無冰
   * - 1: 裂冰（再被波及 1 次破冰清除並計全額分＋進訂單）
   * - 2: 厚冰（單炸削 1 層給 50% 底分；同回合被 >=2 顆連環炸彈重疊波及直接一次瞬破）
   */
  readonly iceLayers: IceLayerCount;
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
  readonly shortName: string;
  readonly pronoun: '她' | '他';
  readonly standeeAssetKey: string;
  readonly portraitAssetKey: string;
  readonly shapeLabel: string;
  readonly roleSummary: string;
  readonly passiveLabel: string;
  readonly starterUnlocked: boolean;
  readonly unlockStageId: StageId | null;
  /** 隊長單格效率係數（於 sim_engine_v2.ts 校準全陣容 ±15% 公平帶） */
  readonly captainCellEfficiency: number;
  /** 對汙染格額外倍率係數（預設 1.0，可熱調） */
  readonly corruptionBonusMult: number;
  /** 阿宏專屬：滿格加權強化（0.35 = +35%） */
  readonly fullSolidBonusRateOverride?: number;
  /** 旦旦專屬：連環引爆每顆副彈額外 BaseAdd 基礎加分 */
  readonly chainBaseAddPerBomb?: number;
  /** 米米專屬：主動起爆 Lv.3+ 主杯清場後於原格留 1 顆降 1 階餘溫杯 */
  readonly retainResidualOnLv3Plus?: boolean;
}

export interface AssistantSkillSpec {
  readonly id: AssistantId;
  readonly name: string;
  readonly pronoun: '她' | '他';
  readonly portraitAssetKey: string;
  readonly skillName: string;
  readonly shortSummary: string;
  readonly description: string;
}

export interface JokerSpec {
  readonly id: JokerId;
  readonly assetKey: JokerId;
  readonly name: string;
  readonly slotKind: JokerSlotKind;
  readonly starterUnlocked: boolean;
  readonly unlockStageId: StageId | null;
  readonly shortTag: string;
  readonly description: string;
}

export interface MidStageDraftChoice {
  readonly id: DraftOptionId;
  readonly axis: DraftAxis;
  readonly axisLabel: string;
  readonly name: string;
  readonly summary: string;
}

export interface ScoringFormulaConfig {
  /** 各階實心杯被炸時的單格基礎分 */
  readonly tierBaseCellScore: Readonly<Record<CupTier, number>>;
  /** 範圍覆蓋率倍率下限（0.5 -> solidCoverageMult = 0.5 + 0.5 * (solid / totalFootprint)） */
  readonly coverageMultFloor: number;
  /** 滿格加權（範圍內全為實心杯、0 空格時觸發，預設 0.25 = +25%） */
  readonly fullSolidBonusRate: number;
  /** 前 chainMultInitialSteps 連（預設前 2 連）每連步進（+0.35x） */
  readonly chainMultStep: number;
  readonly chainMultInitialSteps: number;
  /** 第 3 連起邊際遞減步進（+0.15x） */
  readonly chainMultLateStep: number;
  /** 連環倍率硬封頂（2.20x） */
  readonly chainMultHardCap: number;
  /** BuildMult 軟上限起點（2.50x）與溢出折半斜率（0.5） */
  readonly buildMultSoftCapThreshold: number;
  readonly buildMultSoftCapSlope: number;
  /** BuildMult 硬封頂（3.50x） */
  readonly buildMultHardCap: number;
  /** 碎冰僅裂冰未破（2->1）時的原格底分回饋比例（0.5 = 50%） */
  readonly iceCrackScoreRatio: number;
  /** Boss 汙染格被 Lv.2+ 炸彈捲入的黑暗反殺倍率（預設 3.0） */
  readonly corruptionCounterMult: number;
  /** 若為 true，僅 countdown === 1（硬扛 1 回合）才享 3x 反殺分 */
  readonly ripeOnlyForCounterBonus: boolean;
  /** Lv.1 單格保底清除固定得分（不吃滿格加權、無擴散） */
  readonly lv1FallbackScore: number;
  /** 觸發 Lv.1 軟鎖保底的該回合，後續天降連消得分封頂（預設 0） */
  readonly fallbackCascadeScoreCap: number;
  /** 完成一條精準訂單的額外主動得分獎勵 */
  readonly orderLineClearBonus: number;
  /** Lv.1 天降 3+ 連消：單格基礎分、3/4 口味稀有度係數、波次遞減倍率表、超過 3 格每格加權 */
  readonly cascadeBaseCellScore: number;
  readonly cascadeFlavorMult: Readonly<Record<FlavorCountPreset, number>>;
  readonly cascadeWaveMultTable: readonly number[];
  readonly cascadeExtraCellBonus: number;
  readonly maxCascadeWaves: number;
  /** Lv.1 單格保底開放時機（預設 softlock_only） */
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

export interface StageModifiersConfig {
  /** 開局投放之 2 層碎冰格數（第 2 關為 4） */
  readonly initialIceCount: number;
  /** 第 4 關反轉詞條：場上所有 Lv.2+ 高階杯不受重力影響、懸浮定格原位 */
  readonly floatingBombs: boolean;
  /** 第 5 關臨界反殺：僅 汙1 享 3× 黑暗反殺，剛投放 汙2 急清僅 1× */
  readonly ripeOnlyForCounterBonus: boolean;
  /** 第 2～5 關第 2 回合結算後是否觸發中段三軸 3 選 1 */
  readonly enableMidStageDraft: boolean;
  /** 第 5 關 Boss 雙核破盾總層數（0 表示無護盾目標） */
  readonly bossShieldMax: number;
  readonly modifierBadge: string | null;
  readonly modifierSummary: string | null;
}

export interface StageUnlockRewards {
  readonly captainId?: CaptainId;
  readonly jokerIds: readonly JokerId[];
}

export interface StageConfig {
  readonly id: StageId;
  readonly stageNumber: 1 | 2 | 3 | 4 | 5;
  readonly name: string;
  readonly shortName: string;
  readonly description: string;
  readonly defaultBoardSize: BoardSizePreset;
  readonly defaultFlavorCount: FlavorCountPreset;
  readonly maxTurns: number;
  readonly targetScore: number;
  readonly flavorWeights: Readonly<Record<CupKind, number>>;
  readonly orders: readonly PreciseOrderSpec[];
  readonly corruption: BossCorruptionConfig;
  readonly modifiers: StageModifiersConfig;
  readonly unlockRewards: StageUnlockRewards;
}

export interface BossShieldState {
  readonly maxShield: number;
  readonly remainingShield: number;
  readonly breaksTriggered: number;
}

export type ArmedAssistantBuff =
  | null
  | 'ahong_ignore_empty'
  | 'dandan_vip_boost'
  | 'danny_corruption_add'
  | 'danny_flat_add';

export interface LoadoutSelection {
  readonly stageId: StageId;
  readonly captainId: CaptainId;
  readonly assistantId: AssistantId;
  readonly equippedJokers: readonly JokerId[];
}

export interface AssistantSkillEvent {
  readonly assistantId: AssistantId;
  readonly skillName: string;
  readonly summary: string;
  readonly affectedCoords: readonly Coord[];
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
      /** 發動副手主動技（免選格、不扣回合、每關限 1 次，3 選 1 可重置 +1） */
      readonly type: 'USE_ASSISTANT_SKILL';
    }
  | {
      /** 第 2 回合末中段三軸 3 選 1 確認選擇 */
      readonly type: 'PICK_DRAFT_OPTION';
      readonly optionId: DraftOptionId;
    }
  | {
      /** 由單層備戰抽屜套用關卡＋隊長＋副手＋3 件法寶並直接開戰 */
      readonly type: 'CONFIGURE_LOADOUT';
      readonly loadout: LoadoutSelection;
      readonly seed?: string;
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
// 爆炸預覽與三池法寶觸發合約（鎖定預覽 === 實際 BlastWave 結算）
// ============================================================================

export interface JokerTriggerEntry {
  readonly slotIndex: 0 | 1 | 2;
  readonly jokerId: JokerId;
  readonly slotKind: JokerSlotKind;
  readonly triggered: boolean;
  readonly baseAddDelta: number;
  readonly buildMultDelta: number;
  readonly conditionalMult: number;
  /** 若複數條件獨立乘同時觸發，非最高者標記為 true（不計入最終倍率） */
  readonly supersededByHigherMult: boolean;
  /** 精簡浮字（例："+75"、"+0.35×"、"×1.35"） */
  readonly badgeText: string;
}

export interface BlastCellPreview {
  readonly coord: Coord;
  readonly waveDepth: number;
  readonly hitCount: number;
  readonly isEmpty: boolean;
  readonly isChainTrigger: boolean;
  readonly isCorruptionCounter: boolean;
  readonly iceLayersBefore: IceLayerCount;
  readonly iceLayersAfter: IceLayerCount;
  readonly isIceCrackedOnly: boolean;
  readonly isIceBroken: boolean;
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
  readonly baseAddScore: number;
  readonly solidCount: number;
  readonly emptyCount: number;
  readonly ignoredEmptyCount: number;
  readonly coverageRatio: number;
  readonly solidCoverageMult: number;
  readonly captainEfficiency: number;
  readonly fullSolidBonusApplied: boolean;
  readonly fullSolidMult: number;
  readonly chainCount: number;
  readonly chainMult: number;
  readonly boardMult: number;
  readonly additiveBuildMult: number;
  readonly bestConditionalMult: number;
  readonly rawBuildMult: number;
  readonly effectiveBuildMult: number;
  readonly softCapApplied: boolean;
  readonly hardCapApplied: boolean;
  readonly corruptionCounterCells: number;
  readonly iceCrackedCells: number;
  readonly iceBrokenCells: number;
  readonly bossShieldDamage: number;
  readonly orderBonusScore: number;
  readonly jokerTriggers: readonly JokerTriggerEntry[];
  /** 本次主動引爆確切得分（鎖定預覽 === 實際 BlastWave 得分） */
  readonly totalBlastScore: number;
}

export interface BlastPreview {
  readonly origin: Coord;
  readonly isFallbackSingleClear: boolean;
  /** 所有覆蓋格位明細（聯集去重） */
  readonly cells: readonly BlastCellPreview[];
  /** ⚡ 連環引爆有向連線，供 2D 標記與 3D 閃電線複用 */
  readonly chainLinks: readonly ChainLinkPreview[];
  /** 預計推進的精準訂單件數（依 orderId 對應） */
  readonly estimatedOrderDeltas: Readonly<Record<string, number>>;
  readonly breakdown: BlastScoreBreakdown;
}

// ============================================================================
// 分波事件流合約（直通 3D <= 3.5s 加速播速與法寶並行快閃）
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

export interface ResidualCupSpawn {
  readonly coord: Coord;
  readonly cup: CupEntity;
}

export interface BlastWave {
  readonly origin: Coord;
  readonly isFallbackSingleClear: boolean;
  readonly subWaves: readonly BlastSubWave[];
  readonly clearedCoords: readonly Coord[];
  readonly emptyWastedCoords: readonly Coord[];
  readonly corruptionClearedCoords: readonly Coord[];
  readonly iceCrackedCoords: readonly Coord[];
  readonly iceBrokenCoords: readonly Coord[];
  readonly mimiResidualSpawn: ResidualCupSpawn | null;
  readonly bossShieldDamage: number;
  readonly jokerTriggers: readonly JokerTriggerEntry[];
  readonly orderDeltas: Readonly<Record<string, number>>;
  readonly breakdown: BlastScoreBreakdown;
  /** 建議 3D 播速基準時間（ms） */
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
  /** 供 3D 演出加速（wave 0 = 1.0x，wave 1+ 遞增至上限 2.5x） */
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
  /** 預估 3D 總演出毫秒數（供驗證壓在 <= 3500ms 預算內） */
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
  readonly remainingBossShield: number;
  readonly lockedBySludge: boolean;
  /** 單行直白差額摘要（例：「差 240 分／尚餘 1 層護盾未破」） */
  readonly headline: string;
}

export interface ScoreBreakdownStats {
  readonly totalScore: number;
  readonly activeBlastScore: number;
  readonly cascadeScore: number;
  /** 0..1，供除錯與壓測檢查「主動 vs 天降」佔比 */
  readonly activeShareRatio: number;
  readonly cascadeShareRatio: number;
  readonly chainDetonationCount: number;
  readonly fullSolidTriggerCount: number;
  readonly corruptionCounterCount: number;
  readonly fallbackClearCount: number;
  readonly totalMergesUsed: number;
  readonly assistantUsesCount: number;
}

export interface StageRunState {
  readonly stageId: StageId;
  readonly captainId: CaptainId;
  readonly assistantId: AssistantId;
  readonly assistantChargesLeft: number;
  readonly armedAssistantBuff: ArmedAssistantBuff;
  /** 進關前裝配之法寶（自動按 BaseAdd -> BuildMult -> ConditionalMult 排序，至多 3 件） */
  readonly equippedJokers: readonly JokerId[];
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
  readonly bossShield: BossShieldState | null;
  readonly mergesThisTurn: number;
  readonly activeDraftOptionId: DraftOptionId | null;
  /** 軸 C 保底發放之一次性 BaseAdd（當場上無可升階 Lv.1 時發動，於下次主動引爆消耗） */
  readonly armedDraftBaseAdd: number;
  /** 軸 C「雙引信開火」代價：下次主動引爆不吃滿格加權 */
  readonly disableNextFullSolidBonus: boolean;
  readonly pendingDraftChoices: readonly MidStageDraftChoice[] | null;
  readonly midStageDraftResolved: boolean;
  readonly selectedCoord: Coord | null;
  readonly preview: BlastPreview | null;
  readonly isSoftlockFallbackActive: boolean;
  readonly stats: ScoreBreakdownStats;
  readonly outcome: StageOutcome;
  readonly deficit: DeficitSummary | null;
  readonly lastResolution: TurnResolution | null;
  readonly lastAssistantEvent: AssistantSkillEvent | null;
  readonly lastError: string | null;
}
