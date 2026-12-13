import { useState } from 'react';
import { Calendar, Crown, Flame, Lock, Sparkles, Sprout } from 'lucide-react';
import { audioManager } from '../../audio';
import { DIFFICULTY_BRACKETS } from '../../data';
import { getSeasonWindow, getWeekendStatus } from '../../engine';
import { useGameStore } from '../../store/useGameStore';
import type { DifficultyBracketId } from '../../types/board';

const BRACKET_BADGE_STYLE: Record<DifficultyBracketId, string> = {
  novice: 'bg-[#D6EAD0] text-[#4A3525]',
  normal: 'bg-[#FFE0B5] text-[#4A3525]',
  elite: 'bg-[#F8CFC2] text-[#4A3525]',
};

const BRACKET_CARD_SELECTED_STYLE: Record<DifficultyBracketId, string> = {
  novice: 'bg-[#EEF7EA] ring-2 ring-[#4A8B4F]',
  normal: 'bg-[#FFF3C4] ring-2 ring-[#C87A2B]',
  elite: 'bg-[#FDE6DF] ring-2 ring-[#C84B31]',
};

function BracketIcon({ id, className }: { id: DifficultyBracketId; className?: string }) {
  const cls = className ?? 'h-4 w-4 shrink-0';
  switch (id) {
    case 'novice':
      return <Sprout className={cls} />;
    case 'normal':
      return <Flame className={cls} />;
    case 'elite':
      return <Crown className={cls} />;
  }
}

export function SeasonSelectModal() {
  const showSeasonSelect = useGameStore((s) => s.showSeasonSelect);
  const selectSeasonBracket = useGameStore((s) => s.selectSeasonBracket);

  const [picked, setPicked] = useState<DifficultyBracketId>('novice');

  if (!showSeasonSelect) return null;

  const seasonWindow = getSeasonWindow();
  const weekend = getWeekendStatus();
  const pickedCfg = DIFFICULTY_BRACKETS.find((b) => b.id === picked) ?? DIFFICULTY_BRACKETS[0];

  return (
    <div
      data-testid="season-select-modal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#362519]/55 p-2 backdrop-blur-[2px] sm:p-5"
    >
      <div className="ui-modal-scale flex max-h-[96dvh] w-full max-w-3xl flex-col rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-3 text-[#4A3525] shadow-[0_8px_0_#4A3525] sm:max-h-[92dvh] sm:p-6 sm:shadow-[0_10px_0_#4A3525]">
        {/* Header */}
        <div className="mb-2 flex flex-col gap-1 text-center sm:mb-3.5">
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <span
              data-testid="season-window-badge"
              className="inline-flex items-center gap-1 rounded-full border border-[#4A3525] bg-[#F5E6D3] px-2.5 py-0.5 text-xs font-black tabular-nums"
            >
              <Calendar className="h-3.5 w-3.5 shrink-0 text-[#8C522B]" />
              <span>
                {seasonWindow.label} · 剩 {seasonWindow.daysRemaining} 天
              </span>
            </span>
            <span
              data-testid="season-weekend-badge"
              className={`inline-flex items-center gap-1 rounded-full border border-[#4A3525] px-2.5 py-0.5 text-xs font-black ${
                weekend.isWeekend ? 'bg-[#F4B942] text-[#4A3525]' : 'bg-[#EFE2CF] text-[#4A3525]'
              }`}
            >
              <Sparkles className="h-3 w-3 shrink-0" />
              <span>
                {weekend.dayLabel} · {weekend.modeLabel}
              </span>
            </span>
          </div>

          <h2 className="text-base font-black sm:text-xl">簽署本月打工檔位</h2>
          <p className="text-xs font-bold text-[#8C5E35]">
            開季後鎖定一個月不可切換，下月結算後可重選。
          </p>
        </div>

        {/* 3 Bracket Cards */}
        <div className="grid flex-1 grid-cols-1 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-3 sm:gap-3">
          {DIFFICULTY_BRACKETS.map((bracket) => {
            const isSelected = picked === bracket.id;
            return (
              <button
                key={bracket.id}
                type="button"
                data-testid={`bracket-card-${bracket.id}`}
                data-selected={isSelected ? 'true' : 'false'}
                onClick={() => {
                  audioManager.playSfx('sfx_ui_click');
                  setPicked(bracket.id);
                }}
                className={`flex cursor-pointer flex-col justify-between gap-1.5 rounded-2xl border-2 border-[#4A3525] p-2.5 text-left shadow-[0_3px_0_#4A3525] transition-transform hover:-translate-y-0.5 active:translate-y-0.5 sm:gap-2.5 sm:p-3.5 sm:shadow-[0_4px_0_#4A3525] ${
                  isSelected ? BRACKET_CARD_SELECTED_STYLE[bracket.id] : 'bg-[#F5E6D3]'
                }`}
              >
                <div className="space-y-1.5 sm:space-y-2">
                  {/* Top row */}
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border border-[#4A3525] px-2 py-0.5 text-xs font-black tabular-nums ${BRACKET_BADGE_STYLE[bracket.id]}`}
                    >
                      <BracketIcon id={bracket.id} className="h-3.5 w-3.5 shrink-0" />
                      <span>{bracket.badgeLabel}</span>
                    </span>
                    <span
                      className={`shrink-0 rounded-lg border border-[#4A3525] px-2 py-0.5 text-xs font-black ${
                        isSelected ? 'bg-[#F4B942] text-[#4A3525]' : 'bg-[#FFF8EE] text-[#4A3525]/70'
                      }`}
                    >
                      {isSelected ? '已選' : '選擇'}
                    </span>
                  </div>

                  {/* Title */}
                  <div>
                    <div className="text-sm font-black sm:text-base">{bracket.name}</div>
                    <p className="mt-0.5 text-xs leading-snug text-[#4A3525]/90">
                      {bracket.description}
                    </p>
                  </div>

                  {/* Feature pills */}
                  <div className="flex flex-wrap gap-1">
                    {bracket.featurePills.map((pill) => (
                      <span
                        key={pill}
                        className="rounded-lg border border-[#4A3525]/35 bg-[#FFF8EE]/90 px-1.5 py-0.5 text-xs font-bold text-[#4A3525]"
                      >
                        {pill}
                      </span>
                    ))}
                  </div>
                </div>

                <p className="hidden rounded-xl border border-[#4A3525]/20 bg-[#FFF8EE]/75 px-2 py-1.5 text-xs leading-snug font-bold text-[#8C5E35] sm:block">
                  「{bracket.flavorText}」
                </p>
              </button>
            );
          })}
        </div>

        {/* Footer confirm */}
        <div className="mt-2.5 flex flex-col items-center gap-1.5 border-t-2 border-[#4A3525]/15 pt-2.5 sm:mt-3.5 sm:flex-row sm:justify-between sm:pt-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#8C5E35]">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>
              簽署「{pickedCfg.name}」後，本月僅能選階級 {pickedCfg.minTier}–{pickedCfg.maxTier}。
            </span>
          </div>

          <button
            type="button"
            data-testid="season-confirm-btn"
            onClick={() => {
              audioManager.playSfx('sfx_shutter_open');
              selectSeasonBracket(picked);
            }}
            className="w-full shrink-0 cursor-pointer rounded-2xl border-2 border-[#4A3525] bg-[#F4B942] px-5 py-2 text-sm font-black text-[#4A3525] shadow-[0_4px_0_#4A3525] transition-transform hover:scale-[1.02] active:translate-y-0.5 sm:w-auto"
          >
            鎖定「{pickedCfg.shortName}」開張
          </button>
        </div>
      </div>
    </div>
  );
}
