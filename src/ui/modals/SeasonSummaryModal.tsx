import { SEASON_COPY, getDifficultyBandConfig } from '../../data';
import { formatCompactNumber, formatSeasonLabel } from '../../engine';
import { useGameStore } from '../../store/useGameStore';
import { CraftIcon, ModalFrame, PaperButton, StampBadge } from '../kit';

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
    <ModalFrame
      id="season-summary-modal"
      open={showSeasonSummary && Boolean(summary)}
      onClose={() => dismissSeasonSummary()}
      closeLabel="收好"
      title="茶舖月度營業帳本"
      subtitle={`上季檔位：${bandCfg.name}（${bandCfg.shortName} · ${bandCfg.tierRangeLabel}）`}
      maxWidthClass="max-w-md"
      bodyClassName="flex min-h-0 flex-col !overflow-hidden !p-0"
      headerIcon={
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#F3D9B4]/80 bg-[#FFF7E8] p-1 shadow-[0_2px_0_#3A200F]">
          <CraftIcon assetKey="ui_recipe_scroll" alt="月度帳本" className="h-9 w-9" />
        </div>
      }
      footer={
        <PaperButton
          size="lg"
          variant="gold"
          data-testid="season-summary-close-btn"
          onClick={() => dismissSeasonSummary()}
          className="w-full"
        >
          收好帳本，登記新賽季檔位
        </PaperButton>
      }
    >
      <div
        data-testid="season-summary-modal"
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        <div className="flex-1 space-y-3.5 overflow-y-auto p-4 sm:p-5">
          {/* Season Settlement Stamp Banner */}
          <div className="flex justify-center">
            <StampBadge tone="gold" className="px-3 py-1 text-sm tabular-nums">
              <CraftIcon assetKey="ui_day_plaque" alt="賽季結算" className="h-4 w-4" />
              <span>◆ {seasonLabel} · 月底結算紙籤</span>
            </StampBadge>
          </div>

          {/* Primary KPI Wooden Plaques */}
          <div className="grid grid-cols-2 gap-3">
            <div className="craft-card-washi p-3 text-center">
              <div className="craft-text-body text-[#75563E]">本季通關天數</div>
              <div
                data-testid="summary-days-cleared"
                className="craft-text-number-lg mt-1 text-[#4A3525]"
              >
                {summary.stats.daysCleared} 天
              </div>
            </div>
            <div className="craft-card-washi p-3 text-center">
              <div className="craft-text-body text-[#75563E]">累計開張次數</div>
              <div
                data-testid="summary-runs-played"
                className="craft-text-number-lg mt-1 text-[#4A3525]"
              >
                {summary.stats.runsPlayed} 局
              </div>
            </div>
          </div>

          {/* Best Score by Tier */}
          <div className="craft-card-washi-inset p-3.5">
            <div className="craft-text-label mb-2 flex items-center gap-1.5 text-[#5C3820]">
              <CraftIcon assetKey="ui_gold_coin" alt="最佳靈石" className="h-5 w-5" />
              <span>★ 各階最佳單日靈石</span>
            </div>
            {tierEntries.length > 0 ? (
              <div className="space-y-1.5">
                {tierEntries.map((entry) => (
                  <div
                    key={entry.tier}
                    className="flex items-center justify-between rounded-lg border border-[#C89B6E]/55 bg-[#FFF9ED] px-3 py-2 tabular-nums"
                  >
                    <span className="craft-text-label text-[#4A3525]">◆ 第 {entry.tier} 階</span>
                    <span className="craft-text-number text-[#8C522B]">
                      {formatCompactNumber(entry.score)} 靈石
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="craft-text-body text-[#75563E]">
                上季尚無單日結算紀錄，新的一月再加油！
              </p>
            )}
          </div>

          {/* Bobo Closing Note */}
          <div className="craft-card-washi flex items-start gap-3 p-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#7A4E2D]/45 bg-[#FFF9ED] p-1">
              <CraftIcon assetKey="standee_bobo" alt="波波" className="h-10 w-10" />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="craft-text-label text-[#8C522B]">波波結算留言：</div>
              {SEASON_COPY.summaryClosingLines.map((line) => (
                <p key={line} className="craft-text-body text-[#4A3525]">
                  {line}
                </p>
              ))}
            </div>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}
