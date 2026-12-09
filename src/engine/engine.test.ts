import { describe, expect, it } from 'vitest';
import {
  alerts, assetValue, businessStats, capital, capitalParts, cushionMonths, debtLoad, debtRemaining, flows, goalProgress, passiveStats, liquidityRatio,
  monthFlows, passiveCoverage, realGrowth, realGrowthValue, sadaqaFact, savingsRate, structureShares, walletBalance, avgMonthly,
  type Data,
} from './index';
import type { Settings, Transaction, Wallet } from '../db/types';
import { fmtMoney, fmtPct, parseAmountInput, toKgs } from '../lib/money';

const RATE = 875_000; // 87,5 сом за $
const settings: Settings = {
  rate: RATE, inflation: 0.108, model: 'claude-opus-5-5', onboarded: true,
  steps: { goal: true, wallets: true, sadaqa: true, business: true },
  sadaqa: { amount: 500_000, currency: 'KGS', day: 25 },
};
const K = (som: number) => som * 100;

const wallets: Wallet[] = [
  { id: 1, name: 'Наличные', kind: 'cash', currency: 'KGS', scope: 'personal', structure: 'liquidity', liquid: true, opening: K(100_000), createdAt: '2026-09-01' },
  { id: 2, name: 'Сбережения $', kind: 'account', currency: 'USD', scope: 'personal', structure: 'savings', liquid: true, opening: 1_000_00, createdAt: '2026-09-01' },
  { id: 3, name: 'Касса кофейни', kind: 'cash', currency: 'KGS', scope: 'business', businessId: 1, structure: 'business', liquid: false, opening: K(50_000), createdAt: '2026-09-01' },
];

let nextId = 1;
const tx = (p: Partial<Transaction> & Pick<Transaction, 'type' | 'amount' | 'date'>): Transaction => ({
  id: nextId++, createdAt: p.date, currency: 'KGS', rate: RATE, walletId: 1, scope: 'personal', source: 'manual', ...p,
});

const txs: Transaction[] = [
  tx({ type: 'income', amount: K(120_000), date: '2026-11-05', incomeKind: 'active' }),
  tx({ type: 'income', amount: K(25_000), date: '2026-11-06', incomeKind: 'passive' }),
  tx({ type: 'expense', amount: K(40_000), date: '2026-11-10', categoryId: 1 }),
  tx({ type: 'expense', amount: K(5_000), date: '2026-11-11', categoryId: 99 }), // садака
  tx({ type: 'income', amount: K(46_500), date: '2026-11-12', scope: 'business', businessId: 1, walletId: 3 }),
  tx({ type: 'expense', amount: K(22_400), date: '2026-11-13', scope: 'business', businessId: 1, walletId: 3, categoryId: 20 }),
  tx({ type: 'transfer', amount: K(17_500), toAmount: 200_00, date: '2026-11-15', toWalletId: 2 }),
];

const data: Data = {
  wallets, txs, settings,
  assets: [{ id: 1, name: 'Квартира', kind: 'real_estate', value: K(3_000_000), currency: 'KGS', valuedAt: '2026-09-01', liquid: false, incomeProducing: true, structure: 'investments', scope: 'personal', createdAt: '2026-09-01' }],
  debts: [{ id: 1, direction: 'i_owe', counterparty: 'Азамат', amount: K(100_000), currency: 'KGS', createdAt: '2026-09-01' }],
  businesses: [{ id: 1, name: 'Кофейня', activity: 'Общепит', startedAt: '2026-09', invested: K(500_000), currency: 'KGS', status: 'active', createdAt: '2026-09-01' }],
  categories: [{ id: 99, key: 'sadaqa', name: 'Садака', kind: 'expense', scope: 'personal' }],
  snapshots: [],
};

describe('деньги', () => {
  it('конвертирует $ в сомы по курсу ×10 000', () => {
    expect(toKgs(1_000_00, 'USD', RATE)).toBe(K(87_500));
  });
  it('форматирует суммы', () => {
    expect(fmtMoney(K(1_250_000), 'KGS')).toBe('1 250 000 сом');
    expect(fmtMoney(6_500_00, 'USD')).toBe('$6 500');
    expect(fmtMoney(-K(5000), 'KGS')).toBe('−5 000 сом');
    expect(fmtPct(0.184)).toBe('18%');
    expect(fmtPct(0.021)).toBe('2,1%');
  });
  it('разбирает ввод суммы', () => {
    expect(parseAmountInput('22 400')).toBe(2_240_000);
    expect(parseAmountInput('10,5')).toBe(1050);
    expect(parseAmountInput('abc')).toBeNull();
    for (const [inp, out] of [['15000', 1_500_000], ['15 000', 1_500_000], ['15,000', 1_500_000], ['15.000', 1_500_000], ['$15000', 1_500_000],
      ['1,500,000', 150_000_000], ['1.500.000', 150_000_000], ['15 000,50', 1_500_050], ['15,000.50', 1_500_050], ['15.000,5', 1_500_050],
      ['22400 сом', 2_240_000], ['10.5', 1050], ['0,99', 99]] as const) expect(parseAmountInput(inp)).toBe(out);
    for (const bad of ['', '1,5,0', '12,34,567', '1.2.3', '15,0000', '-5']) expect(parseAmountInput(bad)).toBeNull();
  });
});

