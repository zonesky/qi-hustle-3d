import { MATERIAL_PBR_TIERS } from './lightingRig';

export type Tier1GlbPropId =
  | 'prop_tea_cauldron'
  | 'prop_gacha_machine'
  | 'prop_recycle_basin'
  | 'prop_cash_register';

export type Tier2GlbPropId =
  | 'prop_notice_board'
  | 'prop_tea_counter'
  | 'prop_lantern_pair'
  | 'prop_planter_bonsai'
  | 'prop_teashop_pavilion'
  | 'prop_alley_backdrop';

export type GlbPropId = Tier1GlbPropId | Tier2GlbPropId;

export type GlbMaterialTierKey = keyof typeof MATERIAL_PBR_TIERS;

export interface GlbPropSpec {
  id: GlbPropId;
  fileName: string;
  url: string;
  displayNameZh: string;
  /** Target world-space height (meters) after bottom-centered ground normalization. */
  targetHeight: number;
  /** Optional local Y offset after grounding bottom to y = 0. */
  yOffset: number;
  /** Optional local Y rotation adjustment (radians). */
  rotationY: number;
  /** Hard per-prop triangle budget enforced by `tools/audit_glb_models.mjs`. */
  maxTris: number;
  /** Hard per-prop mesh/primitive draw-call budget (`<= 2` keeps total scene <= 150). */
  maxDrawCalls: number;
  /** Soft file-size budget in bytes (target `< 150 KB` per compressed .glb). */
  maxBytes: number;
  /** Fallback PBR matte tier when a mesh material name has no explicit keyword. */
  defaultMaterialTier: GlbMaterialTierKey;
  /** Shadow flags tuned to protect steady-state draw-call budget. */
  castShadow: boolean;
  receiveShadow: boolean;
}

export interface GlbRuntimeManifestEntry {
  url: string;
  tris: number;
  drawCalls: number;
  bytes: number;
  updatedAt?: string;
}

export interface GlbRuntimeManifest {
  version: number;
  props: Partial<Record<GlbPropId, GlbRuntimeManifestEntry>>;
}

export const GLB_MANIFEST_URL = '/models/manifest.json';

/**
 * Tier 1 P2 Hero Props Manifest (aligned with `p2_glb_props_plan.md` & `docs/UI_ART_DIRECTION.md`).
 * Combined triangle budget: 750 + 950 + 550 + 650 = 2,900 tris (well within 5,700 tris headroom).
 * Combined draw calls: <= 8 total, replacing existing procedural meshes for <= 0 net draw-call delta.
 */
export const TIER1_GLB_PROP_MANIFEST: Record<Tier1GlbPropId, GlbPropSpec> = {
  prop_tea_cauldron: {
    id: 'prop_tea_cauldron',
    fileName: 'prop_tea_cauldron.glb',
    url: '/models/prop_tea_cauldron.glb',
    displayNameZh: '煉氣煮茶丹爐',
    targetHeight: 0.44,
    yOffset: 0,
    rotationY: 0,
    maxTris: 900,
    maxDrawCalls: 2,
    maxBytes: 262_144,
    defaultMaterialTier: 'antiqueBrass',
    castShadow: false,
    receiveShadow: true,
  },
  prop_gacha_machine: {
    id: 'prop_gacha_machine',
    fileName: 'prop_gacha_machine.glb',
    url: '/models/prop_gacha_machine.glb',
    displayNameZh: '機緣扭蛋機',
    targetHeight: 1.92,
    yOffset: 0,
    rotationY: 0,
    maxTris: 1450,
    maxDrawCalls: 2,
    maxBytes: 409_600,
    defaultMaterialTier: 'satinWood',
    castShadow: true,
    receiveShadow: true,
  },
  prop_recycle_basin: {
    id: 'prop_recycle_basin',
    fileName: 'prop_recycle_basin.glb',
    url: '/models/prop_recycle_basin.glb',
    displayNameZh: '紅漆木回收盆',
    targetHeight: 0.72,
    yOffset: 0,
    rotationY: 0,
    maxTris: 650,
    maxDrawCalls: 2,
    maxBytes: 262_144,
    defaultMaterialTier: 'satinWood',
    castShadow: true,
    receiveShadow: true,
  },
  prop_cash_register: {
    id: 'prop_cash_register',
    fileName: 'prop_cash_register.glb',
    url: '/models/prop_cash_register.glb',
    displayNameZh: '復古銅木收銀機',
    targetHeight: 0.48,
    yOffset: 0,
    rotationY: 0,
    maxTris: 1150,
    maxDrawCalls: 2,
    maxBytes: 409_600,
    defaultMaterialTier: 'antiqueBrass',
    castShadow: false,
    receiveShadow: true,
  },
};

export const TIER1_GLB_PROP_IDS = Object.keys(TIER1_GLB_PROP_MANIFEST) as Tier1GlbPropId[];

/**
 * Tier 2 P2 Structural & Atmosphere Props Manifest (aligned with `p2_glb_props_plan.md`).
 * - `prop_notice_board`: replaces procedural race notice board standee (0 net draw-call delta)
 * - `prop_tea_counter`: replaces 3-draw-call procedural counter (-1 draw call; strict topY = 0.84)
 * - `prop_lantern_pair`: hanging bamboo-ribbed red paper lantern mounted on left & right eaves
 * - `prop_planter_bonsai`: InstancedMesh x8 celadon tea-bonsai planter (saves ~1,900 tris vs spheres)
 */
