import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  Check,
  Info,
  Lock,
  Shirt,
  Sparkles,
  Ticket,
  X,
} from 'lucide-react';
import {
  CHARACTER_DISPLAY_NAMES,
  CHARACTER_RIGS,
  COSMETIC_ITEMS,
  COSMETIC_ITEMS_BY_ID,
  COSMETIC_SETS,
  COSMETIC_SLOT_LABELS,
  COSMETIC_SLOT_ORDER,
  COSMETIC_SLOT_SIZE_RATIO,
  DIFFICULTY_TIERS,
  GACHA_POOLS,
  GACHA_TUNING,
  GACHA_WORLDVIEW_COPY,
  LORE_CLUES_BY_ID,
  SHOP_RENOVATIONS,
  getDifficultyBandConfig,
  getGachaPoolById,
  getRenovationCost,
  resolveCharacterStandeeAsset,
} from '../../data';
import {
  daysRemainingInSeason,
  featureGate,
  formatSeasonLabel,
  getDisclosureTable,
  getExchangeableCosmeticIds,
  getNextWeekendDateLabel,
  getWeekendStatus,
  isPoolOpen,
  tiersForBand,
} from '../../engine';
import { isMidDayInProgress } from '../../store/storeHelpers';
import { useGameStore } from '../../store/useGameStore';
import type { CosmeticItem, CosmeticSlot, GachaPullRecord, Rarity } from '../../types/cosmetics';

type ModalTab = 'gacha' | 'wardrobe' | 'codex' | 'reno' | 'tier';

const RARITY_BADGE_STYLE: Record<Rarity, string> = {
  N: 'bg-[#E8D5BE] text-[#4A3525]',
  R: 'bg-[#A8D8EA] text-[#4A3525]',
  SR: 'bg-[#EFE3F7] text-[#4A3525]',
  SSR: 'bg-[#F4B942] text-[#4A3525]',
};

const RARITY_CARD_BG: Record<Rarity, string> = {
  N: 'bg-[#F8EFE2]',
  R: 'bg-[#EAF6FC]',
  SR: 'bg-[#F5ECFB]',
  SSR: 'bg-[#FFF1BE] ring-2 ring-[#E85D4A]',
};

const SLOT_PREVIEW_Z: Record<CosmeticSlot, number> = {
  mount: 1,
  aura_back: 2,
  outfit: 4,
  expression: 5,
  face_acc: 6,
  headgear: 7,
  held_prop: 8,
  pet_follower: 9,
};

function getItemAcquisitionHint(item: CosmeticItem): string {
  const poolNames: string[] = [];
  if (item.poolTags.includes('standard')) poolNames.push('常駐池');
  if (item.poolTags.includes('season')) poolNames.push('夜市限定池');
  if (item.poolTags.includes('weekend')) poolNames.push('週末池');
  const poolText = poolNames.length > 0 ? poolNames.join('／') : '機緣販賣機';
  if (item.rarity !== 'N' && item.poolTags.includes('standard')) {
    const price = GACHA_TUNING.shardExchangePrice[item.rarity];
    return `${poolText} · ${price} 碎可兌`;
  }
  return poolText;
}

function getExclusiveLabel(item: CosmeticItem): string | null {
  if (item.compatibility === 'universal') return null;
  const names = item.compatibility.exclusiveCharacterIds.map(
    (id) => CHARACTER_DISPLAY_NAMES[id] ?? id
  );
  return `${names.join('／')}專屬`;
}

function PaperDollPreview({
  charId,
  equipped,
}: {
  charId: string;
  equipped: Partial<Record<CosmeticSlot, string>>;
}) {
  const rig = CHARACTER_RIGS[charId];
  const [variantFailed, setVariantFailed] = useState(false);

  useEffect(() => {
    setVariantFailed(false);
  }, [charId, equipped.outfit, equipped.expression]);

  if (!rig) return null;

  const resolvedBaseSrc = resolveCharacterStandeeAsset(charId, {
    characterId: charId,
    equipped,
  });
  const usingVariant = resolvedBaseSrc !== rig.baseBodyAsset && !variantFailed;
  const baseSrc = usingVariant ? resolvedBaseSrc : rig.baseBodyAsset;

  const equippedEntries = Object.entries(equipped)
    .map(([slotKey, itemId]) => {
      const slot = slotKey as CosmeticSlot;
      const item = itemId ? COSMETIC_ITEMS_BY_ID[itemId] : undefined;
      return item ? { slot, item } : null;
    })
    .filter((entry): entry is { slot: CosmeticSlot; item: CosmeticItem } => Boolean(entry));

  const mountEntry = equippedEntries.find((e) => e.slot === 'mount');
  const mountAnchor = rig.anchors.mount;

  return (
    <div
      data-testid="wardrobe-doll-preview"
      className="relative mx-auto h-44 w-44 shrink-0 overflow-hidden rounded-2xl border-2 border-[#4A3525] bg-gradient-to-b from-[#FFF3C4] to-[#F5E6D3] shadow-[inset_0_2px_6px_rgba(74,53,37,0.16)] sm:h-52 sm:w-52"
    >
      {/* Strictly 1:1 square stage matching 1024x1024 standee & 3D Diorama coordinates */}
      <div className="pointer-events-none absolute inset-2.5">
        <div className="relative h-full w-full">
          {/* Base character standee (uses native character_variant asset when available, with onError fallback) */}
          <img
            src={baseSrc}
            alt={CHARACTER_DISPLAY_NAMES[charId] ?? charId}
            onError={() => {
              if (usingVariant) setVariantFailed(true);
            }}
            className="pointer-events-none absolute inset-0 z-[3] h-full w-full object-contain"
          />
          {mountEntry && mountAnchor && (mountEntry.item.contactShadow ?? true) && (
            <div
              aria-hidden="true"
              style={{
                left: `${(mountAnchor.x / 256) * 100}%`,
                top: `${(rig.pivot.y / 256) * 100}%`,
                width: '36%',
                height: '8%',
                zIndex: 2,
                transform: 'translate(-50%, -50%)',
                background: 'radial-gradient(ellipse at center, rgba(74,53,37,0.26) 0%, rgba(74,53,37,0) 75%)',
              }}
              className="pointer-events-none absolute rounded-full"
            />
          )}
          {equippedEntries.map(({ slot, item }) => {
            if (
              item.renderMode === 'character_variant' &&
              usingVariant &&
              item.perCharacterAssets?.[charId] === resolvedBaseSrc
            ) {
              return null;
            }

            const anchor = rig.anchors[slot];
            if (!anchor) return null;
            const rot = anchor.rotation ?? 0;
            const scale = (anchor.scale ?? 1.0) * (item.physicalScale ?? 1.0);
            const ax = item.attachPoint?.x ?? 0.5;
            const ay = item.attachPoint?.y ?? 0.5;
            const layerZ = item.renderBehind ? 2 : SLOT_PREVIEW_Z[slot];

            if (item.fullCanvas) {
              const leftPct = 50 + ((anchor.x - 128) / 256) * 100;
              const topPct = 50 + ((anchor.y - 128) / 256) * 100;
              const sizePct = scale * 100;
              return (
                <img
                  key={`${slot}-${item.id}`}
                  src={item.assetPath}
                  alt={item.name}
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: `${sizePct}%`,
                    height: `${sizePct}%`,
                    zIndex: layerZ,
                    transform: `translate(-${ax * 100}%, -${ay * 100}%) rotate(${rot}deg)`,
                  }}
                  className="pointer-events-none absolute object-contain"
                />
              );
            }

            const effX = anchor.x + (item.anchorOffset?.x ?? 0);
            const effY = anchor.y + (item.anchorOffset?.y ?? 0);
            const leftPct = (effX / 256) * 100;
            const topPct = (effY / 256) * 100;
            const sizePct =
              (item.replacesBaseBody ? 58 : COSMETIC_SLOT_SIZE_RATIO[slot] * 100) * scale;
            return (
              <img
                key={`${slot}-${item.id}`}
                src={item.assetPath}
                alt={item.name}
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: `${sizePct}%`,
                  height: `${sizePct}%`,
                  zIndex: layerZ,
                  transform: `translate(-${ax * 100}%, -${ay * 100}%) rotate(${rot}deg)`,
                }}
                className="pointer-events-none absolute object-contain"
              />
            );
          })}
        </div>
      </div>
      <div className="absolute bottom-1 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full border border-[#4A3525] bg-[#FFF8EE]/95 px-2 py-0.5 text-xs font-black">
        {CHARACTER_DISPLAY_NAMES[charId] ?? charId}
      </div>
    </div>
  );
}

