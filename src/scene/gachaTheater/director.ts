import { COSMETIC_ITEMS_BY_ID } from '../../data/gacha';
import type { CosmeticItem, GachaPullRecord, Rarity } from '../../types/cosmetics';

export type CameoCharacterId = 'ahong' | 'dandan' | 'mimi' | 'danny';

export interface GachaTheaterPlanOptions {
  /**
   * 'auto' (default): pity SSR forces fakeout; >=2 SSRs keeps first direct gold & fakes out second;
   * single non-pity SSR uses deterministic ~50% FNV-1a hash of pullId.
   * boolean: explicit override for debug previews or tests.
   */
  forceFakeout?: boolean | 'auto';
}

export interface GachaSlotPlan {
  index: number;
  record: GachaPullRecord;
  item: CosmeticItem | undefined;
  actualRarity: Rarity;
  initialPillarRarity: Rarity;
  isFakeout: boolean;
  decoyRarity: 'N' | 'R' | null;
}

export interface GachaTheaterPlan {
  count: number;
  records: GachaPullRecord[];
  maxRarity: Rarity;
  slots: GachaSlotPlan[];
  hasFakeout: boolean;
  fakeoutSlotIndex: number | null;
  openingSpeakerId: 'bobo';
  openingSpeakerName: string;
  openingLine: string;
  cameoCharId: CameoCharacterId | null;
  cameoSpeakerName: string | null;
  cameoLine: string | null;
  climaxSubtitle: string;
  smashHeadline: string | null;
  smashSeal: string | null;
  skyTheme: 'afternoon' | 'twilight_plum' | 'lacquer_night';
}

const RARITY_ORDER: Record<Rarity, number> = {
  N: 0,
  R: 1,
  SR: 2,
  SSR: 3,
};

const CAMEO_POOL: CameoCharacterId[] = ['ahong', 'dandan', 'mimi', 'danny'];

export const CHARACTER_DISPLAY_NAMES: Record<'bobo' | CameoCharacterId, string> = {
  bobo: '波波',
  ahong: '阿宏',
  dandan: '旦旦',
  mimi: '米米',
  danny: '丹尼',
};

/**
 * Exported copy bank for automated <= 35-char & forbidden-pattern verification.
 */
export const GACHA_THEATER_COPY = {
  openingSingle: [
    '投下靈石！今天會轉出什麼呢？',
    '手氣來了！轉這顆試試看！',
  ],
  openingTen: [
    '天啊！全部都跳出來跑去哪？！',
    '喂！十顆一起逃跑也太誇張了吧！',
  ],
  cameoWarning: {
    ahong: '等等！那道雲氣不太對勁，快閃！',
    dandan: '欸波波！她那顆裡面好像在打雷！',
    mimi: '喵？這顆靈氣歪掉反而要炸開了！',
    danny: '別急著嘆氣，他這把電表快爆了！',
  } satisfies Record<CameoCharacterId, string>,
  climaxDirectSsr: [
    '金光炸滿整條巷子！這波穩了！',
    '整座聚靈茶潭都在發光啦！',
  ],
  climaxFakeoutAftermath: '破殼反轉！大吉直接炸出金框！',
  climaxSr: '紫暮靈氣飄過來了，手氣不錯喔！',
  climaxCommon: '茶香穩穩飄出來，先收進衣櫃！',
  smashFakeoutHeadline: '天雷認證！',
  smashDirectSsrHeadline: '歐氣爆表！',
  smashSeal: '修仙消保會核可',
} as const;

export function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function isCameoId(id: string | undefined): id is CameoCharacterId {
  return id === 'ahong' || id === 'dandan' || id === 'mimi' || id === 'danny';
}

