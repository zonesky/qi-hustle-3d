import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';

const GrayboxApp = lazy(() =>
  import('./v2-graybox/GrayboxApp').then((m) => ({ default: m.GrayboxApp })),
);

const V2DioramaApp = lazy(() =>
  import('./v2-3d/V2DioramaApp').then((m) => ({ default: m.V2DioramaApp })),
);

const modeParam =
  typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('mode')
    : null;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {modeParam === 'v2' ? (
      <Suspense fallback={<div className="p-4 text-sm text-[#4A3525]">載入 3D 茶舖棋盤中...</div>}>
        <V2DioramaApp />
      </Suspense>
    ) : modeParam === 'v2-graybox' ? (
      <Suspense fallback={<div>Loading Gate 1A Graybox...</div>}>
        <GrayboxApp />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
);
