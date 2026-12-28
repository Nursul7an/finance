/** Сводки движка в виде, пригодном для ИИ: только числа, без имён контрагентов */
import { businessStats, isPassive, passiveStats, capitalParts, debtRemaining, monthFlows, savingsRate, summarize, type Data, type Metric } from '../engine';
import { zakat } from '../engine/zakat';
import { CAPITAL_KIND_LABEL } from '../lib/capitalKinds';
import { addMonths, isoDate, monthKey } from '../lib/dates';
import { fromMinor, toKgs } from '../lib/money';

const som = (minor: number) => Math.round(fromMinor(minor));
const pct = (v: number | null | undefined) => (v == null ? null : Math.round(v * 1000) / 10);
const metric = (m: Metric<number>, f: (v: number) => number) => (m.need ? { нужно_дней_данных: m.days } : f(m.value));

export function summaryFacts(d: Data, today = isoDate()) {
  const s = summarize(d, today);
  return {
    дата: today,
    курс_usd_kgs: d.settings.rate / 10_000,
    инфляция_годовая_проц: pct(d.settings.inflation),
    чистый_капитал_сом: som(s.capital.net),
    чистый_капитал_usd: Math.round(s.netUsd / 100),
    активы_сом: som(s.capital.gross),
    мои_долги_сом: som(s.capital.liabilities),
    мне_должны_сом: som(s.capital.receivables),
    состав_по_видам_сом: Object.fromEntries([...s.capital.byKind.entries()].map(([k, v]) => [CAPITAL_KIND_LABEL[k] ?? k, som(v.value)])),
    части_капитала_сом: (() => { const p = capitalParts(s.capital); return { для_жизни_жильё_машина: som(p.living), деньги_и_сбережения: som(p.reserve), работает_на_вас: som(p.working) }; })(),
    реальный_рост_месяц_проц: s.growthMonth.need ? { нужно_дней_данных: s.growthMonth.days } : pct(s.growthMonth.value.value),
    реальный_рост_год_проц: s.growthYear.need ? { нужно_дней_данных: s.growthYear.days } : { проц: pct(s.growthYear.value.value), за_дней: s.growthYear.value.days },
    этот_месяц: monthFacts(d, monthKey()),
    средние_в_месяц_90дн: s.avg.need ? { нужно_дней_данных: s.avg.days } : {
      доход_сом: som(s.avg.value.income), личные_расходы_сом: som(s.avg.value.personalExpenses),
      пассивный_доход_сом: som(s.avg.value.incomeByKind.passive + s.avg.value.incomeByKind.portfolio),
    },
    подушка_мес: metric(s.cushion, (v) => Math.round(v * 10) / 10),
    ликвидность_проц: pct(s.liquidity),
    долговая_нагрузка_проц_от_капитала: pct(s.debtLoad),
    структура_факт_проц_без_имущества_для_жизни: s.structure && {
      бизнес: pct(s.structure.business), сбережения: pct(s.structure.savings), инвестиции: pct(s.structure.investments), ликвидность: pct(s.structure.liquidity),
    },
    структура_план_проц: d.goal?.structure ?? { business: 60, savings: 15, investments: 15, liquidity: 10 },
    пассив_покрывает_расходы_проц: metric(s.passiveCoverage, (v) => pct(v)!),
    пассив_от_цели_проц: metric(s.passiveToTarget, (v) => pct(v)!),
    садака_месяц: { план: som(s.sadaqa.plan), факт: som(s.sadaqa.fact), выполнено_проц: pct(s.sadaqa.ratio) },
    зекет_ханафи: (() => {
      const z = zakat(d, today);
      return { имущество_для_зекета_сом: som(z.base), нисаб_сом: z.nisab == null ? 'цена металла не указана' : som(z.nisab), зекет_сом: z.nisab == null ? null : som(z.amount), обязателен_с: z.hawlEnd ?? 'начало года не указано', осталось_выплатить_сом: som(Math.max(0, z.owed)) };
    })(),
    цель: s.goal && d.goal && {
      цель_usd: Math.round(d.goal.targetUsd / 100), год: d.goal.year, база: 'капитал без жилья и машины для жизни', пройдено_проц: pct(s.goal.progress),
      откладывать_в_месяц_usd: Math.round(s.goal.monthlyNeedUsd / 100),
      темп_usd_в_месяц: s.goal.paceUsdPerMonth.need ? { нужно_дней_данных: s.goal.paceUsdPerMonth.days } : Math.round(s.goal.paceUsdPerMonth.value / 100),
      при_текущем_темпе_год: s.goal.etaYear,
      целевая_норма_сбережений_проц: pct(d.goal.savingsRateTarget),
    },
    бизнесов: d.businesses.filter((b) => b.status !== 'closed').length,
    долгов_я_должен: d.debts.filter((x) => !x.closed && x.direction === 'i_owe').length,
    долгов_мне_должны: d.debts.filter((x) => !x.closed && x.direction === 'owed_to_me').length,
  };
}

