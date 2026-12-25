import { BookOpen } from 'lucide-react';
import {
  CHAPTERS,
  CHAPTERS_BY_ID,
  DARK_RECIPES,
  EPISODES_BY_ID,
  ITEMS,
  ITEMS_BY_ID,
  JOKERS,
  LICENSE_AXIS_LABELS,
  LORE_CLUES,
  getAssetEntry,
  shouldRenderRealAsset,
} from '../../data';
import { MAX_BUSINESS_DAYS, getChapterForBusinessDay, getNextBusinessDayToPlay } from '../../engine';
import { useGameStore } from '../../store/useGameStore';
import { useModalStack } from '../kit';

export function RecipeBookModal() {
  const showRecipeBook = useGameStore((s) => s.showRecipeBook);
  const discoveredItemIds = useGameStore((s) => s.discoveredItemIds);
  const narrativeProgress = useGameStore((s) => s.narrativeProgress);
  const setShowRecipeBook = useGameStore((s) => s.setShowRecipeBook);
  const watchStoryEpisode = useGameStore((s) => s.watchStoryEpisode);

  useModalStack('recipe-book', showRecipeBook, () => setShowRecipeBook(false));

  if (!showRecipeBook) return null;

  const teaItems = ITEMS.filter((i) => i.line === 'tea').sort((a, b) => a.level - b.level);
  const alchemyItems = ITEMS.filter((i) => i.line === 'alchemy').sort((a, b) => a.level - b.level);
  const currentChapter = getChapterForBusinessDay(getNextBusinessDayToPlay(narrativeProgress));
  const seenEpisodes = narrativeProgress.seenEpisodeIds
    .map((id) => EPISODES_BY_ID[id])
    .filter((ep): ep is NonNullable<typeof ep> => Boolean(ep));

  // Group all seen/unread episodes by chapter (+ weekend) without truncation so earlier skipped episodes always remain replayable
  const storyGroups: Array<{ key: string; label: string; episodes: typeof seenEpisodes }> = [];
  for (const ch of CHAPTERS) {
    const eps = seenEpisodes.filter((ep) => ep.chapterId === ch.id);
    if (eps.length > 0) {
      storyGroups.push({
        key: ch.id,
        label: `第 ${ch.index} 章「${ch.title}」`,
        episodes: eps,
      });
    }
  }
  const weekendEps = seenEpisodes.filter(
    (ep) => !ep.chapterId || !CHAPTERS_BY_ID[ep.chapterId]
  );
  if (weekendEps.length > 0) {
    storyGroups.push({
      key: 'weekend',
      label: '週末八卦與公休約會',
      episodes: weekendEps,
    });
  }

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
        style={{ maxHeight: 'calc(88dvh / var(--ui-scale, 1))' }}
        className="ui-modal-scale craft-hinoki-modal craft-washi-surface flex w-full max-w-2xl flex-col p-5"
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
          {/* Task Pack 7: Story Chapters & Lore Clue Review (Paper-slip style, no web table) */}
          <section data-testid="story-review-section" className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-black text-[#8C5E35]">
              <span>📜 劇情章節與伏筆回顧</span>
              <span className="tabular-nums">
                第 {currentChapter.index} 章「{currentChapter.title}」 · 進度 {narrativeProgress.lastBusinessDayCompleted}/{MAX_BUSINESS_DAYS}
              </span>
            </div>

            {narrativeProgress.deferredWeekendEpisodeIds.length > 0 && (
              <div className="rounded-xl border border-[#4A3525]/35 bg-[#FFF3C4]/80 px-3 py-1.5 text-xs font-bold text-[#6E4C32] tabular-nums">
                復刻池待補看週末故事：{narrativeProgress.deferredWeekendEpisodeIds.length} 集（次日或下個週末可補看）
              </div>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {LORE_CLUES.map((clue) => {
                const unlocked = narrativeProgress.unlockedClueIds.includes(clue.id);
                return (
                  <div
                    key={clue.id}
                    data-testid={`lore-clue-${clue.id}`}
                    className={`rounded-2xl border border-[#4A3525] p-2.5 text-xs ${
                      unlocked ? 'bg-[#FFF3C4]' : 'bg-[#EDE2D0]/75 opacity-85'
                    }`}
                  >
                    <div className="font-black">
                      {unlocked ? `🔎 ${clue.title}` : '🔒 ？？？'}
                    </div>
                    <p className="mt-1 leading-snug text-[#4A3525]/85">
                      {unlocked ? clue.fact : clue.hint ?? '繼續營業即可發現更多巷口線索。'}
                    </p>
                  </div>
                );
              })}
            </div>

            {storyGroups.length > 0 ? (
              <div className="space-y-2.5">
                {storyGroups.map((group) => (
                  <div key={group.key} className="space-y-1.5">
                    <div className="text-xs font-black text-[#6E4C32] tabular-nums">
                      {group.label}（{group.episodes.length} 集）
                    </div>
                    {group.episodes.map((ep) => {
                      const isSkipped = narrativeProgress.skippedEpisodeIds.includes(ep.id);
                      const ch = ep.chapterId ? CHAPTERS_BY_ID[ep.chapterId] : undefined;
                      return (
                        <div
                          key={ep.id}
                          data-testid={`story-replay-row-${ep.id}`}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[#4A3525] bg-[#F5E6D3] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate font-black">{ep.title}</span>
                              {isSkipped && (
                                <span
                                  data-testid={`story-unread-badge-${ep.id}`}
                                  className="shrink-0 rounded-full border border-[#4A3525] bg-[#F9D8E6] px-1.5 py-0.5 text-xs font-black text-[#4A3525]"
                                >
                                  未讀
                                </span>
                              )}
                            </div>
                            <div className="truncate text-xs font-bold text-[#6E4C32] tabular-nums">
                              {ch ? `第${ch.index}章` : ep.category === 'weekend_date' ? '公休約會' : '週末八卦'}
                              {ep.businessDay ? ` · B${ep.businessDay}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            data-testid={`story-replay-btn-${ep.id}`}
                            onClick={() => watchStoryEpisode(ep.id, { fromArchive: true })}
                            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#4A3525] bg-[#FFF8EE] px-2.5 py-1 text-xs font-black text-[#4A3525]"
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                            回看
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-[#4A3525]/30 bg-[#EDE2D0]/60 px-3 py-2 text-xs font-bold text-[#6E4C32]">
                尚未看完劇情集數，開始營業或週末逛市集即可收集故事紙籤。
              </div>
            )}
          </section>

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
