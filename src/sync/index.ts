/** Синхронизация с Supabase: вход по email и паролю, фоновая отправка изменений. Данные в Supabase читаемые (защищены входом и RLS). */
import Dexie from 'dexie';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { db, SYNC_TABLES } from '../db/db';
import { SUPABASE_ANON_KEY, SUPABASE_URL, syncConfigured } from './config';
import { hasUserData, replaceCloudWithLocal, resetLocalForCloud, syncOnce } from './engine';
import { SupabaseRemote } from './remote';
import { takeRecovery } from './recovery';

export type SyncStatus = 'off' | 'signed-out' | 'needs-link' | 'idle' | 'syncing' | 'offline' | 'error';
export interface SyncState { status: SyncStatus; email?: string; lastAt?: string; error?: string; /** Состояние уже проверено после запуска */ checked?: boolean; /** Устройство было подключено, но вход истёк */ expired?: boolean; /** Открыта ссылка сброса: надо задать пароль */ recovery?: boolean; /** Ссылка из письма не сработала */ linkError?: string }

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

export function explainSyncError(e: unknown): string {
  const m = (e as { message?: string })?.message ?? String(e);
  if (!navigator.onLine) return 'Нет интернета — синхронизируется позже';
  if (/fetch|network|Load failed/i.test(m)) return 'Сервер облака не отвечает. Проверьте интернет; если он есть — откройте supabase.com: бесплатный проект мог быть приостановлен, нажмите Restore';
  if (/invalid login credentials/i.test(m)) return 'Неверный email или пароль';
  if (/email not confirmed/i.test(m)) return 'Email не подтверждён — откройте письмо от Supabase и нажмите ссылку, затем «Войти»';
  if (/already registered|already exists/i.test(m)) return 'Такой аккаунт уже есть — нажмите «Войти»';
  if (/signups not allowed|signup.*disabled/i.test(m)) return 'Регистрация выключена в Supabase — используйте «Войти»';
  if (/password.*(at least|short|weak)/i.test(m)) return 'Пароль слишком короткий — минимум 8 символов';
  if (/different from the old/i.test(m)) return 'Это и есть ваш текущий пароль — с ним можно войти на другом устройстве';
  if (/reauthentication|session.*(missing|expired)/i.test(m)) return 'Вход устарел — сменить пароль с этого устройства нельзя';
  if (/rate limit|too many|security purposes/i.test(m)) return 'Слишком много попыток. Письма Supabase отправляет не чаще нескольких в час — подождите и попробуйте снова';
  if (/not authorized|error sending/i.test(m)) return 'Supabase не смог отправить письмо на этот адрес';
  if (/relation .* does not exist|records/i.test(m) && /exist/i.test(m)) return 'На сервере нет таблиц — выполните SQL-скрипт в Supabase';
  return m;
}

// ── вход

export async function signIn(email: string, password: string) {
  const { error } = await (await sb()).auth.signInWithPassword({ email, password });
  if (error) throw error;
  set({ email, status: 'needs-link', error: undefined });
}

