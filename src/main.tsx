import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';

const GrayboxApp = lazy(() =>
  import('./v2-graybox/GrayboxApp').then((m) => ({ default: m.GrayboxApp })),
);

const isV2Graybox =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('mode') === 'v2-graybox';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isV2Graybox ? (
      <Suspense fallback={<div>Loading Gate 1A Graybox...</div>}>
        <GrayboxApp />
      </Suspense>
    ) : (
      <App />
    )}
  </StrictMode>,
);
