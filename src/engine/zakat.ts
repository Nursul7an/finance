/**
 * Зекет по мазхабу Абу Ханифы. Чистые функции, итоги в KGS (минимальные единицы).
 *
 * зекет = 1/40 × (деньги + золото/серебро + товар на продажу + долги мне − мои долги), если итог ≥ нисаба
 * и прошёл лунный год. Нисаб нужен в начале и в конце года; снижение посередине год не прерывает.
 */
import type { NisabBase, ZakatSettings } from '../db/types';
import { assetValue, debtRemaining, walletBalances, type Data } from './index';
import { toKgs } from '../lib/money';
import { addDays, daysBetween, isoDate, parseIso } from '../lib/dates';

/** 85 г золота (20 мискалей) — порог муфтията Кыргызстана; 612,36 г серебра (200 дирхамов) — ханафитский порог по серебру */
export const NISAB_GRAMS: Record<NisabBase, number> = { gold: 85, silver: 612.36 };

// ── Лунный календарь

const hijriFmt = (() => {
  try {
    const f = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { year: 'numeric', month: 'numeric', day: 'numeric' });
    return f.resolvedOptions().calendar === 'islamic-umalqura' ? f : null;
  } catch { return null; }
})();

export function hijri(date: string): { y: number; m: number; d: number } | null {
  if (!hijriFmt) return null;
  const p = Object.fromEntries(hijriFmt.formatToParts(parseIso(date)).map((x) => [x.type, parseInt(x.value, 10)]));
  return p.year && p.month && p.day ? { y: p.year, m: p.month, d: p.day } : null;
}

const HIJRI_MONTHS = ['мухаррама', 'сафара', 'раби аль-авваля', 'раби ас-сани', 'джумада аль-уля', 'джумада ас-сани', 'раджаба', 'шаабана', 'рамадана', 'шавваля', 'зуль-каады', 'зуль-хиджи'];
export function fmtHijri(date: string): string {
  const h = hijri(date);
  return h ? `${h.d} ${HIJRI_MONTHS[h.m - 1]} ${h.y}` : '';
}

/** Та же дата следующего лунного года (354–355 дней) */
export function nextHawl(start: string): string {
  const a = hijri(start);
  if (a) {
    for (let n = 352; n <= 357; n++) {
      const x = addDays(start, n), h = hijri(x);
      if (!h || h.y !== a.y + 1) continue;
      if ((h.m === a.m && h.d === a.d) || h.m > a.m) return x; // 30-го числа может не быть — тогда 1-е следующего
    }
  }
  return addDays(start, 354);
}

// ── Расчёт

export interface ZakatLine {
  key: string; // 'w1' счёт, 'a1' актив, 'd1' долг, 'goods' товар
  group: 'money' | 'metal' | 'goods' | 'receivable' | 'debt' | 'not';
  name: string;
  value: number; // полная стоимость, KGS
  counted: number; // вошло в расчёт, KGS (для долгов — вычтено)
  why: string;
  toggle: boolean; // можно включить/исключить
  on: boolean;
}

export interface ZakatResult {
  lines: ZakatLine[];
  assets: number;
  debts: number;
  base: number;
  nisab: number | null; // null — не введена цена металла
  reached: boolean | null;
  amount: number; // 1/40 базы, 0 — ниже нисаба
  hawlEnd: string | null;
  daysLeft: number | null;
  assessed: number;
  paid: number;
  owed: number; // начислено − выплачено; меньше нуля — уплачено вперёд
}

type ZData = Pick<Data, 'wallets' | 'txs' | 'assets' | 'debts' | 'settings' | 'categories'>;

/** Какая часть моего долга вычитается: всё, что нужно вернуть за ближайший лунный год */
function debtDueShare(due: string | undefined, monthly: boolean | undefined, today: string): { share: number; why: string } {
  if (!due) return { share: 1, why: 'срока нет — могут потребовать в любой день' };
  const days = daysBetween(today, due);
  if (days <= 354) return { share: 1, why: 'вернуть в ближайший год' };
  if (monthly) return { share: 354 / days, why: 'только платежи ближайшего года' };
  return { share: 0, why: 'срок позже чем через год' };
}