export function GachaDressingModal() {
  const showGachaDressing = useGameStore((s) => s.showGachaDressing);
  const gachaDefaultTab = useGameStore((s) => s.gachaDefaultTab);
  const gachaInitialPoolId = useGameStore((s) => s.gachaInitialPoolId);
  const clockRevision = useGameStore((s) => s.clockRevision);
  void clockRevision;
  const gacha = useGameStore((s) => s.gacha);
  const lastGachaPullBatch = useGameStore((s) => s.lastGachaPullBatch);
  const shopGold = useGameStore((s) => s.shopGold);
  const shopRenovations = useGameStore((s) => s.shopRenovations);
  const selectedDifficultyTier = useGameStore((s) => s.selectedDifficultyTier);
  const season = useGameStore((s) => s.season);
  const midDayLocked = useGameStore((s) => isMidDayInProgress(s));

  const setShowGachaDressing = useGameStore((s) => s.setShowGachaDressing);
  const pullGacha = useGameStore((s) => s.pullGacha);
  const exchangeCosmeticWithShards = useGameStore((s) => s.exchangeCosmeticWithShards);
  const equipCosmetic = useGameStore((s) => s.equipCosmetic);
  const upgradeRenovation = useGameStore((s) => s.upgradeRenovation);
  const selectDifficultyTier = useGameStore((s) => s.selectDifficultyTier);

  const [tab, setTab] = useState<ModalTab>(gachaDefaultTab);
  const [selectedPoolId, setSelectedPoolId] = useState<string>('standard');
  const [showDisclosure, setShowDisclosure] = useState(false);
  const [showShardExchange, setShowShardExchange] = useState(false);
  const [resultRecords, setResultRecords] = useState<GachaPullRecord[] | null>(null);
  const [animatingCapsule, setAnimatingCapsule] = useState(false);

  // Wardrobe state
  const [wardrobeCharId, setWardrobeCharId] = useState<string>('bobo');
  const [wardrobeSlot, setWardrobeSlot] = useState<CosmeticSlot>('headgear');

  // Codex state
  const [codexRarityFilter, setCodexRarityFilter] = useState<'ALL' | Rarity>('ALL');

  useEffect(() => {
    if (showGachaDressing) {
      setTab(gachaDefaultTab);
      if (gachaInitialPoolId) {
        setSelectedPoolId(gachaInitialPoolId);
      }
      setShowDisclosure(false);
      setResultRecords(null);
      setAnimatingCapsule(false);
    }
  }, [showGachaDressing, gachaDefaultTab, gachaInitialPoolId]);

  // Brief capsule reveal animation timer (skippable, never affects settled state)
  useEffect(() => {
    if (!animatingCapsule) return;
    const t = window.setTimeout(() => setAnimatingCapsule(false), 320);
    return () => window.clearTimeout(t);
  }, [animatingCapsule]);

  const activeBand = season.band;
  const selectedPool = useMemo(() => getGachaPoolById(selectedPoolId), [selectedPoolId]);
  const disclosure = useMemo(
    () => getDisclosureTable(activeBand, selectedPool, COSMETIC_ITEMS_BY_ID),
    [activeBand, selectedPool]
  );
  const exchangeableIds = useMemo(
    () => getExchangeableCosmeticIds(GACHA_POOLS, season.seasonId, COSMETIC_ITEMS_BY_ID),
    [season.seasonId]
  );

  if (!showGachaDressing) return null;

  const bandCfg = activeBand ? getDifficultyBandConfig(activeBand) : null;
  const activeTokens = activeBand ? gacha.tokensByBand[activeBand] ?? 0 : 0;
  const activeShards = activeBand ? gacha.shardsByBand[activeBand] ?? 0 : 0;
  const activePity = activeBand
    ? selectedPool.kind === 'weekend' && selectedPool.weekendEventId
      ? gacha.pityByPoolBand?.[`${selectedPool.id}:${activeBand}`] ?? {
          sinceSrPlus: 0,
          sinceSsr: 0,
          featuredGuaranteed: false,
        }
      : gacha.pityByBand[activeBand]
    : null;
  const srPityMax = activeBand ? GACHA_TUNING.srPityByBand[activeBand] : GACHA_TUNING.srPityByBand.normal;
  const ssrPityMax = activeBand ? GACHA_TUNING.ssrPityByBand[activeBand] : GACHA_TUNING.ssrPityByBand.normal;

  const poolOpenStatus = isPoolOpen(selectedPool, season.seasonId, undefined, GACHA_POOLS);
  const nextWeekendLabel = getNextWeekendDateLabel();

  const canPullSingle =
    Boolean(activeBand) && poolOpenStatus.open && activeTokens >= GACHA_TUNING.pullCostTokens;
  const canPullTen =
    Boolean(activeBand) && poolOpenStatus.open && activeTokens >= GACHA_TUNING.tenPullCostTokens;

  const handlePull = (count: 1 | 10) => {
    const res = pullGacha({ poolId: selectedPool.id, count });
    if (res.ok && res.results.length > 0) {
      setResultRecords(res.results);
      setAnimatingCapsule(true);
    }
  };

  const allowedTierNums = activeBand ? tiersForBand(activeBand) : [];
  const allowedTiers = DIFFICULTY_TIERS.filter((t) => allowedTierNums.includes(t.tier));
  const seasonLabel = formatSeasonLabel(season.seasonId);
  const daysLeft = daysRemainingInSeason();
  const weekend = getWeekendStatus();
  const weekendRankedOpen = featureGate(activeBand, 'weekendRanked');

  // Unknown legacy owned IDs (for §3.4 & §8-10 graceful "已絕版" display)
  const unknownOwnedIds = gacha.ownedCosmeticIds.filter((id) => !COSMETIC_ITEMS_BY_ID[id]);
  const knownOwnedCount = gacha.ownedCosmeticIds.filter((id) => Boolean(COSMETIC_ITEMS_BY_ID[id])).length;

  const currentCharEquipped = gacha.loadouts[wardrobeCharId]?.equipped ?? {};
  const slotItems = COSMETIC_ITEMS.filter((item) => item.slot === wardrobeSlot);

  const codexItems =
    codexRarityFilter === 'ALL'
      ? COSMETIC_ITEMS
      : COSMETIC_ITEMS.filter((item) => item.rarity === codexRarityFilter);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#362519]/55 p-2 backdrop-blur-[2px] sm:p-4">
      <div
        data-testid="gacha-modal"
        style={{ fontFamily: "'Noto Sans TC', sans-serif" }}
        className="ui-modal-scale relative flex max-h-[94dvh] w-full max-w-3xl flex-col rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-3 text-[#4A3525] shadow-[0_10px_0_#4A3525] sm:p-5"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-2 border-b-2 border-[#4A3525]/20 pb-2">
          <div className="min-w-0">
            <h2 className="truncate text-base font-black sm:text-xl">
              {GACHA_WORLDVIEW_COPY.machineName}與茶舖衣櫃
            </h2>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-bold text-[#8C5E35] tabular-nums">
              <span data-testid="gacha-band-label">
                {bandCfg ? `${bandCfg.shortName}（${bandCfg.name}）` : '尚未登記檔位'}
              </span>
              <span>·</span>
              <span data-testid="gacha-token-balance">
                機緣券：{activeTokens} 張
              </span>
              <span>·</span>
              <span data-testid="gacha-shard-balance">
                碎片：{activeShards}
              </span>
            </p>
          </div>
          <button
            type="button"
            data-testid="gacha-modal-close"
            onClick={() => setShowGachaDressing(false)}
            className="shrink-0 cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#F5E6D3] px-3 py-1 text-xs font-black"
          >
            關閉 ✕
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {(
            [
              { id: 'gacha', label: '機緣販賣機' },
              { id: 'wardrobe', label: '衣櫃穿搭' },
              { id: 'codex', label: '造型圖鑑' },
              { id: 'reno', label: '茶舖裝修' },
              { id: 'tier', label: '賽季檔位' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`gacha-tab-${t.id}`}
              onClick={() => setTab(t.id)}
              className={`cursor-pointer rounded-xl border-2 border-[#4A3525] px-2.5 py-1 text-xs font-black transition-colors sm:px-3 sm:py-1.5 ${
                tab === t.id ? 'bg-[#F4B942]' : 'bg-[#F5E6D3]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="mt-2.5 flex-1 overflow-y-auto pr-0.5">
          {/* ==================== TAB 1: GACHA MACHINE ==================== */}
          {tab === 'gacha' && (
            <div className="space-y-2.5" data-testid="gacha-pull-panel">
              {/* Pool Switcher */}
              <div className="flex flex-wrap gap-1.5">
                {GACHA_POOLS.map((pool) => {
                  const status = isPoolOpen(pool, season.seasonId, undefined, GACHA_POOLS);
                  const active = pool.id === selectedPool.id;
                  return (
                    <button
                      key={pool.id}
                      type="button"
                      data-testid={`pool-tab-${pool.id}`}
                      onClick={() => setSelectedPoolId(pool.id)}
                      className={`cursor-pointer rounded-xl border-2 border-[#4A3525] px-2.5 py-1 text-xs font-black ${
                        active
                          ? 'bg-[#FFE5B4] shadow-[0_2px_0_#4A3525]'
                          : 'bg-[#FFF8EE]'
                      }`}
                    >
                      <span>{pool.name}</span>
                      {status.mode === 'rerun' && (
                        <span className="ml-1 rounded bg-[#FFE2B5] px-1 text-xs font-bold text-[#8C4A1C]">
                          復刻
                        </span>
                      )}
                      {!status.open && (
                        <span className="ml-1 rounded bg-[#E8D5BE] px-1 text-xs font-bold text-[#8C5E35]">
                          公休
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Machine Stage Card (Single-screen visible on desktop & mobile!) */}
              <div className="rounded-2xl border-2 border-[#4A3525] bg-[#FFF3C4] p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-black sm:text-base">{selectedPool.name}</span>
                      {selectedPool.featuredItemIds.length > 0 && (
                        <span className="rounded-full border border-[#4A3525] bg-[#E85D4A] px-2 py-0.5 text-xs font-black text-[#FFF8EE]">
                          SSR UP {Math.round(GACHA_TUNING.featuredRate * 100)}%
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs font-bold text-[#8C5E35]">
                      {selectedPool.subtitle}
                    </p>
                  </div>

                  {/* First-level Probability & Pity Disclosure Paper Tag (§7.1) */}
                  <button
                    type="button"
                    data-testid="gacha-disclosure-btn"
                    onClick={() => setShowDisclosure(true)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-xl border-2 border-[#4A3525] bg-[#FFF8EE] px-2.5 py-1 text-xs font-black shadow-[0_2px_0_#4A3525] hover:bg-[#F5E6D3]"
                  >
                    <Info className="h-3.5 w-3.5 text-[#8C522B]" />
                    <span>機率與保底</span>
                  </button>
                </div>

                {/* Featured UP Preview Chips (if UP pool) */}
                {selectedPool.featuredItemIds.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {selectedPool.featuredItemIds.map((fid) => {
                      const fItem = COSMETIC_ITEMS_BY_ID[fid];
                      if (!fItem) return null;
                      return (
                        <div
                          key={fid}
                          className="flex items-center gap-1.5 rounded-xl border border-[#4A3525] bg-[#FFF8EE] px-2 py-1 text-xs font-bold"
                        >
                          <img
                            src={fItem.assetPath}
                            alt={fItem.name}
                            className="h-6 w-6 object-contain"
                          />
                          <span>{fItem.name}</span>
                          <span className="rounded bg-[#F4B942] px-1 text-xs font-black">
                            {fItem.rarity}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Band Pity & Balance Strip */}
                <div
                  data-testid="gacha-pity-strip"
                  className="mt-2.5 grid grid-cols-2 gap-1.5 rounded-xl border border-[#4A3525]/40 bg-[#FFF8EE] p-2 text-xs tabular-nums sm:grid-cols-4"
                >
                  <div>
                    <div className="text-xs font-bold text-[#8C5E35]">本檔機緣券</div>
                    <div className="flex items-center gap-1 text-sm font-black">
                      <Ticket className="h-3.5 w-3.5 text-[#C27832]" />
                      <span>{activeTokens}</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-[#8C5E35]">本檔造型碎片</div>
                    <div className="flex items-center gap-1 text-sm font-black">
                      <Sparkles className="h-3.5 w-3.5 text-[#8C522B]" />
                      <span>{activeShards}</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-[#8C5E35]">SR+ 保底進度</div>
                    <div className="text-sm font-black">
                      {activePity ? `${activePity.sinceSrPlus} / ${srPityMax}` : `0 / ${srPityMax}`}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-[#8C5E35]">SSR 硬保底</div>
                    <div className="text-sm font-black">
                      {activePity ? `${activePity.sinceSsr} / ${ssrPityMax}` : `0 / ${ssrPityMax}`}
                      {activePity?.featuredGuaranteed && (
                        <span className="ml-1 rounded bg-[#E85D4A] px-1 text-xs font-black text-[#FFF8EE]">
                          大保底
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Notices when unselected band or weekend pool closed */}
                {!activeBand && (
                  <div className="mt-2 rounded-xl border border-[#4A3525] bg-[#FFE8D6] px-2.5 py-1.5 text-xs font-bold">
                    {GACHA_WORLDVIEW_COPY.unselectedBandNotice}
                  </div>
                )}
                {activeBand && !poolOpenStatus.open && (
                  <div
                    data-testid="weekend-pool-closed-banner"
                    className="mt-2 rounded-xl border border-[#4A3525] bg-[#F5E6D3] px-2.5 py-1.5 text-xs font-bold"
                  >
                    {poolOpenStatus.reason}（下次開放：{nextWeekendLabel}）
                  </div>
                )}

                {/* Single Pull & Ten Pull Action Buttons */}
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid="gacha-pull-1"
                    disabled={!canPullSingle}
                    onClick={() => handlePull(1)}
                    className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE] py-2 text-xs font-black tabular-nums shadow-[0_3px_0_#4A3525] transition-transform hover:scale-[1.01] active:translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <span className="text-sm">單抽一次</span>
                    <span className="text-xs text-[#8C5E35]">
                      消耗 {GACHA_TUNING.pullCostTokens} 張機緣券
                    </span>
                  </button>
                  <button
                    type="button"
                    data-testid="gacha-pull-10"
                    disabled={!canPullTen}
                    onClick={() => handlePull(10)}
                    className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-[#4A3525] bg-[#E85D4A] py-2 text-xs font-black text-[#FFF8EE] tabular-nums shadow-[0_3px_0_#4A3525] transition-transform hover:scale-[1.01] active:translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <span className="text-sm">十連機緣！</span>
                    <span className="text-xs text-[#FFF3C4]">
                      消耗 {GACHA_TUNING.tenPullCostTokens} 張機緣券
                    </span>
                  </button>
                </div>

                {/* Weathered Worldview Notice + Shard Exchange Trigger */}
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#4A3525]/15 pt-2 text-xs">
                  <span className="font-bold text-[#8C5E35]">
                    {GACHA_WORLDVIEW_COPY.machineNotice}
                  </span>
                  <button
                    type="button"
                    data-testid="gacha-shard-shop-btn"
                    onClick={() => setShowShardExchange((v) => !v)}
                    className="cursor-pointer rounded-lg border border-[#4A3525] bg-[#FFF8EE] px-2.5 py-1 text-xs font-black"
                  >
                    {showShardExchange ? '收起碎片兌換' : `碎片兌換 (${activeShards})`}
                  </button>
                </div>
              </div>

              {/* Insufficient tokens guide */}
              {activeBand && activeTokens < GACHA_TUNING.pullCostTokens && (
                <div className="rounded-xl border border-[#4A3525]/40 bg-[#F5E6D3] px-3 py-2 text-xs font-bold text-[#4A3525]">
                  {GACHA_WORLDVIEW_COPY.insufficientTokensNotice}
                </div>
              )}

              {/* Last pull quick summary strip (when result modal closed) */}
              {lastGachaPullBatch && lastGachaPullBatch.length > 0 && !resultRecords && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#4A3525]/40 bg-[#EFE3F7] px-3 py-1.5 text-xs font-bold">
                  <span>
                    上次抽取：{lastGachaPullBatch.length} 件（
                    {COSMETIC_ITEMS_BY_ID[lastGachaPullBatch[0].itemId]?.name ?? lastGachaPullBatch[0].itemId}
                    {lastGachaPullBatch.length > 1 ? ` 等 ${lastGachaPullBatch.length} 件` : ''}）
                  </span>
                  <button
                    type="button"
                    onClick={() => setResultRecords(lastGachaPullBatch)}
                    className="cursor-pointer rounded-lg border border-[#4A3525] bg-[#FFF8EE] px-2 py-0.5 text-xs font-black"
                  >
                    查看結果
                  </button>
                </div>
              )}

              {/* Shard Exchange Panel (§4.5) */}
              {showShardExchange && (
                <div
                  data-testid="shard-exchange-panel"
                  className="rounded-2xl border-2 border-[#4A3525] bg-[#F5E6D3] p-3"
                >
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-black">
                      本檔造型碎片兌換（R {GACHA_TUNING.shardExchangePrice.R} / SR{' '}
                      {GACHA_TUNING.shardExchangePrice.SR} / SSR{' '}
                      {GACHA_TUNING.shardExchangePrice.SSR}，不影響保底）
                    </span>
                    <span className="text-xs font-black tabular-nums">持有：{activeShards}</span>
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {exchangeableIds.map((id) => {
                      const item = COSMETIC_ITEMS_BY_ID[id];
                      if (!item || item.rarity === 'N') return null;
                      const owned = gacha.ownedCosmeticIds.includes(id);
                      const price = GACHA_TUNING.shardExchangePrice[item.rarity];
                      const canBuy = Boolean(activeBand) && !owned && activeShards >= price;
                      return (
                        <div
                          key={id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[#4A3525]/40 bg-[#FFF8EE] p-2 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <img
                              src={item.assetPath}
                              alt={item.name}
                              className="h-8 w-8 shrink-0 object-contain"
                            />
                            <div className="min-w-0">
                              <div className="truncate font-black">
                                {item.name}{' '}
                                <span
                                  className={`rounded px-1 text-xs ${RARITY_BADGE_STYLE[item.rarity]}`}
                                >
                                  {item.rarity}
                                </span>
                              </div>
                              <div className="truncate text-xs text-[#8C5E35]">
                                {COSMETIC_SLOT_LABELS[item.slot]}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={!canBuy}
                            onClick={() => exchangeCosmeticWithShards(id)}
                            className="shrink-0 cursor-pointer rounded-lg border border-[#4A3525] bg-[#F4B942] px-2.5 py-1 text-xs font-black tabular-nums disabled:opacity-45"
                          >
                            {owned ? '已擁有' : `${price} 碎`}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ==================== TAB 2: PAPER-DOLL WARDROBE ==================== */}
          {tab === 'wardrobe' && (
            <div className="space-y-3" data-testid="wardrobe-panel">
              {/* Character Selector */}
              <div className="flex flex-wrap gap-1.5">
                {Object.keys(CHARACTER_RIGS).map((cid) => (
                  <button
                    key={cid}
                    type="button"
                    data-testid={`wardrobe-char-${cid}`}
                    onClick={() => setWardrobeCharId(cid)}
                    className={`cursor-pointer rounded-xl border-2 border-[#4A3525] px-3 py-1 text-xs font-black ${
                      wardrobeCharId === cid ? 'bg-[#F4B942]' : 'bg-[#F5E6D3]'
                    }`}
                  >
                    {CHARACTER_DISPLAY_NAMES[cid] ?? cid}
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-3 sm:flex-row">
                {/* Live Paper Doll Preview */}
                <div className="flex flex-col items-center gap-2">
                  <PaperDollPreview charId={wardrobeCharId} equipped={currentCharEquipped} />
                  <p className="max-w-[180px] text-center text-xs font-bold text-[#8C5E35]">
                    穿戴會即時反映在茶舖 3D 立牌上（純外觀，零數值加成）
                  </p>
                </div>

                {/* Slot Selector + Item List */}
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap gap-1">
                    {COSMETIC_SLOT_ORDER.map((slot) => {
                      const hasEquipped = Boolean(currentCharEquipped[slot]);
                      return (
                        <button
                          key={slot}
                          type="button"
                          data-testid={`wardrobe-slot-${slot}`}
                          onClick={() => setWardrobeSlot(slot)}
                          className={`cursor-pointer rounded-lg border border-[#4A3525] px-2 py-1 text-xs font-black ${
                            wardrobeSlot === slot
                              ? 'bg-[#FFE5B4] shadow-[0_2px_0_#4A3525]'
                              : 'bg-[#FFF8EE]'
                          }`}
                        >
                          {COSMETIC_SLOT_LABELS[slot]}
                          {hasEquipped ? ' ✓' : ''}
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {slotItems.map((item) => {
                      const owned = gacha.ownedCosmeticIds.includes(item.id);
                      const isEquipped = currentCharEquipped[item.slot] === item.id;
                      const isCompatible =
                        item.compatibility === 'universal' ||
                        item.compatibility.exclusiveCharacterIds.includes(wardrobeCharId);
                      const exclusiveLabel = getExclusiveLabel(item);

                      return (
                        <div
                          key={item.id}
                          data-testid={`wardrobe-item-${item.id}`}
                          className={`flex items-center justify-between gap-2 rounded-2xl border-2 border-[#4A3525]/50 p-2 text-xs ${
                            isEquipped ? 'bg-[#E5F7E6] border-[#4A3525]' : 'bg-[#F5E6D3]'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <img
                              src={item.assetPath}
                              alt={item.name}
                              className={`h-10 w-10 shrink-0 rounded-xl border border-[#4A3525]/30 bg-[#FFF8EE] object-contain p-1 ${
                                owned ? '' : 'brightness-0 opacity-35'
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1 font-black">
                                <span className="truncate">{item.name}</span>
                                <span
                                  className={`rounded px-1 text-xs ${RARITY_BADGE_STYLE[item.rarity]}`}
                                >
                                  {item.rarity}
                                </span>
                              </div>
                              <div className="text-xs text-[#4A3525]/80">
                                {!owned
                                  ? getItemAcquisitionHint(item)
                                  : !isCompatible && exclusiveLabel
                                    ? `🔒 ${exclusiveLabel}`
                                    : item.flavorText}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            data-testid={`equip-btn-${item.id}`}
                            disabled={!owned || !isCompatible}
                            onClick={() =>
                              equipCosmetic(
                                wardrobeCharId,
                                item.slot,
                                isEquipped ? null : item.id
                              )
                            }
                            className={`shrink-0 cursor-pointer rounded-xl border-2 border-[#4A3525] px-2.5 py-1 text-xs font-black disabled:cursor-not-allowed disabled:opacity-45 ${
                              isEquipped ? 'bg-[#8CD790]' : 'bg-[#FFF8EE]'
                            }`}
                          >
                            {!owned ? (
                              '未獲得'
                            ) : !isCompatible ? (
                              <span className="inline-flex items-center gap-0.5">
                                <Lock className="h-3 w-3" />
                                {exclusiveLabel ?? '專屬'}
                              </span>
                            ) : isEquipped ? (
                              <span className="inline-flex items-center gap-0.5">
                                <Check className="h-3 w-3" />
                                卸下
                              </span>
                            ) : (
                              '穿戴'
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ==================== TAB 3: COSMETIC CODEX ==================== */}
          {tab === 'codex' && (
            <div className="space-y-3" data-testid="codex-panel">
              {/* Collection Summary & Set Showcase */}
              <div className="rounded-2xl border-2 border-[#4A3525] bg-[#FFF3C4] p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-sm font-black tabular-nums">
                    <BookOpen className="h-4 w-4 text-[#8C522B]" />
                    <span>
                      造型圖鑑收藏：{knownOwnedCount} / {COSMETIC_ITEMS.length}
                    </span>
                  </div>
                  <div className="flex gap-1">
                    {(['ALL', 'SSR', 'SR', 'R', 'N'] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setCodexRarityFilter(r)}
                        className={`cursor-pointer rounded-lg border border-[#4A3525] px-2 py-0.5 text-xs font-black ${
                          codexRarityFilter === r ? 'bg-[#F4B942]' : 'bg-[#FFF8EE]'
                        }`}
                      >
                        {r === 'ALL' ? '全部' : r}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Sets */}
                <div className="mt-2 space-y-1.5">
                  {COSMETIC_SETS.map((setCfg) => {
                    const ownedInSet = setCfg.itemIds.filter((id) =>
                      gacha.ownedCosmeticIds.includes(id)
                    ).length;
                    const completed = ownedInSet >= setCfg.itemIds.length;
                    return (
                      <div
                        key={setCfg.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#4A3525]/40 bg-[#FFF8EE] px-2.5 py-1.5"
                      >
                        <div>
                          <span className="font-black">
                            🏷️ 套裝「{setCfg.name}」（{ownedInSet}/{setCfg.itemIds.length}）
                          </span>
                          <span className="ml-2 text-xs text-[#8C5E35]">
                            稱號：{setCfg.titleReward}（純展示）
                          </span>
                        </div>
                        <span
                          className={`rounded-full border border-[#4A3525] px-2 py-0.5 text-xs font-black ${
                            completed ? 'bg-[#8CD790]' : 'bg-[#F5E6D3]'
                          }`}
                        >
                          {completed ? '已解鎖稱號' : '收集中'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Codex Entries */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {codexItems.map((item) => {
                  const owned = gacha.ownedCosmeticIds.includes(item.id);
                  const stamp = gacha.firstObtainedSeason[item.id];
                  const clue = item.loreClueId ? LORE_CLUES_BY_ID[item.loreClueId] : null;
                  return (
                    <div
                      key={item.id}
                      className={`rounded-2xl border-2 border-[#4A3525]/40 p-2.5 text-xs ${
                        owned ? 'bg-[#FFF8EE]' : 'bg-[#F5E6D3]/80'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <img
                          src={item.assetPath}
                          alt={item.name}
                          className={`h-11 w-11 shrink-0 rounded-xl border border-[#4A3525]/30 bg-[#FFF8EE] object-contain p-1 ${
                            owned ? '' : 'brightness-0 opacity-30'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1 font-black">
                            <span>{item.name}</span>
                            <span
                              className={`rounded px-1 text-xs ${RARITY_BADGE_STYLE[item.rarity]}`}
                            >
                              {item.rarity}
                            </span>
                            {owned && stamp === 'legacy' && (
                              <span className="rounded bg-[#FFE5B4] px-1 text-xs font-black text-[#8C522B]">
                                開店元老
                              </span>
                            )}
                            {owned && stamp && stamp !== 'legacy' && (
                              <span className="rounded bg-[#E5F7E6] px-1 text-xs font-black text-[#4A3525] tabular-nums">
                                {stamp} 首發
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-[#4A3525]/85">
                            {owned ? item.flavorText : `取得途徑：${getItemAcquisitionHint(item)}`}
                          </p>
                          {owned && clue && (
                            <div className="mt-1 rounded-lg bg-[#FFF3C4] px-2 py-1 text-xs font-bold text-[#8C522B]">
                              🔎 伏筆：{clue.title}
                            </div>
                          )}
                          {owned && item.loreEntry && (
                            <div className="mt-1 space-y-0.5 rounded-lg bg-[#F5E6D3] p-2 text-xs leading-snug text-[#4A3525]/90">
                              <p>{item.loreEntry.painPoint}</p>
                              <p>{item.loreEntry.xianxiaTwist}</p>
                              <p>{item.loreEntry.facepalm}</p>
                              <p className="font-bold">{item.loreEntry.warmEnding}</p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {/* Unknown legacy itemIds graceful placeholder (§3.4) */}
                {unknownOwnedIds.map((legacyId) => (
                  <div
                    key={legacyId}
                    data-testid={`codex-legacy-${legacyId}`}
                    className="flex items-center gap-2 rounded-2xl border-2 border-[#4A3525]/30 bg-[#E8D5BE] p-2.5 text-xs"
                  >
                    <Shirt className="h-8 w-8 shrink-0 text-[#8C5E35]" />
                    <div>
                      <div className="font-black">已絕版紀念造型</div>
                      <div className="text-xs text-[#8C5E35]">編號：{legacyId}（保留收藏紀錄）</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ==================== TAB 4: SHOP RENOVATIONS ==================== */}
          {tab === 'reno' && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {SHOP_RENOVATIONS.map((reno) => {
                const lv = shopRenovations[reno.id] ?? 0;
                const cost = getRenovationCost(reno.id, lv);
                const maxed = lv >= reno.maxLevel;
                return (
                  <div
                    key={reno.id}
                    className="flex flex-col justify-between gap-2 rounded-2xl border-2 border-[#4A3525] bg-[#F5E6D3] p-3 text-xs"
                  >
                    <div>
                      <div className="text-sm font-black">
                        {reno.iconEmoji} {reno.name} (Lv.{lv}/{reno.maxLevel})
                      </div>
                      <p className="mt-1 text-xs text-[#4A3525]/85">{reno.description}</p>
                    </div>
                    <button
                      type="button"
                      disabled={maxed || shopGold < cost}
                      onClick={() => upgradeRenovation(reno.id)}
                      className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#F4B942] py-1.5 text-xs font-black tabular-nums disabled:opacity-45"
                    >
                      {maxed ? '已滿級' : `裝修升級 ${cost} 🪙`}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* ==================== TAB 5: SEASON & TIER ==================== */}
          {tab === 'tier' && (
            <div className="space-y-3">
              <div
                data-testid="season-status-card"
                className="rounded-2xl border-2 border-[#4A3525] bg-[#FFF3C4] p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-black">
                    <Calendar className="h-4 w-4 text-[#8C522B]" />
                    <span>
                      {seasonLabel} ·{' '}
                      {bandCfg ? `${bandCfg.name}（${bandCfg.shortName}）` : '尚未登記檔位'}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#4A3525] bg-[#FFF8EE] px-2 py-0.5 text-xs font-black tabular-nums">
                    <Lock className="h-3 w-3" />
                    {bandCfg ? `本季鎖定 · 剩 ${daysLeft} 天` : '待選檔'}
                  </span>
                </div>
                {bandCfg && (
                  <p className="mt-1 text-xs font-bold text-[#8C5E35]">
                    {bandCfg.tierRangeLabel} · 本季通關 {season.seasonStats.daysCleared} 天 · 已打{' '}
                    {season.seasonStats.runsPlayed} 局
                  </p>
                )}
                <p className="mt-1 text-xs text-[#4A3525]/85">
                  {midDayLocked
                    ? '今日營業中僅可查看階級，下一天開局前可於區間內切換。'
                    : '一天開始前可在所屬檔位區間內自由切換階級。'}
                </p>
              </div>

              <div
                data-testid="weekend-special-card"
                data-is-weekend={weekend.isWeekend ? 'true' : 'false'}
                className={`rounded-2xl border-2 border-[#4A3525] p-3 text-xs ${
                  weekend.isWeekend ? 'bg-[#FFE5B4]' : 'bg-[#F5E6D3]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-black">
                    <Sparkles className="h-4 w-4 text-[#C27832]" />
                    <span>
                      {weekend.dayLabel} · {weekend.modeLabel}
                    </span>
                  </div>
                  <span className="rounded-lg border border-[#4A3525] bg-[#FFF8EE] px-2 py-0.5 text-xs font-black">
                    {weekendRankedOpen ? '週末排位：已開放介面' : '週末排位：新手檔不開'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#4A3525]/85">{weekend.notice}</p>
              </div>

              {allowedTiers.length > 0 && (
                <div className="space-y-2">
                  {allowedTiers.map((tier) => {
                    const selected = tier.tier === selectedDifficultyTier;
                    return (
                      <button
                        key={tier.tier}
                        type="button"
                        data-testid={`tier-option-${tier.tier}`}
                        disabled={midDayLocked}
                        onClick={() => selectDifficultyTier(tier.tier)}
                        className={`flex w-full cursor-pointer items-center justify-between rounded-2xl border-2 border-[#4A3525] p-3 text-left text-xs disabled:cursor-not-allowed disabled:opacity-75 ${
                          selected ? 'bg-[#FFF3C4]' : 'bg-[#F5E6D3]'
                        }`}
                      >
                        <div>
                          <div className="text-sm font-black tabular-nums">
                            第 {tier.tier} 階 · {tier.title}
                          </div>
                          <div className="text-xs text-[#4A3525]/85">{tier.description}</div>
                        </div>
                        <span className="shrink-0 rounded-lg border border-[#4A3525] bg-[#FFF8EE] px-2.5 py-1 text-xs font-black">
                          {selected ? '使用中' : midDayLocked ? '營業中' : '切換'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* ==================== PROBABILITY DISCLOSURE OVERLAY (§4.2, §9-3) ==================== */}
        {showDisclosure && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#362519]/65 p-3">
            <div
              data-testid="gacha-disclosure-modal"
              className="flex max-h-[90dvh] w-full max-w-xl flex-col rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-4 text-[#4A3525] shadow-[0_8px_0_#4A3525]"
            >
              <div className="flex items-center justify-between border-b-2 border-[#4A3525]/20 pb-2">
                <div>
                  <h3 className="flex items-center gap-1.5 text-base font-black">
                    <Info className="h-4 w-4 text-[#8C522B]" />
                    <span>機緣機率與保底公開揭露</span>
                  </h3>
                  <p className="text-xs font-bold text-[#8C5E35]">
                    {selectedPool.name} · 當前檔位：
                    {bandCfg ? `${bandCfg.shortName}（${bandCfg.name}）` : '尚未登記'}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="gacha-disclosure-close"
                  onClick={() => setShowDisclosure(false)}
                  className="cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#F5E6D3] p-1.5"
                  aria-label="關閉機率揭露"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 flex-1 space-y-3 overflow-y-auto text-xs">
                {/* 3-Band Rate Table (100% dynamically generated from GACHA_TUNING) */}
                <div className="overflow-x-auto rounded-2xl border-2 border-[#4A3525] bg-[#F5E6D3]">
                  <table className="w-full border-collapse text-center tabular-nums">
                    <thead>
                      <tr className="border-b-2 border-[#4A3525] bg-[#FFE5B4] text-xs font-black">
                        <th className="px-2 py-2 text-left">檔位</th>
                        <th className="px-1.5 py-2">N</th>
                        <th className="px-1.5 py-2">R</th>
                        <th className="px-1.5 py-2">SR</th>
                        <th className="px-1.5 py-2">SSR</th>
                        <th className="px-1.5 py-2">SR保底</th>
                        <th className="px-1.5 py-2">SSR保底</th>
                      </tr>
                    </thead>
                    <tbody>
                      {disclosure.bands.map((row) => {
                        const isMine = row.band === activeBand;
                        const cfg = getDifficultyBandConfig(row.band);
                        return (
                          <tr
                            key={row.band}
                            data-testid={`disclosure-row-${row.band}`}
                            data-active-band={isMine ? 'true' : 'false'}
                            className={`border-b border-[#4A3525]/25 last:border-b-0 ${
                              isMine ? 'bg-[#FFF3C4] font-black' : 'bg-[#FFF8EE]'
                            }`}
                          >
                            <td className="px-2 py-2 text-left whitespace-nowrap">
                              {cfg.shortName}
                              {isMine && (
                                <span className="ml-1 rounded bg-[#E85D4A] px-1 text-xs font-black text-[#FFF8EE]">
                                  本檔
                                </span>
                              )}
                            </td>
                            <td className="px-1.5 py-2">{row.rates.N}%</td>
                            <td className="px-1.5 py-2">{row.rates.R}%</td>
                            <td className="px-1.5 py-2">{row.rates.SR}%</td>
                            <td className="px-1.5 py-2 text-[#C84B31] font-black">
                              {row.rates.SSR}%
                            </td>
                            <td className="px-1.5 py-2">{row.srPity} 抽</td>
                            <td className="px-1.5 py-2">{row.ssrPity} 抽</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Current Pity Progress & Rules */}
                <div className="space-y-1.5 rounded-2xl border border-[#4A3525]/40 bg-[#F5E6D3] p-3 leading-relaxed">
                  <div className="font-black">
                    • 當前保底進度：SR+ {activePity?.sinceSrPlus ?? 0}/{srPityMax} 抽 · SSR{' '}
                    {activePity?.sinceSsr ?? 0}/{ssrPityMax} 抽
                    {activePity?.featuredGuaranteed ? '（大保底已啟動：下次 SSR 必為 UP）' : ''}
                  </div>
                  <div>
                    • UP 規則：限定池抽中 SSR 時有 {Math.round(disclosure.featuredRate * 100)}%
                    為本池 UP；未中則下次 SSR 必為 UP（常駐池不變動大保底旗標）。
                  </div>
                  <div className="tabular-nums">
                    • 重複造型折算同檔碎片：N +{disclosure.duplicateShards.N}、R +
                    {disclosure.duplicateShards.R}、SR +{disclosure.duplicateShards.SR}、SSR +
                    {disclosure.duplicateShards.SSR}（不退局內金幣，純外觀零平衡影響）。
                  </div>
                  <div className="tabular-nums">
                    • 碎片兌換價格：R {disclosure.shardExchangePrice.R}、SR{' '}
                    {disclosure.shardExchangePrice.SR}、SSR {disclosure.shardExchangePrice.SSR}
                    （N 級不開放兌換，兌換不影響保底）。
                  </div>
                  <div className="text-[#8C5E35] font-bold">
                    • {GACHA_WORLDVIEW_COPY.bandExplanation}
                  </div>
                  <div className="text-[#8C5E35] font-bold">
                    • {GACHA_WORLDVIEW_COPY.noArbitrageNotice}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ==================== PULL RESULT / TEN-PULL OVERLAY (§7.1, §9-4) ==================== */}
        {resultRecords && resultRecords.length > 0 && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#362519]/70 p-2 sm:p-4">
            <div
              data-testid="gacha-result-overlay"
              className="flex max-h-[96dvh] w-full max-w-3xl flex-col rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-3 text-[#4A3525] shadow-[0_10px_0_#4A3525] sm:p-5"
            >
              <div className="flex items-center justify-between gap-2 border-b-2 border-[#4A3525]/20 pb-2">
                <div>
                  <h3 className="flex items-center gap-1.5 text-base font-black sm:text-lg">
                    <Sparkles className="h-4 w-4 text-[#C84B31]" />
                    <span>機緣開箱（{resultRecords.length === 10 ? '十連結果' : '單抽結果'}）</span>
                  </h3>
                  <p className="text-xs font-bold text-[#8C5E35] tabular-nums">
                    {bandCfg ? bandCfg.shortName : ''} · 剩餘機緣券 {activeTokens} 張 · 碎片{' '}
                    {activeShards}
                  </p>
                </div>
                {animatingCapsule ? (
                  <button
                    type="button"
                    data-testid="gacha-skip-anim"
                    onClick={() => setAnimatingCapsule(false)}
                    className="cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#F4B942] px-3 py-1 text-xs font-black"
                  >
                    跳過演出
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="gacha-result-close"
                    onClick={() => setResultRecords(null)}
                    className="cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#F4B942] px-3 py-1 text-xs font-black"
                  >
                    收下造型 ✓
                  </button>
                )}
              </div>

              {animatingCapsule ? (
                <div className="flex flex-col items-center justify-center gap-3 py-10">
                  <div className="h-16 w-16 animate-bounce rounded-full border-4 border-[#4A3525] bg-gradient-to-b from-[#E85D4A] via-[#E85D4A] to-[#FFF8EE] shadow-[0_6px_0_#4A3525]" />
                  <p className="text-sm font-black">扭蛋殼滾出中……</p>
                </div>
              ) : (
                <div className="mt-2.5 flex-1">
                  {/* SSR Quote Highlight Banner (<= 35 chars, §7.1) */}
                  {(() => {
                    const ssrRec = resultRecords.find((r) => r.rarity === 'SSR');
                    const ssrItem = ssrRec ? COSMETIC_ITEMS_BY_ID[ssrRec.itemId] : null;
                    if (!ssrItem?.ssrQuote) return null;
                    return (
                      <div className="mb-2 flex items-center gap-1.5 rounded-2xl border-2 border-[#4A3525] bg-[#FFF1BE] px-3 py-1.5 text-xs font-black text-[#4A3525]">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" />
                        <span>SSR「{ssrItem.name}」：「{ssrItem.ssrQuote}」</span>
                      </div>
                    );
                  })()}

                  {/* 10-card single-screen grid: 2x5 compact on mobile 390x844 (zero clipping!), 5x2 on desktop */}
                  <div
                    data-testid="gacha-result-grid"
                    className={
                      resultRecords.length > 1
                        ? 'grid grid-cols-2 gap-1.5 sm:grid-cols-5 sm:gap-2.5'
                        : 'mx-auto max-w-xs'
                    }
                  >
                    {resultRecords.map((rec, idx) => {
                      const item = COSMETIC_ITEMS_BY_ID[rec.itemId];
                      return (
                        <div
                          key={`${rec.pullId}-${idx}`}
                          data-testid={`gacha-result-card-${idx}`}
                          className={`flex items-center gap-1.5 rounded-xl border-2 border-[#4A3525] p-1.5 sm:flex-col sm:p-2.5 sm:text-center ${RARITY_CARD_BG[rec.rarity]}`}
                        >
                          <img
                            src={item?.assetPath}
                            alt={item?.name ?? rec.itemId}
                            className="h-10 w-10 shrink-0 rounded-lg border border-[#4A3525]/25 bg-[#FFF8EE] object-contain p-0.5 sm:h-14 sm:w-14"
                          />
                          <div className="min-w-0 flex-1 sm:w-full">
                            <div className="flex items-center gap-1 sm:justify-center">
                              <span
                                className={`rounded px-1 text-xs font-black ${RARITY_BADGE_STYLE[rec.rarity]}`}
                              >
                                {rec.rarity}
                              </span>
                              {rec.pityTriggered !== 'none' && (
                                <span className="rounded bg-[#E85D4A] px-1 text-xs font-black text-[#FFF8EE]">
                                  保底
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 truncate text-xs font-black">
                              {item?.name ?? rec.itemId}
                            </div>
                            <div className="text-xs font-bold tabular-nums">
                              {rec.isDuplicate ? (
                                <span
                                  data-testid={`gacha-dup-badge-${idx}`}
                                  className="text-[#C84B31]"
                                >
                                  重複 +{rec.shardsGained} 碎
                                </span>
                              ) : (
                                <span className="text-[#4B7F52]">NEW!</span>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