describe('кошельки и капитал', () => {
  it('считает остаток кошелька с переводом', () => {
    // 100 000 + 120 000 + 25 000 − 40 000 − 5 000 − 17 500
    expect(walletBalance(wallets[0], txs)).toBe(K(182_500));
    expect(walletBalance(wallets[1], txs)).toBe(1_200_00);
    expect(walletBalance(wallets[2], txs)).toBe(K(74_100));
  });

  it('1. чистый капитал = активы − долги', () => {
    const c = capital(data);
    const expected = K(182_500) + K(105_000) + K(74_100) + K(3_000_000) - K(100_000);
    expect(c.net).toBe(expected);
    expect(c.liabilities).toBe(K(100_000));
  });

  it('долг уменьшается возвратом, перевод не меняет капитал', () => {
    const repay = tx({ type: 'debt_repay', amount: K(40_000), date: '2026-11-20', debtId: 1 });
    expect(debtRemaining(data.debts[0], [...txs, repay], RATE)).toBe(K(60_000));
    const before = capital(data).net;
    const after = capital({ ...data, txs: [...txs, repay] }).net;
    expect(after).toBe(before); // деньги ушли, долг уменьшился на ту же сумму
  });

  it('4. ликвидность и 6. долговая нагрузка', () => {
    const c = capital(data);
    expect(liquidityRatio(c)).toBeCloseTo((K(182_500) + K(105_000)) / c.net, 6);
    expect(debtLoad(c)).toBeCloseTo(K(100_000) / c.net, 6);
  });

  it('8. структура капитала суммируется в 100%', () => {
    const s = structureShares(capital(data))!;
    expect(s.business + s.savings + s.investments + s.liquidity).toBeCloseTo(1, 9);
    expect(s.investments).toBeGreaterThan(0.8);
  });

  it('капитал ≤ 0 → доли показывают «—»', () => {
    const c = capital({ ...data, assets: [], debts: [{ ...data.debts[0], amount: K(10_000_000) }] });
    expect(c.net).toBeLessThan(0);
    expect(liquidityRatio(c)).toBeNull();
    expect(debtLoad(c)).toBeNull();
  });
});

describe('потоки месяца', () => {
  const f = monthFlows(data, '2026-11');
  it('доход = личные доходы + прибыль бизнеса', () => {
    expect(f.businessProfit).toBe(K(24_100));
    expect(f.income).toBe(K(120_000 + 25_000 + 24_100));
    expect(f.personalExpenses).toBe(K(45_000));
  });
  it('7. перевод в сбережения — не доход и не расход', () => {
    expect(f.saved).toBe(K(17_500));
    expect(f.personalExpenses).toBe(K(45_000));
  });
  it('3. норма сбережений', () => {
    expect(savingsRate(f)).toBeCloseTo((169_100 - 45_000) / 169_100, 6);
  });
  it('нет дохода → норма не считается', () => {
    expect(savingsRate(flows(data, '2026-10-01', '2026-10-31'))).toBeNull();
  });
});

describe('средние, подушка, пассив', () => {
  it('меньше 14 дней данных → «нужно N дней»', () => {
    const fresh = { ...data, wallets: wallets.map((w) => ({ ...w, createdAt: '2026-11-25' })), txs: txs.filter((t) => t.date >= '2026-11-25') };
    const avg = avgMonthly(fresh, '2026-11-30');
    expect(avg.need).toBe(true);
    if (avg.need) expect(avg.days).toBe(8);
  });
  it('5. подушка = ликвидные личные деньги / средние расходы', () => {
    const avg = avgMonthly(data, '2026-11-30');
    expect(avg.need).toBe(false);
    const c = capital(data);
    const m = cushionMonths(c, avg);
    expect(m.need).toBe(false);
    if (!m.need && !avg.need) expect(m.value).toBeCloseTo(c.liquidPersonal / avg.value.personalExpenses, 6);
  });
  it('9. покрытие пассивом', () => {
    const avg = avgMonthly(data, '2026-11-30');
    const p = passiveCoverage(avg);
    if (!p.need) expect(p.value).toBeCloseTo(25_000 / 45_000, 2);
  });
});

