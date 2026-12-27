import { useEffect, useMemo, useState } from 'react';
import { audioManager } from '../../audio';
import {
  CHARACTER_DISPLAY_NAMES,
  CHARACTER_RIGS,
  COSMETIC_ITEMS,
  COSMETIC_ITEMS_BY_ID,
  COSMETIC_SETS,
  COSMETIC_SLOT_LABELS,
  COSMETIC_SLOT_ORDER,
  DIFFICULTY_TIERS,
  GACHA_POOLS,
  GACHA_TUNING,
  GACHA_WORLDVIEW_COPY,
  LORE_CLUES_BY_ID,
  SHOP_RENOVATIONS,
  STANDEE_COMBO_ASSETS,
  getDifficultyBandConfig,
  getCosmeticThumbPath,
  getGachaPoolById,
  getRenovationCost,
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
import type { CosmeticItem, CosmeticSlot, Rarity } from '../../types/cosmetics';
import { CraftIcon, ModalFrame, PaperButton, StampBadge } from '../kit';
import { PaperDollPreview } from './PaperDollPreview';

type ModalTab = 'gacha' | 'wardrobe' | 'codex' | 'reno' | 'tier';

const RARITY_STAMP_TONE: Record<Rarity, 'wood' | 'jade' | 'vermilion' | 'gold'> = {
  N: 'wood',
  R: 'jade',
  SR: 'vermilion',
  SSR: 'gold',
};

const MODAL_TABS: Array<{ id: ModalTab; label: string; assetKey: string }> = [
  { id: 'gacha', label: '機緣販賣機', assetKey: 'ui_stamp_deliver' },
  { id: 'wardrobe', label: '衣櫃穿搭', assetKey: 'ui_btn_wardrobe' },
  { id: 'codex', label: '造型圖鑑', assetKey: 'ui_btn_recipe' },
  { id: 'reno', label: '茶舖裝修', assetKey: 'ui_shop_cart' },
  { id: 'tier', label: '賽季檔位', assetKey: 'ui_day_plaque' },
];

const CHARACTER_IDS = Object.keys(CHARACTER_RIGS);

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

export function GachaDressingModal() {
  const showGachaDressing = useGameStore((s) => s.showGachaDressing);
  const activeGachaTheater = useGameStore((s) => s.activeGachaTheater);
  if (!showGachaDressing || activeGachaTheater) return null;
  return <GachaDressingModalContent />;
}

function GachaDressingModalContent() {
  const gachaDefaultTab = useGameStore((s) => s.gachaDefaultTab);
  const gachaInitialPoolId = useGameStore((s) => s.gachaInitialPoolId);
  const clockRevision = useGameStore((s) => s.clockRevision);
  const gacha = useGameStore((s) => s.gacha);
  const lastGachaPullBatch = useGameStore((s) => s.lastGachaPullBatch);
  const shopGold = useGameStore((s) => s.shopGold);
  const shopRenovations = useGameStore((s) => s.shopRenovations);
  const selectedDifficultyTier = useGameStore((s) => s.selectedDifficultyTier);
  const season = useGameStore((s) => s.season);
  const midDayLocked = useGameStore((s) => isMidDayInProgress(s));

  const setShowGachaDressing = useGameStore((s) => s.setShowGachaDressing);
  const pullGacha = useGameStore((s) => s.pullGacha);
  const gachaWardrobeFocus = useGameStore((s) => s.gachaWardrobeFocus);
  const openGachaTheater = useGameStore((s) => s.openGachaTheater);
  const clearGachaWardrobeFocus = useGameStore((s) => s.clearGachaWardrobeFocus);
  const exchangeCosmeticWithShards = useGameStore((s) => s.exchangeCosmeticWithShards);
  const equipCosmetic = useGameStore((s) => s.equipCosmetic);
  const upgradeRenovation = useGameStore((s) => s.upgradeRenovation);
  const selectDifficultyTier = useGameStore((s) => s.selectDifficultyTier);
  const setShowWardrobeDebug = useGameStore((s) => s.setShowWardrobeDebug);
  const debugUnlockAllCosmetics = useGameStore((s) => s.debugUnlockAllCosmetics);
  const debugPreviewLoadoutsOnStage = useGameStore((s) => s.debugPreviewLoadoutsOnStage);

  const isDebugEnabled = useMemo(() => {
    if (import.meta.env.DEV) return true;
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('debug') === '1';
    }
    return false;
  }, []);

  const [tab, setTab] = useState<ModalTab>(gachaDefaultTab);
  const [selectedPoolId, setSelectedPoolId] = useState<string>(gachaInitialPoolId ?? 'standard');
  const [showDisclosure, setShowDisclosure] = useState(false);
  const [showShardExchange, setShowShardExchange] = useState(false);

  // Wardrobe state
  const [wardrobeCharId, setWardrobeCharId] = useState<string>('bobo');
  const [wardrobeSlot, setWardrobeSlot] = useState<CosmeticSlot>('headgear');
  const [tryOnByChar, setTryOnByChar] = useState<
    Record<string, Partial<Record<CosmeticSlot, string>>>
  >({});

  // Codex state
  const [codexRarityFilter, setCodexRarityFilter] = useState<'ALL' | Rarity>('ALL');

  useEffect(() => {
    setTab(gachaDefaultTab);
    if (gachaInitialPoolId) {
      setSelectedPoolId(gachaInitialPoolId);
    }
    setShowDisclosure(false);
  }, [gachaDefaultTab, gachaInitialPoolId]);

  useEffect(() => {
    if (gachaWardrobeFocus) {
      setTab('wardrobe');
      setWardrobeCharId(gachaWardrobeFocus.charId);
      setWardrobeSlot(gachaWardrobeFocus.slot);
      clearGachaWardrobeFocus();
    }
  }, [gachaWardrobeFocus, clearGachaWardrobeFocus]);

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
  const ownedCosmeticSet = useMemo(
    () => new Set(gacha.ownedCosmeticIds),
    [gacha.ownedCosmeticIds]
  );

  const poolStatuses = useMemo(() => {
    void clockRevision;
    return Object.fromEntries(
      GACHA_POOLS.map((pool) => [
        pool.id,
        isPoolOpen(pool, season.seasonId, undefined, GACHA_POOLS),
      ])
    );
  }, [season.seasonId, clockRevision]);

  const nextWeekendLabel = useMemo(() => {
    void clockRevision;
    return getNextWeekendDateLabel();
  }, [clockRevision]);

  const daysLeft = useMemo(() => {
    void clockRevision;
    return daysRemainingInSeason();
  }, [clockRevision]);

  const weekend = useMemo(() => {
    void clockRevision;
    return getWeekendStatus();
  }, [clockRevision]);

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
  const srPityMax = activeBand
    ? GACHA_TUNING.srPityByBand[activeBand]
    : GACHA_TUNING.srPityByBand.normal;
  const ssrPityMax = activeBand
    ? GACHA_TUNING.ssrPityByBand[activeBand]
    : GACHA_TUNING.ssrPityByBand.normal;

  const poolOpenStatus =
    poolStatuses[selectedPool.id] ?? isPoolOpen(selectedPool, season.seasonId, undefined, GACHA_POOLS);

  const canPullSingle =
    Boolean(activeBand) && poolOpenStatus.open && activeTokens >= GACHA_TUNING.pullCostTokens;
  const canPullTen =
    Boolean(activeBand) && poolOpenStatus.open && activeTokens >= GACHA_TUNING.tenPullCostTokens;

  const handlePull = (count: 1 | 10) => {
    const res = pullGacha({ poolId: selectedPool.id, count });
    if (res.ok && res.results.length > 0) {
      openGachaTheater({
        records: res.results,
        poolId: selectedPool.id,
        poolName: selectedPool.name,
        isPreview: false,
      });
    }
  };

  const allowedTiers = useMemo(() => {
    const allowedTierNums = activeBand ? tiersForBand(activeBand) : [];
    return DIFFICULTY_TIERS.filter((t) => allowedTierNums.includes(t.tier));
  }, [activeBand]);

  const seasonLabel = formatSeasonLabel(season.seasonId);
  const weekendRankedOpen = featureGate(activeBand, 'weekendRanked');

  // Unknown legacy owned IDs (for §3.4 & §8-10 graceful "已絕版" display)
  const unknownOwnedIds = useMemo(
    () => gacha.ownedCosmeticIds.filter((id) => !COSMETIC_ITEMS_BY_ID[id]),
    [gacha.ownedCosmeticIds]
  );
  const knownOwnedCount = useMemo(
    () => gacha.ownedCosmeticIds.filter((id) => Boolean(COSMETIC_ITEMS_BY_ID[id])).length,
    [gacha.ownedCosmeticIds]
  );

  const currentCharEquipped = gacha.loadouts[wardrobeCharId]?.equipped ?? {};
  const currentCharTryOn = tryOnByChar[wardrobeCharId] ?? {};
  const hasActiveTryOn = Object.keys(currentCharTryOn).length > 0;
  const previewCharEquipped = useMemo(
    () => (hasActiveTryOn ? { ...currentCharEquipped, ...currentCharTryOn } : currentCharEquipped),
    [currentCharEquipped, currentCharTryOn, hasActiveTryOn]
  );
  const slotItems = useMemo(
    () =>
      COSMETIC_ITEMS.filter(
        (item) =>
          item.slot === wardrobeSlot &&
          (item.compatibility === 'universal' ||
            item.compatibility.exclusiveCharacterIds.includes(wardrobeCharId))
      ),
    [wardrobeSlot, wardrobeCharId]
  );
  const codexItems = useMemo(
    () =>
      codexRarityFilter === 'ALL'
        ? COSMETIC_ITEMS
        : COSMETIC_ITEMS.filter((item) => item.rarity === codexRarityFilter),
    [codexRarityFilter]
  );

  const handleSwitchTab = (next: ModalTab) => {
    if (next === tab) return;
    audioManager.playSfx('sfx_ui_click');
    setTab(next);
  };

  return (
    <>
      <ModalFrame
        id="gacha-dressing"
        open
        onClose={() => setShowGachaDressing(false)}
        dialogTestId="gacha-modal"
        closeButtonTestId="gacha-modal-close"
        title={`${GACHA_WORLDVIEW_COPY.machineName}與茶舖衣櫃`}
        subtitle="純外觀穿搭與巷口機緣收藏，零局內戰力加成"
        maxWidthClass="max-w-3xl"
        bodyClassName="flex min-h-0 flex-col !overflow-hidden !p-0"
        headerIcon={
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1 shadow-[0_2px_0_#3A200F]">
            <CraftIcon assetKey="ui_btn_wardrobe" alt="衣櫃與扭蛋" className="h-9 w-9" />
          </div>
        }
      >
        {/* Account Ledger Status Bar (Band / Tokens / Shards) */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#C89B6E]/55 bg-[#F4E6D0]/90 px-3.5 py-2 text-xs font-black text-[#4A3525] tabular-nums sm:px-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <StampBadge tone="wood">
              <span data-testid="gacha-band-label">
                {bandCfg ? `${bandCfg.shortName}（${bandCfg.name}）` : '尚未登記檔位'}
              </span>
            </StampBadge>
            <StampBadge tone="gold">
              <span data-testid="gacha-token-balance">機緣券：{activeTokens} 張</span>
            </StampBadge>
            <StampBadge tone="jade">
              <span data-testid="gacha-shard-balance">碎片：{activeShards}</span>
            </StampBadge>
          </div>
          <span className="hidden text-xs font-bold text-[#75563E] md:inline">
            收藏 {knownOwnedCount}/{COSMETIC_ITEMS.length}
          </span>
        </div>

        {/* Handcrafted Wooden Ledger Navigation Tabs */}
        <div
          role="tablist"
          aria-label="衣櫃與機緣分頁"
          className="craft-tab-strip flex shrink-0 gap-1.5 overflow-x-auto px-3.5 py-2 sm:flex-wrap sm:px-5"
        >
          {MODAL_TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`gacha-tab-${t.id}`}
                onClick={() => handleSwitchTab(t.id)}
                className={`craft-tab-btn craft-focus-ring shrink-0 px-3 py-1.5 text-xs sm:px-3.5 sm:text-sm ${
                  active ? 'craft-tab-btn-active' : ''
                }`}
              >
                <CraftIcon assetKey={t.assetKey} alt={t.label} className="h-4 w-4 sm:h-5 sm:w-5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Scrollable Washi Tab Body */}
        <div className="craft-scroll-body flex-1 overflow-y-auto p-3.5 sm:p-5">
          {/* ==================== TAB 1: GACHA MACHINE ==================== */}
          {tab === 'gacha' && (
            <div className="space-y-3" data-testid="gacha-pull-panel">
              {/* Pool Switcher */}
              <div className="flex flex-wrap gap-2">
                {GACHA_POOLS.map((pool) => {
                  const status = poolStatuses[pool.id];
                  const active = pool.id === selectedPool.id;
                  return (
                    <PaperButton
                      key={pool.id}
                      size="sm"
                      variant={active ? 'gold' : 'washi'}
                      data-testid={`pool-tab-${pool.id}`}
                      onClick={() => setSelectedPoolId(pool.id)}
                      className="text-xs sm:text-sm"
                    >
                      <span>{pool.name}</span>
                      {status?.mode === 'rerun' && <StampBadge tone="vermilion">復刻</StampBadge>}
                      {status && !status.open && <StampBadge tone="wood">公休</StampBadge>}
                    </PaperButton>
                  );
                })}
              </div>

              {/* Machine Stage Card (Order-slip style) */}
              <div className="craft-order-slip p-3.5 sm:p-4">
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-black text-[#4A3525] sm:text-lg">
                        {selectedPool.name}
                      </span>
                      {selectedPool.featuredItemIds.length > 0 && (
                        <StampBadge tone="vermilion">
                          SSR UP {Math.round(GACHA_TUNING.featuredRate * 100)}%
                        </StampBadge>
                      )}
                    </div>
                    <p className="mt-1 text-xs font-bold text-[#75563E]">{selectedPool.subtitle}</p>
                  </div>

                  {/* First-level Probability & Pity Disclosure Paper Tag (§7.1) */}
                  <PaperButton
                    size="sm"
                    variant="washi"
                    data-testid="gacha-disclosure-btn"
                    onClick={() => setShowDisclosure(true)}
                  >
                    <CraftIcon assetKey="ui_clipboard" alt="機率與保底" className="h-4 w-4" />
                    <span>機率與保底</span>
                  </PaperButton>
                </div>

                {/* Featured UP Preview Chips */}
                {selectedPool.featuredItemIds.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {selectedPool.featuredItemIds.map((fid) => {
                      const fItem = COSMETIC_ITEMS_BY_ID[fid];
                      if (!fItem) return null;
                      return (
                        <div
                          key={fid}
                          className="craft-card-washi flex items-center gap-2 px-2.5 py-1.5 text-xs font-black"
                        >
                          <img
                            src={getCosmeticThumbPath(fItem.assetPath)}
                            alt={fItem.name}
                            onError={(e) => {
                              if (e.currentTarget.src !== fItem.assetPath) {
                                e.currentTarget.src = fItem.assetPath;
                              }
                            }}
                            decoding="async"
                            draggable={false}
                            className="h-7 w-7 object-contain"
                          />
                          <span>{fItem.name}</span>
                          <StampBadge tone={RARITY_STAMP_TONE[fItem.rarity]}>
                            {fItem.rarity}
                          </StampBadge>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Band Pity & Balance Strip */}
                <div
                  data-testid="gacha-pity-strip"
                  className="craft-card-washi-inset mt-3 grid grid-cols-2 gap-2.5 p-2.5 text-xs tabular-nums sm:grid-cols-4"
                >
                  <div>
                    <div className="text-xs font-bold text-[#75563E]">本檔機緣券</div>
                    <div className="mt-0.5 text-base font-black text-[#4A3525]">{activeTokens}</div>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-[#75563E]">本檔造型碎片</div>
                    <div className="mt-0.5 text-base font-black text-[#4A3525]">{activeShards}</div>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-[#75563E]">SR+ 保底進度</div>
                    <div className="mt-0.5 text-base font-black text-[#4A3525]">
                      {activePity ? `${activePity.sinceSrPlus} / ${srPityMax}` : `0 / ${srPityMax}`}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-[#75563E]">SSR 硬保底</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1 text-base font-black text-[#4A3525]">
                      <span>
                        {activePity
                          ? `${activePity.sinceSsr} / ${ssrPityMax}`
                          : `0 / ${ssrPityMax}`}
                      </span>
                      {activePity?.featuredGuaranteed && (
                        <StampBadge tone="vermilion">大保底</StampBadge>
                      )}
                    </div>
                  </div>
                </div>

                {/* Notices when unselected band or weekend pool closed */}
                {!activeBand && (
                  <div className="mt-2.5 rounded-xl border-2 border-[#B83828]/50 bg-[#FDECE6] px-3 py-2 text-xs font-bold text-[#7B2216]">
                    {GACHA_WORLDVIEW_COPY.unselectedBandNotice}
                  </div>
                )}
                {activeBand && !poolOpenStatus.open && (
                  <div
                    data-testid="weekend-pool-closed-banner"
                    className="craft-card-washi-inset mt-2.5 px-3 py-2 text-xs font-bold text-[#5C3820]"
                  >
                    {poolOpenStatus.reason}（下次開放：{nextWeekendLabel}）
                  </div>
                )}

                {/* Single Pull & Ten Pull Action Buttons */}
                <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <PaperButton
                    size="lg"
                    variant="washi"
                    data-testid="gacha-pull-1"
                    disabled={!canPullSingle}
                    onClick={() => handlePull(1)}
                    className="flex-col gap-0.5 py-2.5 tabular-nums"
                  >
                    <span className="text-base font-black">單抽一次</span>
                    <span className="text-xs font-bold text-[#75563E]">
                      消耗 {GACHA_TUNING.pullCostTokens} 張機緣券
                    </span>
                  </PaperButton>
                  <PaperButton
                    size="lg"
                    variant="vermilion"
                    data-testid="gacha-pull-10"
                    disabled={!canPullTen}
                    onClick={() => handlePull(10)}
                    className="flex-col gap-0.5 py-2.5 tabular-nums"
                  >
                    <span className="text-base font-black">十連機緣！</span>
                    <span className="text-xs font-bold text-[#FFF3C4]">
                      消耗 {GACHA_TUNING.tenPullCostTokens} 張機緣券
                    </span>
                  </PaperButton>
                </div>

                {/* Weathered Worldview Notice + Shard Exchange Trigger */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#7A4E2D]/25 pt-2.5 text-xs">
                  <span className="font-bold text-[#75563E]">
                    {GACHA_WORLDVIEW_COPY.machineNotice}
                  </span>
                  <PaperButton
                    size="sm"
                    variant="gold"
                    data-testid="gacha-shard-shop-btn"
                    onClick={() => setShowShardExchange((v) => !v)}
                    className="tabular-nums"
                  >
                    <CraftIcon assetKey="ui_shop_cart" alt="碎片兌換" className="h-4 w-4" />
                    <span>
                      {showShardExchange ? '收起碎片兌換' : `碎片兌換 (${activeShards})`}
                    </span>
                  </PaperButton>
                </div>
              </div>

              {/* Insufficient tokens guide */}
              {activeBand && activeTokens < GACHA_TUNING.pullCostTokens && (
                <div className="craft-card-washi-inset px-3.5 py-2 text-xs font-bold text-[#5C3820]">
                  {GACHA_WORLDVIEW_COPY.insufficientTokensNotice}
                </div>
              )}

              {/* Last pull quick summary strip */}
              {lastGachaPullBatch && lastGachaPullBatch.length > 0 && (
                <div className="craft-card-washi flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-xs font-bold">
                  <span>
                    上次抽取：{lastGachaPullBatch.length} 件（
                    {COSMETIC_ITEMS_BY_ID[lastGachaPullBatch[0].itemId]?.name ??
                      lastGachaPullBatch[0].itemId}
                    {lastGachaPullBatch.length > 1 ? ` 等 ${lastGachaPullBatch.length} 件` : ''}）
                  </span>
                  <PaperButton
                    size="sm"
                    variant="washi"
                    onClick={() =>
                      openGachaTheater({
                        records: lastGachaPullBatch,
                        poolId: selectedPool.id,
                        poolName: selectedPool.name,
                        isPreview: false,
                        startSettled: true,
                      })
                    }
                  >
                    查看結果
                  </PaperButton>
                </div>
              )}

              {/* Shard Exchange Panel (§4.5) */}
              {showShardExchange && (
                <div
                  data-testid="shard-exchange-panel"
                  className="craft-card-washi space-y-2.5 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-black text-[#4A3525]">
                      本檔造型碎片兌換（R {GACHA_TUNING.shardExchangePrice.R} / SR{' '}
                      {GACHA_TUNING.shardExchangePrice.SR} / SSR{' '}
                      {GACHA_TUNING.shardExchangePrice.SSR}，不影響保底）
                    </span>
                    <StampBadge tone="jade" className="tabular-nums">
                      持有：{activeShards}
                    </StampBadge>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {exchangeableIds.map((id) => {
                      const item = COSMETIC_ITEMS_BY_ID[id];
                      if (!item || item.rarity === 'N') return null;
                      const owned = ownedCosmeticSet.has(id);
                      const price = GACHA_TUNING.shardExchangePrice[item.rarity];
                      const canBuy = Boolean(activeBand) && !owned && activeShards >= price;
                      return (
                        <div
                          key={id}
                          className="craft-order-slip craft-lazy-card flex items-center justify-between gap-2 p-2.5 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <img
                              src={getCosmeticThumbPath(item.assetPath)}
                              alt={item.name}
                              onError={(e) => {
                                if (e.currentTarget.src !== item.assetPath) {
                                  e.currentTarget.src = item.assetPath;
                                }
                              }}
                              decoding="async"
                              draggable={false}
                              className="h-9 w-9 shrink-0 rounded-lg border border-[#7A4E2D]/35 bg-[#FFF9ED] object-contain p-0.5"
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1 font-black">
                                <span className="truncate">{item.name}</span>
                                <StampBadge tone={RARITY_STAMP_TONE[item.rarity]}>
                                  {item.rarity}
                                </StampBadge>
                              </div>
                              <div className="truncate text-xs font-bold text-[#75563E]">
                                {COSMETIC_SLOT_LABELS[item.slot]}
                              </div>
                            </div>
                          </div>
                          <PaperButton
                            size="sm"
                            variant={owned ? 'washi' : 'gold'}
                            disabled={!canBuy}
                            onClick={() => exchangeCosmeticWithShards(id)}
                            className="shrink-0 tabular-nums"
                          >
                            {owned ? '已擁有' : `${price} 碎`}
                          </PaperButton>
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
            <div className="space-y-3.5" data-testid="wardrobe-panel">
              {isDebugEnabled && (
                <div
                  data-testid="wardrobe-debug-bar"
                  className="craft-order-slip flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-1.5 font-black text-[#4A3525]">
                    <StampBadge tone="gold">Debug 除錯模式</StampBadge>
                    <span>可直接無損試穿任何未擁有造型，或進入完整紙娃娃檢視台</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {hasActiveTryOn && (
                      <>
                        <PaperButton
                          size="sm"
                          variant="jade"
                          data-testid="wardrobe-tryon-sync-3d"
                          onClick={() =>
                            debugPreviewLoadoutsOnStage({
                              [wardrobeCharId]: {
                                characterId: wardrobeCharId,
                                equipped: previewCharEquipped,
                              },
                            })
                          }
                        >
                          同步試穿至 3D 舞台
                        </PaperButton>
                        <PaperButton
                          size="sm"
                          variant="washi"
                          data-testid="wardrobe-tryon-clear"
                          onClick={() =>
                            setTryOnByChar((prev) => ({ ...prev, [wardrobeCharId]: {} }))
                          }
                        >
                          清除試穿
                        </PaperButton>
                      </>
                    )}
                    <PaperButton
                      size="sm"
                      variant="washi"
                      data-testid="wardrobe-debug-unlock-all-btn"
                      onClick={() => debugUnlockAllCosmetics()}
                    >
                      全解鎖 ({knownOwnedCount}/{COSMETIC_ITEMS.length})
                    </PaperButton>
                    <PaperButton
                      size="sm"
                      variant="gold"
                      data-testid="wardrobe-open-debugger-btn"
                      onClick={() =>
                        setShowWardrobeDebug(true, {
                          charId: wardrobeCharId,
                          slot: wardrobeSlot,
                        })
                      }
                    >
                      開啟紙娃娃除錯台
                    </PaperButton>
                  </div>
                </div>
              )}

              {/* Character Selector */}
              <div className="flex flex-wrap gap-2">
                {CHARACTER_IDS.map((cid) => (
                  <PaperButton
                    key={cid}
                    size="sm"
                    variant={wardrobeCharId === cid ? 'gold' : 'washi'}
                    data-testid={`wardrobe-char-${cid}`}
                    onClick={() => setWardrobeCharId(cid)}
                  >
                    {CHARACTER_DISPLAY_NAMES[cid] ?? cid}
                  </PaperButton>
                ))}
              </div>

              <div className="flex flex-col gap-3.5 sm:flex-row">
                {/* Live Paper Doll Preview */}
                <div className="flex flex-col items-center gap-2 sm:w-56 sm:shrink-0">
                  <PaperDollPreview charId={wardrobeCharId} equipped={previewCharEquipped} />
                  {hasActiveTryOn && (
                    <StampBadge tone="vermilion" className="text-center">
                      試穿預覽中（未寫入存檔）
                    </StampBadge>
                  )}
                  {(() => {
                    const outfitItem = previewCharEquipped.outfit
                      ? COSMETIC_ITEMS_BY_ID[previewCharEquipped.outfit]
                      : undefined;
                    const hgItem = previewCharEquipped.headgear
                      ? COSMETIC_ITEMS_BY_ID[previewCharEquipped.headgear]
                      : undefined;
                    const comboKey =
                      previewCharEquipped.outfit && previewCharEquipped.headgear
                        ? `${wardrobeCharId}::${previewCharEquipped.outfit}::${previewCharEquipped.headgear}`
                        : null;
                    const hasComboAsset = Boolean(comboKey && STANDEE_COMBO_ASSETS[comboKey]);
                    const hasVariantPriorityShadow =
                      !hasComboAsset &&
                      outfitItem?.renderMode === 'character_variant' &&
                      Boolean(outfitItem.perCharacterAssets?.[wardrobeCharId]) &&
                      hgItem?.renderMode === 'character_variant' &&
                      Boolean(hgItem.perCharacterAssets?.[wardrobeCharId]);
                    return hasVariantPriorityShadow ? (
                      <p className="max-w-[208px] rounded-lg border border-[#C89B6E]/60 bg-[#FFF8EE] px-2 py-1 text-center text-xs font-bold leading-snug text-[#8C5E35]">
                        整套服裝立牌優先顯示，卸下服裝即可顯示假髮整身立牌
                      </p>
                    ) : null;
                  })()}
                  <p className="max-w-[208px] text-center text-xs font-bold leading-snug text-[#75563E]">
                    穿戴會即時反映在茶舖 3D 立牌上（純外觀，零數值加成）
                  </p>
                </div>

                {/* Slot Selector + Item List */}
                <div className="min-w-0 flex-1 space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {COSMETIC_SLOT_ORDER.map((slot) => {
                      const hasEquipped = Boolean(currentCharEquipped[slot]);
                      const active = wardrobeSlot === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          data-testid={`wardrobe-slot-${slot}`}
                          onClick={() => {
                            audioManager.playSfx('sfx_ui_click');
                            setWardrobeSlot(slot);
                          }}
                          className={`craft-tab-btn craft-focus-ring px-2.5 py-1 text-xs ${
                            active ? 'craft-tab-btn-active' : ''
                          }`}
                        >
                          <span>{COSMETIC_SLOT_LABELS[slot]}</span>
                          {hasEquipped && (
                            <span aria-label="已裝備" className="text-[#2F6150]">
                              ✓
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {slotItems.map((item) => {
                      const owned = ownedCosmeticSet.has(item.id);
                      const isEquipped = currentCharEquipped[item.slot] === item.id;
                      const isCompatible =
                        item.compatibility === 'universal' ||
                        item.compatibility.exclusiveCharacterIds.includes(wardrobeCharId);
                      const exclusiveLabel = getExclusiveLabel(item);

                      return (
                        <div
                          key={item.id}
                          data-testid={`wardrobe-item-${item.id}`}
                          className={`craft-lazy-card flex flex-col justify-between gap-2 p-2.5 text-xs ${
                            isEquipped
                              ? 'craft-order-slip craft-order-slip-ready'
                              : owned
                                ? 'craft-card-washi'
                                : 'craft-card-washi-inset'
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-[#7A4E2D]/55 bg-[#FFF9ED] p-1">
                              <img
                                src={getCosmeticThumbPath(item.assetPath)}
                                alt={item.name}
                                onError={(e) => {
                                  if (e.currentTarget.src !== item.assetPath) {
                                    e.currentTarget.src = item.assetPath;
                                  }
                                }}
                                decoding="async"
                                draggable={false}
                                className={`h-9 w-9 object-contain ${owned ? '' : 'opacity-40'}`}
                              />
                              {!owned && (
                                <span
                                  aria-hidden="true"
                                  className="absolute -right-1 -bottom-1 flex h-5 w-5 items-center justify-center rounded-full border border-[#5C3820] bg-[#EFE2CE]"
                                >
                                  <CraftIcon assetKey="ui_lock" alt="未解鎖" className="h-3.5 w-3.5" />
                                </span>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1 font-black">
                                <span className="text-sm text-[#4A3525]">{item.name}</span>
                                <StampBadge tone={RARITY_STAMP_TONE[item.rarity]}>
                                  {item.rarity}
                                </StampBadge>
                              </div>
                              <div className="mt-0.5 text-xs font-bold text-[#75563E]">
                                {!owned
                                  ? getItemAcquisitionHint(item)
                                  : !isCompatible && exclusiveLabel
                                    ? `🔒 ${exclusiveLabel}`
                                    : item.flavorText}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-end gap-1.5">
                            {isDebugEnabled && (
                              <PaperButton
                                size="sm"
                                variant={
                                  currentCharTryOn[item.slot] === item.id ? 'vermilion' : 'washi'
                                }
                                data-testid={`tryon-btn-${item.id}`}
                                onClick={() => {
                                  setTryOnByChar((prev) => {
                                    const nextForChar = { ...(prev[wardrobeCharId] ?? {}) };
                                    if (nextForChar[item.slot] === item.id) {
                                      delete nextForChar[item.slot];
                                    } else {
                                      nextForChar[item.slot] = item.id;
                                    }
                                    return { ...prev, [wardrobeCharId]: nextForChar };
                                  });
                                }}
                                className="shrink-0"
                              >
                                {currentCharTryOn[item.slot] === item.id ? '取消試穿' : '試穿'}
                              </PaperButton>
                            )}
                            <PaperButton
                              size="sm"
                              variant={isEquipped ? 'jade' : owned && isCompatible ? 'gold' : 'washi'}
                              data-testid={`equip-btn-${item.id}`}
                              disabled={!owned || !isCompatible}
                              onClick={() =>
                                equipCosmetic(
                                  wardrobeCharId,
                                  item.slot,
                                  isEquipped ? null : item.id
                                )
                              }
                              className="shrink-0"
                            >
                              {!owned
                                ? '未獲得'
                                : !isCompatible
                                  ? `🔒 ${exclusiveLabel ?? '專屬'}`
                                  : isEquipped
                                    ? '✓ 卸下'
                                    : '穿戴'}
                            </PaperButton>
                          </div>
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
            <div className="space-y-3.5" data-testid="codex-panel">
              {/* Collection Summary & Set Showcase */}
              <div className="craft-order-slip space-y-2.5 p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-black text-[#4A3525] tabular-nums">
                    <CraftIcon assetKey="ui_btn_recipe" alt="造型圖鑑" className="h-5 w-5" />
                    <span>
                      造型圖鑑收藏：{knownOwnedCount} / {COSMETIC_ITEMS.length}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(['ALL', 'SSR', 'SR', 'R', 'N'] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => {
                          audioManager.playSfx('sfx_ui_click');
                          setCodexRarityFilter(r);
                        }}
                        className={`craft-tab-btn craft-focus-ring px-3 py-1 text-xs ${
                          codexRarityFilter === r ? 'craft-tab-btn-active' : ''
                        }`}
                      >
                        {r === 'ALL' ? '全部' : r}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Sets */}
                <div className="space-y-1.5">
                  {COSMETIC_SETS.map((setCfg) => {
                    const ownedInSet = setCfg.itemIds.filter((id) => ownedCosmeticSet.has(id)).length;
                    const completed = ownedInSet >= setCfg.itemIds.length;
                    return (
                      <div
                        key={setCfg.id}
                        className="craft-card-washi-inset flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                      >
                        <div className="text-xs">
                          <span className="font-black text-[#4A3525] tabular-nums">
                            套裝「{setCfg.name}」（{ownedInSet}/{setCfg.itemIds.length}）
                          </span>
                          <span className="ml-2 font-bold text-[#75563E]">
                            稱號：{setCfg.titleReward}（純展示）
                          </span>
                        </div>
                        <StampBadge tone={completed ? 'jade' : 'wood'}>
                          {completed ? '✓ 已解鎖稱號' : '收集中'}
                        </StampBadge>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Codex Entries */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {codexItems.map((item) => {
                  const owned = ownedCosmeticSet.has(item.id);
                  const stamp = gacha.firstObtainedSeason[item.id];
                  const clue = item.loreClueId ? LORE_CLUES_BY_ID[item.loreClueId] : null;
                  return (
                    <div
                      key={item.id}
                      className={`craft-lazy-card p-3 text-xs ${
                        owned ? 'craft-card-washi' : 'craft-card-washi-inset'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-[#7A4E2D]/55 bg-[#FFF9ED] p-1">
                          <img
                            src={getCosmeticThumbPath(item.assetPath)}
                            alt={item.name}
                            onError={(e) => {
                              if (e.currentTarget.src !== item.assetPath) {
                                e.currentTarget.src = item.assetPath;
                              }
                            }}
                            decoding="async"
                            draggable={false}
                            className={`h-10 w-10 object-contain ${owned ? '' : 'opacity-40'}`}
                          />
                          {!owned && (
                            <span
                              aria-hidden="true"
                              className="absolute -right-1 -bottom-1 flex h-5 w-5 items-center justify-center rounded-full border border-[#5C3820] bg-[#EFE2CE]"
                            >
                              <CraftIcon assetKey="ui_lock" alt="未解鎖" className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 font-black">
                            <span className="text-sm text-[#4A3525]">{item.name}</span>
                            <StampBadge tone={RARITY_STAMP_TONE[item.rarity]}>
                              {item.rarity}
                            </StampBadge>
                            {owned && stamp === 'legacy' && (
                              <StampBadge tone="gold">開店元老</StampBadge>
                            )}
                            {owned && stamp && stamp !== 'legacy' && (
                              <StampBadge tone="jade" className="tabular-nums">
                                {stamp} 首發
                              </StampBadge>
                            )}
                          </div>
                          <p className="mt-1 text-xs font-bold leading-snug text-[#75563E]">
                            {owned ? item.flavorText : `取得途徑：${getItemAcquisitionHint(item)}`}
                          </p>
                          {owned && clue && (
                            <div className="mt-1.5 rounded-lg border border-[#C89B6E]/60 bg-[#FFF3C4] px-2 py-1 text-xs font-black text-[#5C3820]">
                              🔎 伏筆：{clue.title}
                            </div>
                          )}
                          {owned && item.loreEntry && (
                            <div className="craft-card-washi-inset mt-1.5 space-y-0.5 p-2 text-xs leading-snug text-[#4A3525]">
                              <p>{item.loreEntry.painPoint}</p>
                              <p>{item.loreEntry.xianxiaTwist}</p>
                              <p>{item.loreEntry.facepalm}</p>
                              <p className="font-black text-[#5C3820]">
                                {item.loreEntry.warmEnding}
                              </p>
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
                    className="craft-card-washi-inset craft-lazy-card flex items-center gap-2.5 p-3 text-xs"
                  >
                    <CraftIcon assetKey="ui_btn_wardrobe" alt="已絕版紀念造型" className="h-9 w-9" />
                    <div>
                      <div className="text-sm font-black text-[#4A3525]">已絕版紀念造型</div>
                      <div className="text-xs font-bold text-[#75563E]">
                        編號：{legacyId}（保留收藏紀錄）
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ==================== TAB 4: SHOP RENOVATIONS ==================== */}
          {tab === 'reno' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {SHOP_RENOVATIONS.map((reno) => {
                const lv = shopRenovations[reno.id] ?? 0;
                const cost = getRenovationCost(reno.id, lv);
                const maxed = lv >= reno.maxLevel;
                return (
                  <div
                    key={reno.id}
                    className="craft-card-washi craft-lazy-card flex flex-col justify-between gap-2.5 p-3.5 text-xs"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-black text-[#4A3525]">
                          {reno.iconEmoji} {reno.name}
                        </span>
                        <StampBadge tone={maxed ? 'jade' : 'wood'} className="tabular-nums">
                          Lv.{lv}/{reno.maxLevel}
                        </StampBadge>
                      </div>
                      <p className="mt-1.5 text-xs font-bold leading-snug text-[#75563E]">
                        {reno.description}
                      </p>
                    </div>
                    <PaperButton
                      size="md"
                      variant={maxed ? 'jade' : 'gold'}
                      disabled={maxed || shopGold < cost}
                      onClick={() => upgradeRenovation(reno.id)}
                      className="w-full tabular-nums"
                    >
                      {!maxed && <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-4 w-4" />}
                      <span>{maxed ? '✓ 已滿級' : `裝修升級 ${cost} 金幣`}</span>
                    </PaperButton>
                  </div>
                );
              })}
            </div>
          )}

          {/* ==================== TAB 5: SEASON & TIER ==================== */}
          {tab === 'tier' && (
            <div className="space-y-3">
              <div data-testid="season-status-card" className="craft-order-slip p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-black text-[#4A3525]">
                    <CraftIcon assetKey="ui_day_plaque" alt="賽季檔位" className="h-5 w-5" />
                    <span>
                      {seasonLabel} ·{' '}
                      {bandCfg ? `${bandCfg.name}（${bandCfg.shortName}）` : '尚未登記檔位'}
                    </span>
                  </div>
                  <StampBadge tone="wood" className="tabular-nums">
                    {bandCfg ? `🔒 本季鎖定 · 剩 ${daysLeft} 天` : '待選檔'}
                  </StampBadge>
                </div>
                {bandCfg && (
                  <p className="mt-1.5 text-xs font-bold text-[#75563E] tabular-nums">
                    {bandCfg.tierRangeLabel} · 本季通關 {season.seasonStats.daysCleared} 天 · 已打{' '}
                    {season.seasonStats.runsPlayed} 局
                  </p>
                )}
                <p className="mt-1 text-xs font-bold text-[#4A3525]/90">
                  {midDayLocked
                    ? '今日營業中僅可查看階級，下一天開局前可於區間內切換。'
                    : '一天開始前可在所屬檔位區間內自由切換階級。'}
                </p>
              </div>

              <div
                data-testid="weekend-special-card"
                data-is-weekend={weekend.isWeekend ? 'true' : 'false'}
                className={`p-3.5 text-xs ${
                  weekend.isWeekend ? 'craft-order-slip craft-order-slip-ready' : 'craft-card-washi'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-black text-[#4A3525]">
                    <CraftIcon assetKey="ui_stamp_deliver" alt="週末模式" className="h-5 w-5" />
                    <span>
                      {weekend.dayLabel} · {weekend.modeLabel}
                    </span>
                  </div>
                  <StampBadge tone={weekendRankedOpen ? 'jade' : 'wood'}>
                    {weekendRankedOpen ? '週末排位：已開放介面' : '週末排位：新手檔不開'}
                  </StampBadge>
                </div>
                <p className="mt-1.5 text-xs font-bold text-[#75563E]">{weekend.notice}</p>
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
                        onClick={() => {
                          audioManager.playSfx('sfx_ui_click');
                          selectDifficultyTier(tier.tier);
                        }}
                        className={`craft-press craft-focus-ring flex min-h-[56px] w-full cursor-pointer items-center justify-between gap-3 p-3.5 text-left text-xs disabled:cursor-not-allowed disabled:opacity-75 ${
                          selected ? 'craft-order-slip craft-order-slip-ready' : 'craft-card-washi'
                        }`}
                      >
                        <div>
                          <div className="text-sm font-black text-[#4A3525] tabular-nums">
                            第 {tier.tier} 階 · {tier.title}
                          </div>
                          <div className="mt-0.5 text-xs font-bold text-[#75563E]">
                            {tier.description}
                          </div>
                        </div>
                        <StampBadge tone={selected ? 'vermilion' : 'wood'} className="shrink-0">
                          {selected ? '✓ 使用中' : midDayLocked ? '營業中' : '切換'}
                        </StampBadge>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </ModalFrame>

      {/* ==================== PROBABILITY DISCLOSURE OVERLAY (§4.2, §9-3) ==================== */}
      <ModalFrame
        id="gacha-disclosure"
        open={showDisclosure}
        onClose={() => setShowDisclosure(false)}
        dialogTestId="gacha-disclosure-modal"
        closeButtonTestId="gacha-disclosure-close"
        title="機緣機率與保底公開揭露"
        subtitle={`${selectedPool.name} · 當前檔位：${
          bandCfg ? `${bandCfg.shortName}（${bandCfg.name}）` : '尚未登記'
        }`}
        maxWidthClass="max-w-xl"
        headerIcon={
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1 shadow-[0_2px_0_#3A200F]">
            <CraftIcon assetKey="ui_clipboard" alt="機率揭露" className="h-8 w-8" />
          </div>
        }
      >
        <div className="space-y-3.5 text-xs">
          {/* 3-Band Rate Table (100% dynamically generated from GACHA_TUNING) */}
          <div className="craft-card-washi overflow-x-auto">
            <table className="w-full border-collapse text-center tabular-nums">
              <thead>
                <tr className="border-b-2 border-[#7A4E2D] bg-[#EFE1CA] text-xs font-black text-[#5C3820]">
                  <th className="px-2.5 py-2 text-left">檔位</th>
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
                      className={`border-b border-[#7A4E2D]/25 last:border-b-0 ${
                        isMine ? 'bg-[#FFF3C4] font-black' : 'bg-[#FFF9ED]'
                      }`}
                    >
                      <td className="whitespace-nowrap px-2.5 py-2 text-left">
                        <span>{cfg.shortName}</span>
                        {isMine && (
                          <StampBadge tone="vermilion" className="ml-1.5">
                            本檔
                          </StampBadge>
                        )}
                      </td>
                      <td className="px-1.5 py-2">{row.rates.N}%</td>
                      <td className="px-1.5 py-2">{row.rates.R}%</td>
                      <td className="px-1.5 py-2">{row.rates.SR}%</td>
                      <td className="px-1.5 py-2 font-black text-[#C83F2D]">{row.rates.SSR}%</td>
                      <td className="px-1.5 py-2">{row.srPity} 抽</td>
                      <td className="px-1.5 py-2">{row.ssrPity} 抽</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Current Pity Progress & Rules */}
          <div className="craft-order-slip space-y-1.5 p-3.5 leading-relaxed">
            <div className="font-black text-[#4A3525]">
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
            <div className="font-bold text-[#75563E]">
              • {GACHA_WORLDVIEW_COPY.bandExplanation}
            </div>
            <div className="font-bold text-[#75563E]">
              • {GACHA_WORLDVIEW_COPY.noArbitrageNotice}
            </div>
          </div>
        </div>
      </ModalFrame>
    </>
  );
}
