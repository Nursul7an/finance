import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import '@fontsource/manrope/800.css';
import './styles.css';
import App from './App';
import { ensureSeed } from './db/db';
import { takeSnapshot } from './db/repo';
import { startSync } from './sync';

registerSW({ immediate: true });

// просим Safari не очищать IndexedDB
navigator.storage?.persist?.().catch(() => {});

ensureSeed()
  .then(() => takeSnapshot())
  .catch((e) => console.error('init', e))
  .finally(() => {
    createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
    void startSync();
  });
