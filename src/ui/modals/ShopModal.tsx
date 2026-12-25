import { audioManager } from '../../audio';
import {
  JOKERS_BY_ID,
  LICENSES_BY_ID,
  LICENSE_AXIS_LABELS,
  MAX_JOKER_SLOTS_CAP,
  SHOP_BOOSTERS,
  SLOT_UNLOCK_COST,
  getRecipeUpgradeCost,
  resolveLicenseModifiers,
} from '../../data';
import { getEffectiveJokerPrice, getEffectiveShopRerollCost } from '../../engine';
import { useGameStore } from '../../store/useGameStore';
import type { LicenseAxis } from '../../types/board';
import { CraftIcon, PaperButton } from '../kit';

const AXIS_STAMP_CLASS: Record<LicenseAxis, string> = {
  chain: 'craft-stamp-gold',
  cross: 'craft-stamp-vermilion',
  board: 'craft-stamp-jade',
  tempo: 'craft-stamp-wood',
};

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

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#2E1E13]/62 p-2.5 backdrop-blur-[2px] sm:p-5"
      style={{
        paddingTop: 'max(10px, env(safe-area-inset-top))',
        paddingBottom: 'max(10px, env(safe-area-inset-bottom))',
      }}
    >
      <div
        data-testid="shop-modal"
        className="ui-modal-scale craft-hinoki-modal flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden"
      >
        {/* Carved Hinoki Stall Header */}
        <div className="craft-hinoki-header flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/75 bg-[#FFF7E8] p-1 shadow-[0_2px_0_#3A200F]">
              <CraftIcon assetKey="npc_shopkeeper_cat" alt="夜市貓掌櫃" className="h-9 w-9" />
            </div>
            <div>
              <h2 className="text-lg font-black tracking-wide text-[#FFF7E8] sm:text-xl">
                夜市批發攤（Day {day} 補貨）
              </h2>
              <p className="text-xs font-bold text-[#F3D9B4]">法寶左加右乘、升級秘方、備戰明日！</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="craft-stamp craft-stamp-gold px-2.5 py-1 text-sm tabular-nums">
              <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-4 w-4" />
              <span>{shopGold}</span>
            </span>
            <PaperButton
              size="sm"
              variant="washi"
              disabled={shopGold < rerollCost}
              onClick={() => rerollShop()}
              className="tabular-nums"
            >
              <CraftIcon assetKey="ui_shop_reroll" alt="換一批" className="h-4 w-4" />
              <span>換一批 ({rerollCost === 0 ? '免費' : rerollCost})</span>
            </PaperButton>
          </div>
        </div>

        {/* Scrollable Washi Content */}
        <div className="craft-washi-surface flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Jokers on Sale */}
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-black text-[#75563E]">
              <span className="craft-stamp craft-stamp-wood">鎮店法寶上架區</span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {shopOfferings.length === 0 ? (
                <div className="craft-card-washi-inset col-span-full p-3 text-center text-xs font-bold text-[#75563E]">
                  本輪法寶已售罄，可點「換一批」進貨。
                </div>
              ) : (
                shopOfferings.map((jId) => {
                  const jDef = JOKERS_BY_ID[jId];
                  if (!jDef) return null;
                  const effectivePrice = getEffectiveJokerPrice(jDef.costGold, mods);
                  const canAfford = shopGold >= effectivePrice && jokers.length < maxJokerSlots;
                  const isAxisMatch =
                    shopGuaranteedJokerId === jId ||
                    Boolean(activeLicenseAxis && jDef.axes.includes(activeLicenseAxis));
                  return (
                    <div
                      key={jId}
                      data-testid={`shop-joker-card-${jId}`}
                      className="craft-card-washi flex flex-col justify-between gap-2 p-3"
                    >
                      <div className="space-y-1.5">
                        {isAxisMatch && (
                          <div className="flex items-center">
                            <span
                              data-testid="shop-axis-match-badge"
                              className="craft-stamp craft-stamp-vermilion"
                            >
                              ★ 合你的執照
                            </span>
                          </div>
                        )}
                        <div className="flex items-start gap-2">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#7A4E2D]/45 bg-[#FFF9ED] p-1">
                            <CraftIcon assetKey={jDef.assetKey} alt={jDef.name} className="h-9 w-9" />
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-sm font-black text-[#4A3525]">{jDef.name}</div>
                            <div className="text-xs font-bold text-[#75563E]">
                              {jDef.rarity === 'rare' ? '稀有法寶' : '常見法寶'}
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {jDef.axes.length === 0 ? (
                            <span data-testid="joker-axis-badge" className="craft-stamp craft-stamp-wood">
                              通用
                            </span>
                          ) : (
                            jDef.axes.map((ax) => (
                              <span
                                key={ax}
                                data-testid="joker-axis-badge"
                                className={`craft-stamp ${AXIS_STAMP_CLASS[ax]}`}
                              >
                                {LICENSE_AXIS_LABELS[ax]}
                              </span>
                            ))
                          )}
                        </div>
                      </div>
                      <p className="text-xs leading-snug text-[#4A3525]/90">{jDef.description}</p>
                      <PaperButton
                        size="sm"
                        variant="gold"
                        disabled={!canAfford}
                        onClick={() => buyShopJoker(jId)}
                        className="w-full tabular-nums"
                      >
                        <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-3.5 w-3.5" />
                        <span>購買 {effectivePrice}</span>
                      </PaperButton>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Owned Jokers & Slot 5 Unlock */}
          <div className="craft-card-washi-inset p-3">
            <div className="mb-2 flex items-center justify-between text-xs font-black text-[#75563E]">
              <span>目前裝備法寶 ({jokers.length}/{maxJokerSlots})</span>
              {maxJokerSlots < MAX_JOKER_SLOTS_CAP && (
                <PaperButton
                  size="sm"
                  variant="gold"
                  disabled={shopGold < SLOT_UNLOCK_COST}
                  onClick={unlockFifthJokerSlot}
                  className="min-h-[28px] px-2.5 py-0.5 tabular-nums"
                >
                  ＋ 解鎖第 5 格 ({SLOT_UNLOCK_COST})
                </PaperButton>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {jokers.length === 0 ? (
                <span className="text-xs font-bold text-[#75563E]">尚未裝備法寶</span>
              ) : (
                jokers.map((jId, idx) => {
                  const jDef = JOKERS_BY_ID[jId];
                  if (!jDef) return null;
                  return (
                    <div
                      key={`${jId}-${idx}`}
                      className="craft-card-washi flex items-center gap-2 px-2.5 py-1 text-xs font-bold"
                    >
                      <span>{jDef.name}</span>
                      <button
                        type="button"
                        onClick={() => {
                          audioManager.playSfx('sfx_ui_click');
                          sellJoker(idx);
                        }}
                        className="craft-stamp craft-stamp-vermilion cursor-pointer tabular-nums"
                      >
                        賣 +{Math.max(1, Math.floor(jDef.costGold / 2))}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Recipe Upgrades & Tactical Boosters */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="craft-card-washi space-y-2 p-3">
              <div className="text-xs font-black text-[#75563E]">秘方進修（永久提升交單倍率）</div>
              <div className="flex items-center justify-between gap-2 text-xs font-bold">
                <span className="flex items-center gap-1.5">
                  <CraftIcon assetKey="ui_recipe_tea_icon" alt="茶飲" className="h-4 w-4" />
                  <span>茶飲秘方 Lv.{recipeLevels.tea ?? 1}</span>
                </span>
                <PaperButton
                  size="sm"
                  variant="jade"
                  disabled={shopGold < teaCost}
                  onClick={() => upgradeRecipe('tea')}
                  className="min-h-[30px] px-2.5 py-0.5 tabular-nums"
                >
                  升級 {teaCost}
                </PaperButton>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs font-bold">
                <span className="flex items-center gap-1.5">
                  <CraftIcon assetKey="ui_recipe_alchemy_icon" alt="煉丹" className="h-4 w-4" />
                  <span>煉丹秘方 Lv.{recipeLevels.alchemy ?? 1}</span>
                </span>
                <PaperButton
                  size="sm"
                  variant="jade"
                  disabled={shopGold < alchemyCost}
                  onClick={() => upgradeRecipe('alchemy')}
                  className="min-h-[30px] px-2.5 py-0.5 tabular-nums"
                >
                  升級 {alchemyCost}
                </PaperButton>
              </div>
            </div>

            <div className="craft-card-washi space-y-2 p-3">
              <div className="text-xs font-black text-[#75563E]">夜市戰術補給（明日生效）</div>
              {SHOP_BOOSTERS.map((b) => {
                const owned = pendingBoosters.includes(b.id);
                return (
                  <div key={b.id} className="flex items-center justify-between gap-2 text-xs font-bold">
                    <span className="truncate">
                      {b.name}（{b.shortEffect}）
                    </span>
                    <PaperButton
                      size="sm"
                      variant={owned ? 'washi' : 'gold'}
                      disabled={owned || shopGold < b.costGold}
                      onClick={() => buyShopBooster(b.id)}
                      className="min-h-[30px] shrink-0 px-2.5 py-0.5 tabular-nums"
                    >
                      {owned ? '已購' : `${b.costGold}`}
                    </PaperButton>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Hinoki Footer CTA */}
        <div className="craft-hinoki-footer flex justify-end border-t-2 border-[#C89B6E]/60 px-4 py-3 sm:px-5">
          <PaperButton
            size="lg"
            variant="jade"
            data-testid="shop-next-day-btn"
            onClick={() => proceedToNextDay()}
            className="w-full sm:w-auto sm:px-8"
          >
            開張 Day {day + 1} →
          </PaperButton>
        </div>
      </div>
    </div>
  );
}
