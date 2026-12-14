import { FlaskConical, LayoutGrid, Sparkles, TrendingUp, Zap } from 'lucide-react';
import { audioManager } from '../../audio';
import {
  JOKERS_BY_ID,
  LICENSES_BY_ID,
  LICENSE_AXIS_LABELS,
  MAX_JOKER_SLOTS_CAP,
  SHOP_BOOSTERS,
  SLOT_UNLOCK_COST,
  getAssetEntry,
  getRecipeUpgradeCost,
  resolveLicenseModifiers,
  shouldRenderRealAsset,
} from '../../data';
import { getEffectiveJokerPrice, getEffectiveShopRerollCost } from '../../engine';
import { useGameStore } from '../../store/useGameStore';
import type { LicenseAxis } from '../../types/board';

const AXIS_CHIP_BG: Record<LicenseAxis, string> = {
  chain: 'bg-[#FFE0B5]',
  cross: 'bg-[#E5D4F0]',
  board: 'bg-[#D6EAD0]',
  tempo: 'bg-[#CBE6F2]',
};

function AxisTinyIcon({ axis }: { axis: LicenseAxis }) {
  const cls = 'h-3 w-3 shrink-0';
  switch (axis) {
    case 'chain':
      return <Zap className={cls} />;
    case 'cross':
      return <FlaskConical className={cls} />;
    case 'board':
      return <LayoutGrid className={cls} />;
    case 'tempo':
      return <TrendingUp className={cls} />;
  }
}

