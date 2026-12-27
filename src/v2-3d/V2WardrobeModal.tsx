import { useEffect, useMemo, useState } from 'react';
import {
  CAPTAIN_IDS,
  CAPTAIN_PROFILES,
  canCharacterEquipCosmetic,
  getUnlockedCosmeticSets,
  getWardrobeCatalogForSlot,
  type CaptainId,
} from '../engine-v2';
import {
  COSMETIC_ITEMS_BY_ID,
  COSMETIC_SLOT_LABELS,
  COSMETIC_SLOT_ORDER,
  getCosmeticThumbPath,
} from '../data/gacha';
import { getAssetEntry } from '../data';
import type { CosmeticSlot, Rarity } from '../types/cosmetics';
import { PaperDollPreview } from '../ui/cosmetics/PaperDollPreview';
import { ModalFrame, PaperButton, StampBadge } from '../ui/kit';
import type { V2LayoutMode } from './v2CameraFraming';
import type { V2ProgressState } from './v2ProgressStore';

export interface V2WardrobeModalProps {
  open: boolean;
  onClose: () => void;
  layoutMode: V2LayoutMode;
  progress: V2ProgressState;
  initialCharacterId: CaptainId;
  focusItemId?: string | null;
  onConfirmEquip: (
    characterId: CaptainId,
    nextEquipped: Partial<Record<CosmeticSlot, string>>,
  ) => void;
  onOpenGacha: () => void;
}

const RARITY_TONE: Record<Rarity, 'wood' | 'jade' | 'gold' | 'vermilion'> = {
  N: 'wood',
  R: 'jade',
  SR: 'gold',
  SSR: 'vermilion',
};

function resolveInitialCharForItem(
  fallbackChar: CaptainId,
  itemId?: string | null,
): CaptainId {
  if (!itemId) return fallbackChar;
  if (canCharacterEquipCosmetic(fallbackChar, itemId)) return fallbackChar;
  for (const cid of CAPTAIN_IDS) {
    if (canCharacterEquipCosmetic(cid, itemId)) return cid;
  }
  return fallbackChar;
}

