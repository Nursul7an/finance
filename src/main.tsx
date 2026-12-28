import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import '@fontsource/manrope/800.css';
import './styles.css';
import App from './App';
import { ensureSeed } from './db/db';
import { takeSnapshot } from './db/repo';
import { startSync } from './sync';
import { captureRecovery } from './sync/recovery';
import { initUpdates } from './lib/update';
import { installErrorCapture } from './lib/diag';
import { db } from './db/db';

installErrorCapture();
captureRecovery();
initUpdates();
// другая копия приложения обновила базу — перезагрузиться, иначе эта копия не сможет сохранять
db.on('versionchange', () => { db.close(); location.reload(); return false; });

// просим Safari не очищать IndexedDB
navigator.storage?.persist?.().catch(() => {});

ensureSeed()
  .then(() => takeSnapshot())
  .catch((e) => console.error('init', e))
  .finally(() => {
    createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
    void startSync();
  });
