import { z } from 'zod';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { aiClient, anonymize, explainError, AiUnavailable, FALLBACK_BETA } from './client';
import type { Business, Category, Debt, Draft, Wallet } from '../db/types';
import { toMinor } from '../lib/money';
import { isoDate } from '../lib/dates';

const DraftSchema = z.object({
  type: z.enum(['expense', 'income', 'transfer', 'debt_take', 'debt_give', 'debt_repay', 'debt_collect']),
  amount: z.number().describe('Сумма в основных единицах валюты (сомы или доллары), без тыйынов, если их нет'),
  currency: z.enum(['KGS', 'USD']),
  categoryId: z.number().int().nullable().describe('id категории из списка или null'),
  scope: z.enum(['personal', 'business']),
  businessId: z.number().int().nullable().describe('id бизнеса из списка, если операция бизнеса'),
  incomeKind: z.enum(['active', 'business', 'passive', 'portfolio']).nullable().describe('только для личного дохода'),
  walletId: z.number().int().nullable().describe('id кошелька, если понятно из текста'),
  date: z.string().describe('YYYY-MM-DD'),
  note: z.string().describe('Короткое название операции, 1–4 слова, например «Кофейня — зерно»'),
  counterparty: z.string().nullable().describe('Кто контрагент по долгу, как в тексте'),
  confidence: z.number().describe('Уверенность 0..1'),
});

export interface ParseContext {
  categories: Category[];
  businesses: Business[];
  wallets: Wallet[];
  debts: Debt[];
}

function contextBlock(ctx: ParseContext): string {
  const cats = ctx.categories.filter((c) => !c.archived).map((c) => `${c.id}: ${c.name} (${c.kind === 'income' ? 'доход' : 'расход'}, ${c.scope === 'business' ? 'бизнес' : 'личное'})`).join('\n');
  const biz = ctx.businesses.filter((b) => b.status !== 'closed').map((b) => `${b.id}: ${b.name} — ${b.activity}`).join('\n') || 'нет';
  const wal = ctx.wallets.filter((w) => !w.archived).map((w) => `${w.id}: ${w.name} (${w.currency}, ${w.scope === 'business' ? 'бизнес' : 'личное'})`).join('\n');
  return `Сегодня ${isoDate()}.\nКатегории:\n${cats}\n\nБизнесы:\n${biz}\n\nКошельки:\n${wal}`;
}

const SYSTEM = `Ты разбираешь одну финансовую операцию владельца из Кыргызстана в черновик.
Правила:
- Валюта по умолчанию KGS (сом). «$», «долл», «usd» — USD.
- «к» после числа = тысяча («22к» = 22000).
- Операция бизнеса — если упомянут бизнес из списка или его деятельность (зерно для кофейни → бизнес «Кофейня», расход, категория закупок).
- Выручка бизнеса — income со scope business. Личный доход: зарплата — active, аренда квартиры и доли — passive, дивиденды/акции/сукук — portfolio, прибыль бизнеса, полученная лично, — business.
- Перевод между своими счетами или «отложил в сбережения» — transfer, это не доход и не расход.
- Долги только беспроцентные: взял в долг — debt_take, дал в долг — debt_give, вернул свой долг — debt_repay, мне вернули — debt_collect.
- Дата: «вчера», «позавчера», дни недели — относительно сегодняшней даты. Если не сказано — сегодня.
- Если чего-то нет в тексте или чеке, ставь null; не выдумывай. Сумму с чека бери «ИТОГО».`;

function toDraft(p: z.infer<typeof DraftSchema>, restore: (s: string | null | undefined) => string | undefined, ctx: ParseContext): Draft {
  const catOk = p.categoryId != null && ctx.categories.some((c) => c.id === p.categoryId);
  const bizOk = p.businessId != null && ctx.businesses.some((b) => b.id === p.businessId);
  const walOk = p.walletId != null && ctx.wallets.some((w) => w.id === p.walletId);
  return {
    type: p.type,
    amount: p.amount > 0 ? toMinor(p.amount) : undefined,
    currency: p.currency,
    categoryId: catOk ? p.categoryId! : undefined,
    scope: bizOk ? 'business' : p.scope === 'business' && ctx.businesses.length === 1 ? 'business' : 'personal',
    businessId: bizOk ? p.businessId! : p.scope === 'business' && ctx.businesses.length === 1 ? ctx.businesses[0].id : undefined,
    incomeKind: p.incomeKind ?? undefined,
    walletId: walOk ? p.walletId! : undefined,
    date: /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : isoDate(),
    note: restore(p.note),
    counterparty: restore(p.counterparty),
    confidence: Math.max(0, Math.min(1, p.confidence)),
  };
}

async function run(content: Parameters<typeof callParse>[1], ctx: ParseContext, restore: (s: string | null | undefined) => string | undefined): Promise<Draft> {
  try {
    const msg = await callParse(ctx, content);
    if (msg.stop_reason === 'refusal') throw new AiUnavailable('refusal', 'Финансист не смог разобрать эту операцию');
    if (!msg.parsed_output) throw new AiUnavailable('bad_output', 'Не удалось разобрать — заполните вручную');
    return toDraft(msg.parsed_output, restore, ctx);
  } catch (e) {
    throw explainError(e);
  }
}

async function callParse(ctx: ParseContext, content: string | Array<{ type: 'image'; source: { type: 'base64'; media_type: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'; data: string } } | { type: 'text'; text: string }>) {
  const { client, model } = await aiClient();
  return client.beta.messages.parse({
    model,
    max_tokens: 4000,
    system: `${SYSTEM}\n\n${contextBlock(ctx)}`,
    messages: [{ role: 'user', content }],
    output_config: { effort: 'low', format: betaZodOutputFormat(DraftSchema) },
    betas: [FALLBACK_BETA],
    fallbacks: 'default',
  });
}

export async function parseText(text: string, ctx: ParseContext): Promise<Draft> {
  const a = anonymize(text, ctx.debts.map((d) => d.counterparty));
  return run(`Операция: ${a.text}`, ctx, a.restore);
}

export async function parseReceipt(dataUrl: string, ctx: ParseContext): Promise<Draft> {
  const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(dataUrl);
  if (!m) throw new AiUnavailable('bad_output', 'Неподдерживаемый формат фото');
  return run([
    { type: 'image', source: { type: 'base64', media_type: m[1] as 'image/jpeg', data: m[2] } },
    { type: 'text', text: 'Это фото чека. Разбери его в одну операцию расхода. Если чек не читается, поставь amount 0 и confidence 0.' },
  ], ctx, (s) => s ?? undefined);
}
