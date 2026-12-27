import { useEffect, useState } from 'react';

function readIsMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window.innerWidth;
  const h = window.innerHeight;
  return w < 768 || w / Math.max(1, h) < 0.8;
}

/**
 * Shared portrait/compact mobile layout detector aligned with `DioramaCameraRig` (`aspect < 0.80` or `vw < 768`).
 */
export function useIsMobileLayout(sceneIsPortrait?: boolean): boolean {
  const [viewportMobile, setViewportMobile] = useState<boolean>(() => readIsMobileViewport());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setViewportMobile(readIsMobileViewport());
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return Boolean(sceneIsPortrait) || viewportMobile;
}
