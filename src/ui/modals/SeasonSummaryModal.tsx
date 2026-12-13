import { Calendar, ScrollText, Trophy } from 'lucide-react';
import { audioManager } from '../../audio';
import { SEASON_COPY, getDifficultyBandConfig } from '../../data';
import { formatCompactNumber, formatSeasonLabel } from '../../engine';
import { useGameStore } from '../../store/useGameStore';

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
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#362519]/55 p-3 backdrop-blur-[2px] sm:p-5"
    >
      <div className="ui-modal-scale flex max-h-[92dvh] w-full max-w-md flex-col rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-4 text-[#4A3525] shadow-[0_10px_0_#4A3525] sm:p-6">
        {/* Ledger Header */}
        <div className="flex flex-col items-center gap-1 border-b-2 border-dashed border-[#4A3525]/30 pb-3 text-center">
          <span className="inline-flex items-center gap-1 rounded-full border border-[#4A3525] bg-[#FFE0B5] px-3 py-0.5 text-xs font-black tabular-nums">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-[#8C522B]" />
            <span>{seasonLabel} · 月底結算紙籤</span>
          </span>
          <h2 className="mt-1 flex items-center gap-1.5 text-lg font-black sm:text-xl">
            <ScrollText className="h-5 w-5 text-[#8C522B]" />
            <span>茶舖月度營業帳本</span>
          </h2>
          <p className="text-xs font-bold text-[#8C5E35]">
            上季檔位：{bandCfg.name}（{bandCfg.shortName} · {bandCfg.tierRangeLabel}）
          </p>
        </div>

        {/* Core Stats */}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-2xl border-2 border-[#4A3525] bg-[#F5E6D3] p-2.5 text-center">
            <div className="text-xs font-bold text-[#8C5E35]">本季通關天數</div>
            <div
              data-testid="summary-days-cleared"
              className="mt-0.5 text-xl font-black tabular-nums"
            >
              {summary.stats.daysCleared} 天
            </div>
          </div>
          <div className="rounded-2xl border-2 border-[#4A3525] bg-[#F5E6D3] p-2.5 text-center">
            <div className="text-xs font-bold text-[#8C5E35]">累計開張次數</div>
            <div
              data-testid="summary-runs-played"
              className="mt-0.5 text-xl font-black tabular-nums"
            >
              {summary.stats.runsPlayed} 局
            </div>
          </div>
        </div>

        {/* Best Score by Tier */}
        <div className="mt-3 rounded-2xl border-2 border-[#4A3525]/30 bg-[#FFF3C4]/65 p-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-black text-[#8C522B]">
            <Trophy className="h-3.5 w-3.5 shrink-0" />
            <span>各階最佳單日靈石</span>
          </div>
          {tierEntries.length > 0 ? (
            <div className="space-y-1">
              {tierEntries.map((entry) => (
                <div
                  key={entry.tier}
                  className="flex items-center justify-between rounded-xl border border-[#4A3525]/20 bg-[#FFF8EE] px-2.5 py-1 text-xs font-bold tabular-nums"
                >
                  <span>第 {entry.tier} 階</span>
                  <span className="font-black text-[#8C522B]">
                    {formatCompactNumber(entry.score)} 靈石
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[#4A3525]/75">上季尚無單日結算紀錄，新的一月再加油！</p>
          )}
        </div>

        {/* Bobo 4-beat Closing Slip (no fake reward fields per §4.4 / U4) */}
        <div className="mt-3 space-y-1 rounded-2xl border-2 border-[#4A3525]/25 bg-[#F5E6D3]/75 p-3 text-xs leading-relaxed text-[#4A3525]">
          <div className="font-black text-[#8C522B]">波波結算留言：</div>
          {SEASON_COPY.summaryClosingLines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>

        <button
          type="button"
          data-testid="season-summary-close-btn"
          onClick={() => {
            audioManager.playSfx('sfx_ui_click');
            dismissSeasonSummary();
          }}
          className="mt-4 w-full cursor-pointer rounded-2xl border-2 border-[#4A3525] bg-[#F4B942] py-2.5 text-sm font-black text-[#4A3525] shadow-[0_4px_0_#4A3525] transition-transform hover:scale-[1.01] active:translate-y-0.5"
        >
          收好帳本，登記新賽季檔位
        </button>
      </div>
    </div>
  );
}
