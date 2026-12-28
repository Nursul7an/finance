/**
 * Движок показателей. Чистые функции: без IndexedDB, без сети, без ИИ.
 * Все суммы — целые числа в минимальных единицах; итоги — в KGS.
 */
import type {
  Asset, Business, Category, Debt, Goal, Settings, Snapshot, StructureClass, Transaction, Wallet, IncomeKind,
} from '../db/types';
import { zakat } from './zakat';
import { convert, toKgs, toUsd } from '../lib/money';
import { addDays, addMonths, daysBetween, daysInMonth, isoDate, monthKey, parseIso } from '../lib/dates';

export interface Data {
  wallets: Wallet[];
  txs: Transaction[];
  assets: Asset[];
  debts: Debt[];
  businesses: Business[];
  categories: Category[];
  snapshots: Snapshot[];
  settings: Settings;
  goal?: Goal;
}

/** Показатель, которому не хватает данных */
export interface NeedData { need: true; days: number }
export type Metric<T = number> = { need: false; value: T } | NeedData;
const ok = <T>(value: T): Metric<T> => ({ need: false, value });
const needDays = (days: number): NeedData => ({ need: true, days: Math.max(1, Math.ceil(days)) });

export const STRUCTURE: StructureClass[] = ['business', 'savings', 'investments', 'liquidity'];
export const DEFAULT_STRUCTURE: Record<StructureClass, number> = { business: 60, savings: 15, investments: 15, liquidity: 10 };
export const MIN_DAYS = 14; // минимум данных для средних
const AVG_WINDOW = 90;
const DAYS_IN_MONTH = 30.44;

// ───────────────────────── Кошельки и долги

export function walletDelta(tx: Transaction, walletId: number): number {
  let d = 0;
  if (tx.walletId === walletId) {
    switch (tx.type) {
      case 'income': case 'debt_take': case 'debt_collect': case 'asset_sell': d += tx.amount; break;
      default: d -= tx.amount;
    }
  }
  if (tx.type === 'transfer' && tx.toWalletId === walletId) d += tx.toAmount ?? tx.amount;
  return d;
}

export function walletBalance(w: Wallet, txs: Transaction[]): number {
  let b = w.opening;
  for (const t of txs) b += walletDelta(t, w.id!);
  return b;
}

export function walletBalances(wallets: Wallet[], txs: Transaction[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const w of wallets) m.set(w.id!, w.opening);
  for (const t of txs) {
    if (m.has(t.walletId)) m.set(t.walletId, m.get(t.walletId)! + walletDelta(t, t.walletId));
    if (t.type === 'transfer' && t.toWalletId != null && m.has(t.toWalletId) && t.toWalletId !== t.walletId) {
      m.set(t.toWalletId, m.get(t.toWalletId)! + (t.toAmount ?? t.amount));
    }
  }
  return m;
}

/** Остаток долга в валюте долга */
export function debtRemaining(debt: Debt, txs: Transaction[], rate: number): number {
  let paid = 0;
  for (const t of txs) {
    if (t.debtId !== debt.id) continue;
    if (t.type === 'debt_repay' || t.type === 'debt_collect') paid += convert(t.amount, t.currency, debt.currency, t.rate || rate);
  }
  return Math.max(0, debt.amount - paid);
}

// ───────────────────────── 1. Чистый капитал, 4. Ликвидность, 8. Структура

export interface CapitalBreakdown {
  net: number; // чистый капитал
  gross: number; // активы
  liabilities: number; // мои долги
  receivables: number; // мне должны
  liquid: number; // деньги + золото + валюта
  liquidPersonal: number; // ликвидные личные деньги — для подушки
  personalUse: number; // для жизни: своё жильё, своя машина — не входят в структуру
  byStructure: Record<StructureClass, number>; // без имущества для жизни
  byKind: Map<string, { value: number; count: number }>; // состав капитала по видам
  balances: Map<number, number>;
}

