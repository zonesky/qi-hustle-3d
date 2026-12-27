import { Suspense, lazy } from 'react';
import { useGameStore } from '../store/useGameStore';
import { DialogueModal } from './modals/DialogueModal';
import { SeasonSelectModal } from './modals/SeasonSelectModal';
import { SeasonSummaryModal } from './modals/SeasonSummaryModal';
import { StarterSelectModal } from './modals/StarterSelectModal';
import { TitleShutterModal } from './modals/TitleShutterModal';

const StageSettleModal = lazy(() =>
  import('./modals/StageSettleModal').then((m) => ({ default: m.StageSettleModal })),
);
const ShopModal = lazy(() =>
  import('./modals/ShopModal').then((m) => ({ default: m.ShopModal })),
);
const GachaDressingModal = lazy(() =>
  import('./modals/GachaDressingModal').then((m) => ({ default: m.GachaDressingModal })),
);
const PaperDollDebugModal = lazy(() =>
  import('./modals/PaperDollDebugModal').then((m) => ({ default: m.PaperDollDebugModal })),
);
const LeaderboardModal = lazy(() =>
  import('./modals/LeaderboardModal').then((m) => ({ default: m.LeaderboardModal })),
);
const LeaderboardSettleModal = lazy(() =>
  import('./modals/LeaderboardSettleModal').then((m) => ({ default: m.LeaderboardSettleModal })),
);
const RaceModal = lazy(() =>
  import('./modals/RaceModal').then((m) => ({ default: m.RaceModal })),
);
const RecipeBookModal = lazy(() =>
  import('./modals/RecipeBookModal').then((m) => ({ default: m.RecipeBookModal })),
);
const EventCodexModal = lazy(() =>
  import('./modals/EventCodexModal').then((m) => ({ default: m.EventCodexModal })),
);
const DayGuideModal = lazy(() =>
  import('./modals/DayGuideModal').then((m) => ({ default: m.DayGuideModal })),
);

/**
 * Centralized modal outlet rendered inside `<ModalStackProvider>`.
 * First-screen boot modals stay eager; secondary feature modals are lazy-loaded
 * and only fetched when their store flag becomes active.
 */
export function GameModalRoot() {
  const phase = useGameStore((s) => s.phase);
  const showGachaDressing = useGameStore((s) => s.showGachaDressing);
  const showWardrobeDebug = useGameStore((s) => s.showWardrobeDebug);
  const activeGachaTheater = useGameStore((s) => s.activeGachaTheater);
  const showLeaderboardModal = useGameStore((s) => s.showLeaderboardModal);
  const showLeaderboardSettleModal = useGameStore((s) => s.showLeaderboardSettleModal);
  const showRaceModal = useGameStore((s) => s.showRaceModal);
  const showRaceShop = useGameStore((s) => s.showRaceShop);
  const showRecipeBook = useGameStore((s) => s.showRecipeBook);
  const showEventCodex = useGameStore((s) => s.showEventCodex);
  const activeDayGuideDay = useGameStore((s) => s.activeDayGuideDay);

  return (
    <>
      <TitleShutterModal />
      <SeasonSummaryModal />
      <SeasonSelectModal />
      <StarterSelectModal />
      <DialogueModal />
      <Suspense fallback={null}>
        {phase === 'STAGE_SETTLE' && <StageSettleModal />}
        {phase === 'SHOP_PHASE' && <ShopModal />}
        {showGachaDressing && !activeGachaTheater && <GachaDressingModal />}
        {showWardrobeDebug && !activeGachaTheater && <PaperDollDebugModal />}
        {showLeaderboardModal && <LeaderboardModal />}
        {showLeaderboardSettleModal && <LeaderboardSettleModal />}
        {(showRaceModal || showRaceShop) && <RaceModal />}
        {showRecipeBook && <RecipeBookModal />}
        {showEventCodex && <EventCodexModal />}
        {activeDayGuideDay !== null && <DayGuideModal />}
      </Suspense>
    </>
  );
}
