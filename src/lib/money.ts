import type { Currency } from '../db/types';

export const RATE_SCALE = 10_000;

/** 1 250 000,5 → «1 250 000» (минимальные единицы → строка без дробной части) */
export function toMinor(value: number): number {
  return Math.round(value * 100);
}

export function fromMinor(minor: number): number {
  return minor / 100;
}

export function rateToInt(rate: number): number {
  return Math.round(rate * RATE_SCALE);
}

export function rateFromInt(rate: number): number {
  return rate / RATE_SCALE;
}

/** Перевод суммы в KGS (минимальные единицы). rate — USD→KGS × 10 000. */
export function toKgs(amount: number, currency: Currency, rate: number): number {
  return currency === 'KGS' ? amount : Math.round((amount * rate) / RATE_SCALE);
}

export function toUsd(amountKgs: number, rate: number): number {
  return rate > 0 ? Math.round((amountKgs * RATE_SCALE) / rate) : 0;
}

export function convert(amount: number, from: Currency, to: Currency, rate: number): number {
  if (from === to) return amount;
  return to === 'KGS' ? toKgs(amount, from, rate) : toUsd(amount, rate);
}

const NBSP = ' ';

function group(n: number): string {
  const s = Math.abs(Math.trunc(n)).toString();
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

/** «1 250 000» — целые единицы, без знака */
export function fmtNum(minor: number): string {
  return group(Math.round(minor / 100));
}

/** «1 250 000 сом» или «$6 500» */
export function fmtMoney(minor: number, currency: Currency, opts: { sign?: boolean } = {}): string {
  const sign = minor < 0 ? '−' : opts.sign && minor > 0 ? '+' : '';
  const body = group(Math.round(Math.abs(minor) / 100));
  return currency === 'USD' ? `${sign}$${body}` : `${sign}${body}${NBSP}сом`;
}

/** 0.184 → «18%», 0.021 → «2,1%» */
export function fmtPct(ratio: number, digits?: number): string {
  const v = ratio * 100;
  const d = digits ?? (Math.abs(v) < 10 && v !== Math.round(v) ? 1 : 0);
  return `${v.toFixed(d).replace('.', ',').replace(/,0$/, '')}%`;
}

export function fmtDec(v: number, digits = 1): string {
  return v.toFixed(digits).replace('.', ',').replace(/,0$/, '');
}

/** Разбор пользовательского ввода «22 400,50» → 2240050 */
export function parseAmountInput(s: string): number | null {
  const clean = s.replace(/[\s ]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return null;
  return toMinor(parseFloat(clean));
}

export const currencyLabel = (c: Currency) => (c === 'KGS' ? 'сом' : '$');