/** Текущая оценка актива: для того, что дешевеет (машина, техника), снижается от даты оценки */
export function assetValue(a: Asset, today: string = isoDate()): number {
  const r = a.depreciation ?? 0;
  if (r <= 0 || a.value <= 0) return a.value;
  const days = Math.max(0, daysBetween(a.valuedAt, today));
  return Math.round(a.value * Math.pow(1 - Math.min(r, 0.99), days / 365));
}

export function capital(d: Pick<Data, 'wallets' | 'txs' | 'assets' | 'debts' | 'settings'>, today: string = isoDate()): CapitalBreakdown {
  const rate = d.settings.rate;
  const byStructure: Record<StructureClass, number> = { business: 0, savings: 0, investments: 0, liquidity: 0 };
  const byKind = new Map<string, { value: number; count: number }>();
  const addKind = (k: string, v: number) => {
    const cur = byKind.get(k) ?? { value: 0, count: 0 };
    byKind.set(k, { value: cur.value + v, count: cur.count + 1 });
  };
  const balances = walletBalances(d.wallets, d.txs);
  let gross = 0, liquid = 0, liquidPersonal = 0, personalUse = 0;
  for (const w of d.wallets) {
    const v = toKgs(balances.get(w.id!) ?? 0, w.currency, rate);
    gross += v;
    byStructure[w.structure] += v;
    addKind(w.scope === 'business' ? 'money_business' : w.structure === 'savings' || w.structure === 'investments' ? 'money_savings' : 'money', v);
    if (w.liquid) {
      liquid += v;
      if (w.scope === 'personal') liquidPersonal += v;
    }
  }
  for (const a of d.assets) {
    if (a.sold) continue;
    const v = toKgs(assetValue(a, today), a.currency, rate);
    gross += v;
    if (a.personalUse) personalUse += v;
    else byStructure[a.structure] += v;
    addKind(a.kind, v);
    if (a.liquid) liquid += v;
  }
  let liabilities = 0, receivables = 0;
  for (const debt of d.debts) {
    if (debt.closed) continue;
    const rem = toKgs(debtRemaining(debt, d.txs, rate), debt.currency, rate);
    if (debt.direction === 'i_owe') liabilities += rem;
    else { receivables += rem; addKind('receivables', rem); }
  }
  gross += receivables;
  byStructure.savings += receivables;
  return { net: gross - liabilities, gross, liabilities, receivables, liquid, liquidPersonal, personalUse, byStructure, byKind, balances };
}

/** Три части капитала: для жизни, деньги и сбережения, работает на вас */
export interface CapitalParts { living: number; reserve: number; working: number }
export function capitalParts(c: CapitalBreakdown): CapitalParts {
  return {
    living: c.personalUse,
    reserve: Math.max(0, c.byStructure.liquidity) + Math.max(0, c.byStructure.savings),
    working: Math.max(0, c.byStructure.business) + Math.max(0, c.byStructure.investments),
  };
}

/** Ликвидность считается от капитала без имущества для жизни: своё жильё не делает вас «неликвидным» */
export function liquidityRatio(c: CapitalBreakdown): number | null {
  const base = c.net - c.personalUse;
  return base > 0 ? c.liquid / base : null;
}

export function debtLoad(c: CapitalBreakdown): number | null {
  return c.net > 0 ? c.liabilities / c.net : null;
}

/** Структура капитала, который работает и хранится; жильё и машина для жизни не входят */
export function structureShares(c: CapitalBreakdown): Record<StructureClass, number> | null {
  const total = STRUCTURE.reduce((s, k) => s + Math.max(0, c.byStructure[k]), 0);
  if (total <= 0) return null;
  const r = {} as Record<StructureClass, number>;
  for (const k of STRUCTURE) r[k] = Math.max(0, c.byStructure[k]) / total;
  return r;
}

// ───────────────────────── Потоки за период

export interface BusinessFlow { revenue: number; expenses: number; profit: number; byCategory: Map<number | undefined, number> }