export function zakat(d: ZData, today: string = isoDate()): ZakatResult {
  const z: ZakatSettings = d.settings.zakat ?? { nisab: 'gold' };
  const rate = d.settings.rate;
  const pick = z.include ?? {};
  const lines: ZakatLine[] = [];
  const balances = walletBalances(d.wallets, d.txs);

  for (const w of d.wallets) {
    const v = toKgs(balances.get(w.id!) ?? 0, w.currency, rate);
    if (v) lines.push({ key: `w${w.id}`, group: 'money', name: w.name, value: v, counted: v, toggle: false, on: true, why: w.scope === 'business' ? 'деньги бизнеса' : 'деньги' });
  }
  for (const a of d.assets) {
    if (a.sold) continue;
    const key = `a${a.id}`, value = toKgs(assetValue(a, today), a.currency, rate);
    if (a.kind === 'gold' || a.kind === 'currency') {
      lines.push({ key, group: a.kind === 'gold' ? 'metal' : 'money', name: a.name, value, counted: value, toggle: false, on: true, why: a.kind === 'gold' ? 'золото, украшения тоже' : 'деньги' });
      continue;
    }
    const on = pick[key] ?? false;
    lines.push({ key, group: on ? 'goods' : 'not', name: a.name, value, counted: on ? value : 0, toggle: true, on, why: on ? 'куплено для перепродажи' : 'не для перепродажи' });
  }
  if (z.goods) lines.push({ key: 'goods', group: 'goods', name: 'Товар на продажу', value: z.goods, counted: z.goods, toggle: false, on: true, why: 'по цене продажи' });

  for (const x of d.debts) {
    if (x.closed) continue;
    const value = toKgs(debtRemaining(x, d.txs, rate), x.currency, rate);
    if (value <= 0) continue;
    const key = `d${x.id}`;
    if (x.direction === 'owed_to_me') {
      const on = pick[key] ?? true;
      lines.push({ key, group: 'receivable', name: x.counterparty, value, counted: on ? value : 0, toggle: true, on, why: on ? 'должны вернуть' : 'не надеюсь вернуть' });
    } else {
      const s = debtDueShare(x.dueDate, x.monthly, today);
      const on = pick[key] ?? s.share > 0;
      const counted = on ? Math.round(value * (s.share || 1)) : 0;
      lines.push({ key, group: 'debt', name: x.counterparty, value, counted, toggle: true, on, why: on ? (s.share ? s.why : 'вычтен по вашему выбору') : s.share ? 'не вычтен по вашему выбору' : s.why });
    }
  }

  const history = z.history ?? [];
  const assessed = history.reduce((s, h) => s + h.amount, 0);
  const cat = d.categories.find((c) => c.key === 'zakat')?.id;
  const paid = cat == null || !z.since ? 0 : d.txs.reduce((s, t) =>
    t.type === 'expense' && t.categoryId === cat && t.date >= z.since! ? s + toKgs(t.amount, t.currency, t.rate || rate) : s, 0);
  const owed = assessed - paid;
  if (owed > 0) lines.push({ key: 'owed', group: 'debt', name: 'Невыплаченный зекет', value: owed, counted: owed, toggle: false, on: true, why: 'уже начислен' });

  const sum = (f: (l: ZakatLine) => boolean) => lines.filter(f).reduce((s, l) => s + l.counted, 0);
  const assets = sum((l) => l.group !== 'debt'), debts = sum((l) => l.group === 'debt');
  const base = Math.max(0, assets - debts);
  const price = z.nisab === 'gold' ? z.goldPrice : z.silverPrice;
  const nisab = price ? Math.round(price * NISAB_GRAMS[z.nisab]) : null;
  const reached = nisab == null ? null : base >= nisab;
  const hawlEnd = z.hawlStart ? nextHawl(z.hawlStart) : null;
  return {
    lines, assets, debts, base, nisab, reached,
    amount: reached ? Math.round(base / 40) : 0,
    hawlEnd, daysLeft: hawlEnd ? daysBetween(today, hawlEnd) : null,
    assessed, paid, owed,
  };
}
