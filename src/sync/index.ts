/** Синхронизация с Supabase: вход по коду из письма, пароль шифрования, фоновая отправка изменений */
import Dexie from 'dexie';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { db, SYNC_TABLES } from '../db/db';
import { SUPABASE_ANON_KEY, SUPABASE_URL, syncConfigured } from './config';
import { createVault, openVault } from './crypto';
import { hasUserData, resetLocalForCloud, syncOnce } from './engine';
import { SupabaseRemote } from './remote';

export type SyncStatus = 'off' | 'signed-out' | 'needs-password' | 'idle' | 'syncing' | 'offline' | 'error';
export interface SyncState { status: SyncStatus; email?: string; lastAt?: string; error?: string }

let state: SyncState = { status: syncConfigured() ? 'signed-out' : 'off' };
const listeners = new Set<() => void>();
const set = (p: Partial<SyncState>) => { state = { ...state, ...p }; listeners.forEach((l) => l()); };
export const useSync = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);

let client: SupabaseClient | null = null;
async function sb(): Promise<SupabaseClient> {
  if (!syncConfigured()) throw new Error('Синхронизация не настроена');
  if (!client) {
    const { createClient } = await import('@supabase/supabase-js');
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
  }
  return client;
}

async function remote() {
  const c = await sb();
  const { data } = await c.auth.getSession();
  if (!data.session) throw new Error('Нужно войти');
  return new SupabaseRemote(c, data.session.user.id);
}

const getKey = async () => (await db.local.get('key'))?.value as CryptoKey | undefined;

export function explainSyncError(e: unknown): string {
  const m = (e as { message?: string })?.message ?? String(e);
  if (!navigator.onLine || /fetch|network|Failed to fetch|Load failed/i.test(m)) return 'Нет интернета — синхронизируется позже';
  if (/expired|invalid.*(otp|token)/i.test(m)) return 'Код неверный или устарел — запросите новый';
  if (/rate limit|too many/i.test(m)) return 'Слишком много попыток — подождите минуту';
  if (/relation .* does not exist|records|vault/i.test(m) && /exist/i.test(m)) return 'На сервере нет таблиц — выполните SQL-скрипт в Supabase';
  return m;
}

// ── вход

export async function sendCode(email: string) {
  const { error } = await (await sb()).auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  if (error) throw error;
}

export async function verifyCode(email: string, token: string) {
  const { error } = await (await sb()).auth.verifyOtp({ email, token, type: 'email' });
  if (error) throw error;
  set({ email, status: 'needs-password', error: undefined });
}

/** Есть ли уже пароль шифрования (то есть это не первое устройство) */
export async function vaultExists(): Promise<boolean> {
  return !!(await (await remote()).getVault());
}

/** Пароль шифрования: создать (первое устройство) или проверить (новое устройство) */
export async function unlock(password: string) {
  const r = await remote();
  const v = await r.getVault();
  let key: CryptoKey;
  if (v) key = await openVault(password, v);
  else {
    const created = await createVault(password);
    await r.putVault(created.vault);
    key = created.key;
  }
  await db.local.put({ key: 'key', value: key });
}

/** Что будет при первой синхронизации: 'upload' — облако пустое, отправим данные телефона; 'download' — возьмём из облака; 'conflict' — данные и тут, и там */
export async function firstSyncPlan(): Promise<'upload' | 'download' | 'conflict'> {
  const cloud = await (await remote()).hasData();
  if (!cloud) return 'upload';
  return (await hasUserData(db)) ? 'conflict' : 'download';
}

export async function firstSync(replaceLocal: boolean) {
  if (replaceLocal) await resetLocalForCloud(db);
  await db.local.put({ key: 'linked', value: true });
  await syncNow();
}

// ── фоновая синхронизация

let running: Promise<void> | null = null;
export function syncNow(): Promise<void> {
  if (running) return running;
  running = (async () => {
    try {
      if (!syncConfigured()) return set({ status: 'off' });
      const c = await sb();
      const { data } = await c.auth.getSession();
      if (!data.session) return set({ status: 'signed-out' });
      const key = await getKey();
      if (!key || !(await db.local.get('linked'))?.value) return set({ status: 'needs-password', email: data.session.user.email });
      if (!navigator.onLine) return set({ status: 'offline', email: data.session.user.email });
      set({ status: 'syncing', email: data.session.user.email });
      await syncOnce(db, new SupabaseRemote(c, data.session.user.id), key);
      const lastAt = new Date().toISOString();
      await db.local.put({ key: 'lastSync', value: lastAt });
      set({ status: 'idle', lastAt, error: undefined });
    } catch (e) {
      set({ status: navigator.onLine ? 'error' : 'offline', error: explainSyncError(e) });
    }
  })().finally(() => { running = null; });
  return running;
}

let timer: ReturnType<typeof setTimeout> | undefined;
const soon = (ms = 3000) => { clearTimeout(timer); timer = setTimeout(() => { if (!running) void syncNow(); }, ms); };

/** Запуск при старте приложения */
export async function startSync() {
  if (!syncConfigured()) return;
  const last = (await db.local.get('lastSync'))?.value as string | undefined;
  if (last) set({ lastAt: last });
  // изменения в базе → отправить через 3 с; свои записи во время синхронизации пропускаем
  const parts = new Set(SYNC_TABLES.map((t) => t));
  Dexie.on('storagemutated', (ev: Record<string, unknown>) => {
    if (running) return;
    if (Object.keys(ev).some((k) => [...parts].some((t) => k.includes(`/${t}/`)))) soon();
  });
  window.addEventListener('online', () => soon(500));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') soon(500); });
  setInterval(() => soon(0), 120_000);
  await syncNow();
}

/** Выйти на этом устройстве: данные остаются на телефоне и в облаке, связь отключается */
export async function signOut() {
  try { await (await sb()).auth.signOut(); } catch { /* офлайн — сессия всё равно удалится локально */ }
  await db.transaction('rw', db.local, db.syncstate, async () => {
    await db.local.clear();
    await db.syncstate.clear();
  });
  set({ status: 'signed-out', email: undefined, lastAt: undefined, error: undefined });
}