export interface Flows {
  income: number; // доход для нормы сбережений
  incomeByKind: Record<IncomeKind, number>;
  personalExpenses: number;
  saved: number; // переведено в сбережения/инвестиции
  business: Map<number, BusinessFlow>;
  businessProfit: number;
}

const inRange = (t: Transaction, from: string, to: string) => t.date >= from && t.date <= to;

export function flows(d: Pick<Data, 'txs' | 'wallets' | 'settings'>, from: string, to: string): Flows {
  const rate = d.settings.rate;
  const incomeByKind: Record<IncomeKind, number> = { active: 0, business: 0, passive: 0, portfolio: 0 };
  const business = new Map<number, BusinessFlow>();
  const walletById = new Map(d.wallets.map((w) => [w.id!, w]));
  let personalExpenses = 0, saved = 0;
  const biz = (id: number) => {
    if (!business.has(id)) business.set(id, { revenue: 0, expenses: 0, profit: 0, byCategory: new Map() });
    return business.get(id)!;
  };
  for (const t of d.txs) {
    if (!inRange(t, from, to)) continue;
    const v = toKgs(t.amount, t.currency, t.rate || rate);
    if (t.type === 'income') {
      if (t.scope === 'business' && t.businessId != null) {
        const b = biz(t.businessId);
        b.revenue += v;
      } else {
        incomeByKind[t.incomeKind ?? 'active'] += v;
      }
    } else if (t.type === 'expense') {
      if (t.scope === 'business' && t.businessId != null) {
        const b = biz(t.businessId);
        b.expenses += v;
        b.byCategory.set(t.categoryId, (b.byCategory.get(t.categoryId) ?? 0) + v);
      } else {
        personalExpenses += v;
      }
    } else if (t.type === 'transfer' && t.toWalletId != null) {
      const from = walletById.get(t.walletId), dest = walletById.get(t.toWalletId);
      const intoSavings = dest && (dest.structure === 'savings' || dest.structure === 'investments');
      const fromSavings = from && (from.structure === 'savings' || from.structure === 'investments');
      if (intoSavings && !fromSavings) saved += v;
    }
  }
  let businessProfit = 0;
  for (const b of business.values()) {
    b.profit = b.revenue - b.expenses;
    businessProfit += b.profit;
  }
  incomeByKind.business += businessProfit;
  const income = incomeByKind.active + incomeByKind.business + incomeByKind.passive + incomeByKind.portfolio;
  return { income, incomeByKind, personalExpenses, saved, business, businessProfit };
}

export function monthRange(month: string): [string, string] {
  return [`${month}-01`, `${month}-${String(daysInMonth(month)).padStart(2, '0')}`];
}

export function monthFlows(d: Pick<Data, 'txs' | 'wallets' | 'settings'>, month: string): Flows {
  const [a, b] = monthRange(month);
  return flows(d, a, b);
}

// ───────────────────────── 3. Норма сбережений

export function savingsRate(f: Flows): number | null {
  return f.income > 0 ? (f.income - f.personalExpenses) / f.income : null;
}

// ───────────────────────── Средние за 90 дней (подушка, пассив)

export function firstDataDate(d: Pick<Data, 'txs' | 'wallets'>): string | null {
  let first: string | null = null;
  for (const t of d.txs) if (!first || t.date < first) first = t.date;
  for (const w of d.wallets) {
    const c = w.createdAt.slice(0, 10);
    if (!first || c < first) first = c;
  }
  return first;
}

/** Окно для средних: до 90 дней, но не раньше начала данных */
export function avgWindow(d: Pick<Data, 'txs' | 'wallets'>, today: string): Metric<{ from: string; days: number }> {
  const first = firstDataDate(d);
  if (!first) return needDays(MIN_DAYS);
  const days = Math.min(AVG_WINDOW, daysBetween(first, today) + 1);
  if (days < MIN_DAYS) return needDays(MIN_DAYS - days);
  return ok({ from: addDays(today, -(days - 1)), days });
}

