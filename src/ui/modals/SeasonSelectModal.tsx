import { useState } from 'react';
import { Calendar, Lock, ShieldAlert, Sparkles } from 'lucide-react';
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
import { CraftIcon, PaperButton } from '../kit';

const BAND_META: Record<DifficultyBand, { stamp: string; assetKey: string; selectedRing: string }> = {
  novice: {
    stamp: 'craft-stamp-jade',
    assetKey: 'item_tea_1',
    selectedRing: 'ring-2 ring-[#3F7D68] bg-[#EFF7F1]',
  },
  normal: {
    stamp: 'craft-stamp-gold',
    assetKey: 'ui_fever_flame',
    selectedRing: 'ring-2 ring-[#C87A2B] bg-[#FFF5DA]',
  },
  expert: {
    stamp: 'craft-stamp-vermilion',
    assetKey: 'item_tea_6',
    selectedRing: 'ring-2 ring-[#B83828] bg-[#FCEAE2]',
  },
};

export function SeasonSelectModal() {
  const showSeasonSelect = useGameStore((s) => s.showSeasonSelect);
  const season = useGameStore((s) => s.season);
  const highestClearDay = useGameStore((s) => s.highestClearDay);
  const selectSeasonBand = useGameStore((s) => s.selectSeasonBand);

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
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#2E1E13]/62 p-2 backdrop-blur-[2px] sm:p-5"
      style={{
        paddingTop: 'max(10px, env(safe-area-inset-top))',
        paddingBottom: 'max(10px, env(safe-area-inset-bottom))',
      }}
    >
      <div className="ui-modal-scale craft-hinoki-modal relative flex max-h-[96dvh] w-full max-w-3xl flex-col overflow-hidden sm:max-h-[92dvh]">
        {/* Carved Hinoki Header */}
        <div className="craft-hinoki-header flex flex-col items-center gap-1 px-4 py-2.5 text-center sm:px-6 sm:py-3.5">
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <span
              data-testid="season-window-badge"
              className="craft-stamp craft-stamp-wood tabular-nums"
            >
              <Calendar className="h-3.5 w-3.5 shrink-0 text-[#7A4E2D]" />
              <span>
                {seasonLabel} · 本季剩 {daysLeft} 天
              </span>
            </span>
            <span
              data-testid="season-weekend-badge"
              className={`craft-stamp ${weekend.isWeekend ? 'craft-stamp-gold' : 'craft-stamp-wood'}`}
            >
              <Sparkles className="h-3 w-3 shrink-0" />
              <span>
                {weekend.dayLabel} · {weekend.modeLabel}
              </span>
            </span>
          </div>

          <h2 className="text-base font-black tracking-wide text-[#FFF7E8] sm:text-xl">
            {SEASON_COPY.modalTitle}
          </h2>
          <p className="text-xs font-bold text-[#F3D9B4]">{SEASON_COPY.modalSubtitle}</p>
        </div>

        {/* 3 Handcrafted Wooden Plaques on Washi Surface */}
        <div className="craft-washi-surface flex-1 overflow-y-auto p-3 sm:p-5">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3.5">
            {DIFFICULTY_BANDS.map((band) => {
              const isRecommended = recommendedBand === band.id;
              const isSelected = confirmingBand === band.id;
              const meta = BAND_META[band.id];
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
                  className={`craft-card-washi relative flex cursor-pointer flex-col justify-between gap-2 p-2.5 text-left transition-transform hover:-translate-y-1 active:translate-y-0.5 sm:gap-3 sm:p-3.5 ${
                    isSelected ? meta.selectedRing : ''
                  }`}
                >
                  <div className="space-y-1.5 sm:space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className={`craft-stamp ${meta.stamp} tabular-nums`}>
                        <CraftIcon assetKey={meta.assetKey} alt={band.name} className="h-3.5 w-3.5" />
                        <span>{band.tierRangeLabel}</span>
                      </span>

                      {isRecommended && (
                        <span
                          data-testid={`band-recommended-stamp-${band.id}`}
                          className="craft-stamp craft-stamp-vermilion"
                        >
                          紅繩・{SEASON_COPY.recommendedStamp}
                        </span>
                      )}
                    </div>

                    <div className="border-b border-dashed border-[#7A4E2D]/35 pb-1.5">
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-base font-black text-[#4A3525]">{band.name}</span>
                        <span className="text-xs font-bold text-[#75563E]">({band.shortName})</span>
                      </div>
                      <p className="mt-0.5 text-xs leading-snug font-bold text-[#4A3525]">
                        {band.tagline}
                      </p>
                    </div>

                    <div className="craft-card-washi-inset px-2 py-1.5 text-xs leading-snug text-[#4A3525]">
                      {band.lockNotice}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <p className="hidden rounded-lg border border-[#C89B6E]/45 bg-[#F5E9D6] px-2 py-1.5 text-xs leading-snug font-bold text-[#75563E] sm:block">
                      「{band.flavorText}」
                    </p>
                    <div className="craft-btn craft-btn-gold w-full py-1.5 text-center text-xs">
                      登記「{band.name}」
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="craft-hinoki-footer flex flex-col gap-1 border-t-2 border-[#C89B6E]/60 px-4 py-2 text-center text-xs font-bold text-[#75563E] sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-2.5 sm:text-left">
          <span className="inline-flex items-center justify-center gap-1 sm:justify-start">
            <Lock className="h-3.5 w-3.5 shrink-0 text-[#7A4E2D]" />
            <span>{SEASON_COPY.separatePoolNotice}</span>
          </span>
          <span className="tabular-nums">點選木牌後需二次確認才會鎖定本季。</span>
        </div>

        {/* Secondary Confirmation Overlay */}
        {confirmingCfg && (
          <div
            data-testid="season-confirm-dialog"
            className="absolute inset-0 z-10 flex items-center justify-center bg-[#2E1E13]/68 p-4 backdrop-blur-[1px]"
          >
            <div className="craft-hinoki-modal w-full max-w-sm overflow-hidden text-center">
              <div className="craft-hinoki-header flex items-center justify-center gap-2 px-4 py-2.5 text-[#FFF7E8]">
                <ShieldAlert className="h-4 w-4 text-[#F4C453]" />
                <h3 className="text-base font-black">確定鎖定「{confirmingCfg.name}」？</h3>
              </div>
              <div className="craft-washi-surface p-4">
                <p className="text-xs font-black text-[#B83828]">{SEASON_COPY.confirmWarning}</p>
                <p className="mt-1 text-xs font-bold text-[#5C3820] tabular-nums">
                  本月可用：{confirmingCfg.tierRangeLabel} · 剩餘 {daysLeft} 天
                </p>

                <div className="mt-4 flex gap-2">
                  <PaperButton
                    size="sm"
                    variant="washi"
                    data-testid="season-cancel-btn"
                    onClick={() => setConfirmingBand(null)}
                    className="flex-1"
                  >
                    再想想
                  </PaperButton>
                  <PaperButton
                    size="sm"
                    variant="vermilion"
                    silent
                    data-testid="season-confirm-btn"
                    onClick={() => {
                      audioManager.playSfx('sfx_shutter_open');
                      const target = confirmingCfg.id;
                      setConfirmingBand(null);
                      selectSeasonBand(target);
                    }}
                    className="flex-1"
                  >
                    確認鎖定開張
                  </PaperButton>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
