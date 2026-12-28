import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { addDebtWithMoney, addTransaction, debtLeft, deleteDebt, settleDebt } from './repo';
import { alerts, walletBalances, type Data } from '../engine';
import { loadData } from './repo';

const base = { currency: 'KGS' as const, rate: 875000, walletId: 1, date: '2026-12-10', scope: 'personal' as const, source: 'manual' as const };
async function take(amount: number, dueDate?: string) {
  await addDebtWithMoney({ direction: 'i_owe', counterparty: 'Асан', amount, currency: 'KGS', dueDate }, { ...base, type: 'debt_take', amount });
  return (await db.debts.toArray())[0].id!;
}
beforeEach(async () => {
  await Promise.all([db.debts.clear(), db.transactions.clear(), db.wallets.clear()]);
  await db.wallets.add({ id: 1, name: 'Мбанк', kind: 'card', currency: 'KGS', scope: 'personal', structure: 'liquidity', liquid: true, opening: 1000, createdAt: '2026-12-01' });
});

describe('долги: закрытие и открытие', () => {
  it('возвращён весь — закрыт; возврат удалён — снова открыт', async () => {
    const id = await take(500);
    const tx = await addTransaction({ ...base, type: 'debt_repay', amount: 500, debtId: id });
    await settleDebt(id, null);
    expect((await db.debts.get(id))!.closed).toBe(true);
    const before = await debtLeft(id);
    await db.transactions.delete(tx);
    await settleDebt(id, before);
    expect((await db.debts.get(id))!.closed).toBe(false);
  });
  it('прощённый долг (закрыт с остатком) сам не открывается', async () => {
    const id = await take(500);
    const tx = await addTransaction({ ...base, type: 'debt_repay', amount: 200, debtId: id });
    await db.debts.update(id, { closed: true });
    const before = await debtLeft(id);
    await db.transactions.update(tx, { amount: 100 });
    await settleDebt(id, before);
    expect((await db.debts.get(id))!.closed).toBe(true);
  });
  it('удаление долга возвращает остаток счёта', async () => {
    const id = await take(500);
    await deleteDebt(id);
    const d = await loadData();
    expect(walletBalances(d.wallets, d.txs).get(1)).toBe(1000);
  });
  it('просроченный долг попадает в предупреждения', async () => {
    await take(500, '2026-12-20');
    const d: Data = await loadData();
    expect(alerts(d, '2026-12-28', null).some((a) => a.text.includes('прошёл'))).toBe(true);
  });
});