export function avgMonthly(d: Pick<Data, 'txs' | 'wallets' | 'settings'>, today: string): Metric<Flows & { days: number }> {
  const w = avgWindow(d, today);
  if (w.need) return w;
  const f = flows(d, w.value.from, today);
  const k = DAYS_IN_MONTH / w.value.days;
  const scale = (n: number) => Math.round(n * k);
  return ok({
    ...f,
    income: scale(f.income),
    personalExpenses: scale(f.personalExpenses),
    saved: scale(f.saved),
    businessProfit: scale(f.businessProfit),
    incomeByKind: {
      active: scale(f.incomeByKind.active), business: scale(f.incomeByKind.business),
      passive: scale(f.incomeByKind.passive), portfolio: scale(f.incomeByKind.portfolio),
    },
    days: w.value.days,
  });
}

// ───────────────────────── 5. Подушка

export function cushionMonths(c: CapitalBreakdown, avg: Metric<Flows>): Metric<number> {
  if (avg.need) return avg;
  if (avg.value.personalExpenses <= 0) return needDays(MIN_DAYS);
  return ok(c.liquidPersonal / avg.value.personalExpenses);
}

// ───────────────────────── 9. Покрытие пассивом

export function passiveIncome(f: Flows): number {
  return f.incomeByKind.passive + f.incomeByKind.portfolio;
}

export function passiveCoverage(avg: Metric<Flows>): Metric<number> {
  if (avg.need) return avg;
  if (avg.value.personalExpenses <= 0) return needDays(MIN_DAYS);
  return ok(passiveIncome(avg.value) / avg.value.personalExpenses);
}

/** Доля цели пассивного дохода ($2 000/мес) */
export function passiveToTarget(avg: Metric<Flows>, goal: Goal | undefined, rate: number): Metric<number> {
  if (avg.need) return avg;
  if (!goal || goal.passiveTargetUsd <= 0) return ok(0);
  return ok(toUsd(passiveIncome(avg.value), rate) / goal.passiveTargetUsd);
}

// ───────────────────────── 2. Реальный рост

export function realGrowthValue(c0: number, c1: number, days: number, inflation: number): number | null {
  if (c0 <= 0) return null;
  return c1 / c0 / Math.pow(1 + inflation, days / 365) - 1;
}

/**
 * Реальный рост за окно (30 или 365 дней). Базой берётся самый старый снимок внутри окна,
 * но не моложе 28 дней. Возвращает рост и фактическую длину периода в днях.
 */
export function realGrowth(
  snapshots: Snapshot[], current: number, today: string, inflation: number, windowDays: number,
): Metric<{ value: number; days: number }> {
  const minAge = 28;
  const earliest = addDays(today, -windowDays);
  const sorted = [...snapshots].sort((a, b) => (a.date < b.date ? -1 : 1));
  const base = sorted.find((s) => s.date >= earliest && daysBetween(s.date, today) >= minAge)
    ?? [...sorted].reverse().find((s) => s.date < earliest);
  if (!base) {
    const oldest = sorted[0];
    const age = oldest ? daysBetween(oldest.date, today) : 0;
    return needDays(minAge - age);
  }
  const days = daysBetween(base.date, today);
  const v = realGrowthValue(base.capital, current, days, inflation);
  return v == null ? needDays(minAge) : ok({ value: v, days });
}

// ───────────────────────── 7. Бизнес: маржа, ROI, окупаемость

export interface BusinessStats {
  month: BusinessFlow;
  margin: number | null;
  roiAnnual: Metric<number>;
  paybackMonths: number | null;
  investedKgs: number;
  history: { month: string; profit: number }[];
}

