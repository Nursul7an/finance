/** Диагностика на телефоне: журнал ошибок и отчёт, который можно скопировать и прислать */
import { useSyncExternalStore } from 'react';
import { db, TABLES } from '../db/db';
import { APP_VERSION } from './update';

export interface ErrEntry { at: string; where: string; message: string }
const KEY = 'finance-errors';

const read = (): ErrEntry[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };
let last: ErrEntry | null = null;
const listeners = new Set<() => void>();

export function logError(where: string, e: unknown): ErrEntry {
  const err = e as { name?: string; message?: string; inner?: { message?: string } };
  const parts: string[] = [];
  for (const x of [err?.name, err?.message ?? String(e), err?.inner?.message]) {
    const v = (x ?? '').trim();
    if (v && !parts.some((p) => p.includes(v))) parts.push(v);
  }
  const message = parts.join(': ').slice(0, 500);
  const entry = { at: new Date().toISOString(), where, message };
  try { localStorage.setItem(KEY, JSON.stringify([...read(), entry].slice(-30))); } catch { /* хранилище недоступно */ }
  last = entry;
  listeners.forEach((l) => l());
  console.error(where, e);
  return entry;
}

export const clearLastError = () => { last = null; listeners.forEach((l) => l()); };
export const useLastError = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => last);

export function installErrorCapture() {
  window.addEventListener('error', (e) => logError('window', e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => logError('promise', e.reason));
}

export async function diagReport(): Promise<string> {
  const lines: string[] = [];
  lines.push(`Версия: ${APP_VERSION.sha} (${APP_VERSION.builtAt})`);
  lines.push(`Адрес: ${location.origin}${location.pathname}`);
  lines.push(`Режим: ${matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone ? 'на экране «Домой»' : 'вкладка браузера'}`);
  lines.push(`Браузер: ${navigator.userAgent}`);
  try { lines.push(`Хранилище постоянное: ${(await navigator.storage?.persisted?.()) ?? 'неизвестно'}`); } catch { /* */ }
  try {
    const est = await navigator.storage?.estimate?.();
    if (est) lines.push(`Занято: ${Math.round((est.usage ?? 0) / 1024)} КБ из ${Math.round((est.quota ?? 0) / 1024 / 1024)} МБ`);
  } catch { /* */ }
  try {
    await db.open();
    lines.push(`База: открыта, версия схемы ${db.verno}`);
    const counts: string[] = [];
    for (const t of TABLES) counts.push(`${t}=${await db.table(t).count()}`);
    lines.push(`Записей: ${counts.join(', ')}`);
    // проверка записи: создать и удалить пробную запись
    const id = await db.table('meta').put({ key: '__diag', value: Date.now() });
    await db.table('meta').delete(id);
    lines.push('Запись в базу: работает');
  } catch (e) {
    lines.push(`База: ОШИБКА ${(e as Error)?.name}: ${(e as Error)?.message}`);
  }
  const errs = read();
  lines.push(`Ошибки (${errs.length}):`);
  for (const e of errs.slice(-10)) lines.push(`  ${e.at.slice(5, 16)} [${e.where}] ${e.message}`);
  return lines.join('\n');
}
