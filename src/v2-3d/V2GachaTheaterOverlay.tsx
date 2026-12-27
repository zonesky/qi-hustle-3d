import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  V2_DUPLICATE_SHARD_REFUND,
  V2_GACHA_BASE_RATES,
  V2_SHARDS_PER_TICKET,
  V2_SR_HARD_PITY,
  V2_SSR_HARD_PITY,
  V2_SSR_SOFT_PITY_START,
  V2_UNIFIED_GACHA_POOL_NAME,
  V2_UNIFIED_GACHA_POOL_SUBTITLE,
  V2_UNIFIED_POOL_ITEMS,
  computeNextPullSsrRate,
  type V2GachaPullResult,
} from '../engine-v2';
import {
  COSMETIC_ITEMS_BY_ID,
  COSMETIC_SLOT_LABELS,
  getCosmeticThumbPath,
} from '../data/gacha';
import { getAssetEntry } from '../data';
import type { Rarity } from '../types/cosmetics';
import {
  buildGachaTheaterPlan,
  type GachaTheaterPlan,
} from '../scene/gachaTheater/director';
import type {
  GachaCameoCutIn,
  GachaTheaterPhase,
} from '../scene/gachaTheater/GachaTheaterController';
import { ModalFrame, PaperButton, StampBadge, useModalStack } from '../ui/kit';
import type { V2LayoutMode } from './v2CameraFraming';
import type { V2DioramaController } from './V2DioramaController';
import type { CommittedGachaPullResult, V2ProgressState } from './v2ProgressStore';

export interface V2GachaTheaterOverlayProps {
  open: boolean;
  onClose: () => void;
  layoutMode: V2LayoutMode;
  progress: V2ProgressState;
  controller: V2DioramaController | null;
  onCommitPull: (count: 1 | 10) => CommittedGachaPullResult;
  onGrantDevTickets: () => void;
  onOpenWardrobe: (focusItemId?: string) => void;
}

const RARITY_STYLES: Record<Rarity, { border: string; bg: string; badge: 'wood' | 'jade' | 'gold' | 'vermilion' }> = {
  N: { border: 'border-[#8a7562]', bg: 'bg-[#faf4ea]', badge: 'wood' },
  R: { border: 'border-[#2f7d5b]', bg: 'bg-[#ebf7f0]', badge: 'jade' },
  SR: { border: 'border-[#8a43b8]', bg: 'bg-[#f6ecfc]', badge: 'gold' },
  SSR: { border: 'border-[#d67d19]', bg: 'bg-[#fff3cf]', badge: 'vermilion' },
};

