export type Currency = 'KGS' | 'USD';
export type Scope = 'personal' | 'business';
export type IncomeKind = 'active' | 'business' | 'passive' | 'portfolio';
export type StructureClass = 'business' | 'savings' | 'investments' | 'liquidity';

export type TxType =
  | 'expense'
  | 'income'
  | 'transfer'
  | 'debt_take' // я взял в долг: деньги пришли, долг вырос
  | 'debt_give' // я дал в долг: деньги ушли, требование выросло
  | 'debt_repay' // я вернул свой долг
  | 'debt_collect' // мне вернули
  | 'asset_buy'
  | 'asset_sell';

export interface Wallet {
  id?: number;
  name: string;
  kind: 'cash' | 'card' | 'account';
  currency: Currency;
  scope: Scope;
  businessId?: number;
  structure: StructureClass;
  liquid: boolean;
  opening: number; // остаток на момент создания, в минимальных единицах
  archived?: boolean;
  createdAt: string;
}

export interface Transaction {
  id?: number;
  date: string; // YYYY-MM-DD
  createdAt: string;
  type: TxType;
  amount: number; // целое, минимальные единицы валюты кошелька, > 0
  currency: Currency;
  rate: number; // курс USD→KGS × 10 000 на дату операции
  walletId: number;
  toWalletId?: number;
  toAmount?: number; // для перевода между валютами
  categoryId?: number;
  scope: Scope;
  businessId?: number;
  incomeKind?: IncomeKind;
  debtId?: number;
  assetId?: number;
  note?: string;
  source: 'manual' | 'text' | 'photo';
  aiConfidence?: number;
  edited?: boolean;
  regular?: boolean;
}

export interface Category {
  id?: number;
  key?: string; // для встроенных: 'sadaqa' и т.д.
  name: string;
  kind: 'expense' | 'income';
  scope: Scope | 'both';
  archived?: boolean;
}

export interface Business {
  id?: number;
  name: string;
  activity: string; // тип деятельности
  description?: string;
  startedAt: string; // YYYY-MM
  invested: number; // вложено, минимальные единицы currency
  currency: Currency;
  status: 'active' | 'paused' | 'closed';
  /** Как участвую: active — управляю сам (выручка, расходы, касса); passive — вложил деньги, получаю выплаты */
  role?: 'active' | 'passive';
  /** passive: что у меня — доля в бизнесе или своё имущество (машины, оборудование) */
  holding?: 'share' | 'assets';
  /** passive: моя доля, % (необязательно) */
  sharePct?: number;
  /** passive: как платят — доля прибыли (мушарака) или аренда моего имущества (иджара). Гарантированного % нет. */
  payout?: 'profit_share' | 'rent';
  /** passive: получено до начала учёта в приложении, в валюте бизнеса */
  receivedBefore?: number;
  createdAt: string;
}

export type AssetKind =
  | 'home' // жильё, где живу
  | 'real_estate' // недвижимость под сдачу или вложение
  | 'land'
  | 'vehicle' // автомобиль, транспорт
  | 'livestock' // скот
  | 'gold'
  | 'currency' // валюта наличными
  | 'equipment' // оборудование и техника для бизнеса
  | 'stake' // доля в бизнесе
  | 'belongings' // ценные вещи: украшения, техника
  | 'other';

export interface Asset {
  id?: number;
  name: string;
  kind: AssetKind;
  value: number;
  currency: Currency;
  valuedAt: string; // YYYY-MM-DD
  liquid: boolean;
  incomeProducing: boolean;
  structure: StructureClass;
  /** Для жизни (своё жильё, своя машина): входит в капитал, но не в структуру инвестиций */
  personalUse?: boolean;
  /** Дешевеет в год, доля (0.15 = 15%). Текущая оценка снижается от даты оценки. */
  depreciation?: number;
  scope: Scope;
  businessId?: number;
  sold?: boolean;
  createdAt: string;
}

export interface Valuation {
  id?: number;
  assetId: number;
  value: number;
  date: string;
}

export interface Debt {
  id?: number;
  direction: 'i_owe' | 'owed_to_me';
  counterparty: string;
  purpose?: string;
  amount: number; // исходная сумма
  currency: Currency;
  dueDate?: string;
  monthly?: boolean; // платёж каждый месяц
  /** На что пошли деньги (я должен) или чьи деньги дал (мне должны): личное или бизнес */
  scope?: Scope;
  businessId?: number;
  createdAt: string;
  closed?: boolean;
}

export interface Snapshot {
  date: string; // YYYY-MM-DD, первичный ключ
  capital: number; // KGS минимальные единицы
  /** Капитал без вещей «для жизни» (своё жильё, своя машина) — база цели */
  working?: number;
  rate: number;
}

export interface Goal {
  targetUsd: number; // центы
  year: number;
  passiveTargetUsd: number; // центы в месяц
  savingsRateTarget: number; // 0..1
  structure: Record<StructureClass, number>; // проценты
  expectedRealReturn: number; // годовая, 0..1
}

export interface SadaqaPlan {
  amount: number;
  currency: Currency;
  day: number; // напомнить до этого числа
}

export type NisabBase = 'gold' | 'silver';

export interface ZakatSettings {
  nisab: NisabBase;
  goldPrice?: number; // за грамм, KGS минимальные единицы
  silverPrice?: number;
  priceDate?: string;
  hawlStart?: string; // начало текущего лунного года
  since?: string; // с какой даты считать выплаты
  goods?: number; // товар вне активов, KGS
  include?: Record<string, boolean>; // 'a1' актив, 'd1' долг — выбор пользователя
  history?: { date: string; start?: string; amount: number; base: number; nisab: number }[];
}

export interface Settings {
  rate: number; // USD→KGS × 10 000
  inflation: number; // годовая, 0.108
  apiKey?: string;
  model: string;
  onboarded: boolean;
  steps: { goal: boolean; wallets: boolean; sadaqa: boolean; business: boolean };
  disclaimerShown?: boolean;
  lastAlertDate?: string;
  lastBackupAt?: string;
  sadaqa?: SadaqaPlan;
  zakat?: ZakatSettings;
}

export interface ChatMessage {
  id?: number;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  engineNumbers?: boolean;
  error?: boolean;
}

export interface ReviewAction {
  text: string;
  done: boolean;
}

export interface Review {
  month: string; // YYYY-MM, ключ
  createdAt: string;
  summary?: string;
  actions: ReviewAction[];
}

export interface Draft {
  type: TxType;
  amount?: number;
  currency?: Currency;
  categoryId?: number;
  scope?: Scope;
  businessId?: number;
  incomeKind?: IncomeKind;
  date?: string;
  walletId?: number;
  note?: string;
  counterparty?: string;
  confidence?: number;
}

export interface QueueItem {
  id?: number;
  kind: 'text' | 'photo';
  text?: string;
  image?: string; // dataURL
  createdAt: string;
  status: 'waiting' | 'parsing' | 'ready' | 'error';
  draft?: Draft;
  error?: string;
}
