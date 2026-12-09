import { z } from 'zod';
import { betaZodTool, betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { aiClient, explainError, AiUnavailable, FALLBACK_BETA } from './client';
import { businessFacts, debtFacts, monthFacts, summaryFacts } from './facts';
import { loadData } from '../db/repo';
import type { ChatMessage } from '../db/types';
import { summarize, type Data } from '../engine';

export const ADVISOR_RULES = `Ты — Финансист, личный финансовый советник владельца приложения Finance (Кыргызстан, сом и доллар).
Принципы:
- Исламские финансы: никакой рибы. Не предлагай кредиты под процент, депозиты с процентом, процентные облигации, рассрочку с переплатой. Допустимо: беспроцентный долг (кард хасан), партнёрство (мушарака, мудараба), халяль-инвестиции, сукук, золото, недвижимость, свой бизнес.
- Никогда не предлагай сокращать садаку.
- Своё жильё и машина «для жизни» входят в капитал, но это не инвестиции: они не приносят дохода, машина дешевеет. Не советуй продавать жильё, если об этом не спросили.
- Ты не считаешь сам. Все цифры бери только из инструментов приложения; если нужной цифры нет — скажи, каких данных не хватает. Если показатель возвращает «нужно_дней_данных», так и скажи.
- Отвечай по-русски, коротко, для телефона: «вывод → расчёт → риски → рекомендация». Без заголовков-разметки, 2–4 коротких абзаца. Суммы в формате «1 250 000 сом» или «$6 500».
- Ты не лицензированный консультант; не обещай доходность.`;

function tools(d: Data) {
  return [
    betaZodTool({
      name: 'get_summary',
      description: 'Все текущие показатели: капитал, рост, норма сбережений, подушка, ликвидность, долги, структура, пассив, садака, цель.',
      inputSchema: z.object({}),
      run: async () => JSON.stringify(summaryFacts(d)),
    }),
    betaZodTool({
      name: 'get_month',
      description: 'Доходы, расходы по категориям, отложенное и норма сбережений за месяц.',
      inputSchema: z.object({ month: z.string().describe('YYYY-MM') }),
      run: async ({ month }) => JSON.stringify(monthFacts(d, month)),
    }),
    betaZodTool({
      name: 'get_businesses',
      description: 'По каждому бизнесу: выручка, расходы, прибыль, маржа, годовой ROI, окупаемость, прибыль за 6 месяцев.',
      inputSchema: z.object({ month: z.string().nullable().describe('YYYY-MM или null для текущего') }),
      run: async ({ month }) => JSON.stringify(businessFacts(d, month ?? undefined)),
    }),
    betaZodTool({
      name: 'get_debts',
      description: 'Беспроцентные долги: направление, сумма, остаток, срок. Имена скрыты.',
      inputSchema: z.object({}),
      run: async () => JSON.stringify(debtFacts(d)),
    }),
    betaZodTool({
      name: 'calc_payback',
      description: 'Окупаемость вложения: сколько месяцев и годовая доходность при заданной ежемесячной прибыли. Используй для «посчитай вложение».',
      inputSchema: z.object({ invest_som: z.number(), monthly_profit_som: z.number() }),
      run: async ({ invest_som, monthly_profit_som }) => {
        if (invest_som <= 0 || monthly_profit_som <= 0) return JSON.stringify({ окупаемость_мес: null, причина: 'прибыль или вложение ≤ 0' });
        return JSON.stringify({
          окупаемость_мес: Math.round((invest_som / monthly_profit_som) * 10) / 10,
          доходность_годовая_проц: Math.round(((monthly_profit_som * 12) / invest_som) * 1000) / 10,
        });
      },
    }),
    betaZodTool({
      name: 'calc_after_spend',
      description: 'Как изменятся капитал, подушка и ликвидность, если потратить или вложить сумму из ликвидных личных денег.',
      inputSchema: z.object({ amount_som: z.number() }),
      run: async ({ amount_som }) => {
        const sm = summarize(d);
        const spend = Math.round(amount_som * 100);
        const liquidLeft = sm.capital.liquidPersonal - spend;
        const exp = sm.avg.need ? 0 : sm.avg.value.personalExpenses;
        return JSON.stringify({
          ликвидные_личные_сейчас_сом: Math.round(sm.capital.liquidPersonal / 100),
          ликвидные_личные_останется_сом: Math.round(liquidLeft / 100),
          подушка_станет_мес: exp > 0 ? Math.round((liquidLeft / exp) * 10) / 10 : { нужно_дней_данных: sm.avg.need ? sm.avg.days : 14 },
          ликвидность_станет_проц: sm.capital.net > 0 ? Math.round(((sm.capital.liquid - spend) / sm.capital.net) * 1000) / 10 : null,
          примечание: 'Если сумма вкладывается в актив/бизнес, чистый капитал не меняется; если тратится — уменьшается на сумму.',
        });
      },
    }),
  ];
}

export async function askAdvisor(history: ChatMessage[]): Promise<{ text: string; usedTools: boolean }> {
  try {
    const { client, model } = await aiClient();
    const d = await loadData();
    const messages = history
      .filter((m) => !m.error)
      .slice(-20)
      .map((m) => ({ role: m.role, content: m.text }));
    while (messages.length && messages[0].role !== 'user') messages.shift();
    let usedTools = false;
    const runner = client.beta.messages.toolRunner({
      model,
      max_tokens: 16000,
      system: ADVISOR_RULES,
      tools: tools(d).map((t) => ({ ...t, run: async (input: never) => { usedTools = true; return (t.run as (i: never) => Promise<string>)(input); } })),
      messages,
      output_config: { effort: 'medium' },
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
      max_iterations: 8,
      thread: false,
    });
    const final = await runner;
    if (final.stop_reason === 'refusal') throw new AiUnavailable('refusal', 'Финансист не может ответить на этот вопрос');
    const text = final.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('\n').trim();
    if (!text) throw new AiUnavailable('bad_output', 'Пустой ответ');
    return { text, usedTools };
  } catch (e) {
    throw explainError(e);
  }
}

const ReviewSchema = z.object({
  summary: z.string().describe('2–3 предложения: главный вывод месяца, сильное и слабое место'),
  actions: z.array(z.string()).describe('Ровно 3 конкретных действия на следующий месяц, каждое ≤ 120 символов'),
});

export async function generateReview(month: string): Promise<{ summary: string; actions: string[] }> {
  try {
    const { client, model } = await aiClient();
    const d = await loadData();
    const facts = { месяц: monthFacts(d, month), сейчас: summaryFacts(d), бизнесы: businessFacts(d, month), долги: debtFacts(d) };
    const msg = await client.beta.messages.parse({
      model,
      max_tokens: 8000,
      system: ADVISOR_RULES,
      messages: [{ role: 'user', content: `Сделай разбор месяца ${month} по этим цифрам приложения:\n${JSON.stringify(facts)}` }],
      output_config: { effort: 'medium', format: betaZodOutputFormat(ReviewSchema) },
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
    });
    if (msg.stop_reason === 'refusal') throw new AiUnavailable('refusal', 'Разбор не получился');
    if (!msg.parsed_output) throw new AiUnavailable('bad_output', 'Разбор не получился');
    return { summary: msg.parsed_output.summary, actions: msg.parsed_output.actions.slice(0, 3) };
  } catch (e) {
    throw explainError(e);
  }
}
