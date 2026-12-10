import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { FinanceDB, ensureSeed } from '../db/db';
import { hasUserData, replaceCloudWithLocal, resetLocalForCloud, syncOnce } from './engine';
import { MemoryRemote } from './remote';

let n = 0;
const device = async () => { const d = new FinanceDB(`t${++n}`); await d.open(); await ensureSeed(d); return d; };
const wallet = (name: string) => ({ name, kind: 'cash' as const, currency: 'KGS' as const, scope: 'personal' as const, structure: 'liquidity' as const, liquid: true, opening: 100, createdAt: '2026-12-01' });

describe('синхронизация', () => {
  it('телефон → облако → новый телефон; правки и удаления; ключ API не уходит на сервер', async () => {
    const server = new MemoryRemote();

    const a = await device();
    const wid = (await a.wallets.add(wallet('Карта'))) as number;
    expect(wid).toBeGreaterThan(1_000_000_000); // случайный id — не совпадёт с другим телефоном
    await a.transactions.add({ type: 'expense', amount: 5000, currency: 'KGS', rate: 875000, walletId: wid, date: '2026-12-02', scope: 'personal', source: 'manual', createdAt: '2026-12-02' } as never);
    const r1 = await syncOnce(a, server);
    expect(r1.pushed).toBeGreaterThan(20); // категории, настройки, счёт, операция

    // данные на сервере читаемые, ключа API там нет
    await a.meta.put({ key: 'settings', value: { ...(await a.meta.get('settings'))!.value as object, apiKey: 'sk-ant-SECRET' } });
    await syncOnce(a, server);
    const blob = JSON.stringify([...server.rows.values()]);
    expect(blob).toContain('Карта');
    expect(blob).not.toContain('sk-ant-SECRET');

    // новый телефон: облако заменяет начальные данные
    const b = await device();
    await b.meta.put({ key: 'settings', value: { ...(await b.meta.get('settings'))!.value as object, apiKey: 'sk-ant-PHONE-B' } });
    expect(await hasUserData(b)).toBe(false);
    await resetLocalForCloud(b);
    await syncOnce(b, server);
    expect((await b.wallets.get(wid))?.name).toBe('Карта');
    expect(await b.transactions.count()).toBe(1);
    expect(await b.categories.count()).toBe(await a.categories.count()); // без дублей
    expect(((await b.meta.get('settings'))!.value as { apiKey?: string }).apiKey).toBe('sk-ant-PHONE-B'); // свой ключ сохранён

    // правка на B, удаление на A
    await b.wallets.update(wid, { name: 'Мбанк' });
    await syncOnce(b, server);
    const tid = (await a.transactions.toArray())[0].id!;
    await a.transactions.delete(tid);
    const r2 = await syncOnce(a, server);
    expect(r2.pulled).toBe(1);
    expect((await a.wallets.get(wid))?.name).toBe('Мбанк');
    await syncOnce(b, server);
    expect(await b.transactions.count()).toBe(0);

    // повторная синхронизация без изменений ничего не отправляет
    expect((await syncOnce(a, server)).pushed).toBe(0);
    expect((await syncOnce(b, server)).pushed).toBe(0);
  });

  it('правка телефона без сети не теряется, если облако изменило ту же запись', async () => {
    const server = new MemoryRemote();
    const a = await device();
    const wid = (await a.wallets.add(wallet('Наличные'))) as number;
    await syncOnce(a, server);
    const b = await device();
    await resetLocalForCloud(b);
    await syncOnce(b, server);
    await b.wallets.update(wid, { opening: 999 });
    await syncOnce(b, server);
    await a.wallets.update(wid, { name: 'Кошелёк' }); // правка, сделанная офлайн
    await syncOnce(a, server);
    expect((await a.wallets.get(wid))?.name).toBe('Кошелёк'); // своё не затёрто
    await syncOnce(b, server);
    expect((await b.wallets.get(wid))?.name).toBe('Кошелёк');
  });


  it('«оставить данные телефона»: почти пустая копия в облаке заменяется данными телефона', async () => {
    const server = new MemoryRemote();
    const empty = await device();
    await empty.wallets.add(wallet('Пустой'));
    await syncOnce(empty, server);

    const main = await device();
    await main.wallets.add(wallet('Мбанк'));
    await main.assets.add({ name: 'Машина', kind: 'vehicle', value: 2000000, currency: 'USD', valuedAt: '2026-12-01', structure: 'liquidity', scope: 'personal' } as never);
    await replaceCloudWithLocal(main, server);

    const fresh = await device();
    await resetLocalForCloud(fresh);
    await syncOnce(fresh, server);
    expect((await fresh.wallets.toArray()).map((w) => w.name)).toEqual(['Мбанк']);
    expect((await fresh.assets.toArray()).map((a) => a.name)).toEqual(['Машина']);
    expect(await fresh.categories.count()).toBe(await main.categories.count()); // категории пустой копии удалены
    expect(await main.wallets.count()).toBe(1); // телефон ничего не получил обратно

    // старое устройство получает удаления и данные главного телефона
    await syncOnce(empty, server);
    expect((await empty.wallets.toArray()).map((w) => w.name)).toEqual(['Мбанк']);
  });
});