export function V2WardrobeModal({
  open,
  onClose,
  layoutMode,
  progress,
  initialCharacterId,
  focusItemId,
  onConfirmEquip,
  onOpenGacha,
}: V2WardrobeModalProps) {
  const [selectedChar, setSelectedChar] = useState<CaptainId>(initialCharacterId);
  const [selectedSlot, setSelectedSlot] = useState<CosmeticSlot>('headgear');
  const [draftEquipped, setDraftEquipped] = useState<Partial<Record<CosmeticSlot, string>>>({});
  const [previewUnownedId, setPreviewUnownedId] = useState<string | null>(null);
  const [inspectedItemId, setInspectedItemId] = useState<string | null>(null);

  const isCompactLandscape = layoutMode === 'landscape-compact';
  const isPortrait = layoutMode === 'portrait';

  useEffect(() => {
    if (!open) return;
    const targetChar = resolveInitialCharForItem(initialCharacterId, focusItemId);
    const savedEquipped = { ...(progress.wardrobe.loadouts[targetChar]?.equipped ?? {}) };
    setSelectedChar(targetChar);
    setDraftEquipped(savedEquipped);
    setPreviewUnownedId(null);

    if (focusItemId && COSMETIC_ITEMS_BY_ID[focusItemId]) {
      const item = COSMETIC_ITEMS_BY_ID[focusItemId];
      setSelectedSlot(item.slot);
      setInspectedItemId(item.id);
      if (
        progress.wardrobe.ownedCosmeticIds.includes(item.id) &&
        canCharacterEquipCosmetic(targetChar, item.id)
      ) {
        setDraftEquipped({ ...savedEquipped, [item.slot]: item.id });
      }
    } else {
      setSelectedSlot('headgear');
      setInspectedItemId(savedEquipped.headgear ?? null);
    }
  }, [open, initialCharacterId, focusItemId, progress.wardrobe.loadouts, progress.wardrobe.ownedCosmeticIds]);

  const handleSelectCharacter = (cid: CaptainId) => {
    setSelectedChar(cid);
    const saved = { ...(progress.wardrobe.loadouts[cid]?.equipped ?? {}) };
    setDraftEquipped(saved);
    setPreviewUnownedId(null);
    setInspectedItemId(saved[selectedSlot] ?? null);
  };

  const handleSelectSlot = (slot: CosmeticSlot) => {
    setSelectedSlot(slot);
    setPreviewUnownedId(null);
    setInspectedItemId(draftEquipped[slot] ?? null);
  };

  const ownedSet = useMemo(
    () => new Set(progress.wardrobe.ownedCosmeticIds),
    [progress.wardrobe.ownedCosmeticIds],
  );

  const slotItems = useMemo(
    () =>
      getWardrobeCatalogForSlot({
        characterId: selectedChar,
        slot: selectedSlot,
        ownedCosmeticIds: progress.wardrobe.ownedCosmeticIds,
      }),
    [selectedChar, selectedSlot, progress.wardrobe.ownedCosmeticIds],
  );

  const unlockedSets = useMemo(
    () => getUnlockedCosmeticSets(progress.wardrobe.ownedCosmeticIds),
    [progress.wardrobe.ownedCosmeticIds],
  );

  // 紙娃娃預覽合成：若正試穿未擁有圖鑑品項，僅做暫時預覽不納入落盤
  const previewEquipped = useMemo(() => {
    if (!previewUnownedId) return draftEquipped;
    const item = COSMETIC_ITEMS_BY_ID[previewUnownedId];
    if (!item || item.slot !== selectedSlot) return draftEquipped;
    return {
      ...draftEquipped,
      [selectedSlot]: previewUnownedId,
    };
  }, [draftEquipped, previewUnownedId, selectedSlot]);

  const savedEquipped = progress.wardrobe.loadouts[selectedChar]?.equipped ?? {};
  const hasPendingChanges = useMemo(() => {
    for (const slot of COSMETIC_SLOT_ORDER) {
      if ((draftEquipped[slot] ?? undefined) !== (savedEquipped[slot] ?? undefined)) {
        return true;
      }
    }
    return false;
  }, [draftEquipped, savedEquipped]);

  const inspectedItem = inspectedItemId ? COSMETIC_ITEMS_BY_ID[inspectedItemId] : null;
  const inspectedOwned = inspectedItem ? ownedSet.has(inspectedItem.id) : false;

  const handleClickItem = (itemId: string) => {
    setInspectedItemId(itemId);
    if (ownedSet.has(itemId)) {
      setPreviewUnownedId(null);
      setDraftEquipped((prev) => {
        const next = { ...prev };
        if (next[selectedSlot] === itemId) {
          delete next[selectedSlot];
        } else {
          next[selectedSlot] = itemId;
        }
        return next;
      });
    } else {
      setPreviewUnownedId(itemId);
    }
  };

  const handleUnequipSlot = () => {
    setPreviewUnownedId(null);
    setDraftEquipped((prev) => {
      const next = { ...prev };
      delete next[selectedSlot];
      return next;
    });
    setInspectedItemId(null);
  };

  const handleConfirm = () => {
    onConfirmEquip(selectedChar, draftEquipped);
    onClose();
  };

  const gachaIcon = getAssetEntry('prop_gacha_machine').path;

  return (
    <ModalFrame
      id="v2-wardrobe-modal"
      open={open}
      onClose={onClose}
      title="茶舖時裝衣櫃"
      subtitle="100% 純外觀換裝（零戰鬥數值加成）・確認後即時同步 3D 櫃台立牌與頭像"
      maxWidthClass={isCompactLandscape ? 'max-w-4xl' : 'max-w-3xl'}
      dialogTestId="v2-wardrobe-modal"
      closeButtonTestId="v2-wardrobe-close"
      bodyClassName={
        isCompactLandscape ? '!p-2 !flex !flex-col !min-h-0 !overflow-hidden' : '!p-3.5'
      }
      headerAccessory={
        <button
          type="button"
          data-v2-action="wardrobe-open-gacha"
          onClick={() => {
            onClose();
            onOpenGacha();
          }}
          className={`v2-pill-btn !min-h-[44px] !min-w-[44px] gap-1 !px-2.5 !text-[12px] ${
            progress.gacha.tickets > 0 ? 'v2-pill-btn-active' : ''
          }`}
        >
          <img src={gachaIcon} alt="" className="h-4 w-4 object-contain" />
          <span className="v2-num">去轉扭蛋({progress.gacha.tickets})</span>
        </button>
      }
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1 truncate text-[12px] font-extrabold text-[#5a3f2b]">
            {CAPTAIN_PROFILES[selectedChar].name}｜已穿{' '}
            {Object.keys(draftEquipped).length} 件
            {previewUnownedId ? '（試穿未擁有圖鑑中）' : ''}
          </div>
          <div className="flex items-center gap-2">
            {draftEquipped[selectedSlot] && (
              <PaperButton
                variant="washi"
                size="sm"
                onClick={handleUnequipSlot}
                data-v2-action="wardrobe-unequip-slot"
                className="!min-h-[44px] !min-w-[44px] !px-3 !text-[12px] !font-black"
              >
                卸下{COSMETIC_SLOT_LABELS[selectedSlot]}
              </PaperButton>
            )}
            <PaperButton
              variant={hasPendingChanges ? 'vermilion' : 'jade'}
              size="md"
              onClick={handleConfirm}
              data-v2-action="wardrobe-confirm"
              className="!min-h-[44px] !min-w-[44px] !px-4 !text-[13px] !font-black"
            >
              {hasPendingChanges ? '確認換裝同步立牌' : '完成'}
            </PaperButton>
          </div>
        </div>
      }
    >
      {/* 短高橫屏 844×390 與桌機採左右雙欄防壓扁；直屏採上下結構 */}
      <div
        className={
          isCompactLandscape
            ? 'grid min-h-0 flex-1 grid-cols-[248px_minmax(0,1fr)] gap-2.5 overflow-hidden'
            : isPortrait
            ? 'flex flex-col gap-2.5'
            : 'grid grid-cols-[256px_minmax(0,1fr)] gap-3'
        }
      >
        {/* 左／上欄：5 角色切換 ＋ PaperDollPreview 實時預覽 ＋ 套裝稱號 */}
        <div className="flex min-h-0 flex-col items-center gap-1.5">
          <div className="grid w-full shrink-0 grid-cols-5 gap-1">
            {CAPTAIN_IDS.map((cid) => {
              const prof = CAPTAIN_PROFILES[cid];
              const active = cid === selectedChar;
              return (
                <button
                  key={cid}
                  type="button"
                  data-v2-wardrobe-char={cid}
                  onClick={() => handleSelectCharacter(cid)}
                  className={`min-h-[44px] min-w-[44px] rounded-lg border-2 px-1 py-1 text-[12px] font-black transition ${
                    active
                      ? 'border-[#4A3525] bg-[#ffe082] text-[#3b2314] shadow-[0_2px_0_#4A3525]'
                      : 'border-[#4A3525]/40 bg-[#fff9ef] text-[#5a3f2b] hover:bg-[#f6e7ce]'
                  }`}
                >
                  {prof.shortName}
                </button>
              );
            })}
          </div>

          <PaperDollPreview
            charId={selectedChar}
            equipped={previewEquipped}
            sizeClassName={
              isCompactLandscape
                ? 'h-36 w-36'
                : isPortrait
                ? 'h-40 w-40'
                : 'h-52 w-52'
            }
            testId="v2-wardrobe-doll-preview"
          />

          {!isCompactLandscape && unlockedSets.length > 0 && (
            <div className="flex flex-wrap justify-center gap-1">
              {unlockedSets.map((set) => (
                <StampBadge key={set.id} tone="gold" className="!px-2 !py-0.5 !text-[12px]">
                  稱號：{set.titleReward}
                </StampBadge>
              ))}
            </div>
          )}
        </div>

        {/* 右／下欄：8 槽位篩選 ＋ 時裝網格 ＋ 檢視文案 */}
        <div className="flex min-h-0 flex-col gap-1.5 overflow-hidden">
          <div
            className={
              isCompactLandscape
                ? 'flex shrink-0 gap-1 overflow-x-auto pb-0.5'
                : 'flex shrink-0 flex-wrap gap-1'
            }
          >
            {COSMETIC_SLOT_ORDER.map((slot) => {
              const active = slot === selectedSlot;
              const hasEquipped = Boolean(draftEquipped[slot]);
              return (
                <button
                  key={slot}
                  type="button"
                  data-v2-wardrobe-slot={slot}
                  onClick={() => handleSelectSlot(slot)}
                  className={`min-h-[44px] min-w-[44px] shrink-0 whitespace-nowrap rounded-lg border-2 px-2.5 py-1 text-[12px] font-extrabold transition ${
                    active
                      ? 'border-[#4A3525] bg-[#ffe082] text-[#3b2314]'
                      : hasEquipped
                      ? 'border-[#2f7d5b] bg-[#e8f6ee] text-[#1f5c3a]'
                      : 'border-[#4A3525]/35 bg-[#fff9ef] text-[#5a3f2b]'
                  }`}
                >
                  {COSMETIC_SLOT_LABELS[slot]}
                  {hasEquipped ? '・已穿' : ''}
                </button>
              );
            })}
          </div>

          <div
            className={`grid min-h-0 flex-1 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 ${
              isCompactLandscape ? 'sm:grid-cols-3' : 'sm:grid-cols-3'
            }`}
          >
            {slotItems.map((item) => {
              const owned = ownedSet.has(item.id);
              const equipped = draftEquipped[selectedSlot] === item.id;
              const previewing = previewUnownedId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-v2-wardrobe-item={item.id}
                  data-v2-wardrobe-owned={owned ? 'true' : 'false'}
                  onClick={() => handleClickItem(item.id)}
                  className={`flex min-h-[88px] flex-col items-center justify-center gap-1 rounded-lg border-2 p-1.5 text-center transition ${
                    equipped
                      ? 'border-[#4A3525] bg-[#ffe79c] shadow-[0_2px_0_#4A3525]'
                      : previewing
                      ? 'border-[#b83a2a] bg-[#fdeae4]'
                      : owned
                      ? 'border-[#4A3525]/45 bg-[#fff9ef] hover:bg-[#f7ead4]'
                      : 'border-[#4A3525]/25 bg-[#ede3d4]/80 opacity-75 hover:opacity-100'
                  }`}
                >
                  <img
                    src={getCosmeticThumbPath(item.assetPath)}
                    alt={item.name}
                    className={`${isCompactLandscape ? 'h-9 w-9' : 'h-11 w-11'} rounded bg-[#fffdf8] object-contain p-0.5 ${
                      owned ? '' : 'grayscale-[45%]'
                    }`}
                  />
                  <div className="flex items-center justify-center gap-1">
                    <StampBadge tone={RARITY_TONE[item.rarity]} className="!px-1.5 !py-0 !text-[12px]">
                      {item.rarity}
                    </StampBadge>
                    {equipped ? (
                      <span className="text-[12px] font-black text-[#b83a2a]">穿戴中</span>
                    ) : !owned ? (
                      <span className="text-[12px] font-bold text-[#7a6450]">未擁有</span>
                    ) : null}
                  </div>
                  <div className="w-full truncate text-[12px] font-black text-[#4A3525]">
                    {item.name}
                  </div>
                </button>
              );
            })}
            {slotItems.length === 0 && (
              <div className="col-span-full rounded-lg border border-dashed border-[#4A3525]/35 bg-[#fbf1df] p-3 text-center text-[12px] font-bold text-[#7a5a3f]">
                此槽位暫無適用造型
              </div>
            )}
          </div>

          {inspectedItem && (
            <div className="shrink-0 rounded-lg border border-[#4A3525]/35 bg-[#fbf1df] px-2.5 py-1 text-[12px] font-bold leading-snug text-[#4A3525]">
              {isCompactLandscape ? (
                <div className="truncate">
                  <span className="font-black">{inspectedItem.name}</span>
                  <span className="mx-1.5 text-[#7a5a3f]">｜</span>
                  <span className="text-[#664b35]">{inspectedItem.flavorText}</span>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-black">{inspectedItem.name}</span>
                    <span className="text-[12px] font-extrabold text-[#7a5a3f]">
                      {inspectedOwned ? '點擊即可穿戴／卸下' : '未擁有・可於機緣販賣機取得'}
                    </span>
                  </div>
                  <div className="mt-0.5 line-clamp-2 text-[12px] text-[#664b35]">
                    {inspectedItem.flavorText}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </ModalFrame>
  );
}