export function V2GachaTheaterOverlay({
  open,
  onClose,
  layoutMode,
  progress,
  controller,
  onCommitPull,
  onGrantDevTickets,
  onOpenWardrobe,
}: V2GachaTheaterOverlayProps) {
  const [mode, setMode] = useState<'lobby' | 'theater'>('lobby');
  const [activePullResult, setActivePullResult] = useState<V2GachaPullResult | null>(null);
  const [theaterPlan, setTheaterPlan] = useState<GachaTheaterPlan | null>(null);
  const [phase, setPhase] = useState<GachaTheaterPhase>('idle');
  const [chargeInfo, setChargeInfo] = useState<{
    charge: number;
    isPulling: boolean;
    hint: string | null;
  }>({ charge: 0, isPulling: false, hint: null });
  const [subtitle, setSubtitle] = useState<{ speaker: string | null; text: string } | null>(null);
  const [smash, setSmash] = useState<{ headline: string; seal: string } | null>(null);
  const [cameo, setCameo] = useState<GachaCameoCutIn | null>(null);
  const [flashOpacity, setFlashOpacity] = useState(0);
  const [focusedSlot, setFocusedSlot] = useState<number | null>(null);
  const [showRatesDetail, setShowRatesDetail] = useState(false);

  const controllerRef = useRef(controller);
  controllerRef.current = controller;

  const isCompactLandscape = layoutMode === 'landscape-compact';
  const isPortrait = layoutMode === 'portrait';

  const closeTheaterAndCleanup = useCallback(() => {
    controllerRef.current?.closeGachaTheater();
    setMode('lobby');
    setActivePullResult(null);
    setTheaterPlan(null);
    setPhase('idle');
    setSubtitle(null);
    setSmash(null);
    setCameo(null);
    setFlashOpacity(0);
    setFocusedSlot(null);
  }, []);

  // 當外部關閉彈窗或卸載時，確保單一 WebGLRenderer 徹底退出扭蛋劇場並還原茶舖
  useEffect(() => {
    if (!open) {
      closeTheaterAndCleanup();
    }
  }, [open, closeTheaterAndCleanup]);

  useEffect(() => {
    return () => {
      controllerRef.current?.closeGachaTheater();
    };
  }, []);

  const handleCloseAll = useCallback(() => {
    closeTheaterAndCleanup();
    onClose();
  }, [closeTheaterAndCleanup, onClose]);

  // 演出進行中按 Escape 先略過至結算，避免誤關錯過結果；結算後按 Escape 關閉
  useModalStack(
    'v2-gacha-theater-stage',
    open && mode === 'theater',
    useCallback(() => {
      if (phase !== 'settled') {
        controllerRef.current?.skipGachaTheater();
      } else {
        handleCloseAll();
      }
    }, [phase, handleCloseAll]),
  );

  const launchPull = useCallback(
    (count: 1 | 10) => {
      // 工程防呆 #1：先原子落盤至 v2ProgressStore，再啟動 3D 扭蛋演出
      const committed = onCommitPull(count);
      if (!committed.pullResult.ok || committed.pullResult.records.length === 0) {
        return;
      }

      const plan = buildGachaTheaterPlan([...committed.pullResult.records]);
      setActivePullResult(committed.pullResult);
      setTheaterPlan(plan);
      setPhase('idle');
      setChargeInfo({ charge: 0, isPulling: false, hint: null });
      setSubtitle(null);
      setSmash(null);
      setCameo(null);
      setFlashOpacity(0);
      setFocusedSlot(null);
      setMode('theater');

      const ctrl = controllerRef.current;
      if (ctrl) {
        ctrl.openGachaTheater(plan, {
          onPhaseChange: (nextPhase) => setPhase(nextPhase),
          onChargeChange: (info) => setChargeInfo(info),
          onSubtitleChange: (sub) => setSubtitle(sub),
          onSmashChange: (sm) => setSmash(sm),
          onCameoCutIn: (ci) => setCameo(ci),
          onFlashChange: (op) => setFlashOpacity(op),
          onSettled: () => {
            setPhase('settled');
            setFlashOpacity(0);
            setSmash(null);
            setCameo(null);
          },
        });
      } else {
        // 無 3D 控制器時安全降級直接顯示結算
        setPhase('settled');
      }
    },
    [onCommitPull],
  );

  const handleTriggerCrank = useCallback(() => {
    controllerRef.current?.triggerGachaTheaterCrank();
  }, []);

  const handleSkip = useCallback(() => {
    controllerRef.current?.skipGachaTheater();
  }, []);

  const handleHoverSlot = useCallback((idx: number | null) => {
    setFocusedSlot(idx);
    controllerRef.current?.focusGachaTheaterSlot(idx);
  }, []);

  const handleGoWardrobe = useCallback(
    (focusItemId?: string) => {
      closeTheaterAndCleanup();
      onClose();
      onOpenWardrobe(focusItemId);
    },
    [closeTheaterAndCleanup, onClose, onOpenWardrobe],
  );

  const ownedInPoolCount = useMemo(() => {
    const owned = new Set(progress.wardrobe.ownedCosmeticIds);
    return V2_UNIFIED_POOL_ITEMS.filter((i) => owned.has(i.id)).length;
  }, [progress.wardrobe.ownedCosmeticIds]);

  const featuredSsrItems = useMemo(() => {
    const owned = new Set(progress.wardrobe.ownedCosmeticIds);
    const ssrs = V2_UNIFIED_POOL_ITEMS.filter((i) => i.rarity === 'SSR');
    const sorted = [...ssrs].sort((a, b) => Number(owned.has(a.id)) - Number(owned.has(b.id)));
    return sorted.slice(0, 4);
  }, [progress.wardrobe.ownedCosmeticIds]);

  const gachaMachineIcon = getAssetEntry('prop_gacha_machine').path;
  const wardrobeIcon = getAssetEntry('ui_btn_wardrobe').path;

  const srRemain = Math.max(1, V2_SR_HARD_PITY - progress.gacha.pity.sinceSrPlus);
  const ssrRemain = Math.max(1, V2_SSR_HARD_PITY - progress.gacha.pity.sinceSsr);
  const nextSsrPct = Math.round(computeNextPullSsrRate(progress.gacha.pity.sinceSsr) * 100);
  const shardPct = Math.min(100, Math.round((progress.gacha.shards / V2_SHARDS_PER_TICKET) * 100));
  const shardsNeedForNext = Math.max(1, V2_SHARDS_PER_TICKET - progress.gacha.shards);

  if (!open) return null;

  // =========================================================================
  // Mode A：機緣販賣機大廳（手作和紙 ModalFrame，短高橫屏左右雙欄防裁切）
  // =========================================================================
  if (mode === 'lobby') {
    return (
      <ModalFrame
        id="v2-gacha-lobby"
        open={open}
        onClose={handleCloseAll}
        title={V2_UNIFIED_GACHA_POOL_NAME}
        subtitle={V2_UNIFIED_GACHA_POOL_SUBTITLE}
        maxWidthClass={isCompactLandscape ? 'max-w-4xl' : 'max-w-2xl'}
        dialogTestId="v2-gacha-lobby"
        closeButtonTestId="v2-gacha-lobby-close"
        bodyClassName={isCompactLandscape ? '!p-2.5' : '!p-3.5'}
        headerAccessory={
          <div className="flex items-center gap-1.5">
            {progress.devUnlockAll && (
              <button
                type="button"
                data-v2-action="gacha-dev-grant-10"
                onClick={onGrantDevTickets}
                className="v2-pill-btn !min-h-[44px] !min-w-[44px] !px-2.5 !text-[12px]"
              >
                測試 +10 券
              </button>
            )}
            <button
              type="button"
              data-v2-action="gacha-open-wardrobe"
              onClick={() => handleGoWardrobe()}
              className="v2-pill-btn !min-h-[44px] !min-w-[44px] gap-1 !px-2.5 !text-[12px]"
            >
              <img src={wardrobeIcon} alt="" className="h-4 w-4 object-contain" />
              <span>衣櫃</span>
            </button>
          </div>
        }
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <div className="v2-num text-[12px] font-extrabold text-[#5a3f2b]">
              已收錄 {ownedInPoolCount}/{V2_UNIFIED_POOL_ITEMS.length} 件・再 {ssrRemain} 抽必出 SSR
            </div>
            <div className="flex items-center gap-2">
              <PaperButton
                variant="gold"
                size="md"
                disabled={progress.gacha.tickets < 1}
                onClick={() => launchPull(1)}
                data-v2-action="gacha-pull-1"
                className="!min-h-[44px] !px-4 !text-[13px] !font-black"
              >
                單抽（1 券）
              </PaperButton>
              <PaperButton
                variant="vermilion"
                size="md"
                disabled={progress.gacha.tickets < 10}
                onClick={() => launchPull(10)}
                data-v2-action="gacha-pull-10"
                className="!min-h-[44px] !px-4 !text-[13px] !font-black"
              >
                十連齊飛（10 券）
              </PaperButton>
            </div>
          </div>
        }
      >
        <div className={isCompactLandscape ? 'grid grid-cols-2 gap-3' : 'flex flex-col gap-3'}>
          {/* 左／上：機台主視覺＋資源與保底儀表 */}
          <div className="flex flex-col gap-2">
            <div className="v2-wood-box flex items-center gap-3 p-2.5">
              <img
                src={gachaMachineIcon}
                alt={V2_UNIFIED_GACHA_POOL_NAME}
                className="h-16 w-16 shrink-0 rounded-lg border border-[#4A3525]/45 bg-[#fff8ec]/90 object-contain p-1"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[13px] font-black text-[#3b2314]">持有資源</span>
                  <span
                    className="v2-num rounded-md bg-[#fff8ec] px-2 py-0.5 text-[14px] font-black text-[#b83a2a]"
                    data-v2-metric="gacha-tickets"
                  >
                    機緣券 {progress.gacha.tickets} 張
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[12px] font-extrabold text-[#3f2818]">
                  <span>
                    碎片進度（滿 {V2_SHARDS_PER_TICKET} 自動合券）
                  </span>
                  <span className="v2-num" data-v2-metric="gacha-shards">
                    {progress.gacha.shards}/{V2_SHARDS_PER_TICKET}
                  </span>
                </div>
                <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-[#4a3525]/25">
                  <div
                    className="h-full bg-[#ffe066] transition-all duration-150"
                    style={{ width: `${shardPct}%` }}
                  />
                </div>
                {progress.gacha.tickets === 0 && (
                  <div className="mt-1 text-[12px] font-bold text-[#4a2e1a]">
                    過關或達 50% 進度皆掉碎片，再收集 {shardsNeedForNext} 碎即自動合成 1 抽！
                  </div>
                )}
              </div>
            </div>

            {/* 保底與機率即時儀表 */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg border-2 border-[#4A3525]/45 bg-[#fff9ef] px-2.5 py-2">
                <div className="text-[12px] font-bold text-[#7a5a3f]">SR+ 保底倒數</div>
                <div className="v2-num text-[15px] font-black text-[#6f349e]">
                  剩 {srRemain} 抽必出 SR+
                </div>
                <div className="text-[12px] font-bold text-[#664b35]">
                  每 10 抽硬保底（共用）
                </div>
              </div>
              <div className="rounded-lg border-2 border-[#d67d19] bg-[#fff4d6] px-2.5 py-2">
                <div className="text-[12px] font-bold text-[#9c4c12]">SSR 天雷保底</div>
                <div className="v2-num text-[15px] font-black text-[#b83a2a]">
                  剩 {ssrRemain} 抽必出 SSR
                </div>
                <div className="v2-num text-[12px] font-bold text-[#7a4b18]">
                  下抽 {nextSsrPct}%（第 {V2_SSR_SOFT_PITY_START} 抽起 +12%）
                </div>
              </div>
            </div>
          </div>

          {/* 右／下：精選未擁有 SSR 預覽 ＋ 機率與重複折返明細 */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2 text-[12px] font-black text-[#4A3525]">
              <span>精選 SSR 時裝（優先抽出未擁有）</span>
              <button
                type="button"
                data-v2-action="gacha-toggle-rates"
                onClick={() => setShowRatesDetail((v) => !v)}
                className="v2-pill-btn !min-h-[44px] !min-w-[44px] !px-2.5 !text-[12px]"
              >
                {showRatesDetail ? '收合機率' : '機率與返碎'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {featuredSsrItems.map((item) => {
                const owned = progress.wardrobe.ownedCosmeticIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    className="flex items-center gap-2 rounded-lg border-2 border-[#d67d19]/75 bg-[#fff8e4] p-1.5"
                  >
                    <img
                      src={getCosmeticThumbPath(item.assetPath)}
                      alt={item.name}
                      className="h-10 w-10 shrink-0 rounded-md bg-[#fffdf8] object-contain p-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12px] font-black text-[#4A3525]">
                        {item.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1">
                        <StampBadge tone="vermilion" className="!px-1.5 !py-0 !text-[12px]">
                          SSR
                        </StampBadge>
                        <span className="truncate text-[12px] font-bold text-[#7a5a3f]">
                          {owned ? '已擁有' : COSMETIC_SLOT_LABELS[item.slot]}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {showRatesDetail ? (
              <div className="rounded-lg border border-[#4A3525]/35 bg-[#fbf1df] px-2.5 py-2 text-[12px] font-bold leading-snug text-[#4A3525]">
                <div>
                  基礎機率：SSR {Math.round(V2_GACHA_BASE_RATES.SSR * 100)}% ／ SR{' '}
                  {Math.round(V2_GACHA_BASE_RATES.SR * 100)}% ／ R{' '}
                  {Math.round(V2_GACHA_BASE_RATES.R * 100)}% ／ N{' '}
                  {Math.round(V2_GACHA_BASE_RATES.N * 100)}%
                </div>
                <div className="mt-1">
                  重複時裝立即返碎：N +{V2_DUPLICATE_SHARD_REFUND.N} ／ R +
                  {V2_DUPLICATE_SHARD_REFUND.R} ／ SR +{V2_DUPLICATE_SHARD_REFUND.SR} ／ SSR +
                  {V2_DUPLICATE_SHARD_REFUND.SSR}（直接返還 1 券）
                </div>
                <div className="mt-1 text-[#255c3a]">
                  純外觀零戰鬥數值——修仙消費者保護協會監製。
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-[#4A3525]/30 bg-[#fbf1df] px-2.5 py-1.5 text-[12px] font-bold text-[#5a3f2b]">
                重複造型即時折返碎片（SSR 重複直返 10 碎＝1 張新券）；全套外觀純展示、零戰力加成。
              </div>
            )}
          </div>
        </div>
      </ModalFrame>
    );
  }

  // =========================================================================
  // Mode B：全螢幕 3D 扭蛋劇場演出疊層（底層由單一 WebGLRenderer 渲染）
  // =========================================================================
  const records = activePullResult?.records ?? [];
  const isSinglePull = records.length === 1;
  const firstNewItemId = activePullResult?.newItemIds[0];

  return (
    <div
      className="pointer-events-none fixed inset-0 z-40 flex flex-col justify-between overflow-hidden"
      data-v2-modal="gacha-theater"
      data-v2-theater-phase={phase}
      style={{
        paddingTop: 'calc(env(safe-area-inset-top, 0px) + 10px)',
        paddingRight: 'calc(env(safe-area-inset-right, 0px) + 12px)',
        paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 10px)',
        paddingLeft: 'calc(env(safe-area-inset-left, 0px) + 12px)',
      }}
    >
      {/* 全螢幕高潮閃白 */}
      {flashOpacity > 0.01 && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-30 bg-[#fffaf0]"
          style={{ opacity: Math.min(1, flashOpacity) }}
        />
      )}

      {/* 頂部控制條（略過／剩餘券數） */}
      <div className="pointer-events-auto relative z-40 flex items-center justify-between gap-2">
        <div className="v2-wood-box flex items-center gap-2 px-3 py-1.5 text-[12px] font-black">
          <span>{isSinglePull ? '單抽機緣演出' : '十連齊飛演出'}</span>
          <span className="v2-num rounded bg-[#fff8ec] px-1.5 py-0.5 text-[#b83a2a]">
            剩 {progress.gacha.tickets} 券
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {phase !== 'settled' ? (
            <PaperButton
              variant="washi"
              size="sm"
              onClick={handleSkip}
              data-v2-action="gacha-theater-skip"
              className="!min-h-[44px] !min-w-[44px] !px-3.5 !text-[12px] !font-black"
            >
              略過演出
            </PaperButton>
          ) : (
            <PaperButton
              variant="washi"
              size="sm"
              onClick={handleCloseAll}
              data-v2-action="gacha-theater-close-top"
              className="!min-h-[44px] !min-w-[44px] !px-3.5 !text-[12px] !font-black"
            >
              回茶舖
            </PaperButton>
          )}
        </div>
      </div>

      {/* 中央演出區：客串 Cut-In / 撞擊大字標題 / 結算卡片網格 */}
      <div className="relative z-40 flex min-h-0 flex-1 flex-col items-center justify-center py-2">
        {/* 客串角色 Cut-In */}
        {cameo && phase !== 'settled' && (
          <div className="v2-washi-box pointer-events-none flex max-w-[360px] items-center gap-2.5 px-3 py-2 shadow-xl">
            <img
              src={cameo.standeeAsset}
              alt={cameo.speakerName}
              className="h-14 w-14 shrink-0 rounded-lg bg-[#fff8ec] object-contain"
            />
            <div className="min-w-0 flex-1 text-left">
              <div className="text-[12px] font-black text-[#b83a2a]">{cameo.speakerName}</div>
              <div className="text-[13px] font-extrabold leading-snug text-[#4A3525]">
                {cameo.line}
              </div>
            </div>
          </div>
        )}

        {/* SSR 撞擊大字標題＋消保會朱紅印章 */}
        {smash && phase !== 'settled' && (
          <div className="pointer-events-none flex flex-col items-center gap-1.5 text-center">
            <div
              className="text-[36px] font-black tracking-wider text-[#ffe27a] sm:text-[48px]"
              style={{
                textShadow:
                  '0 3px 0 #4A3525, -2px -2px 0 #4A3525, 2px -2px 0 #4A3525, -2px 2px 0 #4A3525, 2px 2px 0 #4A3525',
              }}
            >
              {smash.headline}
            </div>
            <StampBadge tone="vermilion" className="!px-3 !py-1 !text-[13px]">
              {smash.seal}
            </StampBadge>
          </div>
        )}

        {/* 結算展示面板（三視口皆防裁切、不溢位） */}
        {phase === 'settled' && activePullResult && (
          <div
            className={`v2-washi-box pointer-events-auto flex max-h-full w-full flex-col gap-2 overflow-hidden ${
              isSinglePull
                ? 'max-w-[360px] p-3.5'
                : isCompactLandscape
                ? 'max-w-[780px] p-2.5'
                : 'max-w-[680px] p-3'
            }`}
            data-v2-gacha-settlement="ready"
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="text-[14px] font-black text-[#4A3525]">
                {theaterPlan?.climaxSubtitle ?? '本次機緣開獎結果'}
              </div>
              {activePullResult.totalDuplicateShards > 0 && (
                <StampBadge tone="gold" className="!px-2 !py-0.5 !text-[12px]">
                  重複折返 +{activePullResult.totalDuplicateShards} 碎
                  {activePullResult.bonusTicketsFromShards > 0
                    ? `（自動合 +${activePullResult.bonusTicketsFromShards} 券）`
                    : ''}
                </StampBadge>
              )}
            </div>

            {isSinglePull ? (
              (() => {
                const rec = records[0];
                const item = COSMETIC_ITEMS_BY_ID[rec.itemId];
                const style = RARITY_STYLES[rec.rarity];
                if (!item) return null;
                return (
                  <div
                    className={`flex items-center gap-3 rounded-xl border-2 p-3 ${style.border} ${style.bg}`}
                    data-v2-pull-card="0"
                  >
                    <img
                      src={getCosmeticThumbPath(item.assetPath)}
                      alt={item.name}
                      className="h-20 w-20 shrink-0 rounded-lg bg-[#fffdf8] object-contain p-1"
                    />
                    <div className="min-w-0 flex-1 text-left">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StampBadge tone={style.badge} className="!px-1.5 !py-0 !text-[12px]">
                          {rec.rarity}
                        </StampBadge>
                        <span className="text-[12px] font-bold text-[#6e523a]">
                          {COSMETIC_SLOT_LABELS[item.slot]}
                        </span>
                        {rec.isDuplicate ? (
                          <span className="v2-num rounded bg-[#fde4cf] px-1.5 py-0.5 text-[12px] font-black text-[#9c3a1a]">
                            重複 +{rec.shardsGained} 碎
                          </span>
                        ) : (
                          <span className="rounded bg-[#dff5e6] px-1.5 py-0.5 text-[12px] font-black text-[#1f6b3d]">
                            NEW
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-[16px] font-black text-[#4A3525]">{item.name}</div>
                      <div className="mt-0.5 line-clamp-2 text-[12px] font-bold text-[#664b35]">
                        {item.flavorText}
                      </div>
                    </div>
                  </div>
                );
              })()
            ) : (
              <div
                className={`grid min-h-0 flex-1 gap-1.5 overflow-y-auto pr-0.5 ${
                  isPortrait ? 'grid-cols-2' : 'grid-cols-5'
                }`}
              >
                {records.map((rec, idx) => {
                  const item = COSMETIC_ITEMS_BY_ID[rec.itemId];
                  if (!item) return null;
                  const style = RARITY_STYLES[rec.rarity];
                  const focused = focusedSlot === idx;
                  return (
                    <button
                      key={rec.pullId}
                      type="button"
                      data-v2-pull-card={idx}
                      onMouseEnter={() => handleHoverSlot(idx)}
                      onMouseLeave={() => handleHoverSlot(null)}
                      onClick={() => handleHoverSlot(focused ? null : idx)}
                      className={`flex min-h-[54px] items-center gap-1.5 rounded-lg border-2 p-1.5 text-left transition ${
                        style.border
                      } ${style.bg} ${
                        focused ? 'ring-2 ring-[#e85d4a]' : ''
                      } ${isCompactLandscape ? 'flex-row' : 'flex-col text-center sm:flex-col'}`}
                    >
                      <img
                        src={getCosmeticThumbPath(item.assetPath)}
                        alt={item.name}
                        className={
                          isCompactLandscape
                            ? 'h-9 w-9 shrink-0 rounded bg-[#fffdf8] object-contain'
                            : 'h-11 w-11 shrink-0 rounded bg-[#fffdf8] object-contain'
                        }
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-center gap-1">
                          <StampBadge tone={style.badge} className="!px-1.5 !py-0 !text-[12px]">
                            {rec.rarity}
                          </StampBadge>
                          {rec.isDuplicate ? (
                            <span className="v2-num text-[12px] font-black text-[#9c3a1a]">
                              +{rec.shardsGained}碎
                            </span>
                          ) : (
                            <span className="text-[12px] font-black text-[#1f6b3d]">NEW</span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate text-[12px] font-black text-[#4A3525]">
                          {item.name}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* 結算底部操作列 */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#4A3525]/25 pt-2">
              <div className="v2-num text-[12px] font-extrabold text-[#5a3f2b]">
                剩餘 {progress.gacha.tickets} 券・{progress.gacha.shards}/{V2_SHARDS_PER_TICKET} 碎
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {progress.gacha.tickets >= 1 && (
                  <PaperButton
                    variant="gold"
                    size="sm"
                    onClick={() => launchPull(1)}
                    data-v2-action="gacha-again-1"
                    className="!min-h-[44px] !min-w-[44px] !px-3 !text-[12px] !font-black"
                  >
                    再單抽
                  </PaperButton>
                )}
                {progress.gacha.tickets >= 10 && (
                  <PaperButton
                    variant="vermilion"
                    size="sm"
                    onClick={() => launchPull(10)}
                    data-v2-action="gacha-again-10"
                    className="!min-h-[44px] !min-w-[44px] !px-3 !text-[12px] !font-black"
                  >
                    再十連
                  </PaperButton>
                )}
                <PaperButton
                  variant="jade"
                  size="sm"
                  onClick={() => handleGoWardrobe(firstNewItemId)}
                  data-v2-action="gacha-settled-wardrobe"
                  className="!min-h-[44px] !min-w-[44px] !px-3 !text-[12px] !font-black"
                >
                  前往衣櫃穿戴
                </PaperButton>
                <PaperButton
                  variant="washi"
                  size="sm"
                  onClick={handleCloseAll}
                  data-v2-action="gacha-theater-close"
                  className="!min-h-[44px] !min-w-[44px] !px-3 !text-[12px] !font-black"
                >
                  回茶舖
                </PaperButton>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 底部區域：拉桿蓄力提示與觸控轉動鈕 OR 演出字幕條 */}
      <div className="relative z-40 flex flex-col items-center gap-1.5">
        {subtitle && phase !== 'settled' && (
          <div className="v2-washi-box pointer-events-none max-w-[460px] px-3.5 py-1.5 text-center text-[13px] font-extrabold text-[#4A3525]">
            {subtitle.speaker && (
              <span className="mr-1.5 text-[#b83a2a]">{subtitle.speaker}：</span>
            )}
            <span>{subtitle.text}</span>
          </div>
        )}

        {(phase === 'idle' || phase === 'charging') && (
          <div className="v2-wood-box pointer-events-auto flex w-full max-w-[360px] flex-col items-center gap-1.5 px-3 py-2 text-center">
            <div className="text-[12px] font-black text-[#3b2314]">
              {chargeInfo.hint ?? '往下拉動 3D 機台蓄力，或直接按下方開轉！'}
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#4a3525]/25">
              <div
                className="h-full bg-[#ffdf6b] transition-all duration-75"
                style={{ width: `${Math.round(chargeInfo.charge * 100)}%` }}
              />
            </div>
            <PaperButton
              variant="vermilion"
              size="md"
              onClick={handleTriggerCrank}
              data-v2-action="gacha-theater-crank"
              className="w-full !min-h-[44px] !text-[14px] !font-black"
            >
              轉動扭蛋機！
            </PaperButton>
          </div>
        )}
      </div>
    </div>
  );
}
