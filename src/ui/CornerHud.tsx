import { useEffect, useRef, useState } from 'react';
import { audioManager } from '../audio';
import { getDifficultyBandConfig } from '../data';
import { formatCompactNumber, getChapterForBusinessDay, getNextBusinessDayToPlay, getWeekendStatus } from '../engine';
import { useGameStore } from '../store/useGameStore';
import { CraftIcon, ModalFrame, PaperButton } from './kit';
import { useIsMobileLayout } from './mobile/useIsMobileLayout';

interface CornerHudProps {
  isDebugEnabled: boolean;
  onToggleDebug: () => void;
  /** Incrementing signal triggered when a flying coin lands on the HUD counter. */
  coinBounceSeq?: number;
  /** Incrementing signal triggered when a flying spirit stone lands on the HUD counter. */
  spiritStoneBounceSeq?: number;
  /** Scene portrait state from 3D controller for exact desktop/mobile mode sync. */
  sceneIsPortrait?: boolean;
  /** Controlled settings drawer state (used by MobileBottomDock on portrait mobile). */
  mobileSettingsOpen?: boolean;
  onMobileSettingsOpenChange?: (open: boolean) => void;
  /** Opens the compact Mobile Joker Deck Bottom Sheet. */
  onOpenMobileJokers?: () => void;
}

/**
 * Handcrafted faceted jade spirit-stone emblem matching `JuiceFlyOverlay` (ink #4A3525, never pure black).
 */
function SpiritStoneHudIcon({ className = 'h-4 w-4 shrink-0' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <polygon
        points="14,2 24,11 19,25 9,25 4,11"
        fill="#2E7D5B"
        stroke="#4A3525"
        strokeWidth="2.3"
        strokeLinejoin="round"
      />
      <polygon points="14,4 21,11 14,13 7,11" fill="#82D4B0" />
      <polygon points="14,13 21,11 18,23 14,23" fill="#25674B" />
      <polygon points="14,6 16.5,10 14,11.5 11.5,10" fill="#FFF8EE" opacity="0.88" />
    </svg>
  );
}

/**
 * Smooth ease-out rolling `tabular-nums` counter that snaps immediately under `prefers-reduced-motion`.
 */
