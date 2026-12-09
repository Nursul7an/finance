/** Версия приложения и ручное обновление. Данные (IndexedDB) обновление не трогает. */
import { registerSW } from 'virtual:pwa-register';

declare const __APP_VERSION__: { sha: string; builtAt: string };
export const APP_VERSION = __APP_VERSION__;

let updateSW: ((reload?: boolean) => Promise<void>) | undefined;
export function initUpdates() {
  updateSW = registerSW({ immediate: true });
}

/** Версия, которая сейчас лежит на сайте (без кэша) */
export async function latestVersion(): Promise<{ sha: string; builtAt: string } | null> {
  try {
    const r = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

const waitActivated = (w: ServiceWorker) => new Promise<void>((res) => {
  if (w.state === 'activated') return res();
  w.addEventListener('statechange', () => { if (w.state === 'activated') res(); });
  setTimeout(res, 8000);
});

/** Проверить и поставить обновление. 'latest' — уже последняя; иначе страница перезагрузится в новую версию. */
export async function updateApp(): Promise<'latest' | 'reloading' | 'offline'> {
  if (!navigator.onLine) return 'offline';
  const remote = await latestVersion();
  if (remote && remote.sha === APP_VERSION.sha) return 'latest';
  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg) {
    await reg.update().catch(() => {});
    const w = reg.installing ?? reg.waiting;
    if (w) {
      await waitActivated(w);
      await updateSW?.(true);
      location.reload();
      return 'reloading';
    }
  }
  if (remote) { await forceReload(); return 'reloading'; }
  return 'latest';
}

/** Крайний случай: убрать кэш приложения и загрузить заново. Данные остаются. */
export async function forceReload() {
  const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
  await Promise.all(regs.map((r) => r.unregister()));
  if ('caches' in window) for (const k of await caches.keys()) await caches.delete(k);
  location.replace(`${location.pathname}?v=${Date.now()}${location.hash}`);
}