export function businessStats(d: Pick<Data, 'txs' | 'wallets' | 'settings'>, b: Business, month: string, months = 6): BusinessStats {
  const rate = d.settings.rate;
  const own = d.txs.filter((t) => t.businessId === b.id && t.scope === 'business');
  const subset = { ...d, txs: own };
  const m = monthFlows(subset, month).business.get(b.id!) ?? { revenue: 0, expenses: 0, profit: 0, byCategory: new Map() };
  const history: { month: string; profit: number }[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const mk = addMonths(month, -i);
    history.push({ month: mk, profit: monthFlows(subset, mk).business.get(b.id!)?.profit ?? 0 });
  }
  const investedKgs = toKgs(b.invested, b.currency, rate);
  let first: string | null = null;
  for (const t of own) if (!first || t.date < first) first = t.date;
  let roiAnnual: Metric<number> = needDays(30);
  let paybackMonths: number | null = null;
  if (first) {
    const today = isoDate();
    const end = today > monthRange(month)[1] ? monthRange(month)[1] : today;
    const days = daysBetween(first, end) + 1;
    const total = flows(subset, first, end).businessProfit;
    if (days < 30) roiAnnual = needDays(30 - days);
    else if (investedKgs > 0) {
      const roi = total / investedKgs;
      const monthsTracked = days / DAYS_IN_MONTH;
      roiAnnual = ok(roi > -1 ? Math.pow(1 + roi, 12 / monthsTracked) - 1 : -1);
      const avgProfit = total / monthsTracked;
      paybackMonths = avgProfit > 0 ? investedKgs / avgProfit : null;
    } else roiAnnual = needDays(0);
  }
  return { month: m, margin: m.revenue > 0 ? m.profit / m.revenue : null, roiAnnual, paybackMonths, investedKgs, history };
}

// ───────────────────────── Пассивный бизнес: вложил деньги, получаю выплаты

export const isPassive = (b: Business) => b.role === 'passive';

export interface PassiveStats {
  investedKgs: number;
  receivedKgs: number; // всего получено, включая до начала учёта
  payback: number | null; // получено / вложено
  yieldAnnual: number | null; // средняя выплата за год / вложено
  paybackLeftMonths: number | null; // 0 — уже окупилось
  valueKgs: number; // стоимость доли или имущества сейчас
  totalReturnKgs: number; // получено + стоимость − вложено
  history: { month: string; amount: number }[]; // выплаты за 12 месяцев
}

/** Выплаты от пассивного бизнеса — личный доход с businessId этого бизнеса */
export const isPayout = (t: Transaction, bizId: number) => t.type === 'income' && t.scope === 'personal' && t.businessId === bizId;

export function passiveStats(d: Pick<Data, 'txs' | 'assets' | 'settings'>, b: Business, today: string = isoDate()): PassiveStats {
  const rate = d.settings.rate;
  const investedKgs = toKgs(b.invested, b.currency, rate);
  const payouts = d.txs.filter((t) => isPayout(t, b.id!));
  let receivedKgs = toKgs(b.receivedBefore ?? 0, b.currency, rate);
  for (const t of payouts) receivedKgs += toKgs(t.amount, t.currency, t.rate || rate);
  const months = Math.max(1, daysBetween(`${b.startedAt}-01`, today) / DAYS_IN_MONTH);
  const perMonth = receivedKgs / months;
  const payback = investedKgs > 0 ? receivedKgs / investedKgs : null;
  const yieldAnnual = investedKgs > 0 && receivedKgs > 0 ? (perMonth * 12) / investedKgs : null;
  const paybackLeftMonths = investedKgs <= receivedKgs ? 0 : perMonth > 0 ? (investedKgs - receivedKgs) / perMonth : null;
  let valueKgs = 0;
  for (const a of d.assets) if (!a.sold && a.businessId === b.id) valueKgs += toKgs(assetValue(a, today), a.currency, rate);
  const thisMonth = today.slice(0, 7);
  const history: { month: string; amount: number }[] = [];
  for (let i = 11; i >= 0; i--) {
    const mk = addMonths(thisMonth, -i);
    const [a, z] = monthRange(mk);
    history.push({ month: mk, amount: payouts.filter((t) => t.date >= a && t.date <= z).reduce((s, t) => s + toKgs(t.amount, t.currency, t.rate || rate), 0) });
  }
  return { investedKgs, receivedKgs, payback, yieldAnnual, paybackLeftMonths, valueKgs, totalReturnKgs: receivedKgs + valueKgs - investedKgs, history };
}

