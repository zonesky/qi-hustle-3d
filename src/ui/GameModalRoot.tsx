import { DayGuideModal } from './modals/DayGuideModal';
import { DialogueModal } from './modals/DialogueModal';
import { EventCodexModal } from './modals/EventCodexModal';
import { GachaDressingModal } from './modals/GachaDressingModal';
import { LeaderboardModal } from './modals/LeaderboardModal';
import { LeaderboardSettleModal } from './modals/LeaderboardSettleModal';
import { RaceModal } from './modals/RaceModal';
import { RecipeBookModal } from './modals/RecipeBookModal';
import { SeasonSelectModal } from './modals/SeasonSelectModal';
import { SeasonSummaryModal } from './modals/SeasonSummaryModal';
import { ShopModal } from './modals/ShopModal';
import { StageSettleModal } from './modals/StageSettleModal';
import { StarterSelectModal } from './modals/StarterSelectModal';
import { TitleShutterModal } from './modals/TitleShutterModal';

/**
 * Centralized modal outlet rendered inside `<ModalStackProvider>`.
 * Keeps `App.tsx` focused on scene/store orchestration rather than modal wiring.
 */
export function GameModalRoot() {
  return (
    <>
      <TitleShutterModal />
      <SeasonSummaryModal />
      <SeasonSelectModal />
      <StarterSelectModal />
      <DialogueModal />
      <StageSettleModal />
      <ShopModal />
      <GachaDressingModal />
      <LeaderboardModal />
      <LeaderboardSettleModal />
      <RaceModal />
      <RecipeBookModal />
      <EventCodexModal />
      <DayGuideModal />
    </>
  );
}