/** Письмо со ссылкой для сброса пароля */
export async function requestReset(email: string) {
  const { error } = await (await sb()).auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/` });
  if (error) throw error;
}

/** Пришли по ссылке из письма: войти по её ключам и попросить новый пароль */
async function openRecovery() {
  const r = takeRecovery();
  if (!r) return;
  if ('error' in r) return set({ linkError: r.error });
  const { data, error } = await (await sb()).auth.setSession({ access_token: r.access, refresh_token: r.refresh });
  if (error || !data.session) return set({ linkError: 'Ссылка из письма уже использована или устарела. Запросите новую.' });
  set({ recovery: true, email: data.session.user.email });
}
export const endRecovery = () => set({ recovery: false });

/** Новый пароль на устройстве, где вход ещё действует: старый не нужен */
export async function changePassword(password: string) {
  const { error } = await (await sb()).auth.updateUser({ password });
  if (error) throw error;
}

/** Создать аккаунт. false — Supabase требует подтвердить email ссылкой из письма, вход после подтверждения. */
export async function signUp(email: string, password: string): Promise<boolean> {
  const { data, error } = await (await sb()).auth.signUp({ email, password });
  if (error) throw error;
  if (!data.session) return false;
  set({ email, status: 'needs-link', error: undefined });
  return true;
}

/** Что будет при первой синхронизации: 'upload' — облако пустое, отправим данные телефона; 'download' — возьмём из облака; 'conflict' — данные и тут, и там */
export async function firstSyncPlan(): Promise<'upload' | 'download' | 'conflict' | 'resume'> {
  // устройство уже было подключено (истёк вход) — просто продолжаем, ничего не заменяя
  if ((await db.local.get('linked'))?.value) {
    const was = (await db.local.get('userId'))?.value;
    const { data } = await (await sb()).auth.getSession();
    if (!was || was === data.session?.user.id) return 'resume';
    // вошли в другой аккаунт — прежняя связь не годится, решаем заново
    await db.transaction('rw', db.local, db.syncstate, async () => { for (const k of ['linked', 'userId', 'cursor']) await db.local.delete(k); await db.syncstate.clear(); });
  }
  const cloud = await (await remote()).hasData();
  if (!cloud) return 'upload';
  return (await hasUserData(db)) ? 'conflict' : 'download';
}

export async function firstSync(replaceLocal: boolean) {
  if (replaceLocal) await resetLocalForCloud(db);
  await db.local.put({ key: 'linked', value: true });
  await syncNow();
}

/** Первое подключение: оставить данные этого телефона, а облачную копию заменить ими */
export async function firstSyncKeepLocal() {
  await db.local.put({ key: 'linked', value: true });
  set({ status: 'syncing', error: undefined });
  try {
    await replaceCloudWithLocal(db, await remote());
  } catch (e) {
    set({ status: 'error', error: explainSyncError(e) });
    throw e;
  }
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
      if (!data.session) return set({ status: 'signed-out', expired: !!(await db.local.get('linked'))?.value });
      if (!(await db.local.get('linked'))?.value) return set({ status: 'needs-link', email: data.session.user.email });
      // данные этого устройства принадлежат одному аккаунту — в чужой не отправляем
      const owner = (await db.local.get('userId'))?.value;
      if (!owner) await db.local.put({ key: 'userId', value: data.session.user.id });
      else if (owner !== data.session.user.id) return set({ status: 'needs-link', email: data.session.user.email });
      if (!navigator.onLine) return set({ status: 'offline', email: data.session.user.email });
      set({ status: 'syncing', email: data.session.user.email });
      await syncOnce(db, new SupabaseRemote(c, data.session.user.id));
      const lastAt = new Date().toISOString();
      await db.local.put({ key: 'lastSync', value: lastAt });
      set({ status: 'idle', lastAt, error: undefined, expired: false });
    } catch (e) {
      set({ status: navigator.onLine ? 'error' : 'offline', error: explainSyncError(e) });
    }
  })().finally(() => { running = null; if (!state.checked) set({ checked: true }); });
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
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') soon(500);
    else { clearTimeout(timer); void syncNow(); } // приложение сворачивают — отправить сразу, не ждать 3 с
  });
  setInterval(() => soon(0), 120_000);
  await openRecovery().catch((e) => set({ linkError: explainSyncError(e) }));
  await syncNow();
}

/** Выйти на этом устройстве: данные остаются на телефоне и в облаке, связь отключается */
export async function signOut() {
  try { await (await sb()).auth.signOut(); } catch { /* офлайн — сессия всё равно удалится локально */ }
  await db.transaction('rw', db.local, db.syncstate, async () => {
    await db.local.clear();
    await db.syncstate.clear();
  });
  set({ status: 'signed-out', email: undefined, lastAt: undefined, error: undefined, expired: false });
}