// ───────────────────────── 10. Садака

export function sadaqaFact(d: Pick<Data, 'txs' | 'categories' | 'settings'>, month: string): { plan: number; fact: number; ratio: number | null } {
  const plan = d.settings.sadaqa;
  const cat = d.categories.find((c) => c.key === 'sadaqa');
  if (!plan || plan.amount <= 0) return { plan: 0, fact: 0, ratio: null };
  let fact = 0;
  const [a, b] = monthRange(month);
  for (const t of d.txs) {
    if (t.type !== 'expense' || t.categoryId !== cat?.id || !cat) continue;
    if (t.date < a || t.date > b) continue;
    fact += convert(t.amount, t.currency, plan.currency, t.rate || d.settings.rate);
  }
  return { plan: plan.amount, fact, ratio: fact / plan.amount };
}

// ───────────────────────── Цель капитала

export interface GoalProgress {
  currentUsd: number;
  targetUsd: number;
  progress: number; // 0..1+
  monthsLeft: number;
  monthlyNeedUsd: number; // откладывать в месяц
  requiredReturn: number | null; // доходность после инфляции без новых взносов
  paceUsdPerMonth: Metric<number>;
  etaYear: number | null; // при текущем темпе
}

export function monthsUntil(today: string, year: number): number {
  const t = parseIso(today);
  return Math.max(1, (year - t.getFullYear()) * 12 + (12 - (t.getMonth() + 1)) + 1);
}

/** Цель считается от капитала без вещей «для жизни» (своё жильё, своя машина): они не растут и не продаются ради цели.
 *  personalUseNow — их стоимость сейчас; нужна для старых снимков, где working ещё не записан. */
export function goalProgress(net: number, goal: Goal, settings: Settings, snapshots: Snapshot[], today: string, personalUseNow = 0): GoalProgress {
  const rate = settings.rate;
  const currentUsd = toUsd(net, rate);
  const n = monthsUntil(today, goal.year);
  const gap = goal.targetUsd - currentUsd;
  const r = Math.pow(1 + goal.expectedRealReturn, 1 / 12) - 1;
  let monthlyNeedUsd: number;
  if (gap <= 0) monthlyNeedUsd = 0;
  else if (r === 0) monthlyNeedUsd = Math.round(gap / n);
  else {
    const fvCurrent = currentUsd * Math.pow(1 + r, n);
    monthlyNeedUsd = Math.max(0, Math.round(((goal.targetUsd - fvCurrent) * r) / (Math.pow(1 + r, n) - 1)));
  }
  const years = n / 12;
  const requiredReturn = currentUsd > 0 ? Math.pow(goal.targetUsd / currentUsd, 1 / years) - 1 : null;

  // темп: рост капитала в $ за последние до 180 дней
  const sorted = [...snapshots].sort((a, b) => (a.date < b.date ? -1 : 1));
  const from = addDays(today, -180);
  const base = sorted.find((s) => s.date >= from && daysBetween(s.date, today) >= 28);
  let paceUsdPerMonth: Metric<number>;
  let etaYear: number | null = null;
  if (!base) {
    const age = sorted[0] ? daysBetween(sorted[0].date, today) : 0;
    paceUsdPerMonth = needDays(28 - age);
  } else {
    const baseUsd = toUsd(base.working ?? base.capital - personalUseNow, base.rate || rate);
    const pace = ((currentUsd - baseUsd) / daysBetween(base.date, today)) * DAYS_IN_MONTH;
    paceUsdPerMonth = ok(pace);
    if (gap <= 0) etaYear = parseIso(today).getFullYear();
    else if (pace > 0) {
      const monthsNeeded = gap / pace;
      const t = parseIso(today);
      etaYear = new Date(t.getFullYear(), t.getMonth() + Math.ceil(monthsNeeded), 1).getFullYear();
    }
  }
  return {
    currentUsd, targetUsd: goal.targetUsd, progress: goal.targetUsd > 0 ? currentUsd / goal.targetUsd : 0,
    monthsLeft: n, monthlyNeedUsd, requiredReturn, paceUsdPerMonth, etaYear,
  };
}

