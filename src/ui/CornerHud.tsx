import { useState } from 'react';
import { Volume2, VolumeX, BookOpen, Shirt, Settings, Flame, Bug, Compass, Footprints, Coins, Gem, Calendar, Sparkles } from 'lucide-react';
import { audioManager } from '../audio';
import { getDifficultyBandConfig } from '../data';
import { formatCompactNumber, getChapterForBusinessDay, getNextBusinessDayToPlay, getWeekendStatus } from '../engine';
import { useGameStore } from '../store/useGameStore';

interface CornerHudProps {
  isDebugEnabled: boolean;
  onToggleDebug: () => void;
}

export function CornerHud({ isDebugEnabled, onToggleDebug }: CornerHudProps) {
  const day = useGameStore((s) => s.day);
  const stepsLeft = useGameStore((s) => s.stepsLeft);
  const shopGold = useGameStore((s) => s.shopGold);
  const stageScore = useGameStore((s) => s.stageScore);
  const targetScore = useGameStore((s) => s.targetScore);
  const feverCharge = useGameStore((s) => s.feverCharge);
  const phase = useGameStore((s) => s.phase);
  const comboCount = useGameStore((s) => s.comboCount);
  const freeMovesLeft = useGameStore((s) => s.freeMovesLeft);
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

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-start p-1.5 md:p-3.5">
      <div
        data-testid="top-hud-bar"
        className="flex items-start justify-between gap-1.5 md:gap-3"
      >
        {/* Top-Left Single Handcrafted Wooden Plaque (single-row <=56px on mobile; integrated 2nd line <=22vw x <=14dvh on desktop) */}
        <div
          className="pointer-events-auto flex min-w-0 shrink items-center gap-1.5"
          style={{ transform: 'scale(var(--ui-scale))', transformOrigin: 'top left' }}
        >
          <div
            data-testid="hud-wooden-plaque"
            className="flex min-h-[44px] flex-col justify-center rounded-xl border-2 border-[#4A3525] bg-[#FFF8EE]/95 px-1.5 py-1 text-xs text-[#4A3525] shadow-[0_3px_0_#4A3525] md:min-h-[48px] md:rounded-2xl md:px-1.5 md:py-1 md:shadow-[0_4px_0_#4A3525] xl:px-2.5 2xl:px-3.5 2xl:py-2"
          >
            <div className="flex flex-nowrap items-center gap-1 xl:gap-1.5 2xl:gap-2">
              {/* Day & Chapter */}
              <span className="shrink-0 text-xs font-black tracking-tight text-[#8C522B] tabular-nums md:text-base 2xl:text-lg">
                <span className="xl:hidden">D{day}</span>
                <span className="hidden xl:inline">
                  {day > 7 ? `無盡D${day}` : `D${day}/7`}
                </span>
              </span>

              <span className="h-3.5 w-px shrink-0 bg-[#4A3525]/25 2xl:h-4" aria-hidden="true" />

              {/* Steps */}
              <span
                className="flex shrink-0 items-center gap-0.5 text-xs font-black tabular-nums md:text-base 2xl:text-lg"
                data-testid="hud-steps"
                title="剩餘步數"
              >
                <Footprints className="h-3 w-3 text-[#8C5E35] 2xl:h-4 2xl:w-4" />
                <span>{stepsLeft}</span>
              </span>

              <span className="h-3.5 w-px shrink-0 bg-[#4A3525]/25 2xl:h-4" aria-hidden="true" />

              {/* Gold */}
              <span
                className="flex shrink-0 items-center gap-0.5 text-xs font-black tabular-nums md:text-base 2xl:text-lg"
                data-testid="hud-gold"
                title="金幣"
              >
                <Coins className="h-3 w-3 text-[#C27832] 2xl:h-4 2xl:w-4" />
                <span>{shopGold}</span>
              </span>

              <span className="h-3.5 w-px shrink-0 bg-[#4A3525]/25 2xl:h-4" aria-hidden="true" />

              {/* Spirit Stone Progress */}
              <div
                className="flex min-w-[44px] flex-col justify-center gap-0.5 xl:min-w-[66px] 2xl:min-w-[82px]"
                title="靈石目標進度"
              >
                <div className="flex items-center justify-between gap-0.5 text-xs leading-none font-black tabular-nums 2xl:text-sm">
                  <span className="flex items-center gap-0.5">
                    <Gem className="h-3 w-3 shrink-0 text-[#4A89B8] 2xl:h-4 2xl:w-4" />
                    <span className="md:text-base md:leading-none 2xl:text-lg">{formatCompactNumber(stageScore)}</span>
                  </span>
                  <span className="text-xs font-bold text-[#4A3525]/75 2xl:text-sm">
                    /{formatCompactNumber(targetScore)}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full border border-[#4A3525]/40 bg-[#E8D5BE] 2xl:h-2">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#F4B942] to-[#E85D4A] transition-all duration-300"
                    style={{ width: `${scorePct}%` }}
                  />
                </div>
              </div>

              <span className="h-3.5 w-px shrink-0 bg-[#4A3525]/25 2xl:h-4" aria-hidden="true" />

              {/* Fever Shaker Meter */}
              <button
                type="button"
                onClick={() => {
                  if (feverReady) activateFever();
                }}
                disabled={!feverReady}
                className={`flex shrink-0 items-center gap-0.5 rounded-lg px-0.5 py-0.5 text-xs font-black tabular-nums transition-transform 2xl:px-1 2xl:text-base ${
                  isFeverActive
                    ? 'animate-pulse bg-[#E85D4A] text-[#FFF8EE]'
                    : feverReady
                    ? 'cursor-pointer bg-[#F4B942] text-[#4A3525] hover:scale-105 active:translate-y-0.5'
                    : 'cursor-default text-[#4A3525]/85'
                }`}
                title={feverReady ? '點擊開啟狂熱搖搖杯！' : '狂熱雪克條'}
              >
                <Flame className="h-3 w-3 text-[#D96B27] 2xl:h-4 2xl:w-4" />
                <span>{isFeverActive ? '狂熱!' : `${Math.min(100, Math.round(feverCharge))}%`}</span>
              </button>
            </div>

            {/* Integrated Secondary Row inside Desktop Wooden Plaque (Chapter + Season Bracket; zero extra floating bar) */}
            {bandCfg && (
              <div className="mt-0.5 hidden items-center justify-between gap-1.5 border-t border-[#4A3525]/20 pt-0.5 text-xs md:flex 2xl:mt-1 2xl:pt-1 2xl:text-sm">
                <span
                  data-testid="hud-chapter-label"
                  className="font-bold text-[#8C5E35] tabular-nums"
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
                  className="inline-flex cursor-pointer items-center gap-1 font-black text-[#4A3525] tabular-nums hover:text-[#8C522B]"
                  title="查看本季檔位與難度階級"
                >
                  <Calendar className="h-3 w-3 shrink-0 text-[#8C522B] 2xl:h-3.5 2xl:w-3.5" />
                  <span>
                    {bandCfg.shortName}・第{activeTier}階
                  </span>
                  {weekend.isWeekend && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-[#F4B942] px-1 text-xs font-black text-[#4A3525]">
                      <Sparkles className="h-3 w-3 shrink-0" />
                      週末
                    </span>
                  )}
                </button>
              </div>
            )}
          </div>

          {comboCount > 1 && (
            <div className="shrink-0 rounded-full border-2 border-[#4A3525] bg-[#E85D4A] px-2 py-0.5 text-xs font-black text-[#FFF8EE] tabular-nums shadow-[0_2px_0_#4A3525]">
              ×{comboCount}
            </div>
          )}
        </div>

        {/* Top-Right Floating Circular Craft Buttons (strictly 3 buttons: 衣櫃 / 圖鑑 / 設定; >=44px mobile, 48-56px & gap>=10px desktop) */}
        <div
          data-testid="hud-right-buttons"
          className="pointer-events-auto relative flex shrink-0 items-center gap-1.5 md:gap-2.5"
        >
          <button
            type="button"
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              setShowGachaDressing(true);
            }}
            className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border-2 border-[#4A3525] bg-[#FFF8EE] text-[#4A3525] shadow-[0_3px_0_#4A3525] transition-transform hover:scale-105 active:translate-y-0.5 md:h-[52px] md:w-[52px]"
            title="衣櫃與扭蛋"
            aria-label="衣櫃與扭蛋"
          >
            <Shirt className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              setShowRecipeBook(true);
            }}
            className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border-2 border-[#4A3525] bg-[#FFF3C4] text-[#4A3525] shadow-[0_3px_0_#4A3525] transition-transform hover:scale-105 active:translate-y-0.5 md:h-[52px] md:w-[52px]"
            title="靈茶圖鑑"
            aria-label="靈茶圖鑑"
          >
            <BookOpen className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              setSettingsOpen((v) => !v);
            }}
            className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border-2 border-[#4A3525] bg-[#F5E6D3] text-[#4A3525] shadow-[0_3px_0_#4A3525] transition-transform hover:scale-105 active:translate-y-0.5 md:h-[52px] md:w-[52px]"
            title="設定與指南"
            aria-label="設定與指南"
          >
            <Settings className="h-5 w-5" />
          </button>

          {/* Settings Wooden Popover */}
          {settingsOpen && (
            <div className="absolute top-12 right-0 z-40 w-64 rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE] p-4 text-sm text-[#4A3525] shadow-[0_6px_0_#4A3525] md:top-14">
              <div className="mb-3 flex items-center justify-between font-black">
                <span>茶舖設定</span>
                <button
                  type="button"
                  onClick={() => updateAudio({ muted: !audioSettings.muted })}
                  className="flex items-center gap-1 rounded-lg border border-[#4A3525] bg-[#F5E6D3] px-2 py-1 text-xs font-bold"
                >
                  {audioSettings.muted ? (
                    <>
                      <VolumeX className="h-3.5 w-3.5" /> 靜音
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3.5 w-3.5" /> 開啟
                    </>
                  )}
                </button>
              </div>

              <div className="mb-2.5 flex items-center justify-between text-xs font-bold text-[#4A3525]/85 tabular-nums">
                <span>今日免費整理</span>
                <span>{freeMovesLeft}/3</span>
              </div>

              <div className="mb-2.5 rounded-xl border border-[#4A3525]/25 bg-[#F5E6D3] px-2.5 py-1.5 text-xs">
                <div className="flex items-center justify-between font-black">
                  <span>{bandCfg ? `${bandCfg.name}（${bandCfg.shortName}）` : '尚未登記檔位'}</span>
                  <span className="tabular-nums">第 {activeTier} 階</span>
                </div>
                <div className="mt-0.5 text-[#8C5E35] tabular-nums">
                  {season.seasonId} 賽季 · 第 {currentChapter.index} 章「{currentChapter.title}」 · {weekend.dayLabel}
                </div>
              </div>

              <label className="mb-2.5 block text-xs font-bold">
                背景音樂 ({Math.round(audioSettings.bgmVolume * 100)}%)
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audioSettings.bgmVolume}
                  onChange={(e) => updateAudio({ bgmVolume: Number(e.target.value) })}
                  className="mt-1 w-full accent-[#C89B6E]"
                />
              </label>

              <label className="mb-3 block text-xs font-bold">
                音效音量 ({Math.round(audioSettings.sfxVolume * 100)}%)
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audioSettings.sfxVolume}
                  onChange={(e) => updateAudio({ sfxVolume: Number(e.target.value) })}
                  className="mt-1 w-full accent-[#C89B6E]"
                />
              </label>

              <div className="mb-3 flex items-center justify-between text-xs font-bold">
                <span>震動回饋</span>
                <button
                  type="button"
                  onClick={() => setHapticsEnabled(!hapticsEnabled)}
                  className={`rounded-lg border border-[#4A3525] px-2.5 py-1 text-xs font-bold ${
                    hapticsEnabled ? 'bg-[#8CD790]' : 'bg-[#E8D5BE]'
                  }`}
                >
                  {hapticsEnabled ? '開' : '關'}
                </button>
              </div>

              <div className="flex flex-col gap-2 border-t border-[#4A3525]/20 pt-2.5">
                <button
                  type="button"
                  onClick={() => {
                    useGameStore.setState({ activeDayGuideDay: day });
                    setSettingsOpen(false);
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-[#4A3525] bg-[#FFF3C4] py-1.5 text-xs font-bold"
                >
                  <Compass className="h-3.5 w-3.5" />
                  查看今日營業指南
                </button>
                {isDebugEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsOpen(false);
                      onToggleDebug();
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-[#4A3525] bg-[#EFE3F7] py-1.5 text-xs font-bold"
                  >
                    <Bug className="h-3.5 w-3.5" />
                    開啟 Debug 面板
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    restartRun();
                  }}
                  className="rounded-xl border border-[#4A3525] bg-[#F7A072] py-1.5 text-xs font-black text-[#4A3525]"
                >
                  重新開局
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
