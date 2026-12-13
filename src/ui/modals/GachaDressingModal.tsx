import { useEffect, useState } from 'react';
import { Calendar, Lock, Sparkles } from 'lucide-react';
import {
  COSMETIC_ITEMS,
  DIFFICULTY_TIERS,
  NOVICE_TUTORIAL_LICENSE_META,
  SHOP_RENOVATIONS,
  getDifficultyBracket,
  getRenovationCost,
} from '../../data';
import { canSwitchBracket, getSeasonWindow, getWeekendStatus } from '../../engine';
import { useGameStore } from '../../store/useGameStore';

export function GachaDressingModal() {
  const showGachaDressing = useGameStore((s) => s.showGachaDressing);
  const gachaDefaultTab = useGameStore((s) => s.gachaDefaultTab);
  const gachaTickets = useGameStore((s) => s.gachaTickets);
  const ownedCosmeticIds = useGameStore((s) => s.ownedCosmeticIds);
  const characterLoadouts = useGameStore((s) => s.characterLoadouts);
  const lastGachaPull = useGameStore((s) => s.lastGachaPull);
  const shopGold = useGameStore((s) => s.shopGold);
  const shopRenovations = useGameStore((s) => s.shopRenovations);
  const selectedDifficultyTier = useGameStore((s) => s.selectedDifficultyTier);
  const season = useGameStore((s) => s.season);
  const difficultyBracket = useGameStore((s) => s.difficultyBracket);

  const setShowGachaDressing = useGameStore((s) => s.setShowGachaDressing);
  const pullGacha = useGameStore((s) => s.pullGacha);
  const equipCosmetic = useGameStore((s) => s.equipCosmetic);
  const upgradeRenovation = useGameStore((s) => s.upgradeRenovation);
  const selectDifficultyTier = useGameStore((s) => s.selectDifficultyTier);
  const openSeasonSelectIfExpired = useGameStore((s) => s.openSeasonSelectIfExpired);
  const setActionToast = useGameStore((s) => s.setActionToast);

  const [tab, setTab] = useState<'gacha' | 'reno' | 'tier'>(gachaDefaultTab);

  useEffect(() => {
    if (showGachaDressing) {
      setTab(gachaDefaultTab);
    }
  }, [showGachaDressing, gachaDefaultTab]);

  if (!showGachaDressing) return null;

  const boboEquipped = characterLoadouts['bobo']?.equipped ?? {};
  const bracketCfg = getDifficultyBracket(difficultyBracket);
  const seasonWindow = getSeasonWindow();
  const weekend = getWeekendStatus();
  const seasonCanReselect = canSwitchBracket(season);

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
            { id: 'tier', label: '⚡ 賽季與難度' },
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
            <div className="space-y-3">
              {/* Monthly Season Status Card */}
              <div
                data-testid="season-status-card"
                className="rounded-2xl border-2 border-[#4A3525] bg-[#FFF3C4] p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-black">
                    <Calendar className="h-4 w-4 text-[#8C522B]" />
                    <span>
                      {seasonWindow.label} · {bracketCfg.name}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#4A3525] bg-[#FFF8EE] px-2 py-0.5 text-xs font-black tabular-nums">
                    <Lock className="h-3 w-3" />
                    {seasonCanReselect ? '賽季已結算' : `本季鎖定 · 剩 ${seasonWindow.daysRemaining} 天`}
                  </span>
                </div>
                <p className="mt-1 text-xs font-bold text-[#8C5E35]">
                  可用階級：T{bracketCfg.minTier}–T{bracketCfg.maxTier}（同天可自由切換區間內階級）
                </p>
                {difficultyBracket === 'novice' && (
                  <p className="mt-1 rounded-xl border border-[#4A3525]/25 bg-[#FFF8EE]/85 px-2.5 py-1 text-xs font-bold text-[#2F6B3F]">
                    教學執照：{NOVICE_TUTORIAL_LICENSE_META.name}（{NOVICE_TUTORIAL_LICENSE_META.costDescription}）
                  </p>
                )}
                {seasonCanReselect && (
                  <button
                    type="button"
                    data-testid="season-reselect-btn"
                    onClick={() => openSeasonSelectIfExpired()}
                    className="mt-2 cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#F4B942] px-3 py-1.5 text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525]"
                  >
                    新賽季開張：重選本月檔位
                  </button>
                )}
              </div>

              {/* Weekend Special Entry Shell (Content in Task Pack 6) */}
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
                      {weekend.isWeekend
                        ? '週末公休特別玩法入口'
                        : `平日營業中（${weekend.dayLabel}）`}
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid="weekend-special-btn"
                    disabled={!weekend.isWeekend}
                    onClick={() => {
                      setActionToast('波波正在佈置公休攤位，週末特別玩法將於任務包 6 開張！');
                    }}
                    className="cursor-pointer rounded-xl border border-[#4A3525] bg-[#F4B942] px-3 py-1 text-xs font-black text-[#4A3525] disabled:cursor-not-allowed disabled:bg-[#E8D5BE] disabled:opacity-65"
                  >
                    {weekend.isWeekend ? '查看公休活動' : '週六、日開放'}
                  </button>
                </div>
                <p className="mt-1 text-xs text-[#4A3525]/85">{weekend.notice}</p>
              </div>

              {/* 8 Difficulty Tiers (gated by locked bracket range) */}
              <div className="space-y-2">
                {DIFFICULTY_TIERS.map((tier) => {
                  const inBracket =
                    tier.tier >= bracketCfg.minTier && tier.tier <= bracketCfg.maxTier;
                  const selected = tier.tier === selectedDifficultyTier;
                  return (
                    <button
                      key={tier.tier}
                      type="button"
                      data-testid={`tier-option-${tier.tier}`}
                      disabled={!inBracket}
                      onClick={() => selectDifficultyTier(tier.tier)}
                      className={`flex w-full cursor-pointer items-center justify-between rounded-2xl border-2 border-[#4A3525] p-3 text-left text-xs disabled:cursor-not-allowed disabled:opacity-45 ${
                        selected ? 'bg-[#FFF3C4]' : 'bg-[#F5E6D3]'
                      }`}
                    >
                      <div>
                        <div className="text-sm font-black tabular-nums">
                          T{tier.tier} · {tier.title}
                        </div>
                        <div className="text-xs text-[#4A3525]/85">{tier.description}</div>
                      </div>
                      <span className="shrink-0 rounded-lg border border-[#4A3525] bg-[#FFF8EE] px-2.5 py-1 text-xs font-black">
                        {!inBracket ? '非本季檔位' : selected ? '使用中' : '切換'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
