/**
 * Синхронизация «телефон ↔ сервер». Рабочая база — на телефоне (IndexedDB), сервер — копия в Supabase (jsonb, читается в панели).
 * Ключ Claude API на сервер не уходит.
 * По состоянию, без журнала: отправляем записи, чей отпечаток изменился с прошлой отправки, и удаления
 * (записи из syncstate, которых больше нет). Забираем с сервера всё с seq больше курсора.
 * Конфликт: если запись изменена и тут, и там, побеждает телефон (он отправит свою версию следом).
 */
import { SYNC_TABLES, type FinanceDB, type SyncTable } from '../db/db';
import { fingerprint } from './fingerprint';
import type { PushRow, Remote } from './remote';

const keyOf = (t: SyncTable, id: unknown) => `${t}/${id}`;
const pkOf = (t: SyncTable) => (t === 'snapshots' ? 'date' : t === 'reviews' ? 'month' : t === 'meta' ? 'key' : 'id');
const parseId = (t: SyncTable, id: string): string | number => (pkOf(t) === 'id' ? Number(id) : id);
/** Ключи meta, которые не уезжают на другие устройства */
const LOCAL_META = new Set(['alert', 'alerts-seen']);

export interface SyncResult { pulled: number; pushed: number }

/** Что из записи уходит на сервер: настройки — без ключа API */
function forServer(t: SyncTable, rec: unknown): unknown {
  const r = rec as { key?: string; value?: Record<string, unknown> };
  if (t === 'meta' && r.key === 'settings' && r.value && 'apiKey' in r.value) {
    const { apiKey: _drop, ...rest } = r.value; // eslint-disable-line @typescript-eslint/no-unused-vars
    return { ...r, value: rest };
  }
  return rec;
}

async function localDirty(db: FinanceDB) {
  const known = new Map((await db.syncstate.toArray()).map((s) => [s.k, s.h]));
  const changed: { t: SyncTable; id: string; rec: unknown; h: string }[] = [];
  const present = new Set<string>();
  for (const t of SYNC_TABLES) {
    const pk = pkOf(t);
    for (const rec of await db.table(t).toArray()) {
      const id = String((rec as Record<string, unknown>)[pk]);
      if (t === 'meta' && LOCAL_META.has(id)) continue;
      const k = keyOf(t, id);
      present.add(k);
      const out = forServer(t, rec);
      const h = fingerprint(JSON.stringify(out));
      if (known.get(k) !== h) changed.push({ t, id, rec: out, h });
    }
  }
  const removed = [...known.keys()].filter((k) => !present.has(k));
  return { changed, removed };
}

export async function getCursor(db: FinanceDB): Promise<number> {
  return ((await db.local.get('cursor'))?.value as number | undefined) ?? 0;
}

export async function syncOnce(db: FinanceDB, remote: Remote): Promise<SyncResult> {
  // 1. что изменилось на телефоне — до того, как примем чужое
  const before = await localDirty(db);
  const dirtyKeys = new Set([...before.changed.map((c) => keyOf(c.t, c.id)), ...before.removed]);

  // 2. забрать с сервера
  let cursor = await getCursor(db);
  let pulled = 0;
  for (;;) {
    const rows = await remote.pull(cursor, 500);
    if (!rows.length) break;
    const decoded = rows.map((r) => ({ r, rec: r.deleted || r.data == null ? null : r.data }));
    await db.transaction('rw', [...SYNC_TABLES.map((t) => db.table(t)), db.syncstate, db.local], async () => {
      for (const { r, rec } of decoded) {
        const t = r.tbl as SyncTable;
        if (!SYNC_TABLES.includes(t)) continue;
        const k = keyOf(t, r.id);
        if (dirtyKeys.has(k)) continue; // своя правка новее — уйдёт на сервер ниже
        if (rec == null) {
          if (!(await db.syncstate.get(k)) && !(await db.table(t).get(parseId(t, r.id)))) continue;
          await db.table(t).delete(parseId(t, r.id));
          await db.syncstate.delete(k);
          pulled++;
        } else {
          const h = fingerprint(JSON.stringify(rec));
          if ((await db.syncstate.get(k))?.h === h) continue; // это наша же отправка — на телефоне уже так
          let put = rec as { key?: string; value?: Record<string, unknown> };
          if (t === 'meta' && put.key === 'settings') {
            // ключ API живёт только на этом телефоне — не затираем его настройками с сервера
            const mine = ((await db.meta.get('settings'))?.value as { apiKey?: string } | undefined)?.apiKey
              ?? ((await db.local.get('apiKey'))?.value as string | undefined);
            if (mine) put = { ...put, value: { ...put.value, apiKey: mine } };
          }
          await db.table(t).put(put);
          await db.syncstate.put({ k, h });
          pulled++;
        }
      }
      cursor = rows[rows.length - 1].seq;
      await db.local.put({ key: 'cursor', value: cursor });
    });
    if (rows.length < 500) break;
  }

  // 3. отправить свои изменения
  const rows: PushRow[] = [];
  for (const c of before.changed) rows.push({ tbl: c.t, id: c.id, data: c.rec, deleted: false });
  for (const k of before.removed) {
    const i = k.indexOf('/');
    rows.push({ tbl: k.slice(0, i), id: k.slice(i + 1), data: null, deleted: true });
  }
  if (rows.length) {
    await remote.push(rows);
    await db.transaction('rw', db.syncstate, async () => {
      for (const c of before.changed) await db.syncstate.put({ k: keyOf(c.t, c.id), h: c.h });
      for (const k of before.removed) await db.syncstate.delete(k);
    });
  }
  return { pulled, pushed: rows.length };
}

/** Первое подключение устройства: если в облаке уже есть данные — телефон получает их, своё (только начальные категории или данные пользователя после подтверждения) стирается */
export async function resetLocalForCloud(db: FinanceDB) {
  await db.transaction('rw', [...SYNC_TABLES.map((t) => db.table(t)), db.syncstate, db.local], async () => {
    const apiKey = ((await db.meta.get('settings'))?.value as { apiKey?: string } | undefined)?.apiKey;
    if (apiKey) await db.local.put({ key: 'apiKey', value: apiKey }); // ключ этого телефона переживёт замену данных
    for (const t of SYNC_TABLES) await db.table(t).clear();
    await db.syncstate.clear();
    await db.local.delete('cursor');
  });
}

/** Первое подключение, когда главное — телефон: всё, что лежит в облаке, помечается удалённым, затем телефон отправляет свои данные */
export async function replaceCloudWithLocal(db: FinanceDB, remote: Remote) {
  const live = new Map<string, PushRow>();
  for (let after = 0; ;) {
    const rows = await remote.pull(after, 500);
    for (const r of rows) {
      const k = `${r.tbl}/${r.id}`;
      if (r.deleted) live.delete(k); else live.set(k, { tbl: r.tbl, id: r.id, data: null, deleted: true });
    }
    if (rows.length < 500) break;
    after = rows[rows.length - 1].seq;
  }
  if (live.size) await remote.push([...live.values()]);
  await db.transaction('rw', db.syncstate, db.local, async () => {
    await db.syncstate.clear();
    await db.local.delete('cursor');
  });
  return syncOnce(db, remote);
}

/** Есть ли на телефоне данные пользователя (а не только начальные категории и настройки) */
export async function hasUserData(db: FinanceDB): Promise<boolean> {
  for (const t of ['wallets', 'transactions', 'assets', 'debts', 'businesses'] as const) if ((await db.table(t).count()) > 0) return true;
  return false;
}
