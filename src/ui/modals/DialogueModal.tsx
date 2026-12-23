import { audioManager } from '../../audio';
import {
  CHAPTERS_BY_ID,
  CHARACTERS_BY_ID,
  getAssetEntry,
  shouldRenderRealAsset,
} from '../../data';
import { formatSeasonLabel, interpolateDialogueText } from '../../engine';
import { useGameStore } from '../../store/useGameStore';

const NPC_FALLBACK_EMOJI: Record<string, string> = {
  sword_immortal: '⚔️',
  master: '🍗',
  landlady_turtle: '🐢',
};

export function DialogueModal() {
  const phase = useGameStore((s) => s.phase);
  const activeEpisode = useGameStore((s) => s.activeEpisode);
  const dialogueLineIndex = useGameStore((s) => s.dialogueLineIndex);
  const targetScore = useGameStore((s) => s.targetScore);
  const season = useGameStore((s) => s.season);
  const advanceDialogue = useGameStore((s) => s.advanceDialogue);
  const skipDialogue = useGameStore((s) => s.skipDialogue);

  if (phase !== 'DIALOGUE_LOCK' || !activeEpisode) return null;

  const line = activeEpisode.lines[dialogueLineIndex];
  if (!line) return null;

  const speakerName = CHARACTERS_BY_ID[line.speakerId]?.name ?? line.speakerId;
  const speakerKey =
    line.speakerId === 'bobo'
      ? 'standee_bobo'
      : line.speakerId === 'ahong'
      ? 'standee_ahong'
      : line.speakerId === 'dandan'
      ? 'cust_dandan'
      : line.speakerId === 'mimi'
      ? 'cust_mimi'
      : line.speakerId === 'danny'
      ? 'cust_danny'
      : line.speakerId === 'sword_immortal'
      ? 'cust_sword_immortal'
      : line.speakerId === 'landlady_turtle'
      ? 'cust_landlady'
      : line.speakerId === 'master'
      ? 'standee_master'
      : 'standee_bobo';
  const portrait = getAssetEntry(speakerKey);
  const npcEmoji = shouldRenderRealAsset(portrait) ? undefined : NPC_FALLBACK_EMOJI[line.speakerId];

  const interpolatedText = interpolateDialogueText(line.text, {
    targetStones: targetScore,
    seasonLabel: formatSeasonLabel(season.seasonId),
  });

  const chapter = activeEpisode.chapterId ? CHAPTERS_BY_ID[activeEpisode.chapterId] : undefined;
  const isCompressedRecapLine = interpolatedText.startsWith('【前情濃縮】');
  const episodeTag =
    activeEpisode.category === 'weekend_date'
      ? '公休約會'
      : activeEpisode.category === 'weekend_gossip'
      ? '週末八卦'
      : chapter
      ? `第 ${chapter.index} 章`
      : null;

  return (
    <div
      data-testid="dialogue-modal"
      data-camera-focus={line.cameraFocus ?? 'default'}
      className={`fixed inset-0 z-40 flex items-end justify-center bg-[#362519]/20 px-3 sm:px-6 ${
        line.cameraFocus === 'board' ? 'pb-1.5 sm:pb-2' : 'pb-2.5 sm:pb-4'
      }`}
      onClick={() => {
        audioManager.playSfx('sfx_ui_click');
        advanceDialogue();
      }}
    >
      <div
        data-testid="dialogue-card"
        className={`ui-modal-scale origin-bottom flex w-full max-w-xl items-center gap-3 rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE]/98 text-[#4A3525] shadow-[0_6px_0_#4A3525] sm:shadow-[0_8px_0_#4A3525] ${
          line.cameraFocus === 'board' ? 'p-2 sm:p-2.5' : 'p-3 sm:p-3.5'
        }`}
        onClick={(e) => {
          e.stopPropagation();
          audioManager.playSfx('sfx_ui_click');
          advanceDialogue();
        }}
      >
        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-2 border-[#4A3525] bg-[#F5E6D3]">
          {npcEmoji ? (
            <span className="text-3xl" aria-label={speakerName}>
              {npcEmoji}
            </span>
          ) : shouldRenderRealAsset(portrait) ? (
            <img src={portrait.path} alt={speakerName} className="h-14 w-14 object-contain" />
          ) : (
            <span className="text-3xl">{portrait.fallbackEmoji}</span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="shrink-0 rounded-lg bg-[#C89B6E] px-2 py-0.5 text-xs font-black text-[#FFF8EE]">
                {speakerName}
              </span>
              {episodeTag && (
                <span className="shrink-0 rounded-lg border border-[#4A3525]/35 bg-[#FFF3C4] px-1.5 py-0.5 text-xs font-bold text-[#4A3525]">
                  {episodeTag}
                </span>
              )}
              {isCompressedRecapLine && (
                <span
                  data-testid="dialogue-compressed-recap-badge"
                  className="shrink-0 rounded-lg border border-[#4A3525]/35 bg-[#FFE2C6] px-1.5 py-0.5 text-xs font-black text-[#8C4A1F]"
                >
                  前情濃縮
                </span>
              )}
            </div>
            <button
              type="button"
              data-testid="dialogue-skip-btn"
              onClick={(e) => {
                e.stopPropagation();
                skipDialogue();
              }}
              className="shrink-0 cursor-pointer rounded-lg border border-[#4A3525]/40 bg-[#F5E6D3] px-2 py-0.5 text-xs font-bold text-[#4A3525]"
            >
              跳過
            </button>
          </div>
          <p data-testid="dialogue-line-text" className="mt-1.5 text-sm font-bold leading-snug">
            {interpolatedText}
          </p>
          <div className="mt-1 flex items-center justify-between gap-2 text-xs font-bold text-[#8C5E35]">
            <span className="truncate">{activeEpisode.title}</span>
            <span className="shrink-0 tabular-nums">
              點擊繼續 ({dialogueLineIndex + 1}/{activeEpisode.lines.length})
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
