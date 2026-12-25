import { Calendar, Trophy } from 'lucide-react';
import { SEASON_COPY, getDifficultyBandConfig } from '../../data';
import { formatCompactNumber, formatSeasonLabel } from '../../engine';
import { useGameStore } from '../../store/useGameStore';
import { PaperButton } from '../kit';

export function SeasonSummaryModal() {
  const showSeasonSummary = useGameStore((s) => s.showSeasonSummary);
  const summary = useGameStore((s) => s.season.lastSeasonSummary);
  const dismissSeasonSummary = useGameStore((s) => s.dismissSeasonSummary);

  if (!showSeasonSummary || !summary) return null;

  const bandCfg = getDifficultyBandConfig(summary.band);
  const seasonLabel = formatSeasonLabel(summary.seasonId);
  const tierEntries = Object.entries(summary.stats.bestScoreByTier)
    .map(([tierStr, score]) => ({ tier: Number(tierStr), score }))
    .filter((entry) => Number.isInteger(entry.tier) && entry.score > 0)
    .sort((a, b) => a.tier - b.tier);

  return (
    <div
      data-testid="season-summary-modal"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#2E1E13]/62 p-3 backdrop-blur-[2px] sm:p-5"
      style={{
        paddingTop: 'max(10px, env(safe-area-inset-top))',
        paddingBottom: 'max(10px, env(safe-area-inset-bottom))',
      }}
    >
      <div className="ui-modal-scale craft-hinoki-modal flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden">
        <div className="craft-hinoki-header flex flex-col items-center gap-1 px-4 py-3 text-center">
          <span className="craft-stamp craft-stamp-gold tabular-nums">
            <Calendar className="h-3.5 w-3.5 shrink-0" />
            <span>{seasonLabel} · 月底結算紙籤</span>
          </span>
          <h2 className="mt-0.5 text-lg font-black tracking-wide text-[#FFF7E8] sm:text-xl">
            茶舖月度營業帳本
          </h2>
          <p className="text-xs font-bold text-[#F3D9B4]">
            上季檔位：{bandCfg.name}（{bandCfg.shortName} · {bandCfg.tierRangeLabel}）
          </p>
        </div>

        <div className="craft-washi-surface flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="craft-card-washi p-2.5 text-center">
              <div className="text-xs font-bold text-[#75563E]">本季通關天數</div>
              <div data-testid="summary-days-cleared" className="mt-0.5 text-xl font-black tabular-nums">
                {summary.stats.daysCleared} 天
              </div>
            </div>
            <div className="craft-card-washi p-2.5 text-center">
              <div className="text-xs font-bold text-[#75563E]">累計開張次數</div>
              <div data-testid="summary-runs-played" className="mt-0.5 text-xl font-black tabular-nums">
                {summary.stats.runsPlayed} 局
              </div>
            </div>
          </div>

          <div className="craft-card-washi-inset p-3">
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-black text-[#7A4E2D]">
              <Trophy className="h-3.5 w-3.5 shrink-0 text-[#C87A2B]" />
              <span>各階最佳單日靈石</span>
            </div>
            {tierEntries.length > 0 ? (
              <div className="space-y-1">
                {tierEntries.map((entry) => (
                  <div
                    key={entry.tier}
                    className="flex items-center justify-between rounded-lg border border-[#C89B6E]/45 bg-[#FFF9ED] px-2.5 py-1 text-xs font-bold tabular-nums"
                  >
                    <span>第 {entry.tier} 階</span>
                    <span className="font-black text-[#8C522B]">
                      {formatCompactNumber(entry.score)} 靈石
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#75563E]">上季尚無單日結算紀錄，新的一月再加油！</p>
            )}
          </div>

          <div className="craft-card-washi space-y-1 p-3 text-xs leading-relaxed text-[#4A3525]">
            <div className="font-black text-[#8C522B]">波波結算留言：</div>
            {SEASON_COPY.summaryClosingLines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        </div>

        <div className="craft-hinoki-footer border-t-2 border-[#C89B6E]/60 px-4 py-3">
          <PaperButton
            size="md"
            variant="gold"
            data-testid="season-summary-close-btn"
            onClick={() => dismissSeasonSummary()}
            className="w-full"
          >
            收好帳本，登記新賽季檔位
          </PaperButton>
        </div>
      </div>
    </div>
  );
}