describe('2. реальный рост', () => {
  it('формула с инфляцией', () => {
    expect(realGrowthValue(1_000_000, 1_108_000, 365, 0.108)).toBeCloseTo(0, 9);
    expect(realGrowthValue(1_000_000, 1_000_000, 365, 0.108)).toBeCloseTo(1 / 1.108 - 1, 9);
  });
  it('без снимка месячной давности → нужно данных', () => {
    const g = realGrowth([{ date: '2026-11-20', capital: 100, rate: RATE }], 110, '2026-11-30', 0.108, 31);
    expect(g.need).toBe(true);
    if (g.need) expect(g.days).toBe(18);
  });
  it('берёт снимок из окна', () => {
    const g = realGrowth([{ date: '2026-10-30', capital: 1_000_000, rate: RATE }], 1_020_000, '2026-11-30', 0.108, 31);
    expect(g.need).toBe(false);
    if (!g.need) {
      expect(g.value.days).toBe(31);
      expect(g.value.value).toBeCloseTo(1.02 / Math.pow(1.108, 31 / 365) - 1, 9);
    }
  });
});

describe('бизнес', () => {
  it('маржа и прибыль месяца', () => {
    const s = businessStats(data, data.businesses[0], '2026-11');
    expect(s.month.profit).toBe(K(24_100));
    expect(s.margin).toBeCloseTo(24_100 / 46_500, 6);
    expect(s.history).toHaveLength(6);
    expect(s.history[5]).toEqual({ month: '2026-11', profit: K(24_100) });
  });
});

describe('садака', () => {
  it('10. план/факт', () => {
    expect(sadaqaFact(data, '2026-11')).toEqual({ plan: 500_000, fact: 500_000, ratio: 1 });
    expect(sadaqaFact(data, '2026-12').ratio).toBe(0);
  });
});

describe('цель', () => {
  it('откладывать в месяц и прогресс', () => {
    const g = goalProgress(K(4_375_000), {
      targetUsd: 250_000_00, year: 2030, passiveTargetUsd: 2_000_00, savingsRateTarget: 0.7,
      structure: { business: 60, savings: 15, investments: 15, liquidity: 10 }, expectedRealReturn: 0,
    }, settings, [], '2026-12-08');
    expect(g.currentUsd).toBe(50_000_00);
    expect(g.progress).toBeCloseTo(0.2, 9);
    expect(g.monthsLeft).toBe(49);
    expect(g.monthlyNeedUsd).toBe(Math.round(200_000_00 / 49));
    expect(g.paceUsdPerMonth.need).toBe(true);
  });
  it('жильё и машина не входят в цель; старый снимок без working пересчитывается', () => {
    const goal = { targetUsd: 250_000_00, year: 2030, passiveTargetUsd: 2_000_00, savingsRateTarget: 0.7,
      structure: { business: 60, savings: 15, investments: 15, liquidity: 10 }, expectedRealReturn: 0 };
    const home = K(8_750_000); // $100k
    const snaps = [{ date: '2026-10-09', capital: K(4_375_000) + home, rate: RATE }];
    const g = goalProgress(K(4_375_000), goal, settings, snaps, '2026-12-08', home);
    expect(g.currentUsd).toBe(50_000_00);
    const pace = g.paceUsdPerMonth;
    expect(pace.need).toBe(false);
    if (!pace.need) expect(pace.value).toBeCloseTo(0, 6);
  });
});

describe('предупреждения', () => {
  it('садака не выплачена к 25-му и долг в течение 7 дней', () => {
    const d = { ...data, debts: [{ ...data.debts[0], dueDate: '2026-12-30' }] };
    const a = alerts(d, '2026-12-26', '2026-12-26T10:00:00');
    expect(a.map((x) => x.id.split('-')[0])).toEqual(expect.arrayContaining(['sadaqa', 'debt']));
  });
  it('два дня без ввода', () => {
    const a = alerts(data, '2026-12-15', '2026-12-12T09:00:00');
    expect(a.some((x) => x.id.startsWith('noinput'))).toBe(true);
  });
});