export function monthFacts(d: Data, month: string) {
  const f = monthFlows(d, month);
  return {
    месяц: month,
    доход_сом: som(f.income),
    доход_по_типам_сом: {
      активный: som(f.incomeByKind.active), предпринимательский: som(f.incomeByKind.business),
      пассивный: som(f.incomeByKind.passive), портфельный: som(f.incomeByKind.portfolio),
    },
    личные_расходы_сом: som(f.personalExpenses),
    отложено_в_сбережения_сом: som(f.saved),
    прибыль_бизнесов_сом: som(f.businessProfit),
    норма_сбережений_проц: pct(savingsRate(f)),
    расходы_по_категориям_сом: expensesByCategory(d, month),
  };
}

function expensesByCategory(d: Data, month: string): Record<string, number> {
  const out: Record<string, number> = {};
  const names = new Map(d.categories.map((c) => [c.id, c.name]));
  for (const t of d.txs) {
    if (t.type !== 'expense' || t.scope !== 'personal' || !t.date.startsWith(month)) continue;
    const k = names.get(t.categoryId) ?? 'Без категории';
    out[k] = (out[k] ?? 0) + som(toKgs(t.amount, t.currency, t.rate || d.settings.rate));
  }
  return out;
}

export function businessFacts(d: Data, month = monthKey()) {
  return d.businesses.filter((b) => b.status !== 'closed').map((b) => {
    if (isPassive(b)) {
      const p = passiveStats(d, b);
      return {
        id: b.id, название: b.name, деятельность: b.activity, участие: 'пассивное: вложил деньги, не управляю', с: b.startedAt,
        что_у_меня: b.holding === 'assets' ? 'своё имущество' : `доля${b.sharePct ? ` ${b.sharePct}%` : ''}`,
        как_платят: b.payout === 'rent' ? 'аренда (иджара)' : 'доля прибыли (мушарака)',
        вложено_сом: som(p.investedKgs), получено_всего_сом: som(p.receivedKgs), окупилось_проц: pct(p.payback),
        доход_в_год_проц: pct(p.yieldAnnual), окупится_через_мес: p.paybackLeftMonths == null ? null : Math.round(p.paybackLeftMonths),
        стоимость_сейчас_сом: som(p.valueKgs), итог_сом: som(p.totalReturnKgs),
        выплаты_12_мес_сом: p.history.map((h) => ({ месяц: h.month, выплата: som(h.amount) })),
      };
    }
    const s = businessStats(d, b, month);
    return {
      id: b.id, название: b.name, деятельность: b.activity, участие: 'активное: управляю', с: b.startedAt, вложено_сом: som(s.investedKgs),
      месяц: month, выручка_сом: som(s.month.revenue), расходы_сом: som(s.month.expenses), прибыль_сом: som(s.month.profit),
      маржа_проц: pct(s.margin), roi_годовой_проц: s.roiAnnual.need ? { нужно_дней_данных: s.roiAnnual.days } : pct(s.roiAnnual.value),
      окупаемость_мес: s.paybackMonths == null ? null : Math.round(s.paybackMonths),
      прибыль_6_мес_сом: s.history.map((h) => ({ месяц: h.month, прибыль: som(h.profit) })),
    };
  });
}

export function debtFacts(d: Data) {
  return d.debts.filter((x) => !x.closed).map((x, i) => ({
    контрагент: `Контрагент ${i + 1}`, направление: x.direction === 'i_owe' ? 'я должен' : 'мне должны',
    сумма: som(x.amount), остаток: som(debtRemaining(x, d.txs, d.settings.rate)), валюта: x.currency,
    на_что: x.scope === 'business' ? `бизнес ${d.businesses.find((b) => b.id === x.businessId)?.name ?? ''}`.trim() : 'личное',
    срок: x.dueDate ?? null, ежемесячный_платёж: !!x.monthly, проценты: 'нет (беспроцентный)',
  }));
}

export function previousMonth(today = isoDate()) {
  return addMonths(monthKey(new Date(today)), -1);
}
