import { MATERIAL_PBR_TIERS } from './lightingRig';

export type GlbPropId =
  | 'prop_tea_cauldron'
  | 'prop_gacha_machine'
  | 'prop_recycle_basin'
  | 'prop_cash_register';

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
export const TIER1_GLB_PROP_MANIFEST: Record<GlbPropId, GlbPropSpec> = {
  prop_tea_cauldron: {
    id: 'prop_tea_cauldron',
    fileName: 'prop_tea_cauldron.glb',
    url: '/models/prop_tea_cauldron.glb',
    displayNameZh: '煉氣煮茶丹爐',
    targetHeight: 0.44,
    yOffset: 0,
    rotationY: 0,
    maxTris: 750,
    maxDrawCalls: 2,
    maxBytes: 153_600,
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
    maxTris: 950,
    maxDrawCalls: 2,
    maxBytes: 153_600,
    defaultMaterialTier: 'satinWood',
    castShadow: false,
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
    maxTris: 550,
    maxDrawCalls: 2,
    maxBytes: 153_600,
    defaultMaterialTier: 'satinWood',
    castShadow: false,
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
    maxTris: 650,
    maxDrawCalls: 2,
    maxBytes: 153_600,
    defaultMaterialTier: 'antiqueBrass',
    castShadow: false,
    receiveShadow: true,
  },
};

export const TIER1_GLB_PROP_IDS = Object.keys(TIER1_GLB_PROP_MANIFEST) as GlbPropId[];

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
  if (/(brass|bronze|copper|gold|metal|iron|hoop|crank)/.test(n)) return 'antiqueBrass';
  if (/(ceramic|porcelain|glaze|pot|dome|glass|acrylic|capsule|lacquer)/.test(n)) return 'satinCeramic';
  if (/(satin_wood|polished_wood|mahogany|red_wood|vermilion_wood)/.test(n)) return 'satinWood';
  if (/(wood|hinoki|cedar|walnut|timber|plank|crate|frame|tub|basin)/.test(n)) return 'matteWood';
  if (/(paper|washi|label|slip|card|tag|sign|cloth|fabric|awning)/.test(n)) return 'mattePaper';
  if (/(foliage|leaf|leaves|plant|bonsai|moss)/.test(n)) return 'matteFoliage';
  if (/(stone|rock|brick|slate|curb|ember|charcoal)/.test(n)) return 'matteStone';
  return fallback;
}
