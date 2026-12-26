import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AuthProvider } from './components/AuthProvider';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/Toast';
import { LazyMotion, MotionConfig, domAnimation } from 'motion/react';
import './index.css';

import { registerSW } from 'virtual:pwa-register';
import { preloadChunks, reloadWhenIdle } from './lib/appUpdate';
registerSW({ immediate: true, onNeedReload: () => reloadWhenIdle() });

import { purgeStaleAnswerCaches } from './services/cacheGen';
purgeStaleAnswerCaches();

import { trackVisualViewport } from './lib/viewport';
trackVisualViewport();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <LazyMotion features={domAnimation}>
        <MotionConfig reducedMotion="user">
          <AuthProvider>
            <ToastProvider>
              <App />
            </ToastProvider>
          </AuthProvider>
        </MotionConfig>
      </LazyMotion>
    </ErrorBoundary>
  </StrictMode>,
);
preloadChunks();