export function buildGachaTheaterPlan(
  records: GachaPullRecord[],
  options: GachaTheaterPlanOptions = {},
): GachaTheaterPlan {
  const safeRecords = records.slice(0, 10);
  const count = safeRecords.length;
  const forceFakeout = options.forceFakeout ?? 'auto';

  let maxRarity: Rarity = 'N';
  const ssrIndices: number[] = [];
  for (let i = 0; i < safeRecords.length; i++) {
    const r = safeRecords[i].rarity;
    if (RARITY_ORDER[r] > RARITY_ORDER[maxRarity]) {
      maxRarity = r;
    }
    if (r === 'SSR') {
      ssrIndices.push(i);
    }
  }

  // Determine fakeout slot index
  let fakeoutSlotIndex: number | null = null;
  if (ssrIndices.length > 0) {
    if (forceFakeout === true) {
      fakeoutSlotIndex = ssrIndices.length >= 2 ? ssrIndices[1] : ssrIndices[0];
    } else if (forceFakeout === false) {
      fakeoutSlotIndex = null;
    } else {
      // Auto policy:
      // 1) Pity SSR (ssr or featured) forces fakeout on that slot
      const pityIdx = ssrIndices.find((idx) => {
        const p = safeRecords[idx].pityTriggered;
        return p === 'ssr' || p === 'featured';
      });
      if (pityIdx !== undefined) {
        fakeoutSlotIndex = pityIdx;
      } else if (ssrIndices.length >= 2) {
        // 2) >= 2 SSRs in 10-pull: first stays direct gold, second becomes mid-air thunder fakeout
        fakeoutSlotIndex = ssrIndices[1];
      } else {
        // 3) Single non-pity SSR: ~50% deterministic FNV-1a hash of pullId
        const onlyIdx = ssrIndices[0];
        const h = fnv1a32(safeRecords[onlyIdx].pullId || `${onlyIdx}`);
        fakeoutSlotIndex = (h & 1) === 1 ? onlyIdx : null;
      }
    }
  }

  const slots: GachaSlotPlan[] = safeRecords.map((rec, idx) => {
    const item = COSMETIC_ITEMS_BY_ID[rec.itemId];
    const isFakeout = fakeoutSlotIndex === idx;
    const decoyRarity: 'N' | 'R' | null = isFakeout
      ? (fnv1a32(rec.pullId) % 2 === 0 ? 'R' : 'N')
      : null;
    return {
      index: idx,
      record: rec,
      item,
      actualRarity: rec.rarity,
      initialPillarRarity: decoyRarity ?? rec.rarity,
      isFakeout,
      decoyRarity,
    };
  });

  const hasFakeout = fakeoutSlotIndex !== null;
  const seedHash = fnv1a32(safeRecords[0]?.batchPullId || safeRecords[0]?.pullId || 'gacha');
  const openingLine =
    count > 1
      ? GACHA_THEATER_COPY.openingTen[seedHash % GACHA_THEATER_COPY.openingTen.length]
      : GACHA_THEATER_COPY.openingSingle[seedHash % GACHA_THEATER_COPY.openingSingle.length];

  let cameoCharId: CameoCharacterId | null = null;
  let cameoSpeakerName: string | null = null;
  let cameoLine: string | null = null;
  if (hasFakeout && fakeoutSlotIndex !== null) {
    const fakeSlot = slots[fakeoutSlotIndex];
    const storyChar = fakeSlot.item?.storyCharacterId;
    cameoCharId = isCameoId(storyChar)
      ? storyChar
      : CAMEO_POOL[fnv1a32(fakeSlot.record.pullId) % CAMEO_POOL.length];
    cameoSpeakerName = CHARACTER_DISPLAY_NAMES[cameoCharId];
    cameoLine = GACHA_THEATER_COPY.cameoWarning[cameoCharId];
  }

  let climaxSubtitle: string;
  let smashHeadline: string | null = null;
  let smashSeal: string | null = null;
  let skyTheme: GachaTheaterPlan['skyTheme'] = 'afternoon';

  if (maxRarity === 'SSR') {
    skyTheme = 'lacquer_night';
    smashSeal = GACHA_THEATER_COPY.smashSeal;
    if (hasFakeout) {
      climaxSubtitle = GACHA_THEATER_COPY.climaxFakeoutAftermath;
      smashHeadline = GACHA_THEATER_COPY.smashFakeoutHeadline;
    } else {
      climaxSubtitle =
        GACHA_THEATER_COPY.climaxDirectSsr[seedHash % GACHA_THEATER_COPY.climaxDirectSsr.length];
      smashHeadline = GACHA_THEATER_COPY.smashDirectSsrHeadline;
    }
  } else if (maxRarity === 'SR') {
    skyTheme = 'twilight_plum';
    climaxSubtitle = GACHA_THEATER_COPY.climaxSr;
  } else {
    skyTheme = 'afternoon';
    climaxSubtitle = GACHA_THEATER_COPY.climaxCommon;
  }

  return {
    count,
    records: safeRecords,
    maxRarity,
    slots,
    hasFakeout,
    fakeoutSlotIndex,
    openingSpeakerId: 'bobo',
    openingSpeakerName: CHARACTER_DISPLAY_NAMES.bobo,
    openingLine,
    cameoCharId,
    cameoSpeakerName,
    cameoLine,
    climaxSubtitle,
    smashHeadline,
    smashSeal,
    skyTheme,
  };
}
