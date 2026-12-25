import { getGuidesForDay } from '../../data';
import { useGameStore } from '../../store/useGameStore';
import { ModalFrame, PaperButton } from '../kit';

export function DayGuideModal() {
  const activeDayGuideDay = useGameStore((s) => s.activeDayGuideDay);
  const dismissDayGuide = useGameStore((s) => s.dismissDayGuide);

  if (activeDayGuideDay === null) return null;

  const guides = getGuidesForDay(activeDayGuideDay);
  if (guides.length === 0) return null;

  return (
    <ModalFrame
      id="day-guide-modal"
      open
      onClose={dismissDayGuide}
      title="今日營業小抄"
      subtitle={`Day ${activeDayGuideDay} 新機制報到`}
      maxWidthClass="max-w-lg"
      footer={
        <PaperButton
          size="md"
          variant="gold"
          data-testid="day-guide-dismiss-btn"
          onClick={dismissDayGuide}
          className="w-full"
        >
          知道了，開始搖茶！
        </PaperButton>
      }
    >
      <div data-testid="day-guide-modal" className="space-y-2.5">
        {guides.map((g) => (
          <div key={g.id} className="craft-card-washi p-3 text-xs">
            <div className="text-sm font-black text-[#4A3525]">
              {g.icon} {g.title}
            </div>
            {g.visualFormula && (
              <div className="craft-card-washi-inset mt-1.5 px-2.5 py-1 text-xs font-bold text-[#7A4E2D]">
                {g.visualFormula}
              </div>
            )}
            <p className="mt-1.5 leading-relaxed text-[#4A3525]/90">{g.description}</p>
          </div>
        ))}
      </div>
    </ModalFrame>
  );
}
