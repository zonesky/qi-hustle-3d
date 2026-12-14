import {
  DARK_RECIPES,
  ITEMS,
  ITEMS_BY_ID,
  JOKERS,
  LICENSE_AXIS_LABELS,
  getAssetEntry,
  shouldRenderRealAsset,
} from '../../data';
import { useGameStore } from '../../store/useGameStore';

export function RecipeBookModal() {
  const showRecipeBook = useGameStore((s) => s.showRecipeBook);
  const discoveredItemIds = useGameStore((s) => s.discoveredItemIds);
  const setShowRecipeBook = useGameStore((s) => s.setShowRecipeBook);

  if (!showRecipeBook) return null;

  const teaItems = ITEMS.filter((i) => i.line === 'tea').sort((a, b) => a.level - b.level);
  const alchemyItems = ITEMS.filter((i) => i.line === 'alchemy').sort((a, b) => a.level - b.level);

  const renderItemCard = (item: (typeof ITEMS)[number]) => {
    const discovered = discoveredItemIds.includes(item.id);
    const entry = getAssetEntry(item.assetKey);
    return (
      <div
        key={item.id}
        className={`flex items-center gap-2 rounded-2xl border border-[#4A3525] p-2 text-xs ${
          discovered ? 'bg-[#F5E6D3]' : 'bg-[#E8D5BE]/60 opacity-70'
        }`}
      >
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#4A3525]/35 bg-[#FFF8EE]">
          {discovered && shouldRenderRealAsset(entry) ? (
            <img src={entry.path} alt={item.name} className="h-8 w-8 object-contain" />
          ) : (
            <span className="text-lg">{discovered ? entry.fallbackEmoji : '❓'}</span>
          )}
        </div>
        <div className="min-w-0">
          <div className="truncate font-black">
            Lv.{item.level} {discovered ? item.name : '未解鎖'}
          </div>
          <div className="text-xs text-[#4A3525]/80 tabular-nums">
            靈石 {item.baseScore} × {item.baseMult}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#362519]/50 p-3 backdrop-blur-[2px] sm:p-5">
      <div
        data-testid="recipe-book-modal"
        className="ui-modal-scale flex max-h-[90dvh] w-full max-w-2xl flex-col rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-5 text-[#4A3525] shadow-[0_10px_0_#4A3525]"
      >
        <div className="flex items-center justify-between border-b-2 border-[#4A3525]/20 pb-3">
          <h2 className="text-lg font-black sm:text-xl">靈茶與黑暗秘方圖鑑</h2>
          <button
            type="button"
            onClick={() => setShowRecipeBook(false)}
            className="cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#F5E6D3] px-3 py-1 text-xs font-black"
          >
            關閉 ✕
          </button>
        </div>

        <div className="mt-3 flex-1 space-y-4 overflow-y-auto pr-1">
          <div>
            <div className="mb-1.5 text-xs font-black text-[#8C5E35]">🧋 茶飲產線</div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {teaItems.map(renderItemCard)}
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-xs font-black text-[#8C5E35]">⚗️ 煉丹產線</div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {alchemyItems.map(renderItemCard)}
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-xs font-black text-[#8C5E35]">🧪 跨產線黑暗料理（點擊可飲用發動技能）</div>
            <div className="space-y-2">
              {DARK_RECIPES.map((rec) => {
                const ingA = ITEMS_BY_ID[rec.ingredientA];
                const ingB = ITEMS_BY_ID[rec.ingredientB];
                const res = ITEMS_BY_ID[rec.resultItemId];
                return (
                  <div
                    key={rec.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#4A3525] bg-[#EFE3F7] p-2.5 text-xs"
                  >
                    <span className="font-black">
                      {ingA?.emoji} {ingA?.name} + {ingB?.emoji} {ingB?.name} ➔ {res?.emoji} {res?.name}
                    </span>
                    <span className="rounded-lg border border-[#4A3525]/40 bg-[#FFF8EE] px-2 py-0.5 font-bold">
                      技能：{rec.skillLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-xs font-black text-[#8C5E35]">🧧 鎮店法寶圖鑑（軸別與角色出處）</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {JOKERS.map((joker) => {
                const entry = getAssetEntry(joker.assetKey);
                return (
                  <div
                    key={joker.id}
                    data-testid={`recipe-joker-${joker.id}`}
                    className="flex items-start gap-2 rounded-2xl border border-[#4A3525] bg-[#F5E6D3] p-2.5 text-xs"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#4A3525]/35 bg-[#FFF8EE]">
                      {shouldRenderRealAsset(entry) ? (
                        <img src={entry.path} alt={joker.name} className="h-7 w-7 object-contain" />
                      ) : (
                        <span className="text-base">{entry.fallbackEmoji}</span>
                      )}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="font-black">{joker.name}</span>
                        {joker.axes.length === 0 ? (
                          <span className="rounded-full border border-[#4A3525] bg-[#FFF8EE] px-1.5 py-0.5 text-xs font-bold">
                            通用
                          </span>
                        ) : (
                          joker.axes.map((ax) => (
                            <span
                              key={ax}
                              className="rounded-full border border-[#4A3525] bg-[#FFF3C4] px-1.5 py-0.5 text-xs font-bold"
                            >
                              {LICENSE_AXIS_LABELS[ax]}
                            </span>
                          ))
                        )}
                      </div>
                      {joker.loreRelation && (
                        <p className="leading-snug text-[#4A3525]/85">{joker.loreRelation}</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
