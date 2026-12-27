import { ModalStackProvider } from './ui/kit';
import { V2DioramaApp } from './v2-3d/V2DioramaApp';

/**
 * Mainline application shell (Phase 2A+).
 * Boots directly into the 3D miniature tea-shop V2 board inside a shared
 * ModalStackProvider so Phase 2B overlays (pre-stage loadout, mid-stage draft,
 * 3D gacha theater & wardrobe) share Escape/focus-trap lifecycle cleanly.
 */
export function App() {
  return (
    <ModalStackProvider>
      <V2DioramaApp />
    </ModalStackProvider>
  );
}

export default App;
