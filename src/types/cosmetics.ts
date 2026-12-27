export type LegacyDifficultyBand = 'novice' | 'normal' | 'expert';

export type CosmeticSlot =
  | 'mount'
  | 'aura_back'
  | 'outfit'
  | 'expression'
  | 'face_acc'
  | 'headgear'
  | 'held_prop'
  | 'pet_follower';

export type CosmeticRenderMode = 'attached_prop' | 'character_variant';

export interface AttachPoint {
  x: number; // 0..1 normalized contact point X inside prop texture
  y: number; // 0..1 normalized contact point Y inside prop texture
}

export type Rarity = 'N' | 'R' | 'SR' | 'SSR';

export interface AnchorTransform {
  x: number;
  y: number;
  scale?: number;    // 預設 1.0
  rotation?: number; // 單位：度
}

export interface CharacterRigConfig {
  characterId: string;
  baseBodyAsset: string;
  facelessBodyAsset?: string;
  pivot: { x: number; y: number }; // 預設 { x: 128, y: 224 }
  anchors: Record<CosmeticSlot, AnchorTransform>;
}

export interface CosmeticLoreEntry {
  painPoint: string;
  xianxiaTwist: string;
  facepalm: string;
  warmEnding: string;
}

export interface MountRiderTransform {
  /** Horizontal offset in 256-space applied to the mounted character + worn cosmetics */
  offsetX?: number;
  /** Vertical offset in 256-space (negative = lift rider onto seat/blade/stool) */
  offsetY?: number;
  /** Uniform scale around the character's foot pivot when mounted (default 1.0) */
  scale?: number;
}

export interface CosmeticItem {
  id: string;
  name: string;
  slot: CosmeticSlot;
  rarity: Rarity;
  compatibility: 'universal' | { exclusiveCharacterIds: string[] };
  renderMode?: CosmeticRenderMode;
  attachPoint?: AttachPoint;
  anchorOffset?: { x?: number; y?: number }; // 256x256 骨架座標系微調偏移（相對於槽位基準錨點）
  physicalScale?: number;
  renderBehind?: boolean; // 渲染於角色立牌後方（例如背後飄逸長髮假髮，確保不遮臉）
  contactShadow?: boolean;
  /** Optional 256-space Y offset for the mount's grounded contact shadow under the rider's feet */
  contactShadowOffsetY?: number;
  /** Optional 1:1 aligned foreground occlusion layer rendered IN FRONT of the character standee (for real riding/straddling cross-over) */
  foregroundAssetPath?: string;
  /** Optional transform applied to the character + worn slots as one unified rider rig when mounted */
  riderTransform?: MountRiderTransform;
  perCharacterAssets?: Record<string, string>;
  replacesBaseBody?: boolean; // 專用於角色專屬服裝零穿模替換
  fullCanvas?: boolean; // 1024x1024 同座標系全畫布疊層（1:1 對位）
  assetType: 'svg' | 'webp';
  assetPath: string;
  setId?: string;
  flavorText: string;
  loreClueId?: string;
  storyCharacterId?: string;
  firstSeasonId?: string;
  poolTags: string[];
  loreEntry?: CosmeticLoreEntry;
  ssrQuote?: string;
}

export interface CosmeticSetConfig {
  id: string;
  name: string;
  titleReward: string; // 純展示稱號，零戰力加成
  description: string;
  itemIds: string[];
}

export interface CharacterLoadout {
  characterId: string;
  equipped: Partial<Record<CosmeticSlot, string>>;
}

export interface SeasonPoolSchedule {
  /** First premiere season in YYYY-MM format (e.g. '2026-12'). */
  premiereSeasonId: string;
  /** Number of consecutive initial launch months (default 1). */
  premiereMonths?: number;
  /** Rerun cycle length in months (e.g. 3 => open 1 month, rest at most 2 seasons; Spec §4.6). */
  rerunCycleMonths: number;
  /** Slot index within rerunCycleMonths (0 .. rerunCycleMonths - 1). */
  rerunSlot?: number;
  /** When true and no newer season pool supersedes it, stays open in rerun mode after premiere. */
  keepOpenWhenSoleSeasonPool?: boolean;
}

export interface GachaPool {
  id: string;
  name: string;
  subtitle: string;
  kind: 'standard' | 'season' | 'weekend';
  featuredItemIds: string[];
  itemIds: string[];
  openSeasonIds?: string[];
  seasonSchedule?: SeasonPoolSchedule;
  weekendOnly?: boolean;
  /** Optional weekend event ID binding so this pool opens only during that event's weekend. */
  weekendEventId?: string;
}

export interface GachaPityState {
  sinceSrPlus: number;
  sinceSsr: number;
  featuredGuaranteed: boolean;
}

export type GachaPityTrigger = 'none' | 'sr' | 'ssr' | 'featured';

export interface GachaPullRecord {
  pullId: string;
  batchPullId?: string;
  seasonId: string;
  band: LegacyDifficultyBand;
  poolId: string;
  itemId: string;
  rarity: Rarity;
  isDuplicate: boolean;
  shardsGained: number;
  pityTriggered: GachaPityTrigger;
  at: string;
}

export interface GachaSaveState {
  ownedCosmeticIds: string[];
  loadouts: Record<string, CharacterLoadout>;
  tokensByBand: Record<LegacyDifficultyBand, number>;
  shardsByBand: Record<LegacyDifficultyBand, number>;
  pityByBand: Record<LegacyDifficultyBand, GachaPityState>;
  /** Optional per-(poolId:band) pity ledger for weekend rerun pools (preserved across reruns, no cross-band transfer). */
  pityByPoolBand?: Record<string, GachaPityState>;
  pullHistory: GachaPullRecord[];
  firstObtainedSeason: Record<string, string>;
  pullCounter: number;
}
