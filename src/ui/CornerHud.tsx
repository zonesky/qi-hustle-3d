import { useState } from 'react';
import { Volume2, VolumeX, Bug, Compass, Gem, Calendar, Sparkles } from 'lucide-react';
import { audioManager } from '../audio';
import { getDifficultyBandConfig } from '../data';
import { formatCompactNumber, getChapterForBusinessDay, getNextBusinessDayToPlay, getWeekendStatus } from '../engine';
import { useGameStore } from '../store/useGameStore';
import { CraftIcon, PaperButton } from './kit';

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
        className="flex items-start justify-between gap-1.5 md:gap-3"
      >
        {/* Top-Left Handcrafted Hinoki & Washi Shop Plaque */}
        <div
          className="pointer-events-auto flex min-w-0 shrink items-center gap-1.5"
          style={{ transform: 'scale(var(--ui-scale))', transformOrigin: 'top left' }}
        >
          <div
            data-testid="hud-wooden-plaque"
            className="craft-wood-plaque flex min-h-[42px] flex-col justify-center px-1.5 py-0.5 text-xs md:min-h-[48px] md:px-1.5 md:py-1 xl:px-2.5 2xl:px-3.5 2xl:py-2"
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
                className="flex shrink-0 items-center gap-0.5 text-xs font-black tabular-nums md:text-sm xl:text-base 2xl:text-lg"
                data-testid="hud-steps"
                title="剩餘步數"
              >
                <CraftIcon assetKey="ui_pill_steps" alt="步數" className="h-3.5 w-3.5 xl:h-4 xl:w-4 2xl:h-5 2xl:w-5" />
                <span>{stepsLeft}</span>
              </span>

              <span className="h-3 w-px shrink-0 bg-[#7A4E2D]/30 md:h-3.5 2xl:h-4" aria-hidden="true" />

              {/* Gold */}
              <span
                className="flex shrink-0 items-center gap-0.5 text-xs font-black tabular-nums md:text-sm xl:text-base 2xl:text-lg"
                data-testid="hud-gold"
                title="金幣"
              >
                <CraftIcon assetKey="ui_gold_coin" alt="金幣" className="h-3.5 w-3.5 xl:h-4 xl:w-4 2xl:h-5 2xl:w-5" />
                <span>{shopGold}</span>
              </span>

              <span className="h-3 w-px shrink-0 bg-[#7A4E2D]/30 md:h-3.5 2xl:h-4" aria-hidden="true" />

              {/* Spirit Stone Progress */}
              <div
                className="flex min-w-[40px] flex-col justify-center gap-0.5 xl:min-w-[66px] 2xl:min-w-[82px]"
                title="靈石目標進度"
              >
                <div className="flex items-center justify-between gap-0.5 text-xs leading-none font-black tabular-nums 2xl:text-sm">
                  <span className="flex items-center gap-0.5">
                    <Gem className="h-3 w-3 shrink-0 text-[#3F7D9E] 2xl:h-4 2xl:w-4" />
                    <span className="md:text-sm md:leading-none xl:text-base 2xl:text-lg">{formatCompactNumber(stageScore)}</span>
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

              <span className="h-3 w-px shrink-0 bg-[#7A4E2D]/30 md:h-3.5 2xl:h-4" aria-hidden="true" />

              {/* Fever Shaker Meter */}
              <button
                type="button"
                onClick={() => {
                  if (feverReady) activateFever();
                }}
                disabled={!feverReady}
                className={`flex shrink-0 items-center gap-0.5 rounded-lg px-0.5 py-0.5 text-xs font-black tabular-nums transition-transform xl:px-1 2xl:px-1.5 2xl:text-base ${
                  isFeverActive
                    ? 'animate-pulse bg-[#D94B38] text-[#FFF8EE]'
                    : feverReady
                    ? 'cursor-pointer bg-[#F4C453] text-[#4A3525] shadow-[0_1.5px_0_#6E4526] hover:scale-105 active:translate-y-0.5'
                    : 'cursor-default text-[#5C3820]'
                }`}
                title={feverReady ? '點擊開啟狂熱搖搖杯！' : '狂熱雪克條'}
              >
                <CraftIcon assetKey="ui_fever_flame" alt="狂熱" className="h-3.5 w-3.5 xl:h-4 xl:w-4 2xl:h-5 2xl:w-5" />
                <span>{isFeverActive ? '狂熱!' : `${Math.min(100, Math.round(feverCharge))}%`}</span>
              </button>
            </div>

            {/* Integrated Secondary Row inside Desktop Wooden Plaque */}
            {bandCfg && (
              <div className="mt-0.5 hidden items-center justify-between gap-1.5 border-t border-dashed border-[#7A4E2D]/35 pt-0.5 text-xs md:flex 2xl:mt-1 2xl:pt-1 2xl:text-sm">
                <span
                  data-testid="hud-chapter-label"
                  className="font-bold text-[#75563E] tabular-nums"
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
                  className="inline-flex cursor-pointer items-center gap-1 font-black text-[#4A3525] tabular-nums hover:text-[#B83828]"
                  title="查看本季檔位與難度階級"
                >
                  <Calendar className="h-3 w-3 shrink-0 text-[#7A4E2D] 2xl:h-3.5 2xl:w-3.5" />
                  <span>
                    {bandCfg.shortName}・第{activeTier}階
                  </span>
                  {weekend.isWeekend && (
                    <span className="craft-stamp craft-stamp-gold px-1 py-0 text-xs">
                      <Sparkles className="h-3 w-3 shrink-0" />
                      週末
                    </span>
                  )}
                </button>
              </div>
            )}
          </div>

          {comboCount > 1 && (
            <div className="craft-stamp craft-stamp-vermilion shrink-0 px-2 py-1 text-xs tabular-nums shadow-[0_2px_0_#7B2216]">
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
            className="craft-seal-btn flex h-11 w-11 cursor-pointer items-center justify-center p-1.5 md:h-[52px] md:w-[52px]"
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
            className="craft-seal-btn flex h-11 w-11 cursor-pointer items-center justify-center p-1.5 md:h-[52px] md:w-[52px]"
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
            className="craft-seal-btn flex h-11 w-11 cursor-pointer items-center justify-center p-1.5 md:h-[52px] md:w-[52px]"
            title="設定與指南"
            aria-label="設定與指南"
          >
            <CraftIcon assetKey="ui_btn_more" alt="設定與指南" className="h-8 w-8 md:h-9 md:w-9" />
          </button>

          {/* Settings Hinoki & Washi Ledger Popover */}
          {settingsOpen && (
            <div className="craft-hinoki-modal absolute top-12 right-0 z-40 w-64 overflow-hidden text-sm md:top-14">
              <div className="craft-hinoki-header flex items-center justify-between px-3.5 py-2 text-[#FFF7E8]">
                <span className="font-black tracking-wide">茶舖帳本設定</span>
                <button
                  type="button"
                  onClick={() => updateAudio({ muted: !audioSettings.muted })}
                  className="flex cursor-pointer items-center gap-1 rounded-md border border-[#F3D9B4]/50 bg-[#5C3820] px-2 py-0.5 text-xs font-bold text-[#FFF7E8]"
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

              <div className="craft-washi-surface p-3.5">
                <div className="mb-2.5 flex items-center justify-between text-xs font-bold text-[#5C3820] tabular-nums">
                  <span>今日免費整理</span>
                  <span className="craft-stamp craft-stamp-wood">{freeMovesLeft}/3</span>
                </div>

                <div className="craft-card-washi-inset mb-2.5 px-2.5 py-1.5 text-xs">
                  <div className="flex items-center justify-between font-black">
                    <span>{bandCfg ? `${bandCfg.name}（${bandCfg.shortName}）` : '尚未登記檔位'}</span>
                    <span className="tabular-nums">第 {activeTier} 階</span>
                  </div>
                  <div className="mt-0.5 text-[#75563E] tabular-nums">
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
                    className="mt-1 w-full accent-[#B83828]"
                  />
                </label>

                <label className="mb-2 block text-xs font-bold">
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

                <label className="mb-2.5 block text-xs font-bold">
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

                <label className="mb-2.5 block text-xs font-bold">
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

                <div className="mb-2 flex items-center justify-between text-xs font-bold">
                  <span>震動回饋</span>
                  <PaperButton
                    size="sm"
                    variant={hapticsEnabled ? 'jade' : 'washi'}
                    onClick={() => setHapticsEnabled(!hapticsEnabled)}
                    className="min-h-[26px] px-2.5 py-0.5"
                  >
                    {hapticsEnabled ? '開' : '關'}
                  </PaperButton>
                </div>

                <div className="mb-2 flex items-center justify-between text-xs font-bold">
                  <span>減少閃光</span>
                  <PaperButton
                    size="sm"
                    variant={audioSettings.reduceFlashing ? 'jade' : 'washi'}
                    onClick={() =>
                      updateAudio({ reduceFlashing: !audioSettings.reduceFlashing })
                    }
                    className="min-h-[26px] px-2.5 py-0.5"
                  >
                    {audioSettings.reduceFlashing ? '開' : '關'}
                  </PaperButton>
                </div>

                <div className="mb-3 flex items-center justify-between text-xs font-bold">
                  <span>減少鏡頭晃動</span>
                  <PaperButton
                    size="sm"
                    variant={audioSettings.reduceCameraMotion ? 'jade' : 'washi'}
                    onClick={() =>
                      updateAudio({ reduceCameraMotion: !audioSettings.reduceCameraMotion })
                    }
                    className="min-h-[26px] px-2.5 py-0.5"
                  >
                    {audioSettings.reduceCameraMotion ? '開' : '關'}
                  </PaperButton>
                </div>

                <div className="flex flex-col gap-2 border-t border-dashed border-[#7A4E2D]/35 pt-2.5">
                  <PaperButton
                    size="sm"
                    variant="gold"
                    onClick={() => {
                      useGameStore.setState({ activeDayGuideDay: day });
                      setSettingsOpen(false);
                    }}
                    className="w-full"
                  >
                    <Compass className="h-3.5 w-3.5" />
                    查看今日營業指南
                  </PaperButton>
                  {isDebugEnabled && (
                    <PaperButton
                      size="sm"
                      variant="washi"
                      onClick={() => {
                        setSettingsOpen(false);
                        onToggleDebug();
                      }}
                      className="w-full"
                    >
                      <Bug className="h-3.5 w-3.5" />
                      開啟 Debug 面板
                    </PaperButton>
                  )}
                  <PaperButton
                    size="sm"
                    variant="vermilion"
                    onClick={() => {
                      setSettingsOpen(false);
                      restartRun();
                    }}
                    className="w-full"
                  >
                    重新開局
                  </PaperButton>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
