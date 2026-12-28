import Dexie, { type EntityTable } from 'dexie';
import type {
  Asset, Business, Category, ChatMessage, Debt, Goal, QueueItem, Review, Settings, Snapshot, Transaction, Valuation, Wallet,
} from './types';
import { rateToInt } from '../lib/money';

export interface Meta { key: string; value: unknown }
/** Только на этом устройстве, не синхронизируется: курсор, ключ шифрования, сессия синхронизации */
export interface Local { key: string; value: unknown }
/** Что уже отправлено на сервер: отпечаток записи по ключу «таблица/id» */
export interface SyncState { k: string; h: string }

/** Таблицы, которые копируются на сервер. queue (фото в очереди) остаётся на устройстве. */
export const SYNC_TABLES = ['wallets', 'transactions', 'categories', 'businesses', 'assets', 'valuations', 'debts', 'snapshots', 'chat', 'reviews', 'meta'] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];
/** Таблицы с числовым id: новые id случайные, чтобы записи с двух устройств не совпали */
const NUMERIC_ID = ['wallets', 'transactions', 'categories', 'businesses', 'assets', 'valuations', 'debts', 'chat'] as const;
export const newId = () => 1_000_000_000 + Math.floor(Math.random() * 8_000_000_000_000_000);

export class FinanceDB extends Dexie {
  wallets!: EntityTable<Wallet, 'id'>;
  transactions!: EntityTable<Transaction, 'id'>;
  categories!: EntityTable<Category, 'id'>;
  businesses!: EntityTable<Business, 'id'>;
  assets!: EntityTable<Asset, 'id'>;
  valuations!: EntityTable<Valuation, 'id'>;
  debts!: EntityTable<Debt, 'id'>;
  snapshots!: EntityTable<Snapshot, 'date'>;
  chat!: EntityTable<ChatMessage, 'id'>;
  reviews!: EntityTable<Review, 'month'>;
  queue!: EntityTable<QueueItem, 'id'>;
  meta!: EntityTable<Meta, 'key'>;
  local!: EntityTable<Local, 'key'>;
  syncstate!: EntityTable<SyncState, 'k'>;

  constructor(name = 'finance') {
    super(name);
    this.version(1).stores({
      wallets: '++id, scope, businessId',
      transactions: '++id, date, createdAt, type, walletId, toWalletId, businessId, debtId, assetId, categoryId',
      categories: '++id, key, kind',
      businesses: '++id, status',
      assets: '++id, structure',
      valuations: '++id, assetId, date',
      debts: '++id, direction',
      snapshots: 'date',
      chat: '++id, createdAt',
      reviews: 'month',
      queue: '++id, status, createdAt',
      meta: 'key',
    });
    this.version(2).stores({ local: 'key', syncstate: 'k' });
    for (const t of NUMERIC_ID) {
      this.table(t).hook('creating', (key, obj: { id?: number }) => {
        if (key == null && obj.id == null) { obj.id = newId(); return obj.id; }
        return undefined;
      });
    }
  }
}

export const db = new FinanceDB();

export const TABLES = [
  'wallets', 'transactions', 'categories', 'businesses', 'assets', 'valuations', 'debts', 'snapshots', 'chat', 'reviews', 'queue', 'meta',
] as const;

export const DEFAULT_MODEL = 'claude-opus-5-5';

export const DEFAULT_SETTINGS: Settings = {
  rate: rateToInt(87.5),
  inflation: 0.108,
  model: DEFAULT_MODEL,
  onboarded: false,
  steps: { goal: false, wallets: false, sadaqa: false, business: false },
};

export const DEFAULT_GOAL: Goal = {
  targetUsd: 250_000_00,
  year: new Date().getFullYear() + 4,
  passiveTargetUsd: 2_000_00,
  savingsRateTarget: 0.7,
  structure: { business: 60, savings: 15, investments: 15, liquidity: 10 },
  expectedRealReturn: 0,
};

const DEFAULT_CATEGORIES: Omit<Category, 'id'>[] = [
  { key: 'food', name: 'Продукты', kind: 'expense', scope: 'personal' },
  { key: 'cafe', name: 'Кафе', kind: 'expense', scope: 'personal' },
  { key: 'transport', name: 'Транспорт', kind: 'expense', scope: 'personal' },
  { key: 'home', name: 'Дом и коммуналка', kind: 'expense', scope: 'personal' },
  { key: 'phone', name: 'Связь и интернет', kind: 'expense', scope: 'personal' },
  { key: 'health', name: 'Здоровье', kind: 'expense', scope: 'personal' },
  { key: 'clothes', name: 'Одежда', kind: 'expense', scope: 'personal' },
  { key: 'education', name: 'Образование', kind: 'expense', scope: 'personal' },
  { key: 'family', name: 'Семья и дети', kind: 'expense', scope: 'personal' },
  { key: 'gifts', name: 'Подарки', kind: 'expense', scope: 'personal' },
  { key: 'rest', name: 'Отдых', kind: 'expense', scope: 'personal' },
  { key: 'sadaqa', name: 'Садака', kind: 'expense', scope: 'personal' },
  { key: 'other', name: 'Прочее', kind: 'expense', scope: 'personal' },
  { key: 'b_cogs', name: 'Сырьё и закупки', kind: 'expense', scope: 'business' },
  { key: 'b_rent', name: 'Аренда', kind: 'expense', scope: 'business' },
  { key: 'b_salary', name: 'Зарплаты', kind: 'expense', scope: 'business' },
  { key: 'b_tax', name: 'Налоги', kind: 'expense', scope: 'business' },
  { key: 'b_ads', name: 'Реклама', kind: 'expense', scope: 'business' },
  { key: 'b_equipment', name: 'Оборудование', kind: 'expense', scope: 'business' },
  { key: 'b_logistics', name: 'Логистика', kind: 'expense', scope: 'business' },
  { key: 'b_other', name: 'Прочее', kind: 'expense', scope: 'business' },
  { key: 'salary', name: 'Зарплата', kind: 'income', scope: 'personal' },
  { key: 'rent_in', name: 'Аренда', kind: 'income', scope: 'personal' },
  { key: 'dividends', name: 'Дивиденды и доли', kind: 'income', scope: 'personal' },
  { key: 'other_in', name: 'Прочий доход', kind: 'income', scope: 'personal' },
  { key: 'b_revenue', name: 'Выручка', kind: 'income', scope: 'business' },
];

/** Первичное заполнение: настройки и встроенные категории */
/** Постоянный id: на всех устройствах это одна и та же запись, без дублей при синхронизации */
const ZAKAT_CATEGORY: Category = { id: 101, key: 'zakat', name: 'Зекет', kind: 'expense', scope: 'personal' };

/** Категория появилась позже остальных — добавить тем, у кого её ещё нет */
export async function ensureZakatCategory(d: FinanceDB = db): Promise<void> {
  await d.transaction('rw', d.categories, async () => {
    if (await d.categories.filter((c) => c.key === 'zakat').count()) return;
    await d.categories.add(ZAKAT_CATEGORY);
  });
}

export async function ensureSeed(d: FinanceDB = db): Promise<void> {
  await d.transaction('rw', d.meta, d.categories, async () => {
    if (!(await d.meta.get('settings'))) await d.meta.put({ key: 'settings', value: DEFAULT_SETTINGS });
    if ((await d.categories.count()) === 0) await d.categories.bulkAdd(DEFAULT_CATEGORIES as Category[]);
  });
  await ensureZakatCategory(d);
}
