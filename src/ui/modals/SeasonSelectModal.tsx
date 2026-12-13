import { useState } from 'react';
import { Calendar, Crown, Flame, Lock, ShieldAlert, Sparkles, Sprout } from 'lucide-react';
import { audioManager } from '../../audio';
import { DIFFICULTY_BANDS, SEASON_COPY } from '../../data';
import {
  daysRemainingInSeason,
  formatSeasonLabel,
  getWeekendStatus,
  recommendBandForPlayer,
} from '../../engine';
import { useGameStore } from '../../store/useGameStore';
import type { DifficultyBand } from '../../types/season';

const BAND_BADGE_STYLE: Record<DifficultyBand, string> = {
  novice: 'bg-[#D6EAD0] text-[#4A3525]',
  normal: 'bg-[#FFE0B5] text-[#4A3525]',
  expert: 'bg-[#F8CFC2] text-[#4A3525]',
};

const BAND_CARD_SELECTED_STYLE: Record<DifficultyBand, string> = {
  novice: 'bg-[#EEF7EA] ring-2 ring-[#4A8B4F]',
  normal: 'bg-[#FFF3C4] ring-2 ring-[#C87A2B]',
  expert: 'bg-[#FDE6DF] ring-2 ring-[#C84B31]',
};

function BandIcon({ id, className }: { id: DifficultyBand; className?: string }) {
  const cls = className ?? 'h-4 w-4 shrink-0';
  switch (id) {
    case 'novice':
      return <Sprout className={cls} />;
    case 'normal':
      return <Flame className={cls} />;
    case 'expert':
      return <Crown className={cls} />;
  }
}