export function ShopModal() {
  const phase = useGameStore((s) => s.phase);
  const day = useGameStore((s) => s.day);
  const starterId = useGameStore((s) => s.starterId);
  const licenseId = useGameStore((s) => s.licenseId);
  const shopGold = useGameStore((s) => s.shopGold);
  const shopOfferings = useGameStore((s) => s.shopOfferings);
  const shopGuaranteedJokerId = useGameStore((s) => s.shopGuaranteedJokerId);
  const shopRerollCount = useGameStore((s) => s.shopRerollCount);
  const jokers = useGameStore((s) => s.jokers);
  const maxJokerSlots = useGameStore((s) => s.maxJokerSlots);
  const recipeLevels = useGameStore((s) => s.recipeLevels);
  const pendingBoosters = useGameStore((s) => s.pendingBoosters);

  const buyShopJoker = useGameStore((s) => s.buyShopJoker);
  const sellJoker = useGameStore((s) => s.sellJoker);
  const upgradeRecipe = useGameStore((s) => s.upgradeRecipe);
  const buyShopBooster = useGameStore((s) => s.buyShopBooster);
  const unlockFifthJokerSlot = useGameStore((s) => s.unlockFifthJokerSlot);
  const rerollShop = useGameStore((s) => s.rerollShop);
  const proceedToNextDay = useGameStore((s) => s.proceedToNextDay);

  if (phase !== 'SHOP_PHASE') return null;

  const mods = resolveLicenseModifiers(licenseId, starterId);
  const activeLicenseAxis = licenseId ? (LICENSES_BY_ID[licenseId]?.axis ?? null) : null;
  const rerollCost = getEffectiveShopRerollCost(shopRerollCount, mods);
  const teaCost = getRecipeUpgradeCost('tea', recipeLevels.tea ?? 1);
  const alchemyCost = getRecipeUpgradeCost('alchemy', recipeLevels.alchemy ?? 1);
  const catEntry = getAssetEntry('npc_shopkeeper_cat');

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#362519]/50 p-3 backdrop-blur-[2px] sm:p-5">
      <div
        data-testid="shop-modal"
        className="ui-modal-scale flex max-h-[92dvh] w-full max-w-3xl flex-col rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-4 text-[#4A3525] shadow-[0_10px_0_#4A3525] sm:p-6"
      >
        {/* Shop Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#4A3525]/20 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#4A3525] bg-[#FFF3C4]">
              {shouldRenderRealAsset(catEntry) ? (
                <img src={catEntry.path} alt="夜市貓掌櫃" className="h-9 w-9 object-contain" />
              ) : (
                <span className="text-2xl">{catEntry.fallbackEmoji}</span>
              )}
            </div>
            <div>
              <h2 className="text-lg font-black sm:text-xl">夜市批發攤（Day {day} 補貨）</h2>
              <p className="text-xs font-bold text-[#8C5E35]">法寶左加右乘、升級秘方、備戰明日！</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="rounded-xl border-2 border-[#4A3525] bg-[#FFF3C4] px-3 py-1 text-sm font-black tabular-nums">
              🪙 {shopGold}
            </span>
            <button
              type="button"
              onClick={() => {
                audioManager.playSfx('sfx_ui_click');
                rerollShop();
              }}
              disabled={shopGold < rerollCost}
              className="cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#A8D8EA] px-3 py-1 text-xs font-black tabular-nums shadow-[0_2px_0_#4A3525] disabled:opacity-45"
            >
              🔄 換一批 ({rerollCost === 0 ? '免費' : `${rerollCost}🪙`})
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="mt-3 flex-1 space-y-4 overflow-y-auto pr-1">
          {/* Jokers on Sale */}
          <div>
            <div className="mb-1.5 text-xs font-black text-[#8C5E35]">鎮店法寶上架區</div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {shopOfferings.length === 0 ? (
                <div className="col-span-full rounded-2xl border border-[#4A3525]/30 bg-[#F5E6D3] p-3 text-center text-xs font-bold">
                  本輪法寶已售罄，可點「換一批」進貨。
                </div>
              ) : (
                shopOfferings.map((jId) => {
                  const jDef = JOKERS_BY_ID[jId];
                  if (!jDef) return null;
                  const entry = getAssetEntry(jDef.assetKey);
                  const effectivePrice = getEffectiveJokerPrice(jDef.costGold, mods);
                  const canAfford = shopGold >= effectivePrice && jokers.length < maxJokerSlots;
                  const isAxisMatch =
                    shopGuaranteedJokerId === jId ||
                    Boolean(activeLicenseAxis && jDef.axes.includes(activeLicenseAxis));
                  return (
                    <div
                      key={jId}
                      data-testid={`shop-joker-card-${jId}`}
                      className="flex flex-col justify-between gap-2 rounded-2xl border-2 border-[#4A3525] bg-[#F5E6D3] p-3"
                    >
                      <div className="space-y-1.5">
                        {isAxisMatch && (
                          <div className="flex items-center">
                            <span
                              data-testid="shop-axis-match-badge"
                              className="inline-flex items-center gap-1 rounded-full border border-[#4A3525] bg-[#FFF3C4] px-2 py-0.5 text-xs font-black text-[#4A3525] shadow-[0_1px_0_#4A3525]"
                            >
                              <Sparkles className="h-3 w-3 shrink-0 text-[#B86A1E]" />
                              <span>合你的執照</span>
                            </span>
                          </div>
                        )}
                        <div className="flex items-start gap-2">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#4A3525]/35 bg-[#FFF8EE]">
                            {shouldRenderRealAsset(entry) ? (
                              <img src={entry.path} alt={jDef.name} className="h-9 w-9 object-contain" />
                            ) : (
                              <span className="text-xl">{entry.fallbackEmoji}</span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-sm font-black">{jDef.name}</div>
                            <div className="text-xs font-bold text-[#8C5E35]">
                              {jDef.rarity === 'rare' ? '稀有' : '常見'}
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {jDef.axes.length === 0 ? (
                            <span
                              data-testid="joker-axis-badge"
                              className="inline-flex items-center rounded-full border border-[#4A3525] bg-[#FFF8EE] px-2 py-0.5 text-xs font-black text-[#4A3525]"
                            >
                              通用
                            </span>
                          ) : (
                            jDef.axes.map((ax) => (
                              <span
                                key={ax}
                                data-testid="joker-axis-badge"
                                className={`inline-flex items-center gap-0.5 rounded-full border border-[#4A3525] px-2 py-0.5 text-xs font-black text-[#4A3525] ${AXIS_CHIP_BG[ax]}`}
                              >
                                <AxisTinyIcon axis={ax} />
                                <span>{LICENSE_AXIS_LABELS[ax]}</span>
                              </span>
                            ))
                          )}
                        </div>
                      </div>
                      <p className="text-xs leading-snug text-[#4A3525]/90">{jDef.description}</p>
                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => buyShopJoker(jId)}
                        className="w-full cursor-pointer rounded-xl border border-[#4A3525] bg-[#F4B942] py-1.5 text-xs font-black tabular-nums shadow-[0_2px_0_#4A3525] disabled:opacity-45"
                      >
                        購買 {effectivePrice} 🪙
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Owned Jokers & Slot 5 Unlock */}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs font-black text-[#8C5E35]">
              <span>目前裝備法寶 ({jokers.length}/{maxJokerSlots})</span>
              {maxJokerSlots < MAX_JOKER_SLOTS_CAP && (
                <button
                  type="button"
                  disabled={shopGold < SLOT_UNLOCK_COST}
                  onClick={unlockFifthJokerSlot}
                  className="cursor-pointer rounded-lg border border-[#4A3525] bg-[#FFF3C4] px-2.5 py-0.5 text-xs font-black text-[#4A3525] disabled:opacity-45"
                >
                  ➕ 解鎖第 5 格 ({SLOT_UNLOCK_COST} 🪙)
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {jokers.length === 0 ? (
                <span className="text-xs font-bold text-[#4A3525]/65">尚未裝備法寶</span>
              ) : (
                jokers.map((jId, idx) => {
                  const jDef = JOKERS_BY_ID[jId];
                  if (!jDef) return null;
                  return (
                    <div
                      key={`${jId}-${idx}`}
                      className="flex items-center gap-2 rounded-xl border border-[#4A3525] bg-[#FFF3C4] px-2.5 py-1 text-xs font-bold"
                    >
                      <span>{jDef.name}</span>
                      <button
                        type="button"
                        onClick={() => sellJoker(idx)}
                        className="rounded-md border border-[#4A3525]/40 bg-[#F7A072] px-1.5 py-0.5 text-xs font-black tabular-nums"
                      >
                        賣 +{Math.max(1, Math.floor(jDef.costGold / 2))}🪙
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Recipe Upgrades & Tactical Boosters */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2 rounded-2xl border-2 border-[#4A3525]/35 bg-[#F5E6D3] p-3">
              <div className="text-xs font-black text-[#8C5E35]">秘方進修（永久提升交單倍率）</div>
              <div className="flex items-center justify-between gap-2 text-xs font-bold">
                <span>🧋 茶飲秘方 Lv.{recipeLevels.tea ?? 1}</span>
                <button
                  type="button"
                  disabled={shopGold < teaCost}
                  onClick={() => upgradeRecipe('tea')}
                  className="cursor-pointer rounded-lg border border-[#4A3525] bg-[#D8E8C8] px-2.5 py-1 text-xs font-black tabular-nums disabled:opacity-45"
                >
                  升級 {teaCost} 🪙
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs font-bold">
                <span>⚗️ 煉丹秘方 Lv.{recipeLevels.alchemy ?? 1}</span>
                <button
                  type="button"
                  disabled={shopGold < alchemyCost}
                  onClick={() => upgradeRecipe('alchemy')}
                  className="cursor-pointer rounded-lg border border-[#4A3525] bg-[#CFE8D5] px-2.5 py-1 text-xs font-black tabular-nums disabled:opacity-45"
                >
                  升級 {alchemyCost} 🪙
                </button>
              </div>
            </div>

            <div className="space-y-2 rounded-2xl border-2 border-[#4A3525]/35 bg-[#F5E6D3] p-3">
              <div className="text-xs font-black text-[#8C5E35]">夜市戰術補給（明日生效）</div>
              {SHOP_BOOSTERS.map((b) => {
                const owned = pendingBoosters.includes(b.id);
                return (
                  <div key={b.id} className="flex items-center justify-between gap-2 text-xs font-bold">
                    <span>
                      {b.emoji} {b.name}（{b.shortEffect}）
                    </span>
                    <button
                      type="button"
                      disabled={owned || shopGold < b.costGold}
                      onClick={() => buyShopBooster(b.id)}
                      className="cursor-pointer rounded-lg border border-[#4A3525] bg-[#FFF3C4] px-2.5 py-1 text-xs font-black tabular-nums disabled:opacity-45"
                    >
                      {owned ? '已購' : `${b.costGold} 🪙`}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Proceed Next Day */}
        <div className="mt-4 flex justify-end border-t-2 border-[#4A3525]/20 pt-3">
          <button
            type="button"
            data-testid="shop-next-day-btn"
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              proceedToNextDay();
            }}
            className="w-full cursor-pointer rounded-2xl border-2 border-[#4A3525] bg-[#8CD790] py-3 text-base font-black text-[#4A3525] shadow-[0_4px_0_#4A3525] transition-transform hover:scale-[1.01] active:translate-y-0.5 sm:w-auto sm:px-8"
          >
            開張 Day {day + 1} →
          </button>
        </div>
      </div>
    </div>
  );
}
