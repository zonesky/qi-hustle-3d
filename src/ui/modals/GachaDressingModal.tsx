import { useState } from 'react';
import {
  COSMETIC_ITEMS,
  DIFFICULTY_TIERS,
  SHOP_RENOVATIONS,
  getRenovationCost,
} from '../../data';
import { useGameStore } from '../../store/useGameStore';

export function GachaDressingModal() {
  const showGachaDressing = useGameStore((s) => s.showGachaDressing);
  const gachaTickets = useGameStore((s) => s.gachaTickets);
  const ownedCosmeticIds = useGameStore((s) => s.ownedCosmeticIds);
  const characterLoadouts = useGameStore((s) => s.characterLoadouts);
  const lastGachaPull = useGameStore((s) => s.lastGachaPull);
  const shopGold = useGameStore((s) => s.shopGold);
  const shopRenovations = useGameStore((s) => s.shopRenovations);
  const unlockedDifficultyTier = useGameStore((s) => s.unlockedDifficultyTier);
  const selectedDifficultyTier = useGameStore((s) => s.selectedDifficultyTier);

  const setShowGachaDressing = useGameStore((s) => s.setShowGachaDressing);
  const pullGacha = useGameStore((s) => s.pullGacha);
  const equipCosmetic = useGameStore((s) => s.equipCosmetic);
  const upgradeRenovation = useGameStore((s) => s.upgradeRenovation);
  const selectDifficultyTier = useGameStore((s) => s.selectDifficultyTier);

  const [tab, setTab] = useState<'gacha' | 'reno' | 'tier'>('gacha');

  if (!showGachaDressing) return null;

  const boboEquipped = characterLoadouts['bobo']?.equipped ?? {};

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#362519]/50 p-3 backdrop-blur-[2px] sm:p-5">
      <div
        data-testid="gacha-modal"
        className="ui-modal-scale flex max-h-[90dvh] w-full max-w-2xl flex-col rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-5 text-[#4A3525] shadow-[0_10px_0_#4A3525]"
      >
        <div className="flex items-center justify-between border-b-2 border-[#4A3525]/20 pb-3">
          <div>
            <h2 className="text-lg font-black sm:text-xl">波波衣櫃與街角改裝</h2>
            <p className="text-xs font-bold text-[#8C5E35]">
              扭蛋券：{gachaTickets} 張 · 銅錢：{shopGold} 🪙
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowGachaDressing(false)}
            className="cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#F5E6D3] px-3 py-1 text-xs font-black"
          >
            關閉 ✕
          </button>
        </div>

        {/* Tabs */}
        <div className="mt-3 flex gap-2">
          {[
            { id: 'gacha', label: '🎁 紙娃娃扭蛋' },
            { id: 'reno', label: '🏮 茶舖裝修' },
            { id: 'tier', label: '⚡ 難度執照' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`cursor-pointer rounded-xl border-2 border-[#4A3525] px-3 py-1.5 text-xs font-black ${
                tab === t.id ? 'bg-[#F4B942]' : 'bg-[#F5E6D3]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="mt-3 flex-1 overflow-y-auto pr-1">
          {tab === 'gacha' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-[#4A3525] bg-[#FFF3C4] p-3">
                <span className="text-sm font-black">使用 1 張扭蛋券抽取波波限定配件</span>
                <button
                  type="button"
                  disabled={gachaTickets < 1}
                  onClick={pullGacha}
                  className="cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#E85D4A] px-4 py-1.5 text-xs font-black text-[#FFF8EE] shadow-[0_2px_0_#4A3525] disabled:opacity-45"
                >
                  轉動扭蛋！
                </button>
              </div>

              {lastGachaPull && (
                <div className="rounded-2xl border border-[#4A3525] bg-[#EFE3F7] p-2.5 text-xs font-bold">
                  🎉 抽到「{lastGachaPull.item.name}」（{lastGachaPull.item.rarity}）
                  {lastGachaPull.isDuplicate ? ` · 重複折現 +${lastGachaPull.refundCoins} 🪙` : ''}
                </div>
              )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {COSMETIC_ITEMS.map((item) => {
                  const owned = ownedCosmeticIds.includes(item.id);
                  const isEquipped = boboEquipped[item.slot] === item.id;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-2xl border border-[#4A3525]/40 bg-[#F5E6D3] p-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <img
                          src={item.assetPath}
                          alt={item.name}
                          className="h-9 w-9 rounded-lg border border-[#4A3525]/30 bg-[#FFF8EE] object-contain p-0.5"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                          }}
                        />
                        <div>
                          <div className="font-black">
                            {item.name} [{item.rarity}]
                          </div>
                          <div className="text-xs text-[#4A3525]/80">{item.flavorText}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!owned}
                        onClick={() =>
                          equipCosmetic('bobo', item.slot, isEquipped ? null : item.id)
                        }
                        className={`shrink-0 cursor-pointer rounded-lg border border-[#4A3525] px-2.5 py-1 text-xs font-black disabled:opacity-40 ${
                          isEquipped ? 'bg-[#8CD790]' : 'bg-[#FFF8EE]'
                        }`}
                      >
                        {!owned ? '未獲得' : isEquipped ? '已穿戴' : '裝備'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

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

          {tab === 'tier' && (
            <div className="space-y-2">
              {DIFFICULTY_TIERS.map((tier) => {
                const unlocked = tier.tier <= unlockedDifficultyTier;
                const selected = tier.tier === selectedDifficultyTier;
                return (
                  <button
                    key={tier.tier}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => selectDifficultyTier(tier.tier)}
                    className={`flex w-full cursor-pointer items-center justify-between rounded-2xl border-2 border-[#4A3525] p-3 text-left text-xs disabled:opacity-45 ${
                      selected ? 'bg-[#FFF3C4]' : 'bg-[#F5E6D3]'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-black">
                        T{tier.tier} · {tier.title}
                      </div>
                      <div className="text-xs text-[#4A3525]/85">{tier.description}</div>
                    </div>
                    <span className="rounded-lg border border-[#4A3525] bg-[#FFF8EE] px-2.5 py-1 text-xs font-black">
                      {!unlocked ? '未解鎖' : selected ? '使用中' : '切換'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