export function SeasonSelectModal() {
  const showSeasonSelect = useGameStore((s) => s.showSeasonSelect);
  const season = useGameStore((s) => s.season);
  const highestClearDay = useGameStore((s) => s.highestClearDay);
  const selectSeasonBand = useGameStore((s) => s.selectSeasonBand);

  // Never pre-selected (§6): player must explicitly click a wooden plaque
  const [confirmingBand, setConfirmingBand] = useState<DifficultyBand | null>(null);

  if (!showSeasonSelect) return null;

  const seasonLabel = formatSeasonLabel(season.seasonId);
  const daysLeft = daysRemainingInSeason();
  const weekend = getWeekendStatus();
  const recommendedBand = recommendBandForPlayer({
    savedTier: season.selectedTier,
    highestClearDay,
  });
  const confirmingCfg = confirmingBand
    ? DIFFICULTY_BANDS.find((b) => b.id === confirmingBand) ?? null
    : null;

  return (
    <div
      data-testid="season-select-modal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#362519]/55 p-2 backdrop-blur-[2px] sm:p-5"
    >
      <div className="ui-modal-scale relative flex max-h-[96dvh] w-full max-w-3xl flex-col rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-3 text-[#4A3525] shadow-[0_8px_0_#4A3525] sm:max-h-[92dvh] sm:p-6 sm:shadow-[0_10px_0_#4A3525]">
        {/* Header */}
        <div className="mb-2 flex flex-col gap-1 text-center sm:mb-3.5">
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <span
              data-testid="season-window-badge"
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#4A3525] bg-[#F5E6D3] px-2.5 py-0.5 text-xs font-black tabular-nums"
            >
              <Calendar className="h-3.5 w-3.5 shrink-0 text-[#8C522B]" />
              <span>
                {seasonLabel} · 本季剩 {daysLeft} 天
              </span>
            </span>
            <span
              data-testid="season-weekend-badge"
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#4A3525] px-2.5 py-0.5 text-xs font-black ${
                weekend.isWeekend ? 'bg-[#F4B942] text-[#4A3525]' : 'bg-[#EFE2CF] text-[#4A3525]'
              }`}
            >
              <Sparkles className="h-3 w-3 shrink-0" />
              <span>
                {weekend.dayLabel} · {weekend.modeLabel}
              </span>
            </span>
          </div>

          <h2 className="text-base font-black sm:text-xl">{SEASON_COPY.modalTitle}</h2>
          <p className="text-xs font-bold text-[#8C5E35]">{SEASON_COPY.modalSubtitle}</p>
        </div>

        {/* 3 Wooden Plaques */}
        <div className="grid flex-1 grid-cols-1 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-3 sm:gap-3">
          {DIFFICULTY_BANDS.map((band) => {
            const isRecommended = recommendedBand === band.id;
            const isSelected = confirmingBand === band.id;
            return (
              <button
                key={band.id}
                type="button"
                data-testid={`band-card-${band.id}`}
                data-recommended={isRecommended ? 'true' : 'false'}
                data-selected={isSelected ? 'true' : 'false'}
                onClick={() => {
                  audioManager.playSfx('sfx_ui_click');
                  setConfirmingBand(band.id);
                }}
                className={`relative flex cursor-pointer flex-col justify-between gap-1.5 rounded-2xl border-2 border-[#4A3525] p-2.5 text-left shadow-[0_3px_0_#4A3525] transition-transform hover:-translate-y-0.5 active:translate-y-0.5 sm:gap-2.5 sm:p-3.5 sm:shadow-[0_4px_0_#4A3525] ${
                  isSelected ? BAND_CARD_SELECTED_STYLE[band.id] : 'bg-[#F5E6D3]'
                }`}
              >
                <div className="space-y-1.5 sm:space-y-2">
                  {/* Top badge row */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#4A3525] px-2 py-0.5 text-xs font-black tabular-nums ${BAND_BADGE_STYLE[band.id]}`}
                    >
                      <BandIcon id={band.id} className="h-3.5 w-3.5 shrink-0" />
                      <span>{band.tierRangeLabel}</span>
                    </span>

                    {isRecommended && (
                      <span
                        data-testid={`band-recommended-stamp-${band.id}`}
                        className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md border border-[#A63A2B] bg-[#FCEAE2] px-1.5 py-0.5 text-xs font-black text-[#A63A2B]"
                      >
                        紅繩・{SEASON_COPY.recommendedStamp}
                      </span>
                    )}
                  </div>

                  {/* Band Name & One-line Positioning */}
                  <div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-base font-black">{band.name}</span>
                      <span className="text-xs font-bold text-[#8C5E35]">({band.shortName})</span>
                    </div>
                    <p className="mt-0.5 text-xs leading-snug font-bold text-[#4A3525]">
                      {band.tagline}
                    </p>
                  </div>

                  {/* Lock / Scope Notice */}
                  <div className="rounded-xl border border-[#4A3525]/25 bg-[#FFF8EE]/90 px-2 py-1 text-xs leading-snug text-[#4A3525]/90">
                    {band.lockNotice}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <p className="hidden rounded-xl border border-[#4A3525]/20 bg-[#FFF8EE]/75 px-2 py-1.5 text-xs leading-snug font-bold text-[#8C5E35] sm:block">
                    「{band.flavorText}」
                  </p>
                  <div className="w-full rounded-xl border border-[#4A3525] bg-[#F4B942] py-1 text-center text-xs font-black text-[#4A3525] shadow-[0_2px_0_#4A3525]">
                    登記「{band.name}」
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Footer lock & pool separation notice */}
        <div className="mt-2.5 flex flex-col gap-1 border-t-2 border-[#4A3525]/15 pt-2 text-center text-xs font-bold text-[#8C5E35] sm:mt-3 sm:flex-row sm:items-center sm:justify-between sm:pt-3 sm:text-left">
          <span className="inline-flex items-center justify-center gap-1 sm:justify-start">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>{SEASON_COPY.separatePoolNotice}</span>
          </span>
          <span className="tabular-nums">點選木牌後需二次確認才會鎖定本季。</span>
        </div>

        {/* Secondary Confirmation Overlay (§6: 需二次確認彈窗明示「選了本月不能換」) */}
        {confirmingCfg && (
          <div
            data-testid="season-confirm-dialog"
            className="absolute inset-0 z-10 flex items-center justify-center rounded-3xl bg-[#362519]/65 p-4 backdrop-blur-[1px]"
          >
            <div className="w-full max-w-sm rounded-2xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-4 text-center text-[#4A3525] shadow-[0_8px_0_#4A3525]">
              <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full border-2 border-[#4A3525] bg-[#FFE0B5]">
                <ShieldAlert className="h-5 w-5 text-[#A63A2B]" />
              </div>
              <h3 className="text-base font-black">
                確定鎖定「{confirmingCfg.name}」？
              </h3>
              <p className="mt-1 text-xs font-bold text-[#A63A2B]">
                {SEASON_COPY.confirmWarning}
              </p>
              <p className="mt-1 text-xs text-[#4A3525]/85 tabular-nums">
                本月可用：{confirmingCfg.tierRangeLabel} · 剩餘 {daysLeft} 天
              </p>

              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  data-testid="season-cancel-btn"
                  onClick={() => {
                    audioManager.playSfx('sfx_ui_click');
                    setConfirmingBand(null);
                  }}
                  className="flex-1 cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#F5E6D3] py-2 text-xs font-black text-[#4A3525]"
                >
                  再想想
                </button>
                <button
                  type="button"
                  data-testid="season-confirm-btn"
                  onClick={() => {
                    audioManager.playSfx('sfx_shutter_open');
                    const target = confirmingCfg.id;
                    setConfirmingBand(null);
                    selectSeasonBand(target);
                  }}
                  className="flex-1 cursor-pointer rounded-xl border-2 border-[#4A3525] bg-[#F4B942] py-2 text-xs font-black text-[#4A3525] shadow-[0_3px_0_#4A3525]"
                >
                  確認鎖定開張
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
