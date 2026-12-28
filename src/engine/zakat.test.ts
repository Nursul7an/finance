import { describe, expect, it } from 'vitest';
import { hijri, nextHawl, zakat } from './zakat';
import { daysBetween } from '../lib/dates';
import type { Data } from './index';
import type { Asset, Debt, Transaction, ZakatSettings } from '../db/types';

const K = (som: number) => som * 100;
const asset = (id: number, kind: Asset['kind'], value: number): Asset => ({ id, name: kind, kind, value: K(value), currency: 'KGS', valuedAt: '2026-12-01', liquid: false, incomeProducing: false, structure: 'investments', scope: 'personal', createdAt: '2026-01-01' });
const debt = (id: number, direction: Debt['direction'], amount: number, p: Partial<Debt> = {}): Debt => ({ id, direction, counterparty: `Д${id}`, amount: K(amount), currency: 'KGS', createdAt: '2026-01-01', ...p });
const pay = (amount: number, date: string): Transaction => ({ id: Math.random(), type: 'expense', amount: K(amount), currency: 'KGS', rate: 875_000, walletId: 1, scope: 'personal', source: 'manual', date, createdAt: date, categoryId: 101 });
const T = '2026-12-28';
const data = (z: Partial<ZakatSettings> = {}, p: Partial<Data> = {}): Data => ({
  wallets: [
    { id: 1, name: 'Карта', kind: 'card', currency: 'KGS', scope: 'personal', structure: 'liquidity', liquid: true, opening: K(1_000_000), createdAt: '2026-01-01' },
    { id: 2, name: 'Доллары', kind: 'cash', currency: 'USD', scope: 'personal', structure: 'savings', liquid: true, opening: 10_000_00, createdAt: '2026-01-01' },
  ],
  txs: [], assets: [], debts: [], businesses: [], snapshots: [], categories: [{ id: 101, key: 'zakat', name: 'Зекет', kind: 'expense', scope: 'personal' }],
  settings: { rate: 875_000, inflation: 0.1, model: '', onboarded: true, steps: { goal: true, wallets: true, sadaqa: true, business: true }, zakat: { nisab: 'gold', goldPrice: K(10_000), ...z } },
  ...p,
});

describe('зекет, ханафитский мазхаб', () => {
  it('1/40 от денег во всех валютах', () => {
    const r = zakat(data(), T);
    expect(r.base).toBe(K(1_875_000));
    expect(r.nisab).toBe(K(850_000));
    expect(r.amount).toBe(K(46_875));
  });
  it('ровно нисаб — обязателен, ниже — нет', () => {
    expect(zakat(data({ goldPrice: K(1_875_000) / 85 }), T).reached).toBe(true);
    const r = zakat(data({ goldPrice: K(23_000) }), T);
    expect([r.reached, r.amount]).toEqual([false, 0]);
  });
  it('серебро: 612,36 г; без цены сумма не выдумывается', () => {
    expect(zakat(data({ nisab: 'silver', silverPrice: K(100) }), T).nisab).toBe(K(61_236));
    const r = zakat(data({ nisab: 'silver' }), T);
    expect([r.nisab, r.reached, r.amount]).toEqual([null, null, 0]);
  });
  it('жильё, машина, аренда не облагаются; золото и земля на перепродажу — да', () => {
    const assets = [asset(1, 'home', 9e6), asset(2, 'vehicle', 1e6), asset(3, 'real_estate', 5e6), asset(4, 'gold', 100_000), asset(5, 'land', 2e6)];
    expect(zakat(data({}, { assets }), T).base).toBe(K(1_975_000));
    expect(zakat(data({ include: { a5: true }, goods: K(25_000) }, { assets }), T).base).toBe(K(4_000_000));
  });
  it('долги: год вперёд вычитается, дальше — нет; рассрочка — доля года; мне должны — входит', () => {
    const base = (debts: Debt[], include?: Record<string, boolean>) => zakat(data({ include }, { debts }), T).base - K(1_875_000);
    expect(base([debt(1, 'i_owe', 100_000)])).toBe(-K(100_000));
    expect(base([debt(1, 'i_owe', 100_000, { dueDate: '2027-06-01' })])).toBe(-K(100_000));
    expect(base([debt(1, 'i_owe', 100_000, { dueDate: '2029-06-01' })])).toBe(0);
    expect(base([debt(1, 'i_owe', 100_000, { dueDate: '2029-06-01' })], { d1: true })).toBe(-K(100_000));
    expect(base([debt(1, 'i_owe', 100_000, { closed: true })])).toBe(0);
    const part = base([debt(1, 'i_owe', 708_000, { dueDate: '2028-12-05', monthly: true })]); // 708 дней
    expect(part).toBe(-K(354_000));
    expect(base([debt(1, 'owed_to_me', 50_000)])).toBe(K(50_000));
    expect(base([debt(1, 'owed_to_me', 50_000)], { d1: false })).toBe(0);
  });
  it('лунный год: та же дата хиджры через 354–355 дней', () => {
    for (const s of ['2026-01-15', '2026-02-18', '2026-06-16', '2025-12-28', '2024-03-11']) {
      const e = nextHawl(s), a = hijri(s)!, b = hijri(e)!;
      expect(daysBetween(s, e)).toBeGreaterThanOrEqual(354);
      expect(daysBetween(s, e)).toBeLessThanOrEqual(355);
      expect(b.y).toBe(a.y + 1);
    }
  });
  it('начислено, выплачено частями, остаток вычитается из новой базы', () => {
    const history = [{ date: '2026-12-01', amount: K(40_000), base: 0, nisab: 0 }];
    const r = zakat(data({ history, since: '2025-12-12', hawlStart: '2026-12-01' }, { txs: [pay(15_000, '2026-12-05'), pay(9_000, '2025-01-01')] }), T);
    expect([r.paid, r.owed]).toEqual([K(15_000), K(25_000)]);
    expect(r.debts).toBe(K(25_000));
    expect(r.daysLeft).toBeGreaterThan(300);
  });
});
