import type { AssetKind, StructureClass } from '../db/types';

/** Виды капитала: счета и активы, в порядке показа */
export const CAPITAL_KIND_LABEL: Record<string, string> = {
  money: 'Деньги и карты',
  money_savings: 'Сбережения на счетах',
  money_business: 'Касса бизнесов',
  home: 'Жильё',
  real_estate: 'Недвижимость под сдачу',
  land: 'Земля',
  vehicle: 'Автомобили',
  livestock: 'Скот',
  gold: 'Золото',
  currency: 'Валюта наличными',
  equipment: 'Оборудование бизнеса',
  stake: 'Доли в бизнесе',
  belongings: 'Ценные вещи',
  other: 'Другое',
  receivables: 'Мне должны',
};

export const CAPITAL_KIND_TAG: Record<string, string> = {
  money: 'ДН', money_savings: 'СБ', money_business: 'КС', home: 'ЖЛ', real_estate: 'НД', land: 'ЗМ', vehicle: 'АВ',
  livestock: 'СК', gold: 'ЗЛ', currency: '$', equipment: 'ОБ', stake: 'ДЛ', belongings: 'ЦВ', other: 'ПР', receivables: 'МД',
};

export const ASSET_KIND: Record<AssetKind, string> = {
  home: 'Жильё, где живу',
  real_estate: 'Недвижимость под сдачу или вложение',
  land: 'Земля, участок',
  vehicle: 'Автомобиль, транспорт',
  livestock: 'Скот',
  gold: 'Золото',
  currency: 'Валюта наличными',
  equipment: 'Оборудование для бизнеса',
  stake: 'Доля в бизнесе',
  belongings: 'Ценные вещи (украшения, техника)',
  other: 'Другое',
};

export interface KindDefaults { liquid: boolean; structure: StructureClass; income: boolean; personalUse: boolean; depreciation: number }

export const ASSET_DEFAULTS: Record<AssetKind, KindDefaults> = {
  home: { liquid: false, structure: 'investments', income: false, personalUse: true, depreciation: 0 },
  real_estate: { liquid: false, structure: 'investments', income: true, personalUse: false, depreciation: 0 },
  land: { liquid: false, structure: 'investments', income: false, personalUse: false, depreciation: 0 },
  vehicle: { liquid: false, structure: 'investments', income: false, personalUse: true, depreciation: 0.15 },
  livestock: { liquid: false, structure: 'investments', income: false, personalUse: false, depreciation: 0 },
  gold: { liquid: true, structure: 'savings', income: false, personalUse: false, depreciation: 0 },
  currency: { liquid: true, structure: 'liquidity', income: false, personalUse: false, depreciation: 0 },
  equipment: { liquid: false, structure: 'business', income: true, personalUse: false, depreciation: 0.1 },
  stake: { liquid: false, structure: 'investments', income: true, personalUse: false, depreciation: 0 },
  belongings: { liquid: false, structure: 'savings', income: false, personalUse: true, depreciation: 0 },
  other: { liquid: false, structure: 'investments', income: false, personalUse: false, depreciation: 0 },
};

export const PART_LABEL = { living: 'Для жизни', reserve: 'Деньги и сбережения', working: 'Работает на вас' } as const;
export const PART_HINT = { living: 'своё жильё, машина, вещи', reserve: 'счета, золото, валюта', working: 'бизнес, недвижимость, земля, доли' } as const;
export const PART_COLOR = { living: 'var(--chart-4)', reserve: 'var(--positive)', working: 'var(--accent)' } as const;
