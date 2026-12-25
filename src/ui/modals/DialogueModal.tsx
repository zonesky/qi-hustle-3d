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
import { ModalFrame, PaperButton, StampBadge } from '../kit';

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

  useEffect(() => {
    if (!isDialogueActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        audioManager.stopVoice();
        skipDialogue();
      } else if (e.key === ' ' || e.key === 'Enter') {
        const active = document.activeElement as HTMLElement | null;
        if (active?.dataset?.testid === 'dialogue-skip-btn') return;
        e.preventDefault();
        audioManager.playSfx('sfx_ui_click');
        advanceDialogue();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDialogueActive, advanceDialogue, skipDialogue]);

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
      ? '★ 公休約會'
      : activeEpisode.category === 'weekend_gossip'
        ? '◆ 週末八卦'
        : chapter
          ? `第 ${chapter.index} 章`
          : null;

  const isBoardFocus = line.cameraFocus === 'board';

  return (
    <div
      data-testid="dialogue-modal"
      data-camera-focus={line.cameraFocus ?? 'default'}
      onClick={() => {
        audioManager.playSfx('sfx_ui_click');
        advanceDialogue();
      }}
    >
      <ModalFrame
        id="dialogue-modal"
        open={isDialogueActive}
        ariaLabel={`${speakerName}：${interpolatedText}`}
        maxWidthClass="max-w-xl"
        disableBackdropClose
        disableEscapeClose
        backdropClassName={`!items-end !bg-[#362519]/20 !backdrop-blur-none ${
          isBoardFocus ? '!pb-2 sm:!pb-2.5' : '!pb-3 sm:!pb-4'
        }`}
        className="origin-bottom"
        bodyClassName="!p-0"
      >
        <div
          data-testid="dialogue-card"
          onClick={(e) => {
            e.stopPropagation();
            audioManager.playSfx('sfx_ui_click');
            advanceDialogue();
          }}
          className={`flex w-full cursor-pointer items-center gap-3 ${
            isBoardFocus ? 'px-3 py-2 sm:px-3.5 sm:py-2.5' : 'px-3.5 py-3 sm:px-4 sm:py-3.5'
          }`}
        >
          {/* Handcrafted Wooden Standee Portrait Frame */}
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
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <StampBadge tone="vermilion" className="shrink-0">
                  {speakerName}
                </StampBadge>
                {episodeTag && (
                  <StampBadge tone="gold" className="shrink-0">
                    {episodeTag}
                  </StampBadge>
                )}
                {isCompressedRecapLine && (
                  <span
                    data-testid="dialogue-compressed-recap-badge"
                    className="craft-stamp craft-stamp-wood shrink-0"
                  >
                    ◆ 前情濃縮
                  </span>
                )}
              </div>

              <PaperButton
                size="sm"
                variant="washi"
                silent
                data-testid="dialogue-skip-btn"
                onClick={(e) => {
                  e.stopPropagation();
                  audioManager.stopVoice();
                  skipDialogue();
                }}
                className="shrink-0 px-3 text-sm"
              >
                跳過
              </PaperButton>
            </div>

            <p
              data-testid="dialogue-line-text"
              className="craft-text-body mt-1.5 text-[#4A3525]"
            >
              {interpolatedText}
            </p>

            <div className="craft-text-caption mt-1 flex items-center justify-between gap-2 text-[#75563E]">
              <span className="truncate">{activeEpisode.title}</span>
              <span className="shrink-0 tabular-nums">
                點擊繼續 ({dialogueLineIndex + 1}/{activeEpisode.lines.length})
              </span>
            </div>
          </div>
        </div>
      </ModalFrame>
    </div>
  );
}
