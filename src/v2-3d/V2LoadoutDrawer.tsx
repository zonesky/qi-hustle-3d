import { useEffect, useMemo, useState } from 'react';
import {
  ASSISTANT_SKILLS,
  CAPTAIN_IDS,
  CAPTAIN_PROFILES,
  JOKER_CATALOG,
  JOKER_SPECS,
  STAGE_CONFIGS,
  STAGE_IDS,
  normalizeEquippedJokers,
  resolveValidAssistantId,
  type AssistantId,
  type CaptainId,
  type JokerId,
  type LoadoutSelection,
  type StageId,
} from '../engine-v2';
import { getAssetEntry } from '../data';
import { PaperDollPreview } from '../ui/cosmetics/PaperDollPreview';
import { ModalFrame, PaperButton, StampBadge } from '../ui/kit';
import type { V2LayoutMode } from './v2CameraFraming';
import {
  isCaptainUnlocked,
  isJokerUnlocked,
  isStageUnlocked,
  type V2ProgressState,
} from './v2ProgressStore';

export interface V2LoadoutDrawerProps {
  open: boolean;
  onClose: () => void;
  layoutMode: V2LayoutMode;
  progress: V2ProgressState;
  currentLoadout: LoadoutSelection;
  onToggleDevUnlockAll: (enabled: boolean) => void;
  onConfirmStart: (loadout: LoadoutSelection) => void;
  onOpenGacha?: () => void;
  onOpenWardrobe?: () => void;
}

const SLOT_BADGE_TONE = {
  base_add: 'jade',
  build_mult: 'gold',
  conditional_mult: 'vermilion',
} as const;

