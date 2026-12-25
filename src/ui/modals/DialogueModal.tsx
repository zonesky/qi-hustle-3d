import { useEffect } from 'react';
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

  const isDialogueActive = phase === 'DIALOGUE_LOCK' && Boolean(activeEpisode);
  const activeLine = isDialogueActive ? activeEpisode?.lines[dialogueLineIndex] : undefined;

  useEffect(() => {
    audioManager.setBgmDuck('dialogue', isDialogueActive);
    return () => {
      audioManager.setBgmDuck('dialogue', false);
      audioManager.stopVoice();
    };
  }, [isDialogueActive]);

  useEffect(() => {
    if (!activeLine) return;
    if (activeLine.sfx) {
      audioManager.playSfx(activeLine.sfx);
    }
    audioManager.playCharacterVoice(activeLine.speakerId, activeLine.expression, {
      interrupt: true,
    });
  }, [activeEpisode?.id, dialogueLineIndex, activeLine]);

  if (!isDialogueActive || !activeEpisode || !activeLine) return null;

  const line = activeLine;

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
        className={`ui-modal-scale craft-hinoki-modal craft-washi-surface origin-bottom flex w-full max-w-xl items-center gap-3 ${
          line.cameraFocus === 'board' ? 'p-2 sm:p-2.5' : 'p-3 sm:p-3.5'
        }`}
        onClick={(e) => {
          e.stopPropagation();
          audioManager.playSfx('sfx_ui_click');
          advanceDialogue();
        }}
      >
        <div className="craft-card-washi flex h-16 w-16 shrink-0 items-center justify-center p-1">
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
              <span className="craft-stamp craft-stamp-vermilion shrink-0">
                {speakerName}
              </span>
              {episodeTag && (
                <span className="craft-stamp craft-stamp-gold shrink-0">
                  {episodeTag}
                </span>
              )}
              {isCompressedRecapLine && (
                <span
                  data-testid="dialogue-compressed-recap-badge"
                  className="craft-stamp craft-stamp-wood shrink-0"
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
                audioManager.stopVoice();
                skipDialogue();
              }}
              className="craft-btn craft-btn-washi shrink-0 px-2.5 py-0.5 text-xs"
            >
              跳過
            </button>
          </div>
          <p data-testid="dialogue-line-text" className="mt-1.5 text-sm font-bold leading-snug text-[#4A3525]">
            {interpolatedText}
          </p>
          <div className="mt-1 flex items-center justify-between gap-2 text-xs font-bold text-[#75563E]">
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
