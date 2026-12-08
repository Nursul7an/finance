import Anthropic from '@anthropic-ai/sdk';
import { getSettings } from '../db/repo';

/** Серверный запасной вариант на случай отказа модели (включён по умолчанию) */
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

export class AiUnavailable extends Error {
  constructor(public reason: 'no_key' | 'offline' | 'auth' | 'rate' | 'refusal' | 'bad_output' | 'other', message: string) {
    super(message);
  }
}

export async function aiClient(): Promise<{ client: Anthropic; model: string }> {
  const s = await getSettings();
  if (!s.apiKey) throw new AiUnavailable('no_key', 'Добавьте ключ Claude API в Настройках');
  if (typeof navigator !== 'undefined' && !navigator.onLine) throw new AiUnavailable('offline', 'Нет сети');
  // Ключ принадлежит владельцу и хранится только на его iPhone, поэтому вызов из браузера допустим.
  const client = new Anthropic({ apiKey: s.apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
  return { client, model: s.model || 'claude-opus-5-5' };
}

export function explainError(e: unknown): AiUnavailable {
  if (e instanceof AiUnavailable) return e;
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
    return new AiUnavailable('auth', 'Ключ API не работает — проверьте его в Настройках');
  }
  if (e instanceof Anthropic.RateLimitError) return new AiUnavailable('rate', 'Слишком много запросов, попробуйте через минуту');
  if (e instanceof Anthropic.APIConnectionError) return new AiUnavailable('offline', 'Нет связи с Claude API');
  if (e instanceof Anthropic.BadRequestError) return new AiUnavailable('other', `Запрос отклонён: ${e.message}`);
  if (e instanceof Anthropic.APIError) {
    return e.status === 529 || e.status === 503
      ? new AiUnavailable('rate', 'Сервис перегружен, попробуйте позже')
      : new AiUnavailable('other', `Ошибка Claude API (${e.status ?? '—'})`);
  }
  return new AiUnavailable('other', e instanceof Error ? e.message : 'Неизвестная ошибка');
}

/** Имена контрагентов не уходят в LLM: заменяем на «Контрагент N» и возвращаем обратно */
export function anonymize(text: string, names: string[]): { text: string; restore: (s: string | null | undefined) => string | undefined } {
  const map: [string, string][] = [];
  let out = text;
  const uniq = [...new Set(names.map((n) => n.trim()).filter((n) => n.length >= 2))].sort((a, b) => b.length - a.length);
  uniq.forEach((name, i) => {
    const token = `Контрагент ${i + 1}`;
    // учитываем падежные окончания: «Азамат», «Азамату», «Азамата»
    const stem = name.length > 4 ? name.slice(0, -1) : name;
    const re = new RegExp(`${escapeRe(stem)}[а-яёa-z]{0,3}`, 'giu');
    if (re.test(out)) {
      out = out.replace(re, token);
      map.push([token, name]);
    }
  });
  return {
    text: out,
    restore: (s) => {
      if (s == null) return undefined;
      let r = s;
      for (const [token, name] of map) r = r.split(token).join(name);
      return r;
    },
  };
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