export function V2LoadoutDrawer({
  open,
  onClose,
  layoutMode,
  progress,
  currentLoadout,
  onToggleDevUnlockAll,
  onConfirmStart,
  onOpenGacha,
  onOpenWardrobe,
}: V2LoadoutDrawerProps) {
  const [stageId, setStageId] = useState<StageId>(currentLoadout.stageId);
  const [captainId, setCaptainId] = useState<CaptainId>(currentLoadout.captainId);
  const [assistantId, setAssistantId] = useState<AssistantId>(currentLoadout.assistantId);
  const [equippedJokers, setEquippedJokers] = useState<JokerId[]>(() =>
    normalizeEquippedJokers(currentLoadout.equippedJokers),
  );

  useEffect(() => {
    if (!open) return;
    setStageId(currentLoadout.stageId);
    setCaptainId(currentLoadout.captainId);
    setAssistantId(resolveValidAssistantId(currentLoadout.captainId, currentLoadout.assistantId));
    setEquippedJokers(normalizeEquippedJokers(currentLoadout.equippedJokers));
  }, [open, currentLoadout]);

  const sortedJokers = useMemo(
    () => normalizeEquippedJokers(equippedJokers),
    [equippedJokers],
  );

  const conditionalMultCount = useMemo(
    () =>
      sortedJokers.filter((jid) => JOKER_SPECS[jid]?.slotKind === 'conditional_mult').length,
    [sortedJokers],
  );

  const selectedStage = STAGE_CONFIGS[stageId];
  const selectedCaptain = CAPTAIN_PROFILES[captainId];
  const selectedAssistant = ASSISTANT_SKILLS[assistantId];
  const isCompactLandscape = layoutMode === 'landscape-compact';

  const handleSelectCaptain = (cid: CaptainId) => {
    if (!isCaptainUnlocked(progress, cid)) return;
    setCaptainId(cid);
    if (assistantId === cid) {
      const nextAssist =
        CAPTAIN_IDS.find((id) => id !== cid && isCaptainUnlocked(progress, id)) ??
        resolveValidAssistantId(cid);
      setAssistantId(nextAssist);
    }
  };

  const handleSelectAssistant = (aid: AssistantId) => {
    if (aid === captainId || !isCaptainUnlocked(progress, aid)) return;
    setAssistantId(aid);
  };

  const handleToggleJoker = (jid: JokerId) => {
    if (!isJokerUnlocked(progress, jid)) return;
    setEquippedJokers((prev) => {
      if (prev.includes(jid)) {
        return normalizeEquippedJokers(prev.filter((id) => id !== jid));
      }
      if (prev.length >= 3) {
        return normalizeEquippedJokers([...prev.slice(0, 2), jid]);
      }
      return normalizeEquippedJokers([...prev, jid]);
    });
  };

  const handleLaunch = () => {
    onConfirmStart({
      stageId,
      captainId,
      assistantId: resolveValidAssistantId(captainId, assistantId),
      equippedJokers: sortedJokers,
    });
  };

  return (
    <ModalFrame
      id="v2-loadout-drawer"
      open={open}
      onClose={onClose}
      title="茶舖出餐備戰"
      subtitle="單層配裝：選關卡・隊長・副手・3 法寶（左加右乘自動排序）"
      maxWidthClass={isCompactLandscape ? 'max-w-4xl' : 'max-w-3xl'}
      dialogTestId="v2-loadout-drawer"
      closeButtonTestId="v2-loadout-close"
      bodyClassName={isCompactLandscape ? '!p-2.5' : '!p-3.5'}
      headerAccessory={
        <div className="flex flex-wrap items-center gap-1.5">
          {onOpenGacha && (
            <button
              type="button"
              data-v2-action="loadout-open-gacha"
              onClick={onOpenGacha}
              className={`v2-pill-btn relative !min-h-[44px] !min-w-[44px] gap-1 !px-2.5 !text-[12px] ${
                progress.gacha.tickets > 0 ? 'v2-pill-btn-active' : ''
              }`}
            >
              <img
                src={getAssetEntry('prop_gacha_machine').path}
                alt=""
                className="h-4 w-4 object-contain"
              />
              <span className="v2-num">扭蛋({progress.gacha.tickets})</span>
            </button>
          )}
          {onOpenWardrobe && (
            <button
              type="button"
              data-v2-action="loadout-open-wardrobe"
              onClick={() => onOpenWardrobe()}
              className="v2-pill-btn !min-h-[44px] !min-w-[44px] gap-1 !px-2.5 !text-[12px]"
            >
              <img
                src={getAssetEntry('ui_btn_wardrobe').path}
                alt=""
                className="h-4 w-4 object-contain"
              />
              <span>衣櫃</span>
            </button>
          )}
          <button
            type="button"
            data-v2-action="toggle-dev-unlock"
            onClick={() => onToggleDevUnlockAll(!progress.devUnlockAll)}
            className={`v2-pill-btn !min-h-[44px] !min-w-[44px] !px-2.5 !text-[12px] ${
              progress.devUnlockAll ? 'v2-pill-btn-active' : ''
            }`}
          >
            {progress.devUnlockAll ? '測評：開' : '測評：關'}
          </button>
        </div>
      }
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <div className="min-w-0 flex-1 truncate text-[12px] font-bold text-[#5a3f2b]">
            {selectedStage.shortName}｜隊長 {selectedCaptain.shortName} ＋ 副手{' '}
            {selectedAssistant.name}｜法寶 {sortedJokers.length}/3
          </div>
          <PaperButton
            variant="vermilion"
            size="md"
            onClick={handleLaunch}
            data-v2-action="start-loadout"
            className="!min-h-[44px] !px-5 !text-[14px] !font-black"
          >
            一鍵出餐開戰
          </PaperButton>
        </div>
      }
    >
      <div
        className={
          isCompactLandscape
            ? 'grid grid-cols-2 gap-3'
            : 'flex flex-col gap-3'
        }
      >
        {/* 左區／上區：關卡 + 隊長 + 副手 */}
        <div className="flex flex-col gap-2.5">
          {/* 1. 首章 5 關卡選擇 */}
          <section className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[12px] font-black text-[#4A3525]">
              <span>1. 首章 5 關（含反轉詞條）</span>
              <span className="v2-num text-[#7a5a3f]">
                目標 {selectedStage.targetScore}・{selectedStage.maxTurns} 回
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1">
              {STAGE_IDS.map((sid) => {
                const cfg = STAGE_CONFIGS[sid];
                const unlocked = isStageUnlocked(progress, sid);
                const stars = progress.bestStars[sid] ?? 0;
                const active = sid === stageId;
                return (
                  <button
                    key={sid}
                    type="button"
                    disabled={!unlocked}
                    data-v2-stage-option={sid}
                    onClick={() => unlocked && setStageId(sid)}
                    className={`flex min-h-[46px] flex-col items-center justify-center rounded-lg border-2 px-1 py-1 text-center text-[12px] font-extrabold transition ${
                      active
                        ? 'border-[#4A3525] bg-[#ffe082] text-[#3a2212] shadow-[0_2px_0_#4A3525]'
                        : unlocked
                        ? 'border-[#4A3525]/45 bg-[#fff9ef] text-[#4A3525] hover:bg-[#f6e7ce]'
                        : 'cursor-not-allowed border-[#4A3525]/25 bg-[#e6dac8] text-[#8a7562] opacity-65'
                    }`}
                  >
                    <span className="leading-tight">關{cfg.stageNumber}</span>
                    <span className="text-[11px] font-bold leading-tight opacity-85">
                      {unlocked ? (stars > 0 ? '★'.repeat(stars) : `${cfg.defaultBoardSize}×${cfg.defaultBoardSize}`) : '未解鎖'}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="rounded-lg border border-[#4A3525]/35 bg-[#fff8ec] px-2.5 py-1.5 text-[12px] font-bold leading-snug text-[#4A3525]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-black">{selectedStage.name}</span>
                {selectedStage.modifiers.modifierBadge && (
                  <StampBadge tone="vermilion" className="!px-1.5 !py-0 !text-[11px]">
                    {selectedStage.modifiers.modifierBadge}
                  </StampBadge>
                )}
              </div>
              <div className="mt-0.5 text-[#664b35]">{selectedStage.description}</div>
            </div>
          </section>

          {/* 2. 隊長（5 選 1） */}
          <section className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[12px] font-black text-[#4A3525]">
              <span>2. 隊長（決定引爆形狀與專屬被動）</span>
              <span className="text-[#9c3a28]">{selectedCaptain.shapeLabel}</span>
            </div>
            <div className="grid grid-cols-5 gap-1">
              {CAPTAIN_IDS.map((cid) => {
                const prof = CAPTAIN_PROFILES[cid];
                const unlocked = isCaptainUnlocked(progress, cid);
                const active = cid === captainId;
                const charEquipped = progress.wardrobe.loadouts[cid]?.equipped ?? {};
                return (
                  <button
                    key={cid}
                    type="button"
                    disabled={!unlocked}
                    data-v2-captain-option={cid}
                    onClick={() => handleSelectCaptain(cid)}
                    className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-lg border-2 p-1 text-[12px] font-extrabold transition ${
                      active
                        ? 'border-[#4A3525] bg-[#ffe082] text-[#3a2212] shadow-[0_2px_0_#4A3525]'
                        : unlocked
                        ? 'border-[#4A3525]/45 bg-[#fff9ef] text-[#4A3525]'
                        : 'cursor-not-allowed border-[#4A3525]/25 bg-[#e6dac8] text-[#8a7562] opacity-60'
                    }`}
                  >
                    <PaperDollPreview
                      charId={cid}
                      equipped={charEquipped}
                      sizeClassName="h-9 w-9 !border-0 !shadow-none !rounded-md"
                      hideNameTag
                      compact
                      testId={`loadout-captain-avatar-${cid}`}
                    />
                    <span className="leading-none">{prof.shortName}</span>
                  </button>
                );
              })}
            </div>
            <div className="rounded-lg border border-[#4A3525]/30 bg-[#fbf1df] px-2.5 py-1 text-[12px] font-bold text-[#4A3525]">
              {selectedCaptain.name}：{selectedCaptain.passiveLabel}（{selectedCaptain.roleSummary}）
            </div>
          </section>

          {/* 3. 副手（5 選 1，禁與隊長同人） */}
          <section className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-[12px] font-black text-[#4A3525]">
              <span>3. 副手主動技（免選格・不扣回合・不可與隊長同人）</span>
              <span className="text-[#1f6b3d]">{selectedAssistant.skillName}</span>
            </div>
            <div className="grid grid-cols-5 gap-1">
              {CAPTAIN_IDS.map((aid) => {
                const skill = ASSISTANT_SKILLS[aid];
                const unlocked = isCaptainUnlocked(progress, aid);
                const sameAsCaptain = aid === captainId;
                const active = aid === assistantId;
                const charEquipped = progress.wardrobe.loadouts[aid]?.equipped ?? {};
                return (
                  <button
                    key={aid}
                    type="button"
                    disabled={!unlocked || sameAsCaptain}
                    data-v2-assistant-option={aid}
                    onClick={() => handleSelectAssistant(aid)}
                    className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 rounded-lg border-2 p-1 text-[12px] font-extrabold transition ${
                      active
                        ? 'border-[#4A3525] bg-[#d6f2df] text-[#1d5431] shadow-[0_2px_0_#4A3525]'
                        : sameAsCaptain
                        ? 'cursor-not-allowed border-[#4A3525]/20 bg-[#e8dfd2] text-[#8f7965] opacity-45'
                        : unlocked
                        ? 'border-[#4A3525]/45 bg-[#fff9ef] text-[#4A3525]'
                        : 'cursor-not-allowed border-[#4A3525]/25 bg-[#e6dac8] text-[#8a7562] opacity-60'
                    }`}
                  >
                    <PaperDollPreview
                      charId={aid}
                      equipped={charEquipped}
                      sizeClassName="h-8 w-8 !border-0 !shadow-none !rounded-md"
                      hideNameTag
                      compact
                      testId={`loadout-assistant-avatar-${aid}`}
                    />
                    <span className="leading-none">
                      {sameAsCaptain ? '已任隊長' : skill.name}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="rounded-lg border border-[#4A3525]/30 bg-[#eef8f0] px-2.5 py-1 text-[12px] font-bold text-[#254d33]">
              【{selectedAssistant.skillName}】{selectedAssistant.description}
            </div>
          </section>
        </div>

        {/* 右區／下區：3 格法寶木架 + 12 件法寶清冊 */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-[12px] font-black text-[#4A3525]">
            <span>4. 法寶木架（任選 3 件，左加右乘自動排序）</span>
            <span className="v2-num">{sortedJokers.length}/3 格</span>
          </div>

          {/* 3 格已裝配預覽木槽 */}
          <div className="v2-wood-box grid grid-cols-3 gap-1.5 p-2">
            {[0, 1, 2].map((idx) => {
              const jid = sortedJokers[idx] ?? null;
              const spec = jid ? JOKER_SPECS[jid] : null;
              const asset = jid ? getAssetEntry(jid) : null;
              return (
                <div
                  key={idx}
                  className="flex min-h-[54px] items-center gap-1.5 rounded-lg border border-[#4A3525]/60 bg-[#fff8ec]/95 px-2 py-1"
                >
                  {spec && asset ? (
                    <>
                      <img
                        src={asset.path}
                        alt={spec.name}
                        className="h-8 w-8 shrink-0 rounded object-contain"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[12px] font-black leading-tight text-[#4A3525]">
                          {spec.name}
                        </div>
                        <StampBadge
                          tone={SLOT_BADGE_TONE[spec.slotKind]}
                          className="mt-0.5 !px-1 !py-0 !text-[10px]"
                        >
                          {spec.shortTag}
                        </StampBadge>
                      </div>
                    </>
                  ) : (
                    <div className="w-full text-center text-[12px] font-bold text-[#8a6f56]">
                      空槽 #{idx + 1}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* 審核決策 #3：同時勾選 2 枚條件獨立乘時顯示清楚提示 */}
          {conditionalMultCount >= 2 && (
            <div
              data-v2-warning="dual-conditional-mult"
              className="rounded-lg border-2 border-[#b83a2a] bg-[#fde6df] px-2.5 py-1.5 text-[12px] font-extrabold text-[#9c291b]"
            >
              提醒：已同時裝配 {conditionalMultCount} 枚「條件獨立乘」法寶；單次引爆全域僅取最高 1 枚生效，建議替換其中 1 枚為加分或倍率法寶！
            </div>
          )}

          {/* 12 件法寶選擇格 */}
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {JOKER_CATALOG.map((joker) => {
              const unlocked = isJokerUnlocked(progress, joker.id);
              const equipped = sortedJokers.includes(joker.id);
              const asset = getAssetEntry(joker.assetKey);
              const unlockLabel = joker.unlockStageId
                ? `通關第 ${STAGE_CONFIGS[joker.unlockStageId].stageNumber} 關解鎖`
                : '起始解鎖';
              return (
                <button
                  key={joker.id}
                  type="button"
                  disabled={!unlocked}
                  data-v2-joker-option={joker.id}
                  onClick={() => handleToggleJoker(joker.id)}
                  className={`flex flex-col gap-1 rounded-lg border-2 p-2 text-left transition ${
                    equipped
                      ? 'border-[#4A3525] bg-[#ffe79c] shadow-[0_2px_0_#4A3525]'
                      : unlocked
                      ? 'border-[#4A3525]/40 bg-[#fff9ef] hover:bg-[#f7ead4]'
                      : 'cursor-not-allowed border-[#4A3525]/20 bg-[#e6dac8] opacity-60'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <img
                      src={asset.path}
                      alt={joker.name}
                      className="h-7 w-7 shrink-0 rounded object-contain"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12px] font-black leading-tight text-[#4A3525]">
                        {joker.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1">
                        <StampBadge
                          tone={SLOT_BADGE_TONE[joker.slotKind]}
                          className="!px-1 !py-0 !text-[10px]"
                        >
                          {joker.shortTag}
                        </StampBadge>
                        {equipped && (
                          <span className="text-[10px] font-black text-[#b83a2a]">已裝</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="text-[11px] font-bold leading-snug text-[#5e442f]">
                    {unlocked ? joker.description : unlockLabel}
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </ModalFrame>
  );
}