export const TIER2_GLB_PROP_MANIFEST: Record<Tier2GlbPropId, GlbPropSpec> = {
  prop_notice_board: {
    id: 'prop_notice_board',
    fileName: 'prop_notice_board.glb',
    url: '/models/prop_notice_board.glb',
    displayNameZh: '檢定公告欄',
    targetHeight: 2.02,
    yOffset: 0,
    rotationY: 0,
    maxTris: 1250,
    maxDrawCalls: 2,
    maxBytes: 409_600,
    defaultMaterialTier: 'matteWood',
    castShadow: true,
    receiveShadow: true,
  },
  prop_tea_counter: {
    id: 'prop_tea_counter',
    fileName: 'prop_tea_counter.glb',
    url: '/models/prop_tea_counter.glb',
    displayNameZh: '檜木手搖櫃台',
    targetHeight: 0.84,
    yOffset: 0,
    rotationY: 0,
    maxTris: 950,
    maxDrawCalls: 2,
    maxBytes: 409_600,
    defaultMaterialTier: 'satinWood',
    castShadow: true,
    receiveShadow: true,
  },
  prop_lantern_pair: {
    id: 'prop_lantern_pair',
    fileName: 'prop_lantern_pair.glb',
    url: '/models/prop_lantern_pair.glb',
    displayNameZh: '紅紙竹骨燈籠',
    targetHeight: 0.68,
    yOffset: -0.38,
    rotationY: 0,
    maxTris: 450,
    maxDrawCalls: 2,
    maxBytes: 262_144,
    defaultMaterialTier: 'mattePaper',
    castShadow: false,
    receiveShadow: false,
  },
  prop_planter_bonsai: {
    id: 'prop_planter_bonsai',
    fileName: 'prop_planter_bonsai.glb',
    url: '/models/prop_planter_bonsai.glb',
    displayNameZh: '青瓷茶樹盆栽',
    targetHeight: 1.05,
    yOffset: 0,
    rotationY: 0,
    maxTris: 450,
    maxDrawCalls: 2,
    maxBytes: 262_144,
    defaultMaterialTier: 'satinCeramic',
    castShadow: false,
    receiveShadow: true,
  },
  prop_teashop_pavilion: {
    id: 'prop_teashop_pavilion',
    fileName: 'prop_teashop_pavilion.glb',
    url: '/models/prop_teashop_pavilion.glb',
    displayNameZh: '巷口靈茶舖3D店亭',
    targetHeight: 3.92,
    yOffset: 0,
    rotationY: 0,
    maxTris: 1850,
    maxDrawCalls: 2,
    maxBytes: 409_600,
    defaultMaterialTier: 'matteWood',
    castShadow: false,
    receiveShadow: true,
  },
  prop_alley_backdrop: {
    id: 'prop_alley_backdrop',
    fileName: 'prop_alley_backdrop.glb',
    url: '/models/prop_alley_backdrop.glb',
    displayNameZh: '老巷微縮屋瓦遠景',
    targetHeight: 6.15,
    yOffset: 0,
    rotationY: 0,
    maxTris: 1750,
    maxDrawCalls: 2,
    maxBytes: 409_600,
    defaultMaterialTier: 'matteStone',
    castShadow: false,
    receiveShadow: false,
  },
};

export const TIER2_GLB_PROP_IDS = Object.keys(TIER2_GLB_PROP_MANIFEST) as Tier2GlbPropId[];

export const ALL_GLB_PROP_MANIFEST: Record<GlbPropId, GlbPropSpec> = {
  ...TIER1_GLB_PROP_MANIFEST,
  ...TIER2_GLB_PROP_MANIFEST,
};

export const ALL_GLB_PROP_IDS = Object.keys(ALL_GLB_PROP_MANIFEST) as GlbPropId[];

/**
 * Resolve a material name inside an imported `.glb` to one of our unified matte/satin PBR tiers.
 * Enforces the Single Art Bible (`docs/UI_ART_DIRECTION.md`) across external AI / Blender exports.
 */
export function resolveMaterialTierForName(
  materialName: string | undefined | null,
  fallback: GlbMaterialTierKey
): GlbMaterialTierKey {
  const n = (materialName ?? '').toLowerCase();
  if (!n) return fallback;
  if (/(brass|bronze|copper|gold|metal|iron|hoop|crank|clasp|pin)/.test(n)) return 'antiqueBrass';
  if (/(ceramic|porcelain|celadon|terracotta|glaze|pot|dome|glass|acrylic|capsule|lacquer)/.test(n)) return 'satinCeramic';
  if (/(satin_wood|polished_wood|mahogany|red_wood|vermilion_wood|counter_top)/.test(n)) return 'satinWood';
  if (/(wood|hinoki|cedar|walnut|timber|plank|crate|frame|tub|basin|bamboo|cork|bark|trunk)/.test(n)) return 'matteWood';
  if (/(paper|washi|lantern|label|slip|card|tag|sign|cloth|fabric|awning|noren|apron|tassel)/.test(n)) return 'mattePaper';
  if (/(foliage|leaf|leaves|plant|bonsai|moss|tea_bush)/.test(n)) return 'matteFoliage';
  if (/(stone|rock|pebble|brick|slate|curb|ember|charcoal)/.test(n)) return 'matteStone';
  return fallback;
}
