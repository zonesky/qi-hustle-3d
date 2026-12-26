import { useMemo, useState } from 'react';
import { audioManager } from '../../audio';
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
import {
  MAX_BUSINESS_DAYS,
  getChapterForBusinessDay,
  getNextBusinessDayToPlay,
} from '../../engine';
import { useGameStore } from '../../store/useGameStore';
import { CraftIcon, ModalFrame, PaperButton, StampBadge } from '../kit';

type RecipeBookTab = 'recipes' | 'jokers' | 'story';

const TEA_ITEMS = ITEMS.filter((i) => i.line === 'tea').sort((a, b) => a.level - b.level);
const ALCHEMY_ITEMS = ITEMS.filter((i) => i.line === 'alchemy').sort((a, b) => a.level - b.level);

export function RecipeBookModal() {
  const showRecipeBook = useGameStore((s) => s.showRecipeBook);
  if (!showRecipeBook) return null;
  return <RecipeBookModalContent />;
}

function RecipeBookModalContent() {
  const discoveredItemIds = useGameStore((s) => s.discoveredItemIds);
  const narrativeProgress = useGameStore((s) => s.narrativeProgress);
  const setShowRecipeBook = useGameStore((s) => s.setShowRecipeBook);
  const watchStoryEpisode = useGameStore((s) => s.watchStoryEpisode);

  const [activeTab, setActiveTab] = useState<RecipeBookTab>('recipes');

  const discoveredSet = useMemo(() => new Set(discoveredItemIds), [discoveredItemIds]);
  const unlockedClueSet = useMemo(
    () => new Set(narrativeProgress.unlockedClueIds),
    [narrativeProgress.unlockedClueIds]
  );
  const skippedEpisodeSet = useMemo(
    () => new Set(narrativeProgress.skippedEpisodeIds),
    [narrativeProgress.skippedEpisodeIds]
  );

  const currentChapter = useMemo(
    () => getChapterForBusinessDay(getNextBusinessDayToPlay(narrativeProgress)),
    [narrativeProgress]
  );

  const storyGroups = useMemo(() => {
    const seenEpisodes = narrativeProgress.seenEpisodeIds
      .map((id) => EPISODES_BY_ID[id])
      .filter((ep): ep is NonNullable<typeof ep> => Boolean(ep));

    const groups: Array<{ key: string; label: string; episodes: typeof seenEpisodes }> = [];
    for (const ch of CHAPTERS) {
      const eps = seenEpisodes.filter((ep) => ep.chapterId === ch.id);
      if (eps.length > 0) {
        groups.push({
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
      groups.push({
        key: 'weekend',
        label: '週末八卦與公休約會',
        episodes: weekendEps,
      });
    }
    return groups;
  }, [narrativeProgress.seenEpisodeIds]);

  const discoveredCount = useMemo(
    () => ITEMS.reduce((acc, item) => acc + (discoveredSet.has(item.id) ? 1 : 0), 0),
    [discoveredSet]
  );

  const tabs: Array<{ id: RecipeBookTab; label: string; assetKey: string; badge: string }> = [
    {
      id: 'recipes',
      label: '靈茶秘方',
      assetKey: 'ui_recipe_tea_icon',
      badge: `${discoveredCount}/${ITEMS.length}`,
    },
    {
      id: 'jokers',
      label: '鎮店法寶',
      assetKey: 'ui_joker_shelf',
      badge: `${JOKERS.length}`,
    },
    {
      id: 'story',
      label: '劇情伏筆',
      assetKey: 'ui_recipe_scroll',
      badge: `${narrativeProgress.seenEpisodeIds.length}集`,
    },
  ];

  const handleSelectTab = (tabId: RecipeBookTab) => {
    if (tabId === activeTab) return;
    audioManager.playSfx('sfx_ui_click');
    setActiveTab(tabId);
  };

  const renderItemCard = (item: (typeof ITEMS)[number]) => {
    const discovered = discoveredSet.has(item.id);
    const entry = getAssetEntry(item.assetKey);
    return (
      <div
        key={item.id}
        className={`flex items-center gap-2.5 p-2.5 text-xs ${
          discovered ? 'craft-card-washi' : 'craft-card-washi-inset opacity-85'
        }`}
      >
        <div
          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 p-1 ${
            discovered
              ? 'border-[#7A4E2D] bg-[#FFF9ED] shadow-[inset_0_1px_2px_rgba(74,53,37,0.14)]'
              : 'border-[#7A4E2D]/40 bg-[#EADCC6]'
          }`}
        >
          {discovered && shouldRenderRealAsset(entry) ? (
            <img
              src={entry.path}
              alt={item.name}
              draggable={false}
              className="h-9 w-9 object-contain"
            />
          ) : discovered ? (
            <span className="text-lg">{entry.fallbackEmoji}</span>
          ) : (
            <CraftIcon assetKey="ui_mystery_q" alt="未解鎖" className="h-7 w-7 opacity-80" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            <span className="rounded border border-[#7A4E2D]/55 bg-[#EFE1CA] px-1.5 py-0.5 text-xs font-black text-[#5C3820] tabular-nums">
              Lv.{item.level}
            </span>
            <span className="truncate text-sm font-black text-[#4A3525]">
              {discovered ? item.name : '未解鎖'}
            </span>
          </div>
          <div className="mt-1 text-xs font-bold text-[#75563E] tabular-nums">
            靈石 {item.baseScore} × {item.baseMult}
          </div>
        </div>
      </div>
    );
  };

  return (
    <ModalFrame
      id="recipe-book"
      open
      onClose={() => setShowRecipeBook(false)}
      dialogTestId="recipe-book-modal"
      title="靈茶與秘方圖鑑"
      subtitle={`第 ${currentChapter.index} 章「${currentChapter.title}」 · 營業進度 ${narrativeProgress.lastBusinessDayCompleted}/${MAX_BUSINESS_DAYS}`}
      maxWidthClass="max-w-3xl"
      bodyClassName="flex min-h-0 flex-col !overflow-hidden !p-0"
      headerIcon={
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1 shadow-[0_2px_0_#3A200F]">
          <CraftIcon assetKey="ui_btn_recipe" alt="靈茶圖鑑" className="h-9 w-9" />
        </div>
      }
      headerAccessory={
        <StampBadge tone="gold" className="hidden tabular-nums sm:inline-flex">
          收錄 {discoveredCount}/{ITEMS.length}
        </StampBadge>
      }
    >
      {/* Handcrafted Wooden Ledger Tab Strip */}
      <div
        role="tablist"
        aria-label="圖鑑分類"
        className="craft-tab-strip flex shrink-0 flex-nowrap gap-2 overflow-x-auto px-3.5 py-2.5 sm:flex-wrap sm:px-5"
      >
        {tabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`recipe-tab-${t.id}`}
              onClick={() => handleSelectTab(t.id)}
              className={`craft-tab-btn craft-focus-ring shrink-0 whitespace-nowrap px-3 py-1.5 text-xs sm:px-4 sm:text-sm ${
                active ? 'craft-tab-btn-active' : ''
              }`}
            >
              <CraftIcon assetKey={t.assetKey} alt={t.label} className="h-5 w-5" />
              <span>{t.label}</span>
              <span
                className={`rounded-md px-1.5 py-0.5 text-xs tabular-nums ${
                  active
                    ? 'bg-[#5C3820]/15 text-[#4A3525]'
                    : 'bg-[#7A4E2D]/12 text-[#75563E]'
                }`}
              >
                {t.badge}
              </span>
            </button>
          );
        })}
      </div>

      {/* Scrollable Washi Content Body (static washi lives on ModalFrame for zero-repaint scroll) */}
      <div className="craft-scroll-body flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
        {activeTab === 'recipes' && (
          <div className="space-y-4">
            <section>
              <div className="mb-2 flex items-center gap-1.5 text-sm font-black text-[#5C3820]">
                <CraftIcon assetKey="ui_recipe_tea_icon" alt="茶飲產線" className="h-5 w-5" />
                <span>茶飲產線</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                {TEA_ITEMS.map(renderItemCard)}
              </div>
            </section>

            <section>
              <div className="mb-2 flex items-center gap-1.5 text-sm font-black text-[#5C3820]">
                <CraftIcon assetKey="ui_recipe_alchemy_icon" alt="煉丹產線" className="h-5 w-5" />
                <span>煉丹產線</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                {ALCHEMY_ITEMS.map(renderItemCard)}
              </div>
            </section>

            <section>
              <div className="mb-2 flex items-center gap-1.5 text-sm font-black text-[#5C3820]">
                <CraftIcon assetKey="guide_dark_skull" alt="黑暗料理" className="h-5 w-5" />
                <span>跨產線黑暗料理（盤面點擊即可飲用發動）</span>
              </div>
              <div className="space-y-2">
                {DARK_RECIPES.map((rec) => {
                  const ingA = ITEMS_BY_ID[rec.ingredientA];
                  const ingB = ITEMS_BY_ID[rec.ingredientB];
                  const res = ITEMS_BY_ID[rec.resultItemId];
                  return (
                    <div
                      key={rec.id}
                      className="craft-order-slip flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-1.5 text-sm font-black text-[#4A3525]">
                        {ingA && (
                          <span className="inline-flex items-center gap-1">
                            <CraftIcon assetKey={ingA.assetKey} alt={ingA.name} className="h-6 w-6" />
                            <span>{ingA.name}</span>
                          </span>
                        )}
                        <span className="text-[#75563E]">+</span>
                        {ingB && (
                          <span className="inline-flex items-center gap-1">
                            <CraftIcon assetKey={ingB.assetKey} alt={ingB.name} className="h-6 w-6" />
                            <span>{ingB.name}</span>
                          </span>
                        )}
                        <span className="text-[#C83F2D]">➔</span>
                        {res && (
                          <span className="inline-flex items-center gap-1">
                            <CraftIcon assetKey={res.assetKey} alt={res.name} className="h-6 w-6" />
                            <span>{res.name}</span>
                          </span>
                        )}
                      </div>
                      <StampBadge tone="vermilion">技能：{rec.skillLabel}</StampBadge>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'jokers' && (
          <section>
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-sm font-black text-[#5C3820]">
                <CraftIcon assetKey="ui_joker_shelf" alt="鎮店法寶" className="h-5 w-5" />
                <span>鎮店法寶圖鑑（軸別與角色出處）</span>
              </div>
              <StampBadge tone="wood" className="tabular-nums">
                共 {JOKERS.length} 件法寶
              </StampBadge>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {JOKERS.map((joker) => {
                const entry = getAssetEntry(joker.assetKey);
                return (
                  <div
                    key={joker.id}
                    data-testid={`recipe-joker-${joker.id}`}
                    className="craft-card-washi flex items-start gap-2.5 p-3 text-xs"
                  >
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-[#7A4E2D] bg-[#FFF9ED] p-1">
                      {shouldRenderRealAsset(entry) ? (
                        <img
                          src={entry.path}
                          alt={joker.name}
                          draggable={false}
                          className="h-8 w-8 object-contain"
                        />
                      ) : (
                        <span className="text-base">{entry.fallbackEmoji}</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-black text-[#4A3525]">{joker.name}</span>
                        {joker.axes.length === 0 ? (
                          <StampBadge tone="wood">通用</StampBadge>
                        ) : (
                          joker.axes.map((ax) => (
                            <StampBadge key={ax} tone="gold">
                              {LICENSE_AXIS_LABELS[ax]}
                            </StampBadge>
                          ))
                        )}
                      </div>
                      {joker.loreRelation && (
                        <p className="craft-text-caption leading-snug text-[#75563E]">
                          {joker.loreRelation}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {activeTab === 'story' && (
          <section data-testid="story-review-section" className="space-y-3.5">
            <div className="craft-card-washi flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-sm font-black text-[#4A3525]">
                <CraftIcon assetKey="ui_recipe_scroll" alt="劇情卷軸" className="h-5 w-5" />
                <span>
                  第 {currentChapter.index} 章「{currentChapter.title}」
                </span>
              </div>
              <StampBadge tone="jade" className="tabular-nums">
                營業進度 {narrativeProgress.lastBusinessDayCompleted}/{MAX_BUSINESS_DAYS}
              </StampBadge>
            </div>

            {narrativeProgress.deferredWeekendEpisodeIds.length > 0 && (
              <div className="craft-order-slip px-3.5 py-2 text-xs font-bold text-[#5C3820] tabular-nums">
                復刻池待補看週末故事：{narrativeProgress.deferredWeekendEpisodeIds.length}{' '}
                集（次日或下個週末可補看）
              </div>
            )}

            <div>
              <div className="mb-2 text-sm font-black text-[#5C3820]">巷口伏筆線索</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {LORE_CLUES.map((clue) => {
                  const unlocked = unlockedClueSet.has(clue.id);
                  return (
                    <div
                      key={clue.id}
                      data-testid={`lore-clue-${clue.id}`}
                      className={`craft-lazy-card p-3 text-xs ${
                        unlocked ? 'craft-order-slip' : 'craft-card-washi-inset opacity-85'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-sm font-black text-[#4A3525]">
                        <CraftIcon
                          assetKey={unlocked ? 'ui_stamp_deliver' : 'ui_lock'}
                          alt={unlocked ? '已解鎖線索' : '未解鎖線索'}
                          className="h-4 w-4"
                        />
                        <span>{unlocked ? clue.title : '？？？'}</span>
                      </div>
                      <p className="mt-1.5 leading-snug text-[#75563E]">
                        {unlocked
                          ? clue.fact
                          : clue.hint ?? '繼續營業即可發現更多巷口線索。'}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            {storyGroups.length > 0 ? (
              <div className="space-y-3">
                {storyGroups.map((group) => (
                  <div key={group.key} className="space-y-2">
                    <div className="text-sm font-black text-[#5C3820] tabular-nums">
                      {group.label}（{group.episodes.length} 集）
                    </div>
                    {group.episodes.map((ep) => {
                      const isSkipped = skippedEpisodeSet.has(ep.id);
                      const ch = ep.chapterId ? CHAPTERS_BY_ID[ep.chapterId] : undefined;
                      return (
                        <div
                          key={ep.id}
                          data-testid={`story-replay-row-${ep.id}`}
                          className="craft-card-washi craft-lazy-card flex items-center justify-between gap-2.5 px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-sm font-black text-[#4A3525]">
                                {ep.title}
                              </span>
                              {isSkipped && (
                                <StampBadge
                                  tone="vermilion"
                                  className="shrink-0"
                                >
                                  <span data-testid={`story-unread-badge-${ep.id}`}>未讀</span>
                                </StampBadge>
                              )}
                            </div>
                            <div className="mt-0.5 truncate text-xs font-bold text-[#75563E] tabular-nums">
                              {ch
                                ? `第${ch.index}章`
                                : ep.category === 'weekend_date'
                                  ? '公休約會'
                                  : '週末八卦'}
                              {ep.businessDay ? ` · B${ep.businessDay}` : ''}
                            </div>
                          </div>
                          <PaperButton
                            size="sm"
                            variant="washi"
                            data-testid={`story-replay-btn-${ep.id}`}
                            onClick={() => watchStoryEpisode(ep.id, { fromArchive: true })}
                            className="shrink-0"
                          >
                            <CraftIcon assetKey="ui_recipe_scroll" alt="回看" className="h-4 w-4" />
                            <span>回看</span>
                          </PaperButton>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            ) : (
              <div className="craft-card-washi-inset px-3.5 py-3 text-xs font-bold text-[#75563E]">
                尚未看完劇情集數，開始營業或週末逛市集即可收集故事紙籤。
              </div>
            )}
          </section>
        )}
      </div>
    </ModalFrame>
  );
}
