import { db } from './db';
import { DEFAULT_GOAL, DEFAULT_SETTINGS } from './db';
import type { Debt, Goal, Settings, Transaction, Asset } from './types';
import type { Data } from '../engine';
import { capital, debtRemaining } from '../engine';
import { isoDate } from '../lib/dates';

export async function getSettings(): Promise<Settings> {
  const m = await db.meta.get('settings');
  return { ...DEFAULT_SETTINGS, ...((m?.value as Settings) ?? {}) };
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  await db.meta.put({ key: 'settings', value: next });
  return next;
}

export async function getGoal(): Promise<Goal | undefined> {
  const m = await db.meta.get('goal');
  return m ? { ...DEFAULT_GOAL, ...(m.value as Goal) } : undefined;
}

export async function saveGoal(goal: Goal): Promise<void> {
  await db.meta.put({ key: 'goal', value: goal });
}

export async function loadData(): Promise<Data> {
  const [wallets, txs, assets, debts, businesses, categories, snapshots, settings, goal] = await Promise.all([
    db.wallets.toArray(), db.transactions.toArray(), db.assets.toArray(), db.debts.toArray(), db.businesses.toArray(),
    db.categories.toArray(), db.snapshots.toArray(), getSettings(), getGoal(),
  ]);
  return { wallets, txs, assets, debts, businesses, categories, snapshots, settings, goal };
}

/** Снимок капитала раз в день — база для реального роста и темпа цели */
export async function takeSnapshot(): Promise<void> {
  const d = await loadData();
  if (!d.settings.onboarded && d.wallets.length === 0) return;
  const c = capital(d);
  await db.snapshots.put({ date: isoDate(), capital: c.net, working: c.net - c.personalUse, rate: d.settings.rate });
}

export async function addTransaction(tx: Omit<Transaction, 'id' | 'createdAt'>): Promise<number> {
  return (await db.transactions.add({ ...tx, createdAt: new Date().toISOString() } as Transaction)) as number;
}

/** Долг через операцию: создаёт долг и движение денег одной транзакцией */
export async function addDebtWithMoney(debt: Omit<Debt, 'id' | 'createdAt'>, tx: Omit<Transaction, 'id' | 'createdAt' | 'debtId'>): Promise<void> {
  await db.transaction('rw', db.debts, db.transactions, async () => {
    const debtId = (await db.debts.add({ ...debt, createdAt: isoDate() } as Debt)) as number;
    await db.transactions.add({ ...tx, debtId, createdAt: new Date().toISOString() } as Transaction);
  });
}

/** Остаток долга по базе */
export async function debtLeft(debtId: number): Promise<number | null> {
  const debt = await db.debts.get(debtId);
  if (!debt) return null;
  return debtRemaining(debt, await db.transactions.where('debtId').equals(debtId).toArray(), (await getSettings()).rate);
}

/**
 * После изменения операций по долгу: возвращён весь — закрыть; был возвращён, а теперь нет — открыть снова.
 * before — остаток до изменения: долг, закрытый вручную с остатком (простили), сам не открывается.
 */
export async function settleDebt(debtId: number, before: number | null): Promise<void> {
  const debt = await db.debts.get(debtId);
  const after = await debtLeft(debtId);
  if (!debt || after == null) return;
  if (after <= 0 && !debt.closed) await db.debts.update(debtId, { closed: true });
  else if (after > 0 && debt.closed && before != null && before <= 0) await db.debts.update(debtId, { closed: false });
}

/** Удалить долг вместе с движениями денег по нему: остатки счетов — как будто долга не было */
export async function deleteDebt(debtId: number): Promise<void> {
  await db.transaction('rw', db.debts, db.transactions, async () => {
    await db.transactions.where('debtId').equals(debtId).delete();
    await db.debts.delete(debtId);
  });
}

export async function revalueAsset(asset: Asset, value: number, date = isoDate()): Promise<void> {
  await db.transaction('rw', db.assets, db.valuations, async () => {
    await db.assets.update(asset.id!, { value, valuedAt: date });
    await db.valuations.add({ assetId: asset.id!, value, date });
  });
}

/** Покупка актива: деньги уходят из кошелька, оценка актива растёт на сумму */
export async function buyAsset(asset: Asset, tx: Omit<Transaction, 'id' | 'createdAt' | 'assetId'>, valueInAssetCurrency: number) {
  await db.transaction('rw', db.assets, db.valuations, db.transactions, async () => {
    await db.transactions.add({ ...tx, assetId: asset.id, createdAt: new Date().toISOString() } as Transaction);
    const v = asset.value + valueInAssetCurrency;
    await db.assets.update(asset.id!, { value: v, valuedAt: isoDate() });
    await db.valuations.add({ assetId: asset.id!, value: v, date: isoDate() });
  });
}

export async function sellAsset(asset: Asset, tx: Omit<Transaction, 'id' | 'createdAt' | 'assetId'>) {
  await db.transaction('rw', db.assets, db.transactions, async () => {
    await db.transactions.add({ ...tx, assetId: asset.id, createdAt: new Date().toISOString() } as Transaction);
    await db.assets.update(asset.id!, { sold: true, value: 0, valuedAt: isoDate() });
  });
}

export async function lastTxCreated(): Promise<string | null> {
  const t = await db.transactions.orderBy('createdAt').last();
  return t?.createdAt ?? null;
}
