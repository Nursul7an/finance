const pad = (n: number) => String(n).padStart(2, '0');

export function isoDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function monthKey(d: Date | string = new Date()): string {
  if (typeof d === 'string') return d.slice(0, 7);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function parseIso(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return monthKey(d);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseIso(b).getTime() - parseIso(a).getTime()) / 86_400_000);
}

export function addDays(date: string, delta: number): string {
  const d = parseIso(date);
  d.setDate(d.getDate() + delta);
  return isoDate(d);
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

const MONTHS_NOM = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

export const monthName = (month: string) => MONTHS_NOM[Number(month.slice(5, 7)) - 1];
export const monthShort = (month: string) => MONTHS_SHORT[Number(month.slice(5, 7)) - 1];
/** «ноября» для «Разбор ноября» */
export const monthGen = (month: string) => MONTHS_GEN[Number(month.slice(5, 7)) - 1];

/** дд.мм.гггг */
export function fmtDate(s: string): string {
  const [y, m, d] = s.split('-');
  return `${d}.${m}.${y}`;
}

/** «Сегодня, 8 дек» / «Вчера, 7 дек» / «5 дек» */
export function fmtDayHeader(s: string, today = isoDate()): string {
  const d = parseIso(s);
  const label = `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
  const diff = daysBetween(s, today);
  if (diff === 0) return `Сегодня, ${label}`;
  if (diff === 1) return `Вчера, ${label}`;
  return d.getFullYear() === parseIso(today).getFullYear() ? label : `${label} ${d.getFullYear()}`;
}

/** «1 марта» */
export function fmtDayMonth(s: string): string {
  const d = parseIso(s);
  return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}`;
}

const MONTHS_PREP = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
/** «в декабре» */
export const monthPrep = (month: string) => MONTHS_PREP[Number(month.slice(5, 7)) - 1];
