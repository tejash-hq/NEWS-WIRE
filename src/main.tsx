/// <reference types="vite/client" />
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// React 19.0.1 dev-mode workaround: prevent logComponentRender's performance.measure
// from throwing DataCloneError mid-commit on large news arrays (which corrupts the work loop).
if (import.meta.env.DEV && typeof performance !== 'undefined' && typeof performance.measure === 'function') {
  const origMeasure = performance.measure.bind(performance);
  performance.measure = ((...args: Parameters<Performance['measure']>) => {
    try {
      return origMeasure(...args);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'DataCloneError') {
        return undefined as unknown as PerformanceMeasure;
      }
      throw err;
    }
  }) as Performance['measure'];
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        reg.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update().catch(() => {});
          }
        });
      })
      .catch(() => {});
  });
}