// ───────────────────────── Статусы показателей

export type Tone = 'good' | 'warn' | 'bad' | 'neutral';
export interface Status { label: string; tone: Tone }

export function savingsStatus(v: number | null, target: number): Status {
  if (v == null) return { label: 'нет дохода', tone: 'neutral' };
  if (v >= target) return { label: 'норма', tone: 'good' };
  if (v >= target * 0.8) return { label: 'почти', tone: 'warn' };
  return { label: 'низко', tone: 'bad' };
}
export function cushionStatus(m: Metric<number>): Status {
  if (m.need) return { label: `нужно ${m.days} дн. данных`, tone: 'neutral' };
  if (m.value >= 3) return { label: m.value > 6 ? 'с запасом' : 'норма', tone: 'good' };
  return { label: 'мало', tone: m.value < 1 ? 'bad' : 'warn' };
}
export function liquidityStatus(v: number | null): Status {
  if (v == null) return { label: '—', tone: 'neutral' };
  return v >= 0.1 ? { label: 'норма', tone: 'good' } : { label: 'мало', tone: 'warn' };
}
export function debtStatus(v: number | null): Status {
  if (v == null) return { label: '—', tone: 'neutral' };
  if (v <= 0.3) return { label: 'норма', tone: 'good' };
  return v <= 0.5 ? { label: 'высоко', tone: 'warn' } : { label: 'опасно', tone: 'bad' };
}
export function passiveStatus(m: Metric<number>): Status {
  if (m.need) return { label: `нужно ${m.days} дн. данных`, tone: 'neutral' };
  return m.value >= 1 ? { label: 'цель', tone: 'good' } : { label: 'растёт', tone: m.value > 0 ? 'warn' : 'neutral' };
}
export function sadaqaStatus(ratio: number | null): Status {
  if (ratio == null) return { label: 'не задана', tone: 'neutral' };
  return ratio >= 1 ? { label: 'выполнено', tone: 'good' } : { label: 'в процессе', tone: 'warn' };
}

// ───────────────────────── Предупреждения (FR-17)

export interface Alert { id: string; text: string; to: string }

