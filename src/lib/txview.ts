import type { Category, IncomeKind, Transaction, TxType, Wallet, Business, Debt } from '../db/types';

export const INCOME_KIND: Record<IncomeKind, string> = {
  active: 'Активный доход', business: 'Предпринимательский', passive: 'Пассивный доход', portfolio: 'Портфельный доход',
};
export const INCOME_SHORT: Record<IncomeKind, string> = { active: 'Активный', business: 'Предприним.', passive: 'Пассивный', portfolio: 'Портфельный' };
export const TX_TYPE: Record<TxType, string> = {
  expense: 'Расход', income: 'Доход', transfer: 'Перевод', debt_take: 'Взял в долг', debt_give: 'Дал в долг',
  debt_repay: 'Вернул долг', debt_collect: 'Мне вернули', asset_buy: 'Покупка актива', asset_sell: 'Продажа актива',
};

export interface Lookups {
  categories: Map<number, Category>;
  wallets: Map<number, Wallet>;
  businesses: Map<number, Business>;
  debts: Map<number, Debt>;
}

export function lookups(d: { categories: Category[]; wallets: Wallet[]; businesses: Business[]; debts: Debt[] }): Lookups {
  return {
    categories: new Map(d.categories.map((x) => [x.id!, x])),
    wallets: new Map(d.wallets.map((x) => [x.id!, x])),
    businesses: new Map(d.businesses.map((x) => [x.id!, x])),
    debts: new Map(d.debts.map((x) => [x.id!, x])),
  };
}

export interface TxView { title: string; sub: string; tag: string; sign: 1 | -1 | 0; tone: 'pos' | 'text' | 'acc' }

export function txView(t: Transaction, l: Lookups): TxView {
  const cat = t.categoryId != null ? l.categories.get(t.categoryId) : undefined;
  const biz = t.businessId != null ? l.businesses.get(t.businessId) : undefined;
  const debt = t.debtId != null ? l.debts.get(t.debtId) : undefined;
  const parts: string[] = [];
  let title = t.note || cat?.name || TX_TYPE[t.type];
  let tag = (cat?.name ?? TX_TYPE[t.type]).slice(0, 2).toUpperCase();
  let sign: TxView['sign'] = 0, tone: TxView['tone'] = 'text';
  switch (t.type) {
    case 'income':
      sign = 1; tone = 'pos';
      if (t.scope === 'business') { parts.push('Выручка'); tag = biz ? abbr(biz.name) : 'БЗ'; if (!t.note && biz) title = `${biz.name} — выручка`; }
      else if (biz) { parts.push(`Выплата · ${biz.name}`); tag = abbr(biz.name); if (!t.note) title = `${biz.name} — выплата`; }
      else { parts.push(INCOME_KIND[t.incomeKind ?? 'active']); tag = { active: 'АК', business: 'БЗ', passive: 'ПС', portfolio: 'ПФ' }[t.incomeKind ?? 'active']; }
      break;
    case 'expense':
      sign = -1;
      parts.push(cat?.key === 'sadaqa' ? 'Ежемесячно' : 'Расход');
      if (cat?.key === 'sadaqa') tag = 'СД';
      if (cat?.key === 'zakat') tag = 'ЗК';
      if (t.scope === 'business' && biz) { tag = abbr(biz.name); if (!t.note) title = `${biz.name} — ${cat?.name?.toLowerCase() ?? 'расход'}`; }
      break;
    case 'transfer': {
      const to = t.toWalletId != null ? l.wallets.get(t.toWalletId) : undefined;
      const from = l.wallets.get(t.walletId);
      tone = 'acc';
      if (to && (to.structure === 'savings' || to.structure === 'investments') && from?.structure !== to.structure) { title = t.note || 'В сбережения'; tag = 'СБ'; }
      else if (from?.scope === 'personal' && to?.scope === 'business') { title = t.note || 'Взнос в бизнес'; tag = 'ВЗ'; }
      else if (from?.scope === 'business' && to?.scope === 'personal') { title = t.note || 'Изъятие из бизнеса'; tag = 'ИЗ'; }
      else { title = t.note || `${from?.name ?? '?'} → ${to?.name ?? '?'}`; tag = 'ПВ'; }
      parts.push('Перевод · не доход');
      break;
    }
    case 'debt_take': case 'debt_collect': sign = 1; tag = 'ДЛ'; title = t.note || `${TX_TYPE[t.type]}${debt ? ` · ${debt.counterparty}` : ''}`; parts.push('Без процентов'); break;
    case 'debt_give': case 'debt_repay': sign = -1; tag = 'ДЛ'; title = t.note || `${TX_TYPE[t.type]}${debt ? ` · ${debt.counterparty}` : ''}`; parts.push('Без процентов'); break;
    case 'asset_buy': sign = -1; tag = 'АТ'; parts.push('Покупка актива'); break;
    case 'asset_sell': sign = 1; tag = 'АТ'; parts.push('Продажа актива'); break;
  }
  if (t.scope === 'business' && biz && t.type !== 'transfer') parts.push(biz.name);
  else if (t.type === 'income' || t.type === 'expense') parts.push('личное');
  if (t.source === 'photo') parts.push('фото чека');
  return { title, sub: parts.join(' · '), tag, sign, tone };
}

export function abbr(name: string): string {
  const w = name.split(/[\s-]+/).filter(Boolean);
  if (w.length >= 2) return (w[0][0] + w[1][0]).toUpperCase();
  const s = w[0] ?? '?';
  const cons = s.slice(1).replace(/[аеёиоуыэюяaeiou]/gi, '');
  return (s[0] + (cons[0] ?? s[1] ?? '')).toUpperCase();
}
