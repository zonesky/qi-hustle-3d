import { useState } from 'react';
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
import { CraftIcon, ModalFrame, PaperButton, StampBadge } from '../kit';

const BAND_META: Record<
  DifficultyBand,
  {
    tone: 'jade' | 'gold' | 'vermilion';
    symbol: string;
    tierTag: string;
    assetKey: string;
    selectedRing: string;
  }
> = {
  novice: {
    tone: 'jade',
    symbol: '●',
    tierTag: '入門',
    assetKey: 'item_tea_1',
    selectedRing: 'ring-2 ring-[#3F7D68] bg-[#EFF7F1]',
  },
  normal: {
    tone: 'gold',
    symbol: '◆',
    tierTag: '標準',
    assetKey: 'ui_fever_flame',
    selectedRing: 'ring-2 ring-[#C87A2B] bg-[#FFF5DA]',
  },
  expert: {
    tone: 'vermilion',
    symbol: '★',
    tierTag: '高手',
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
    <>
      <ModalFrame
        id="season-select-modal"
        open={showSeasonSelect}
        disableBackdropClose
        disableEscapeClose
        title={SEASON_COPY.modalTitle}
        subtitle={SEASON_COPY.modalSubtitle}
        maxWidthClass="max-w-3xl"
        bodyClassName="flex min-h-0 flex-col !overflow-hidden !p-0"
        headerIcon={
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1 shadow-[0_2px_0_#3A200F]">
            <CraftIcon assetKey="ui_day_plaque" alt="賽季檔位" className="h-9 w-9" />
          </div>
        }
        headerAccessory={
          <div className="hidden flex-wrap items-center justify-end gap-1.5 sm:flex">
            <span
              data-testid="season-window-badge"
              className="craft-stamp craft-stamp-wood tabular-nums"
            >
              <CraftIcon assetKey="ui_day_plaque" alt="賽季" className="h-3.5 w-3.5" />
              <span>
                {seasonLabel} · 剩 {daysLeft} 天
              </span>
            </span>
            <span
              data-testid="season-weekend-badge"
              className={`craft-stamp ${weekend.isWeekend ? 'craft-stamp-gold' : 'craft-stamp-wood'}`}
            >
              <span>
                {weekend.isWeekend ? '★' : '◆'} {weekend.dayLabel} · {weekend.modeLabel}
              </span>
            </span>
          </div>
        }
        footer={
          <div className="flex flex-col gap-1 text-center sm:flex-row sm:items-center sm:justify-between sm:text-left">
            <span className="craft-text-body inline-flex items-center justify-center gap-1.5 text-[#5C3820] sm:justify-start">
              <CraftIcon assetKey="ui_lock" alt="鎖定說明" className="h-4 w-4" />
              <span>{SEASON_COPY.separatePoolNotice}</span>
            </span>
            <span className="craft-text-caption text-[#75563E] tabular-nums">
              點選木牌後需二次確認才會鎖定本季。
            </span>
          </div>
        }
      >
        <div
          data-testid="season-select-modal"
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          {/* Compact Season Window Bar on Small Mobile Screens */}
          <div className="flex flex-wrap items-center justify-center gap-1.5 border-b border-[#C89B6E]/45 bg-[#EFE2CE]/70 px-3 py-2 sm:hidden">
            <span className="craft-stamp craft-stamp-wood tabular-nums">
              <CraftIcon assetKey="ui_day_plaque" alt="賽季" className="h-3.5 w-3.5" />
              <span>
                {seasonLabel} · 剩 {daysLeft} 天
              </span>
            </span>
            <span
              className={`craft-stamp ${weekend.isWeekend ? 'craft-stamp-gold' : 'craft-stamp-wood'}`}
            >
              <span>
                {weekend.isWeekend ? '★' : '◆'} {weekend.dayLabel} · {weekend.modeLabel}
              </span>
            </span>
          </div>

          {/* 3 Handcrafted Wooden Plaques on Washi Surface */}
          <div className="flex-1 overflow-y-auto p-3 sm:p-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-3.5">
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
                    className={`craft-card-washi craft-press craft-focus-ring relative flex cursor-pointer flex-col justify-between gap-2.5 p-3 text-left sm:p-4 ${
                      isSelected ? meta.selectedRing : ''
                    }`}
                  >
                    <div className="space-y-2">
                      {/* Dual-coded Tier Badge + Recommended Red Cord Stamp */}
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <StampBadge tone={meta.tone} className="tabular-nums">
                          <CraftIcon assetKey={meta.assetKey} alt={band.name} className="h-4 w-4" />
                          <span>
                            {meta.symbol} {band.tierRangeLabel}
                          </span>
                        </StampBadge>

                        {isRecommended && (
                          <span
                            data-testid={`band-recommended-stamp-${band.id}`}
                            className="craft-stamp craft-stamp-vermilion"
                          >
                            ★ 紅繩・{SEASON_COPY.recommendedStamp}
                          </span>
                        )}
                      </div>

                      <div className="border-b border-dashed border-[#7A4E2D]/35 pb-2">
                        <div className="flex flex-wrap items-baseline gap-1.5">
                          <span className="text-lg font-black text-[#4A3525]">{band.name}</span>
                          <span className="craft-text-caption text-[#75563E]">
                            ({meta.tierTag} · {band.shortName})
                          </span>
                        </div>
                        <p className="craft-text-body mt-1 text-[#4A3525]">{band.tagline}</p>
                      </div>

                      <div className="craft-card-washi-inset craft-text-body px-2.5 py-2 text-[#4A3525]">
                        {band.lockNotice}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="craft-text-caption hidden rounded-lg border border-[#C89B6E]/45 bg-[#F5E9D6] px-2.5 py-1.5 text-[#75563E] sm:block">
                        「{band.flavorText}」
                      </p>
                      <div className="craft-btn craft-btn-gold min-h-[44px] w-full px-3 py-2 text-center text-sm">
                        {isSelected ? `✓ 已選取「${band.name}」` : `登記「${band.name}」`}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </ModalFrame>

      {/* Secondary Confirmation Dialog on ModalStack (supports Escape & Backdrop Cancel) */}
      <ModalFrame
        id="season-confirm-dialog"
        open={Boolean(confirmingCfg)}
        onClose={() => setConfirmingBand(null)}
        closeLabel="返回"
        title={confirmingCfg ? `確定鎖定「${confirmingCfg.name}」？` : undefined}
        maxWidthClass="max-w-sm"
        bodyClassName="flex min-h-0 flex-col !overflow-hidden !p-0"
        headerIcon={
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1">
            <CraftIcon assetKey="ui_lock" alt="鎖定確認" className="h-7 w-7" />
          </div>
        }
        footer={
          confirmingCfg ? (
            <div className="flex gap-2.5">
              <PaperButton
                size="md"
                variant="washi"
                data-testid="season-cancel-btn"
                onClick={() => setConfirmingBand(null)}
                className="flex-1"
              >
                再想想
              </PaperButton>
              <PaperButton
                size="md"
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
                ✓ 確認鎖定開張
              </PaperButton>
            </div>
          ) : undefined
        }
      >
        {confirmingCfg && (
          <div data-testid="season-confirm-dialog" className="space-y-3 p-4 text-center sm:p-5">
            <div className="rounded-xl border-2 border-[#B83828]/40 bg-[#FCEAE2] px-3 py-2.5">
              <p className="craft-text-label text-[#B83828]">▲ {SEASON_COPY.confirmWarning}</p>
            </div>
            <div className="craft-card-washi-inset flex items-center justify-center gap-2 px-3 py-2.5 tabular-nums">
              <CraftIcon assetKey="ui_day_plaque" alt="檔位資訊" className="h-5 w-5" />
              <span className="craft-text-body text-[#5C3820]">
                本月可用：{confirmingCfg.tierRangeLabel} · 剩餘{' '}
                <strong className="craft-text-number text-[#4A3525]">{daysLeft}</strong> 天
              </span>
            </div>
          </div>
        )}
      </ModalFrame>
    </>
  );
}
