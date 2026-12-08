import { audioManager } from '../../audio';
import { CHARACTERS_BY_ID, getAssetEntry, shouldRenderRealAsset } from '../../data';
import { useGameStore } from '../../store/useGameStore';

export function DialogueModal() {
  const phase = useGameStore((s) => s.phase);
  const activeEpisode = useGameStore((s) => s.activeEpisode);
  const dialogueLineIndex = useGameStore((s) => s.dialogueLineIndex);
  const advanceDialogue = useGameStore((s) => s.advanceDialogue);
  const skipDialogue = useGameStore((s) => s.skipDialogue);

  if (phase !== 'DIALOGUE_LOCK' || !activeEpisode) return null;

  const line = activeEpisode.lines[dialogueLineIndex];
  if (!line) return null;

  const speakerName = CHARACTERS_BY_ID[line.speakerId]?.name ?? line.speakerId;
  const speakerKey =
    line.speakerId === 'bobo'
      ? 'standee_bobo'
      : line.speakerId === 'dandan'
      ? 'cust_dandan'
      : line.speakerId === 'mimi'
      ? 'cust_mimi'
      : line.speakerId === 'danny'
      ? 'cust_danny'
      : 'standee_bobo';
  const portrait = getAssetEntry(speakerKey);

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-[#362519]/30 p-4 sm:p-6"
      onClick={() => {
        audioManager.playSfx('sfx_ui_click');
        advanceDialogue();
      }}
    >
      <div
        className="ui-modal-scale origin-bottom flex w-full max-w-xl items-center gap-3 rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-4 text-[#4A3525] shadow-[0_8px_0_#4A3525]"
        onClick={(e) => {
          e.stopPropagation();
          audioManager.playSfx('sfx_ui_click');
          advanceDialogue();
        }}
      >
        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-2 border-[#4A3525] bg-[#F5E6D3]">
          {shouldRenderRealAsset(portrait) ? (
            <img src={portrait.path} alt={speakerName} className="h-14 w-14 object-contain" />
          ) : (
            <span className="text-3xl">{portrait.fallbackEmoji}</span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-lg bg-[#C89B6E] px-2 py-0.5 text-xs font-black text-[#FFF8EE]">
              {speakerName}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                skipDialogue();
              }}
              className="rounded-lg border border-[#4A3525]/40 bg-[#F5E6D3] px-2 py-0.5 text-xs font-bold text-[#4A3525]"
            >
              跳過
            </button>
          </div>
          <p className="mt-1.5 text-sm font-bold leading-snug">{line.text}</p>
          <div className="mt-1 text-right text-xs font-bold text-[#8C5E35]">
            點擊繼續 ({dialogueLineIndex + 1}/{activeEpisode.lines.length})
          </div>
        </div>
      </div>
    </div>
  );
}
