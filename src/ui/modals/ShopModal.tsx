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
import { CraftIcon, ModalFrame, PaperButton, StampBadge } from '../kit';

const AXIS_DUAL_META: Record<
  LicenseAxis,
  { tone: 'gold' | 'vermilion' | 'jade' | 'wood'; symbol: string }
> = {
  chain: { tone: 'gold', symbol: '◆' },
  cross: { tone: 'vermilion', symbol: '❖' },
  board: { tone: 'jade', symbol: '▣' },
  tempo: { tone: 'wood', symbol: '▲' },
};

const AWNING_SCALLOP_INDICES = Array.from({ length: 14 }, (_, i) => i);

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
  const slotsFull = jokers.length >= maxJokerSlots;

  return (
    <ModalFrame
      id="shop-modal"
      open={phase === 'SHOP_PHASE'}
      onClose={() => proceedToNextDay()}
      closeLabel="明日開張"
      disableBackdropClose
      title={`夜市批發攤（Day ${day} 補貨）`}
      subtitle="法寶左加右乘、升級秘方、備戰明日！"
      maxWidthClass="max-w-3xl"
      bodyClassName="flex min-h-0 flex-col !overflow-hidden !p-0"
      headerIcon={
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1 shadow-[0_2px_0_#3A200F]">
          <CraftIcon assetKey="npc_shopkeeper_cat" alt="夜市貓掌櫃" className="h-9 w-9" />
        </div>
      }
      headerAccessory={
        <div className="hidden items-center gap-2 sm:flex">
          <span
            aria-label={`目前金幣 ${shopGold}`}
            className="craft-stamp craft-stamp-gold flex min-h-[44px] items-center gap-1.5 px-3 py-1"
          >
            <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-5 w-5" />
            <span className="craft-text-number text-[#4A3525]">{shopGold}</span>
          </span>
          <PaperButton
            size="sm"
            variant="washi"
            disabled={shopGold < rerollCost}
            onClick={() => rerollShop()}
            className="tabular-nums text-sm"
          >
            <CraftIcon assetKey="ui_shop_reroll" alt="換一批" className="h-4 w-4" />
            <span>
              {shopGold < rerollCost ? '🔒 ' : ''}換一批 ({rerollCost === 0 ? '免費' : rerollCost})
            </span>
          </PaperButton>
        </div>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="craft-text-body flex items-center gap-1.5 text-[#5C3820]">
            <CraftIcon assetKey="ui_shop_cart" alt="夜市補貨" className="h-5 w-5" />
            <span>補完貨即可收攤，迎接 Day {day + 1}！</span>
          </div>
          <PaperButton
            size="lg"
            variant="jade"
            data-testid="shop-next-day-btn"
            onClick={() => proceedToNextDay()}
            className="w-full sm:w-auto sm:px-8"
          >
            <span>開張 Day {day + 1} →</span>
          </PaperButton>
        </div>
      }
    >
      <div data-testid="shop-modal" className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* Authentic Taiwanese Night-Market Scalloped Fabric Valance Awning Trim */}
        <div
          aria-hidden="true"
          className="relative shrink-0 overflow-hidden border-b-2 border-[#7A4E2D]/45 bg-[#F4E6D0] pb-2"
        >
          {/* Striped awning canvas top bar */}
          <div
            className="h-3.5 w-full border-b border-[#5C3820]/40"
            style={{
              backgroundImage:
                'repeating-linear-gradient(90deg, #C83E2B 0 28px, #FFF6E6 28px 56px)',
            }}
          />
          {/* Scalloped fabric fringe tabs */}
          <div className="flex w-full">
            {AWNING_SCALLOP_INDICES.map((i) => (
              <div
                key={i}
                className={`h-3 flex-1 rounded-b-full border-x border-b border-[#5C3820]/55 shadow-[0_2px_3px_rgba(74,53,37,0.22)] ${
                  i % 2 === 0
                    ? 'bg-gradient-to-b from-[#D94B38] to-[#B53524]'
                    : 'bg-gradient-to-b from-[#FFF9ED] to-[#EDD9BA]'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Mobile Stall Purse & Reroll Bar (keeps header title crisp on narrow 360px screens) */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#C89B6E]/55 bg-[#EFE2CE]/80 px-3.5 py-2 sm:hidden">
          <span
            aria-label={`目前金幣 ${shopGold}`}
            className="craft-stamp craft-stamp-gold flex min-h-[44px] items-center gap-1.5 px-3 py-1"
          >
            <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-5 w-5" />
            <span className="craft-text-number text-[#4A3525]">{shopGold}</span>
          </span>
          <PaperButton
            size="sm"
            variant="washi"
            disabled={shopGold < rerollCost}
            onClick={() => rerollShop()}
            className="tabular-nums text-sm"
          >
            <CraftIcon assetKey="ui_shop_reroll" alt="換一批" className="h-4 w-4" />
            <span>
              {shopGold < rerollCost ? '🔒 ' : ''}換一批 ({rerollCost === 0 ? '免費' : rerollCost})
            </span>
          </PaperButton>
        </div>

        {/* Scrollable Washi Stall Counter */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Shelf 1: Jokers with Hanging Wooden Price Tags */}
          <section aria-label="鎮店法寶上架區">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <StampBadge tone="wood" className="px-2.5 py-1 text-sm">
                <CraftIcon assetKey="ui_joker_shelf" alt="法寶木架" className="h-4 w-4" />
                <span>鎮店法寶上架區</span>
              </StampBadge>
              <span className="craft-text-caption text-[#75563E]">
                ❖ 稀有 ／ ● 常見 ／ ★ 合執照
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {shopOfferings.length === 0 ? (
                <div className="craft-card-washi-inset craft-text-body col-span-full p-4 text-center text-[#75563E]">
                  本輪法寶已售罄，可點右上「換一批」進貨。
                </div>
              ) : (
                shopOfferings.map((jId) => {
                  const jDef = JOKERS_BY_ID[jId];
                  if (!jDef) return null;
                  const effectivePrice = getEffectiveJokerPrice(jDef.costGold, mods);
                  const hasGold = shopGold >= effectivePrice;
                  const canAfford = hasGold && !slotsFull;
                  const isRare = jDef.rarity === 'rare';
                  const isAxisMatch =
                    shopGuaranteedJokerId === jId ||
                    Boolean(activeLicenseAxis && jDef.axes.includes(activeLicenseAxis));

                  const affordLabel = slotsFull
                    ? '⊘ 槽滿'
                    : hasGold
                      ? '✓ 購買'
                      : '🔒 不足';

                  return (
                    <div
                      key={jId}
                      data-testid={`shop-joker-card-${jId}`}
                      className={`craft-card-washi relative flex flex-col justify-between gap-2.5 p-3.5 ${
                        isRare ? 'ring-2 ring-[#C87A2B]/65' : ''
                      }`}
                    >
                      {/* Hanging Carved Wooden Price Tag */}
                      <div
                        aria-label={`售價 ${effectivePrice} 金幣`}
                        className="craft-wood-tag absolute -top-2.5 right-2.5 flex items-center gap-1 px-2.5 py-1 shadow-[0_3px_0_#3A200F]"
                      >
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rounded-full bg-[#F4C453]/90"
                        />
                        <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-4 w-4" />
                        <span className="craft-text-number text-[#FFE9B8]">{effectivePrice}</span>
                      </div>

                      <div className="space-y-2 pt-2">
                        {/* Special Match Tag */}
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

                        <div className="flex items-start gap-2.5">
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-[#7A4E2D]/50 bg-[#FFF9ED] p-1">
                            <CraftIcon
                              assetKey={jDef.assetKey}
                              alt={jDef.name}
                              className="h-10 w-10"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-base font-black text-[#4A3525]">
                              {jDef.name}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              {/* Dual-coded Rarity Badge (Shape + Text) */}
                              <StampBadge tone={isRare ? 'gold' : 'wood'}>
                                {isRare ? '❖ 稀有法寶' : '● 常見法寶'}
                              </StampBadge>
                            </div>
                          </div>
                        </div>

                        {/* Dual-coded Axis Badges */}
                        <div className="flex flex-wrap gap-1.5">
                          {jDef.axes.length === 0 ? (
                            <span
                              data-testid="joker-axis-badge"
                              className="craft-stamp craft-stamp-wood"
                            >
                              ○ 通用
                            </span>
                          ) : (
                            jDef.axes.map((ax) => {
                              const meta = AXIS_DUAL_META[ax];
                              return (
                                <span
                                  key={ax}
                                  data-testid="joker-axis-badge"
                                  className={`craft-stamp craft-stamp-${meta.tone}`}
                                >
                                  {meta.symbol} {LICENSE_AXIS_LABELS[ax]}
                                </span>
                              );
                            })
                          )}
                        </div>
                      </div>

                      <p className="craft-text-body text-[#4A3525]/92">{jDef.description}</p>

                      <PaperButton
                        size="md"
                        variant={canAfford ? 'gold' : 'washi'}
                        disabled={!canAfford}
                        onClick={() => buyShopJoker(jId)}
                        className="w-full tabular-nums"
                      >
                        <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-4 w-4" />
                        <span>{affordLabel}</span>
                        <span className="craft-text-number">{effectivePrice}</span>
                      </PaperButton>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Owned Jokers & Slot 5 Unlock */}
          <section className="craft-card-washi-inset p-3.5" aria-label="目前裝備法寶">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="craft-text-label flex items-center gap-1.5 text-[#5C3820]">
                <span>目前裝備法寶</span>
                <span className="craft-text-number text-[#4A3525]">
                  {jokers.length}/{maxJokerSlots}
                </span>
              </div>
              {maxJokerSlots < MAX_JOKER_SLOTS_CAP && (
                <PaperButton
                  size="sm"
                  variant={shopGold >= SLOT_UNLOCK_COST ? 'gold' : 'washi'}
                  disabled={shopGold < SLOT_UNLOCK_COST}
                  onClick={unlockFifthJokerSlot}
                  className="text-sm tabular-nums"
                >
                  <span>
                    {shopGold >= SLOT_UNLOCK_COST ? '✓ ' : '🔒 '}解鎖第 5 格
                  </span>
                  <span className="craft-text-number">{SLOT_UNLOCK_COST}</span>
                </PaperButton>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {jokers.length === 0 ? (
                <span className="craft-text-body text-[#75563E]">尚未裝備法寶</span>
              ) : (
                jokers.map((jId, idx) => {
                  const jDef = JOKERS_BY_ID[jId];
                  if (!jDef) return null;
                  const sellValue = Math.max(1, Math.floor(jDef.costGold / 2));
                  return (
                    <div
                      key={`${jId}-${idx}`}
                      className="craft-card-washi flex items-center gap-2 px-3 py-1.5"
                    >
                      <CraftIcon assetKey={jDef.assetKey} alt={jDef.name} className="h-6 w-6" />
                      <span className="craft-text-label text-[#4A3525]">{jDef.name}</span>
                      <button
                        type="button"
                        onClick={() => {
                          audioManager.playSfx('sfx_ui_click');
                          sellJoker(idx);
                        }}
                        aria-label={`賣出 ${jDef.name} 獲得 ${sellValue} 金幣`}
                        className="craft-btn craft-btn-vermilion craft-press craft-focus-ring min-h-[44px] min-w-[44px] px-2.5 py-1 text-sm tabular-nums"
                      >
                        <CraftIcon assetKey="ui_shop_sell_bag" alt="賣出" className="h-4 w-4" />
                        <span>賣 +{sellValue}</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Recipe Upgrades & Tactical Boosters */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Recipe Upgrades */}
            <div className="craft-card-washi space-y-2.5 p-3.5">
              <div className="craft-text-label flex items-center gap-1.5 text-[#5C3820]">
                <CraftIcon assetKey="ui_recipe_scroll" alt="秘方" className="h-5 w-5" />
                <span>秘方進修（永久提升交單倍率）</span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="craft-text-body flex items-center gap-2 text-[#4A3525]">
                  <CraftIcon assetKey="ui_recipe_tea_icon" alt="茶飲" className="h-5 w-5" />
                  <span>茶飲秘方 Lv.{recipeLevels.tea ?? 1}</span>
                </span>
                <PaperButton
                  size="sm"
                  variant={shopGold >= teaCost ? 'jade' : 'washi'}
                  disabled={shopGold < teaCost}
                  onClick={() => upgradeRecipe('tea')}
                  className="shrink-0 text-sm tabular-nums"
                >
                  <span>{shopGold >= teaCost ? '✓ 升級' : '🔒 不足'}</span>
                  <span className="craft-text-number">{teaCost}</span>
                </PaperButton>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="craft-text-body flex items-center gap-2 text-[#4A3525]">
                  <CraftIcon assetKey="ui_recipe_alchemy_icon" alt="煉丹" className="h-5 w-5" />
                  <span>煉丹秘方 Lv.{recipeLevels.alchemy ?? 1}</span>
                </span>
                <PaperButton
                  size="sm"
                  variant={shopGold >= alchemyCost ? 'jade' : 'washi'}
                  disabled={shopGold < alchemyCost}
                  onClick={() => upgradeRecipe('alchemy')}
                  className="shrink-0 text-sm tabular-nums"
                >
                  <span>{shopGold >= alchemyCost ? '✓ 升級' : '🔒 不足'}</span>
                  <span className="craft-text-number">{alchemyCost}</span>
                </PaperButton>
              </div>
            </div>

            {/* Tactical Boosters */}
            <div className="craft-card-washi space-y-2.5 p-3.5">
              <div className="craft-text-label flex items-center gap-1.5 text-[#5C3820]">
                <CraftIcon assetKey="ui_fever_flame" alt="補給" className="h-5 w-5" />
                <span>夜市戰術補給（明日生效）</span>
              </div>

              {SHOP_BOOSTERS.map((b) => {
                const owned = pendingBoosters.includes(b.id);
                const canBuy = !owned && shopGold >= b.costGold;
                return (
                  <div key={b.id} className="flex items-center justify-between gap-2">
                    <span className="craft-text-body min-w-0 truncate text-[#4A3525]">
                      {b.name}（{b.shortEffect}）
                    </span>
                    <PaperButton
                      size="sm"
                      variant={owned ? 'washi' : canBuy ? 'gold' : 'washi'}
                      disabled={owned || !canBuy}
                      onClick={() => buyShopBooster(b.id)}
                      className="shrink-0 text-sm tabular-nums"
                    >
                      {owned ? (
                        <span>✓ 已購</span>
                      ) : (
                        <>
                          <span>{canBuy ? '✓' : '🔒'}</span>
                          <span className="craft-text-number">{b.costGold}</span>
                        </>
                      )}
                    </PaperButton>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}