export function alerts(d: Data, today: string, lastTxCreated: string | null): Alert[] {
  const out: Alert[] = [];
  const t = parseIso(today);
  const month = monthKey(t);
  const c = capital(d, today);
  if (t.getDate() === 1 || t.getDate() <= 3) {
    out.push({ id: `review-${month}`, text: `Готов разбор за ${monthNameGen(addMonths(month, -1))}. Посмотрите показатели и 3 действия.`, to: `/review/${addMonths(month, -1)}` });
  }
  for (const debt of d.debts) {
    if (debt.closed || !debt.dueDate) continue;
    const left = daysBetween(today, debt.dueDate);
    if (left <= 7 && debtRemaining(debt, d.txs, d.settings.rate) > 0) {
      const mine = debt.direction === 'i_owe';
      out.push({
        id: `debt-${debt.id}-${debt.dueDate}${left < 0 ? '-late' : ''}`,
        text: left < 0 ? (mine ? 'Срок возврата вашего долга прошёл.' : 'Срок, когда вам должны были вернуть долг, прошёл.')
          : left === 0 ? (mine ? 'Сегодня срок возврата долга.' : 'Сегодня вам должны вернуть долг.')
          : mine ? `Срок возврата долга через ${left} дн.` : `Срок, когда вам должны вернуть долг, — через ${left} дн.`,
        to: `/debts/${debt.id}`,
      });
    }
  }
  if (lastTxCreated && daysBetween(lastTxCreated.slice(0, 10), today) >= 2) {
    out.push({ id: `noinput-${today}`, text: 'Два дня без операций. Внесите траты, чтобы показатели оставались точными.', to: '/add' });
  }
  const liq = liquidityRatio(c);
  if (liq != null && liq < 0.1) out.push({ id: `liq-${month}`, text: `Ликвидность ${Math.round(liq * 100)}% — ниже 10%. Часть капитала стоит держать в деньгах.`, to: '/' });
  const avg = avgMonthly({ ...d, txs: d.txs.filter((x) => x.date < `${month}-01`) }, addDays(`${month}-01`, -1));
  if (!avg.need && avg.value.personalExpenses > 0) {
    const cur = monthFlows(d, month).personalExpenses;
    if (cur > avg.value.personalExpenses * 1.2) out.push({ id: `spend-${month}`, text: 'Личные расходы в этом месяце уже выше среднего на 20%.', to: '/operations' });
  }
  const stale = d.assets.filter((a) => !a.sold && daysBetween(a.valuedAt, today) > 90);
  if (stale.length && [0, 3, 6, 9].includes(t.getMonth()) && t.getDate() <= 10) {
    out.push({ id: `reval-${month}`, text: `Пора переоценить активы: ${stale.length} с оценкой старше 90 дней.`, to: '/assets' });
  }
  const zk = zakat(d, today);
  if (zk.owed > 0) out.push({ id: `zakat-owed-${month}`, text: 'Зекет начислен, но выплачен не полностью.', to: '/zakat' });
  if (zk.daysLeft != null && zk.daysLeft <= 0) out.push({ id: `zakat-due-${zk.hawlEnd}`, text: 'Лунный год закончился. Проверьте, нужно ли платить зекет.', to: '/zakat' });
  else if (zk.daysLeft != null && zk.daysLeft <= 14) out.push({ id: `zakat-soon-${zk.hawlEnd}`, text: `Лунный год для зекета закончится через ${zk.daysLeft} дн. Обновите цену металла и остатки.`, to: '/zakat' });
  const sq = sadaqaFact(d, month);
  if (sq.ratio != null && sq.ratio < 1 && t.getDate() >= (d.settings.sadaqa?.day ?? 25)) {
    out.push({ id: `sadaqa-${month}`, text: 'Садака за этот месяц ещё не выплачена полностью.', to: '/add?type=expense&cat=sadaqa' });
  }
  return out;
}

const GEN = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
function monthNameGen(m: string) { return GEN[Number(m.slice(5, 7)) - 1]; }

// ───────────────────────── Сводка для ИИ и экранов

export interface Summary {
  capital: CapitalBreakdown;
  netUsd: number;
  month: Flows;
  savingsRate: number | null;
  avg: Metric<Flows & { days: number }>;
  cushion: Metric<number>;
  liquidity: number | null;
  debtLoad: number | null;
  structure: Record<StructureClass, number> | null;
  passiveCoverage: Metric<number>;
  passiveToTarget: Metric<number>;
  growthMonth: Metric<{ value: number; days: number }>;
  growthYear: Metric<{ value: number; days: number }>;
  sadaqa: { plan: number; fact: number; ratio: number | null };
  goal: GoalProgress | null;
}

export function summarize(d: Data, today = isoDate(), month = monthKey(parseIso(today))): Summary {
  const c = capital(d, today);
  const m = monthFlows(d, month);
  const avg = avgMonthly(d, today);
  return {
    capital: c,
    netUsd: toUsd(c.net, d.settings.rate),
    month: m,
    savingsRate: savingsRate(m),
    avg,
    cushion: cushionMonths(c, avg),
    liquidity: liquidityRatio(c),
    debtLoad: debtLoad(c),
    structure: structureShares(c),
    passiveCoverage: passiveCoverage(avg),
    passiveToTarget: passiveToTarget(avg, d.goal, d.settings.rate),
    growthMonth: realGrowth(d.snapshots, c.net, today, d.settings.inflation, 31),
    growthYear: realGrowth(d.snapshots, c.net, today, d.settings.inflation, 365),
    sadaqa: sadaqaFact(d, month),
    goal: d.goal ? goalProgress(c.net - c.personalUse, d.goal, d.settings, d.snapshots, today, c.personalUse) : null,
  };
}