function useRollingCounter(target: number, reducedMotion: boolean, durationMs = 280): number {
  const [displayValue, setDisplayValue] = useState(target);
  const currentRef = useRef(target);

  useEffect(() => {
    if (reducedMotion || Math.abs(target - currentRef.current) <= 1) {
      currentRef.current = target;
      setDisplayValue(target);
      return;
    }

    const from = currentRef.current;
    const delta = target - from;
    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      const next = Math.round(from + delta * eased);
      currentRef.current = next;
      setDisplayValue(next);
      if (p < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        currentRef.current = target;
        setDisplayValue(target);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, reducedMotion, durationMs]);

  return displayValue;
}

/**
 * Brief tactile scale-pop pulse when a HUD counter receives flying currency particles.
 */
function useCounterPopPulse(
  triggerSeq: number,
  value: number,
  reducedMotion: boolean
): boolean {
  const [popping, setPopping] = useState(false);
  const prevValueRef = useRef(value);
  const prevSeqRef = useRef(triggerSeq);

  useEffect(() => {
    const seqChanged = triggerSeq !== prevSeqRef.current;
    const valueIncreased = value > prevValueRef.current;
    prevSeqRef.current = triggerSeq;
    prevValueRef.current = value;

    if (reducedMotion || (!seqChanged && !valueIncreased)) return;
    setPopping(true);
    const timer = window.setTimeout(() => setPopping(false), 260);
    return () => window.clearTimeout(timer);
  }, [triggerSeq, value, reducedMotion]);

  return popping;
}

export function CornerHud({
  isDebugEnabled,
  onToggleDebug,
  coinBounceSeq = 0,
  spiritStoneBounceSeq = 0,
  sceneIsPortrait = false,
  mobileSettingsOpen = false,
  onMobileSettingsOpenChange,
  onOpenMobileJokers,
}: CornerHudProps) {
  const isMobileLayout = useIsMobileLayout(sceneIsPortrait);
  const day = useGameStore((s) => s.day);
  const stepsLeft = useGameStore((s) => s.stepsLeft);
  const shopGold = useGameStore((s) => s.shopGold);
  const stageScore = useGameStore((s) => s.stageScore);
  const targetScore = useGameStore((s) => s.targetScore);
  const feverCharge = useGameStore((s) => s.feverCharge);
  const phase = useGameStore((s) => s.phase);
  const comboCount = useGameStore((s) => s.comboCount);
  const freeMovesLeft = useGameStore((s) => s.freeMovesLeft);
  const jokers = useGameStore((s) => s.jokers);
  const maxJokerSlots = useGameStore((s) => s.maxJokerSlots);
  const hapticsEnabled = useGameStore((s) => s.hapticsEnabled);
  const selectedDifficultyTier = useGameStore((s) => s.selectedDifficultyTier);
  const tierAtDayStart = useGameStore((s) => s.tierAtDayStart);
  const bandAtDayStart = useGameStore((s) => s.bandAtDayStart);
  const season = useGameStore((s) => s.season);
  const narrativeProgress = useGameStore((s) => s.narrativeProgress);

  const activateFever = useGameStore((s) => s.activateFever);
  const setShowGachaDressing = useGameStore((s) => s.setShowGachaDressing);
  const setShowRecipeBook = useGameStore((s) => s.setShowRecipeBook);
  const setHapticsEnabled = useGameStore((s) => s.setHapticsEnabled);
  const restartRun = useGameStore((s) => s.restartRun);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [audioSettings, setAudioSettings] = useState(() => audioManager.getSettings());
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() =>
    typeof window !== 'undefined'
      ? Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const reducedMotion = prefersReducedMotion || audioSettings.reduceCameraMotion;
  const displayedGold = useRollingCounter(shopGold, reducedMotion);
  const displayedScore = useRollingCounter(stageScore, reducedMotion);
  const coinPopping = useCounterPopPulse(coinBounceSeq, shopGold, reducedMotion);
  const spiritPopping = useCounterPopPulse(spiritStoneBounceSeq, stageScore, reducedMotion);

  const isFeverActive = phase === 'FEVER_ACTIVE';
  const feverReady = feverCharge >= 100 && !isFeverActive;
  const scorePct = targetScore > 0 ? Math.min(100, Math.round((stageScore / targetScore) * 100)) : 0;
  const activeBand = bandAtDayStart ?? season.band;
  const activeTier = bandAtDayStart ? tierAtDayStart : selectedDifficultyTier;
  const bandCfg = activeBand ? getDifficultyBandConfig(activeBand) : null;
  const weekend = getWeekendStatus();
  const currentChapter = getChapterForBusinessDay(getNextBusinessDayToPlay(narrativeProgress));

  const updateAudio = (patch: Partial<typeof audioSettings>) => {
    const next = audioManager.setSettings(patch);
    setAudioSettings(next);
  };

  const closeSettings = () => {
    setSettingsOpen(false);
    onMobileSettingsOpenChange?.(false);
  };

  const settingsBody = (
    <div className="text-[#4A3525]">
      <div className="mb-2.5 flex items-center justify-between text-sm font-bold text-[#5C3820] tabular-nums">
        <span>今日免費整理</span>
        <span className="craft-stamp craft-stamp-wood text-sm">{freeMovesLeft}/3</span>
      </div>

      <div className="craft-card-washi-inset mb-2.5 px-2.5 py-2 text-sm">
        <div className="flex items-center justify-between font-black">
          <span>{bandCfg ? `${bandCfg.name}（${bandCfg.shortName}）` : '尚未登記檔位'}</span>
          <span className="tabular-nums">第 {activeTier} 階</span>
        </div>
        <div className="mt-0.5 text-xs font-bold text-[#75563E] tabular-nums">
          {season.seasonId} 賽季 · 第 {currentChapter.index} 章「{currentChapter.title}」 · {weekend.dayLabel}
        </div>
      </div>

      <label className="mb-2.5 block text-sm font-bold">
        背景音樂 ({Math.round(audioSettings.bgmVolume * 100)}%)
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={audioSettings.bgmVolume}
          onChange={(e) => updateAudio({ bgmVolume: Number(e.target.value) })}
          className="mt-1 w-full accent-[#B83828]"
        />
      </label>

      <label className="mb-2 block text-sm font-bold">
        音效音量 ({Math.round(audioSettings.sfxVolume * 100)}%)
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={audioSettings.sfxVolume}
          onChange={(e) => updateAudio({ sfxVolume: Number(e.target.value) })}
          className="mt-1 w-full accent-[#B83828]"
        />
      </label>

      <label className="mb-2.5 block text-sm font-bold">
        角色配音 ({Math.round(audioSettings.voiceVolume * 100)}%)
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={audioSettings.voiceVolume}
          onChange={(e) => updateAudio({ voiceVolume: Number(e.target.value) })}
          className="mt-1 w-full accent-[#B83828]"
        />
      </label>

      <label className="mb-2.5 block text-sm font-bold">
        震動幅度 ({Math.round(audioSettings.shakeStrength * 100)}%)
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={audioSettings.shakeStrength}
          onChange={(e) => updateAudio({ shakeStrength: Number(e.target.value) })}
          className="mt-1 w-full accent-[#B83828]"
        />
      </label>

      <div className="mb-2 flex items-center justify-between text-sm font-bold">
        <span>震動回饋（靜音也生效）</span>
        <PaperButton
          size="sm"
          variant={hapticsEnabled ? 'jade' : 'washi'}
          onClick={() => setHapticsEnabled(!hapticsEnabled)}
          className="px-3 text-sm"
        >
          {hapticsEnabled ? '開' : '關'}
        </PaperButton>
      </div>

      <div className="mb-2 flex items-center justify-between text-sm font-bold">
        <span>減少閃光</span>
        <PaperButton
          size="sm"
          variant={audioSettings.reduceFlashing ? 'jade' : 'washi'}
          onClick={() => updateAudio({ reduceFlashing: !audioSettings.reduceFlashing })}
          className="px-3 text-sm"
        >
          {audioSettings.reduceFlashing ? '開' : '關'}
        </PaperButton>
      </div>

      <div className="mb-3 flex items-center justify-between text-sm font-bold">
        <span>減少鏡頭晃動</span>
        <PaperButton
          size="sm"
          variant={audioSettings.reduceCameraMotion ? 'jade' : 'washi'}
          onClick={() =>
            updateAudio({ reduceCameraMotion: !audioSettings.reduceCameraMotion })
          }
          className="px-3 text-sm"
        >
          {audioSettings.reduceCameraMotion ? '開' : '關'}
        </PaperButton>
      </div>

      <div className="flex flex-col gap-2 border-t border-dashed border-[#7A4E2D]/35 pt-2.5">
        <PaperButton
          size="md"
          variant="gold"
          onClick={() => {
            useGameStore.setState({ activeDayGuideDay: day });
            closeSettings();
          }}
          className="w-full"
        >
          <CraftIcon assetKey="ui_guide_map" alt="營業指南" className="h-4 w-4" />
          查看今日營業指南
        </PaperButton>
        {isDebugEnabled && (
          <PaperButton
            size="md"
            variant="washi"
            onClick={() => {
              closeSettings();
              onToggleDebug();
            }}
            className="w-full"
          >
            <CraftIcon assetKey="ui_clipboard" alt="Debug 面板" className="h-4 w-4" />
            開啟 Debug 面板
          </PaperButton>
        )}
        <PaperButton
          size="md"
          variant="vermilion"
          onClick={() => {
            closeSettings();
            restartRun();
          }}
          className="w-full"
        >
          重新開局
        </PaperButton>
      </div>
    </div>
  );

  if (isMobileLayout) {
    return (
      <>
        <div
          className="pointer-events-none fixed inset-x-0 top-0 z-20 flex flex-col items-stretch px-2 pt-1.5"
          style={{
            paddingTop: 'max(6px, env(safe-area-inset-top))',
            paddingLeft: 'max(8px, env(safe-area-inset-left))',
            paddingRight: 'max(8px, env(safe-area-inset-right))',
          }}
        >
          <div data-testid="top-hud-bar" className="relative flex w-full items-center">
            <div
              data-testid="hud-wooden-plaque"
              className="craft-wood-plaque pointer-events-auto flex min-h-[44px] w-full items-center justify-between gap-1.5 px-2 py-1"
            >
              {/* Day Stamp */}
              <span className="shrink-0 rounded-md bg-[#7A4E2D] px-1.5 py-0.5 text-xs font-black tracking-tight text-[#FFF7E8] tabular-nums">
                D{day}
              </span>

              {/* Prominent Steps Counter */}
              <span
                className="flex shrink-0 items-center gap-1 text-base leading-none font-black text-[#4A3525] tabular-nums"
                data-testid="hud-steps"
                title="剩餘步數"
              >
                <CraftIcon assetKey="ui_pill_steps" alt="步數" className="h-4 w-4 shrink-0" />
                <span>{stepsLeft}</span>
              </span>

              <span className="h-4 w-px shrink-0 bg-[#7A4E2D]/30" aria-hidden="true" />

              {/* Gold Counter */}
              <span
                data-hud-target="coin"
                data-testid="hud-gold"
                className={`flex shrink-0 items-center gap-0.5 rounded px-0.5 text-sm leading-none font-black text-[#4A3525] tabular-nums transition-transform duration-200 ${
                  coinPopping ? 'scale-110 bg-[#F4C453]/35' : 'scale-100'
                }`}
                style={{ transitionTimingFunction: 'var(--ease-overshoot)' }}
                title="金幣"
              >
                <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-4 w-4 shrink-0" />
                <span>{displayedGold}</span>
              </span>

              <span className="h-4 w-px shrink-0 bg-[#7A4E2D]/30" aria-hidden="true" />

              {/* Wide Spirit Stone Progress */}
              <div
                data-hud-target="spirit_stone"
                data-testid="hud-spirit-stone"
                className={`flex min-w-0 flex-1 flex-col justify-center gap-0.5 rounded px-0.5 transition-transform duration-200 ${
                  spiritPopping ? 'scale-105 bg-[#5FA88F]/25' : 'scale-100'
                }`}
                style={{ transitionTimingFunction: 'var(--ease-overshoot)' }}
                title="靈石目標進度"
              >
                <div className="flex items-baseline justify-between gap-1 leading-none tabular-nums">
                  <span className="flex items-center gap-0.5 text-sm font-black text-[#4A3525]">
                    <SpiritStoneHudIcon className="h-3.5 w-3.5 shrink-0" />
                    <span>{formatCompactNumber(displayedScore)}</span>
                  </span>
                  <span className="text-xs font-bold text-[#75563E]">
                    /{formatCompactNumber(targetScore)}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full border border-[#7A4E2D]/50 bg-[#E4D2B7]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#E8A838] to-[#D94B38] transition-all duration-300"
                    style={{ width: `${scorePct}%` }}
                  />
                </div>
              </div>

              {/* Compact Joker Deck Trigger (replaces full 3D shelf row on portrait mobile) */}
              <button
                type="button"
                data-testid="mobile-joker-pill"
                onClick={() => {
                  audioManager.playSfx('sfx_ui_click');
                  audioManager.triggerHaptic(8);
                  onOpenMobileJokers?.();
                }}
                className={`craft-press craft-focus-ring inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1 rounded-lg border-[1.5px] px-2 py-1 text-xs leading-none font-black tabular-nums ${
                  jokers.length > 0
                    ? 'border-[#5C3820] bg-gradient-to-b from-[#F8CE63] to-[#E4A534] text-[#4A3525] shadow-[0_1.5px_0_#5C3820]'
                    : 'border-[#7A4E2D]/60 bg-[#EFE1CC] text-[#5C3820]'
                }`}
                aria-label={`查看鎮店法寶 ${jokers.length}/${maxJokerSlots}`}
              >
                <span>法寶</span>
                <span>
                  {jokers.length}/{maxJokerSlots}
                </span>
              </button>
            </div>

            {/* Non-overlapping Combo Badge docked cleanly below the 2D Counter Stage right edge */}
            {comboCount > 1 && (
              <div
                data-testid="mobile-combo-badge"
                className="craft-stamp craft-stamp-vermilion craft-pop-in pointer-events-none absolute top-[calc(100%+168px)] right-0 z-30 px-2.5 py-1 text-sm tabular-nums shadow-[0_2px_0_#7B2216]"
              >
                連擊 ×{comboCount}
              </div>
            )}
          </div>
        </div>

        {/* Mobile Settings Ledger rendered as proper Bottom Sheet ModalFrame */}
        <ModalFrame
          id="mobile-settings-ledger"
          open={mobileSettingsOpen || settingsOpen}
          onClose={closeSettings}
          dialogTestId="mobile-settings-modal"
          title="茶舖帳本設定"
          subtitle="音量、震動手感與無障礙選項"
          maxWidthClass="max-w-md"
          headerAccessory={
            <button
              type="button"
              onClick={() => updateAudio({ muted: !audioSettings.muted })}
              className="craft-press craft-focus-ring inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center gap-1 rounded-md border border-[#F3D9B4]/55 bg-[#5C3820] px-2.5 py-1 text-sm font-bold text-[#FFF7E8]"
              aria-label={audioSettings.muted ? '取消靜音' : '開啟靜音'}
            >
              <span aria-hidden="true">{audioSettings.muted ? '✕' : '♪'}</span>
              <span>{audioSettings.muted ? '靜音' : '開啟'}</span>
            </button>
          }
        >
          {settingsBody}
        </ModalFrame>
      </>
    );
  }

  return (
    <div
      className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-start p-1.5 md:p-3.5"
      style={{
        paddingTop: 'max(6px, env(safe-area-inset-top))',
        paddingLeft: 'max(6px, env(safe-area-inset-left))',
        paddingRight: 'max(6px, env(safe-area-inset-right))',
      }}
    >
      <div
        data-testid="top-hud-bar"
        className="flex items-start justify-between gap-1 md:gap-3"
      >
        {/* Top-Left Handcrafted Hinoki & Washi Shop Plaque */}
        <div
          className="pointer-events-auto flex min-w-0 shrink items-center gap-1"
          style={{ transform: 'scale(var(--ui-scale))', transformOrigin: 'top left' }}
        >
          <div
            data-testid="hud-wooden-plaque"
            className="craft-wood-plaque flex min-h-[44px] flex-col justify-center px-1 py-0.5 text-xs sm:px-1.5 sm:text-sm md:min-h-[48px] md:px-1.5 md:py-1 xl:px-2.5 2xl:px-3.5 2xl:py-2"
          >
            <div className="flex flex-nowrap items-center gap-1 xl:gap-1.5 2xl:gap-2">
              {/* Day Stamp */}
              <span className="shrink-0 rounded bg-[#7A4E2D] px-1 py-0.5 text-xs font-black tracking-tight text-[#FFF7E8] tabular-nums xl:rounded-md xl:px-1.5 xl:text-sm 2xl:text-base">
                <span className="xl:hidden">D{day}</span>
                <span className="hidden xl:inline">
                  {day > 7 ? `無盡D${day}` : `D${day}/7`}
                </span>
              </span>

              {/* Steps */}
              <span
                className="flex shrink-0 items-center gap-0.5 text-xs font-black text-[#4A3525] tabular-nums sm:text-sm xl:text-[18px] xl:leading-none 2xl:text-xl"
                data-testid="hud-steps"
                title="剩餘步數"
              >
                <CraftIcon assetKey="ui_pill_steps" alt="步數" className="h-3.5 w-3.5 xl:h-4 xl:w-4 2xl:h-5 2xl:w-5" />
                <span>{stepsLeft}</span>
              </span>

              <span className="hidden h-3 w-px shrink-0 bg-[#7A4E2D]/30 sm:block md:h-3.5 2xl:h-4" aria-hidden="true" />

              {/* Gold (JuiceFlyOverlay coin target) */}
              <span
                data-hud-target="coin"
                data-testid="hud-gold"
                className={`flex shrink-0 items-center gap-0.5 rounded px-0.5 text-xs font-black text-[#4A3525] tabular-nums transition-transform duration-200 sm:text-sm xl:text-[18px] xl:leading-none 2xl:text-xl ${
                  coinPopping ? 'scale-110 bg-[#F4C453]/35' : 'scale-100'
                }`}
                style={{ transitionTimingFunction: 'var(--ease-overshoot)' }}
                title="金幣"
              >
                <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-3.5 w-3.5 xl:h-4 xl:w-4 2xl:h-5 2xl:w-5" />
                <span>{displayedGold}</span>
              </span>

              <span className="hidden h-3 w-px shrink-0 bg-[#7A4E2D]/30 sm:block md:h-3.5 2xl:h-4" aria-hidden="true" />

              {/* Spirit Stone Progress (JuiceFlyOverlay spirit_stone target) */}
              <div
                data-hud-target="spirit_stone"
                data-testid="hud-spirit-stone"
                className={`flex min-w-0 flex-col justify-center gap-0.5 rounded px-0.5 transition-transform duration-200 sm:min-w-[44px] xl:min-w-[68px] 2xl:min-w-[84px] ${
                  spiritPopping ? 'scale-105 bg-[#5FA88F]/25' : 'scale-100'
                }`}
                style={{ transitionTimingFunction: 'var(--ease-overshoot)' }}
                title="靈石目標進度"
              >
                <div className="flex items-center justify-between gap-0.5 text-xs leading-none font-black text-[#4A3525] tabular-nums 2xl:text-sm">
                  <span className="flex items-center gap-0.5">
                    <SpiritStoneHudIcon className="h-3.5 w-3.5 shrink-0 2xl:h-4 2xl:w-4" />
                    <span className="text-xs leading-none sm:text-sm xl:text-[18px] 2xl:text-xl">
                      {formatCompactNumber(displayedScore)}
                    </span>
                  </span>
                  <span className="text-xs font-bold text-[#75563E] 2xl:text-sm">
                    /{formatCompactNumber(targetScore)}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full border border-[#7A4E2D]/50 bg-[#E4D2B7] 2xl:h-2">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#E8A838] to-[#D94B38] transition-all duration-300"
                    style={{ width: `${scorePct}%` }}
                  />
                </div>
              </div>

              <span className="hidden h-3 w-px shrink-0 bg-[#7A4E2D]/30 sm:block md:h-3.5 2xl:h-4" aria-hidden="true" />

              {/* Fever Shaker Meter (44px touch target when ready; compact readout while charging so 360px HUD never collides) */}
              <button
                type="button"
                onClick={() => {
                  if (feverReady) activateFever();
                }}
                disabled={!feverReady}
                className={`craft-focus-ring flex shrink-0 items-center justify-center gap-0.5 rounded-lg text-xs font-black tabular-nums transition-transform xl:text-sm 2xl:px-1.5 2xl:text-base ${
                  isFeverActive
                    ? 'animate-pulse bg-[#D94B38] px-1 py-0.5 text-[#FFF8EE]'
                    : feverReady
                    ? 'craft-press min-h-[40px] min-w-[44px] cursor-pointer bg-[#F4C453] px-1.5 py-0.5 text-[#4A3525] shadow-[0_1.5px_0_#6E4526]'
                    : 'cursor-default px-0.5 py-0.5 text-[#5C3820] sm:px-1'
                }`}
                title={feverReady ? '點擊開啟狂熱搖搖杯！' : '狂熱雪克條'}
              >
                <CraftIcon assetKey="ui_fever_flame" alt="狂熱" className="h-3.5 w-3.5 xl:h-4 xl:w-4 2xl:h-5 2xl:w-5" />
                <span>{isFeverActive ? '狂熱!' : `${Math.min(100, Math.round(feverCharge))}%`}</span>
              </button>
            </div>

            {/* Integrated Secondary Row inside Desktop Wooden Plaque */}
            {bandCfg && (
              <div className="mt-0.5 hidden items-center justify-between gap-1 border-t border-dashed border-[#7A4E2D]/35 pt-0.5 text-xs md:flex xl:gap-1.5 2xl:mt-1 2xl:pt-1 2xl:text-sm">
                <span
                  data-testid="hud-chapter-label"
                  className="shrink-0 font-bold text-[#75563E] tabular-nums"
                >
                  第{currentChapter.index}章
                  <span className="hidden xl:inline">・{currentChapter.title}</span>
                </span>
                <button
                  type="button"
                  data-testid="hud-bracket-badge"
                  data-band={activeBand}
                  onClick={() => {
                    audioManager.playSfx('sfx_ui_click');
                    setShowGachaDressing(true, 'tier');
                  }}
                  className="craft-focus-ring inline-flex min-h-[24px] cursor-pointer items-center gap-0.5 rounded px-0.5 font-black text-[#4A3525] tabular-nums hover:text-[#B83828] xl:gap-1"
                  title="查看本季檔位與難度階級"
                >
                  <CraftIcon assetKey="ui_day_plaque" alt="賽季檔位" className="h-3 w-3 shrink-0 xl:h-3.5 xl:w-3.5 2xl:h-4 2xl:w-4" />
                  <span>
                    {bandCfg.shortName}・第{activeTier}階
                  </span>
                  {weekend.isWeekend && (
                    <span className="craft-stamp craft-stamp-gold !gap-0.5 !px-1 !py-0 text-xs">
                      <CraftIcon assetKey="ui_rush_bolt" alt="週末" className="hidden h-3 w-3 shrink-0 xl:inline-block" />
                      週末
                    </span>
                  )}
                </button>
              </div>
            )}
          </div>

          {comboCount > 1 && (
            <div className="craft-stamp craft-stamp-vermilion craft-pop-in shrink-0 px-2 py-1 text-sm tabular-nums shadow-[0_2px_0_#7B2216]">
              ×{comboCount}
            </div>
          )}
        </div>

        {/* Top-Right Handcrafted Papercraft Medallion Buttons (strictly 3 buttons: 衣櫃 / 圖鑑 / 設定) */}
        <div
          data-testid="hud-right-buttons"
          className="pointer-events-auto relative flex shrink-0 items-center gap-1 md:gap-2.5"
        >
          <button
            type="button"
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              setShowGachaDressing(true);
            }}
            className="craft-seal-btn craft-press craft-focus-ring flex h-11 w-11 cursor-pointer items-center justify-center p-1.5 md:h-[52px] md:w-[52px]"
            title="衣櫃與扭蛋"
            aria-label="衣櫃與扭蛋"
          >
            <CraftIcon assetKey="ui_btn_wardrobe" alt="衣櫃與扭蛋" className="h-8 w-8 md:h-9 md:w-9" />
          </button>

          <button
            type="button"
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              setShowRecipeBook(true);
            }}
            className="craft-seal-btn craft-press craft-focus-ring flex h-11 w-11 cursor-pointer items-center justify-center p-1.5 md:h-[52px] md:w-[52px]"
            title="靈茶圖鑑"
            aria-label="靈茶圖鑑"
          >
            <CraftIcon assetKey="ui_btn_recipe" alt="靈茶圖鑑" className="h-8 w-8 md:h-9 md:w-9" />
          </button>

          <button
            type="button"
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              setSettingsOpen((v) => !v);
            }}
            className="craft-seal-btn craft-press craft-focus-ring flex h-11 w-11 cursor-pointer items-center justify-center p-1.5 md:h-[52px] md:w-[52px]"
            title="設定與指南"
            aria-label="設定與指南"
          >
            <CraftIcon assetKey="ui_btn_more" alt="設定與指南" className="h-8 w-8 md:h-9 md:w-9" />
          </button>

          {/* Settings Hinoki & Washi Ledger Popover */}
          {settingsOpen && (
            <div className="craft-hinoki-modal absolute top-12 right-0 z-40 w-72 overflow-hidden text-sm md:top-14">
              <div className="craft-hinoki-header flex items-center justify-between gap-2 px-3.5 py-2 text-[#FFF7E8]">
                <span className="text-sm font-black tracking-wide">茶舖帳本設定</span>
                <button
                  type="button"
                  onClick={() => updateAudio({ muted: !audioSettings.muted })}
                  className="craft-press craft-focus-ring inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center gap-1 rounded-md border border-[#F3D9B4]/55 bg-[#5C3820] px-2.5 py-1 text-sm font-bold text-[#FFF7E8]"
                  aria-label={audioSettings.muted ? '取消靜音' : '開啟靜音'}
                >
                  <span aria-hidden="true">{audioSettings.muted ? '✕' : '♪'}</span>
                  <span>{audioSettings.muted ? '靜音' : '開啟'}</span>
                </button>
              </div>

              <div className="craft-washi-surface p-3.5 text-[#4A3525]">
                {settingsBody}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
