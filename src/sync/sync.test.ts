import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { FinanceDB, ensureSeed } from '../db/db';
import { createVault, decryptJson, openVault, WrongSyncPassword } from './crypto';
import { hasUserData, resetLocalForCloud, syncOnce } from './engine';
import { MemoryRemote } from './remote';

let n = 0;
const device = async () => { const d = new FinanceDB(`t${++n}`); await d.open(); await ensureSeed(d); return d; };
const wallet = (name: string) => ({ name, kind: 'cash' as const, currency: 'KGS' as const, scope: 'personal' as const, structure: 'liquidity' as const, liquid: true, opening: 100, createdAt: '2026-12-01' });

describe('синхронизация', () => {
  it('телефон → облако → новый телефон; правки и удаления; сервер видит только шифротекст', async () => {
    const server = new MemoryRemote();
    const { vault, key } = await createVault('секрет123');
    await server.putVault(vault);

    const a = await device();
    const wid = (await a.wallets.add(wallet('Карта'))) as number;
    expect(wid).toBeGreaterThan(1_000_000_000); // случайный id — не совпадёт с другим телефоном
    await a.transactions.add({ type: 'expense', amount: 5000, currency: 'KGS', rate: 875000, walletId: wid, date: '2026-12-02', scope: 'personal', source: 'manual', createdAt: '2026-12-02' } as never);
    const r1 = await syncOnce(a, server, key);
    expect(r1.pushed).toBeGreaterThan(20); // категории, настройки, счёт, операция

    // на сервере нет открытого текста
    const blob = JSON.stringify([...server.rows.values()]);
    expect(blob).not.toContain('Карта');
    expect(blob).not.toContain('Садака');

    // новый телефон: пароль открывает хранилище, облако заменяет начальные данные
    const b = await device();
    const keyB = await openVault('секрет123', server.vault!);
    expect(await hasUserData(b)).toBe(false);
    await resetLocalForCloud(b);
    await syncOnce(b, server, keyB);
    expect((await b.wallets.get(wid))?.name).toBe('Карта');
    expect(await b.transactions.count()).toBe(1);
    expect(await b.categories.count()).toBe(await a.categories.count()); // без дублей

    // правка на B, удаление на A
    await b.wallets.update(wid, { name: 'Мбанк' });
    await syncOnce(b, server, keyB);
    const tid = (await a.transactions.toArray())[0].id!;
    await a.transactions.delete(tid);
    const r2 = await syncOnce(a, server, key);
    expect(r2.pulled).toBe(1);
    expect((await a.wallets.get(wid))?.name).toBe('Мбанк');
    await syncOnce(b, server, keyB);
    expect(await b.transactions.count()).toBe(0);

    // повторная синхронизация без изменений ничего не отправляет
    expect((await syncOnce(a, server, key)).pushed).toBe(0);
    expect((await syncOnce(b, server, keyB)).pushed).toBe(0);
  });

  it('правка телефона без сети не теряется, если облако изменило ту же запись', async () => {
    const server = new MemoryRemote();
    const { key } = await createVault('pw123456');
    const a = await device();
    const wid = (await a.wallets.add(wallet('Наличные'))) as number;
    await syncOnce(a, server, key);
    const b = await device();
    await resetLocalForCloud(b);
    await syncOnce(b, server, key);
    await b.wallets.update(wid, { opening: 999 });
    await syncOnce(b, server, key);
    await a.wallets.update(wid, { name: 'Кошелёк' }); // правка, сделанная офлайн
    await syncOnce(a, server, key);
    expect((await a.wallets.get(wid))?.name).toBe('Кошелёк'); // своё не затёрто
    await syncOnce(b, server, key);
    expect((await b.wallets.get(wid))?.name).toBe('Кошелёк');
  });

  it('неверный пароль не открывает хранилище', async () => {
    const { vault, key } = await createVault('правильный');
    await expect(openVault('другой', vault)).rejects.toBeInstanceOf(WrongSyncPassword);
    const k2 = await openVault('правильный', vault);
    expect(await decryptJson(k2, vault.check)).toBe(await decryptJson(key, vault.check));
  });
});
