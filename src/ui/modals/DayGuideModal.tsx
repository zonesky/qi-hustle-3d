import { getGuidesForDay } from '../../data';
import { useGameStore } from '../../store/useGameStore';

export function DayGuideModal() {
  const activeDayGuideDay = useGameStore((s) => s.activeDayGuideDay);
  const dismissDayGuide = useGameStore((s) => s.dismissDayGuide);

  if (activeDayGuideDay === null) return null;

  const guides = getGuidesForDay(activeDayGuideDay);
  if (guides.length === 0) return null;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#362519]/45 p-4 backdrop-blur-[2px]">
      <div
        data-testid="day-guide-modal"
        className="ui-modal-scale flex max-h-[85dvh] w-full max-w-lg flex-col rounded-3xl border-[3px] border-[#4A3525] bg-[#FFF8EE] p-5 text-[#4A3525] shadow-[0_10px_0_#4A3525]"
      >
        <div className="text-center">
          <span className="rounded-full border border-[#4A3525] bg-[#FFF3C4] px-3 py-0.5 text-xs font-black">
            Day {activeDayGuideDay} 新機制報到
          </span>
          <h2 className="mt-1.5 text-lg font-black">今日營業小抄</h2>
        </div>

        <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1">
          {guides.map((g) => (
            <div
              key={g.id}
              className="rounded-2xl border-2 border-[#4A3525]/40 bg-[#F5E6D3] p-3 text-xs"
            >
              <div className="text-sm font-black">
                {g.icon} {g.title}
              </div>
              {g.visualFormula && (
                <div className="mt-1 rounded-lg bg-[#FFF8EE] px-2 py-1 text-xs font-bold text-[#8C5E35]">
                  {g.visualFormula}
                </div>
              )}
              <p className="mt-1 leading-relaxed text-[#4A3525]/90">{g.description}</p>
            </div>
          ))}
        </div>

        <button
          type="button"
          data-testid="day-guide-dismiss-btn"
          onClick={dismissDayGuide}
          className="mt-4 w-full cursor-pointer rounded-2xl border-2 border-[#4A3525] bg-[#F4B942] py-2.5 text-sm font-black shadow-[0_4px_0_#4A3525]"
        >
          知道了，開始搖茶！
        </button>
      </div>
    </div>
  );
}