describe('виды капитала', () => {
  const home = { id: 10, name: 'Квартира, где живу', kind: 'home' as const, value: K(6_000_000), currency: 'KGS' as const, valuedAt: '2025-12-09', liquid: false, incomeProducing: false, structure: 'investments' as const, personalUse: true, scope: 'personal' as const, createdAt: '2025-12-09' };
  const car = { id: 11, name: 'Машина', kind: 'vehicle' as const, value: 20_000_00, currency: 'USD' as const, valuedAt: '2025-12-09', liquid: false, incomeProducing: false, structure: 'investments' as const, personalUse: true, depreciation: 0.15, scope: 'personal' as const, createdAt: '2025-12-09' };

  it('машина дешевеет на 15% в год от даты оценки', () => {
    expect(assetValue(car, '2026-12-09')).toBe(17_000_00);
    expect(assetValue(car, '2025-12-09')).toBe(20_000_00);
    expect(assetValue(home, '2030-01-01')).toBe(K(6_000_000));
  });

  it('жильё и машина для жизни входят в капитал, но не в структуру', () => {
    const base = capital(data, '2026-12-09');
    const c = capital({ ...data, assets: [...data.assets, home, car] }, '2026-12-09');
    const carKgs = toKgs(17_000_00, 'USD', RATE);
    expect(c.net).toBe(base.net + K(6_000_000) + carKgs);
    expect(c.personalUse).toBe(K(6_000_000) + carKgs);
    expect(c.byStructure).toEqual(base.byStructure);
    expect(structureShares(c)).toEqual(structureShares(base));
  });

  it('ликвидность не падает из-за своего жилья', () => {
    const base = capital(data, '2026-12-09');
    const c = capital({ ...data, assets: [...data.assets, home, car] }, '2026-12-09');
    expect(liquidityRatio(c)).toBeCloseTo(liquidityRatio(base)!, 9);
  });

  it('состав по видам и три части сходятся с капиталом', () => {
    const c = capital({ ...data, assets: [...data.assets, home, car] }, '2026-12-09');
    expect(c.byKind.get('home')).toEqual({ value: K(6_000_000), count: 1 });
    expect(c.byKind.get('vehicle')?.count).toBe(1);
    let kinds = 0;
    for (const v of c.byKind.values()) kinds += v.value;
    expect(kinds - c.liabilities).toBe(c.net);
    const p = capitalParts(c);
    expect(p.living + p.reserve + p.working - c.liabilities).toBe(c.net);
  });
});

describe('пассивный бизнес', () => {
  it('вложил $41 000 в грузовики: получено, окупаемость, доход в год, стоимость', () => {
    const b = { id: 7, name: 'Грузоперевозки', activity: 'перевозки', startedAt: '2025-12', invested: 41_000_00, currency: 'USD' as const,
      status: 'active' as const, role: 'passive' as const, holding: 'assets' as const, payout: 'rent' as const, receivedBefore: 9_000_00, createdAt: '2025-12-01' };
    const pay = tx({ type: 'income', amount: 1_000_00, currency: 'USD', date: '2026-11-20', businessId: 7, incomeKind: 'passive' });
    const truck = { id: 1, name: 'Грузовики', kind: 'vehicle' as const, value: 41_000_00, currency: 'USD' as const, valuedAt: '2026-12-01',
      liquid: false, incomeProducing: true, structure: 'investments' as const, personalUse: false, depreciation: 0.15, scope: 'business' as const, businessId: 7, createdAt: '2026-12-01' };
    const p = passiveStats({ txs: [...txs, pay], assets: [truck], settings }, b, '2026-12-01');
    const usd = (v: number) => toKgs(v, 'USD', RATE);
    expect(p.receivedKgs).toBe(usd(10_000_00));
    expect(p.payback).toBeCloseTo(10 / 41, 6);
    expect(p.valueKgs).toBe(usd(41_000_00));
    expect(p.totalReturnKgs).toBe(usd(10_000_00));
    expect(p.history[10].amount).toBe(usd(1_000_00)); // ноябрь
    // 10 000 $ за ~12 месяцев → ~24% в год, окупится примерно через 3 года
    expect(p.yieldAnnual!).toBeGreaterThan(0.23);
    expect(p.yieldAnnual!).toBeLessThan(0.25);
    expect(p.paybackLeftMonths!).toBeGreaterThan(36);
    expect(p.paybackLeftMonths!).toBeLessThan(38);
  });
  it('выплата — личный пассивный доход, не выручка бизнеса', () => {
    const pay = tx({ type: 'income', amount: K(50_000), date: '2026-11-20', businessId: 7, incomeKind: 'passive' });
    const f = flows({ ...data, txs: [pay] }, '2026-11-01', '2026-11-30');
    expect(f.incomeByKind.passive).toBe(K(50_000));
    expect(f.business.size).toBe(0);
  });
});
