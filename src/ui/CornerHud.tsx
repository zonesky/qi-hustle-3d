import { useState } from 'react';
import { Volume2, VolumeX, BookOpen, Shirt, Settings, Flame, Bug, Compass, Footprints, Coins, Gem } from 'lucide-react';
import { audioManager } from '../audio';
import { formatCompactNumber } from '../engine';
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

  const updateAudio = (patch: Partial<typeof audioSettings>) => {
    const next = audioManager.setSettings(patch);
    setAudioSettings(next);
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-2.5 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        {/* Top-Left Compact Handcrafted Wooden Plaque */}
        <div
          className="pointer-events-auto flex min-w-0 max-w-[calc(100%-148px)] flex-col gap-1.5 sm:max-w-none sm:shrink-0"
          style={{ transform: 'scale(var(--ui-scale))', transformOrigin: 'top left' }}
        >
          <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE]/95 px-2.5 py-1.5 shadow-[0_4px_0_#4A3525] sm:gap-2 sm:px-3 sm:py-2">
            {/* Day Plaque */}
            <div className="flex items-center gap-1 rounded-xl border border-[#4A3525]/35 bg-[#C89B6E] px-2.5 py-0.5 text-xs font-black text-[#FFF8EE] tabular-nums sm:text-sm">
              <span>{day > 7 ? `無盡 D${day}` : `D${day}/7`}</span>
            </div>

            {/* Steps Pill */}
            <div
              className="flex items-center gap-1 rounded-xl border border-[#4A3525]/25 bg-[#F5E6D3] px-2.5 py-0.5 text-xs font-bold text-[#4A3525] tabular-nums sm:text-sm"
              data-testid="hud-steps"
            >
              <Footprints className="h-3.5 w-3.5 text-[#8C5E35]" />
              <span>{stepsLeft}</span>
            </div>

            {/* Gold Pill */}
            <div
              className="flex items-center gap-1 rounded-xl border border-[#4A3525]/25 bg-[#FFF3C4] px-2.5 py-0.5 text-xs font-bold text-[#4A3525] tabular-nums sm:text-sm"
              data-testid="hud-gold"
            >
              <Coins className="h-3.5 w-3.5 text-[#C27832]" />
              <span>{shopGold}</span>
            </div>

            {/* Spirit Stone Progress */}
            <div className="flex min-w-[116px] flex-col gap-0.5 sm:min-w-[144px]">
              <div className="flex items-center justify-between text-xs font-bold text-[#4A3525] tabular-nums">
                <span className="flex items-center gap-1">
                  <Gem className="h-3.5 w-3.5 text-[#4A89B8]" />
                  {formatCompactNumber(stageScore)}
                </span>
                <span className="text-[#4A3525]/70">/ {formatCompactNumber(targetScore)}</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full border border-[#4A3525]/40 bg-[#E8D5BE]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#F4B942] to-[#E85D4A] transition-all duration-300"
                  style={{ width: `${scorePct}%` }}
                />
              </div>
            </div>

            {/* Fever Shaker Meter */}
            <button
              type="button"
              onClick={() => {
                if (feverReady) activateFever();
              }}
              disabled={!feverReady}
              className={`flex items-center gap-1 rounded-xl border border-[#4A3525] px-2.5 py-1 text-xs font-black tabular-nums transition-transform ${
                isFeverActive
                  ? 'animate-pulse bg-[#E85D4A] text-[#FFF8EE]'
                  : feverReady
                  ? 'cursor-pointer bg-[#F4B942] text-[#4A3525] shadow-[0_2px_0_#4A3525] hover:scale-105 active:translate-y-0.5'
                  : 'cursor-default bg-[#EFE2CF] text-[#4A3525]/80'
              }`}
              title={feverReady ? '點擊開啟狂熱搖搖杯！' : '狂熱雪克條'}
            >
              <Flame className="h-3.5 w-3.5" />
              <span>{isFeverActive ? '狂熱中!' : `${Math.min(100, Math.round(feverCharge))}%`}</span>
            </button>
          </div>

          {/* Dynamic Combo & Free-Move Pills */}
          <div className="flex items-center gap-1.5">
            {comboCount > 1 && (
              <div className="rounded-full border-2 border-[#4A3525] bg-[#E85D4A] px-2.5 py-0.5 text-xs font-black text-[#FFF8EE] tabular-nums shadow-[0_2px_0_#4A3525]">
                連擊 ×{comboCount}
              </div>
            )}
            <div className="rounded-full border border-[#4A3525]/60 bg-[#FFF8EE]/90 px-2.5 py-0.5 text-xs font-bold text-[#4A3525] tabular-nums shadow-sm">
              整理 {freeMovesLeft}/3
            </div>
          </div>
        </div>

        {/* Top-Right Floating Circular Craft Buttons */}
        <div
          className="pointer-events-auto relative flex shrink-0 items-center gap-1.5 sm:gap-2"
          style={{ transform: 'scale(var(--ui-scale))', transformOrigin: 'top right' }}
        >
          <button
            type="button"
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              setShowGachaDressing(true);
            }}
            className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#4A3525] bg-[#FFF8EE] text-[#4A3525] shadow-[0_3px_0_#4A3525] transition-transform hover:scale-105 active:translate-y-0.5 sm:h-11 sm:w-11"
            title="衣櫃與扭蛋"
            aria-label="衣櫃與扭蛋"
          >
            <Shirt className="h-4 w-4 sm:h-5 sm:w-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              setShowRecipeBook(true);
            }}
            className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#4A3525] bg-[#FFF3C4] text-[#4A3525] shadow-[0_3px_0_#4A3525] transition-transform hover:scale-105 active:translate-y-0.5 sm:h-11 sm:w-11"
            title="靈茶圖鑑"
            aria-label="靈茶圖鑑"
          >
            <BookOpen className="h-4 w-4 sm:h-5 sm:w-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              audioManager.playSfx('sfx_ui_click');
              setSettingsOpen((v) => !v);
            }}
            className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#4A3525] bg-[#F5E6D3] text-[#4A3525] shadow-[0_3px_0_#4A3525] transition-transform hover:scale-105 active:translate-y-0.5 sm:h-11 sm:w-11"
            title="設定與指南"
            aria-label="設定與指南"
          >
            <Settings className="h-4 w-4 sm:h-5 sm:w-5" />
          </button>

          {isDebugEnabled && (
            <button
              type="button"
              onClick={onToggleDebug}
              className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#4A3525] bg-[#EFE3F7] text-[#4A3525] shadow-[0_3px_0_#4A3525] transition-transform hover:scale-105 active:translate-y-0.5 sm:h-11 sm:w-11"
              title="Debug 面板"
              aria-label="Debug 面板"
            >
              <Bug className="h-4 w-4 sm:h-5 sm:w-5" />
            </button>
          )}

          {/* Settings Wooden Popover */}
          {settingsOpen && (
            <div className="absolute top-13 right-0 z-40 w-64 rounded-2xl border-2 border-[#4A3525] bg-[#FFF8EE] p-4 text-sm text-[#4A3525] shadow-[0_6px_0_#4A3525]">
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
