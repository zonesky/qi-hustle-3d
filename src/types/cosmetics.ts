export type CosmeticSlot =
  | 'mount'
  | 'aura_back'
  | 'outfit'
  | 'face_acc'
  | 'headgear'
  | 'held_prop'
  | 'pet_follower';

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
  pivot: { x: number; y: number }; // 預設 { x: 128, y: 224 }
  anchors: Record<CosmeticSlot | 'expression', AnchorTransform>;
}

export interface CosmeticItem {
  id: string;
  name: string;
  slot: CosmeticSlot;
  rarity: Rarity;
  compatibility: 'universal' | { exclusiveCharacterIds: string[] };
  replacesBaseBody?: boolean; // 專用於角色專屬服裝零穿模替換
  assetType: 'svg' | 'webp';
  assetPath: string;
  setId?: string;
  flavorText: string;
}

export interface CharacterLoadout {
  characterId: string;
  equipped: Partial<Record<CosmeticSlot, string>>;
}
