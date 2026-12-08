import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { TabBar } from '../ui/components';
import { IconCloudOff, IconSend, IconSpark } from '../ui/icons';
import { useData, useOnline } from '../ui/useData';
import { db } from '../db/db';
import { saveSettings, getSettings } from '../db/repo';
import { monthFlows, sadaqaFact, savingsRate, structureShares, capital } from '../engine';
import { addMonths, monthGen, monthKey } from '../lib/dates';
import { usePrivacy } from '../ui/privacy';
import { fmtPct } from '../lib/money';
import type { ChatMessage } from '../db/types';

const SUGGESTIONS = ['Как ускорить цель?', 'Хватает ли подушки?', 'Посчитай вложение', 'Где я теряю деньги?'];

let inflight = false;

/** Отвечает на последний вопрос без ответа (в том числе заданный без сети) */
async function answerPending() {
  if (inflight || !navigator.onLine) return;
  const all = await db.chat.orderBy('createdAt').toArray();
  const last = all[all.length - 1];
  if (!last || last.role !== 'user') return;
  inflight = true;
  try {
    const s = await getSettings();
    const { askAdvisor } = await import('../ai/advisor');
    const { text, usedTools } = await askAdvisor(all);
    let body = text;
    if (!s.disclaimerShown) {
      body += '\n\nЭто не лицензированная финансовая консультация: решения остаются за вами.';
      await saveSettings({ disclaimerShown: true });
    }
    await db.chat.add({ role: 'assistant', text: body, createdAt: new Date().toISOString(), engineNumbers: usedTools });
  } catch (e) {
    const reason = (e as { reason?: string }).reason;
    if (reason !== 'offline') await db.chat.add({ role: 'assistant', text: (e as Error).message, createdAt: new Date().toISOString(), error: true });
  } finally {
    inflight = false;
  }
}

export default function Advisor() {
  const d = useData();
  const online = useOnline();
  const { shown } = usePrivacy();
  const messages = useLiveQuery(() => db.chat.orderBy('createdAt').toArray(), []);
  const prev = addMonths(monthKey(), -1);
  const review = useLiveQuery(() => db.reviews.get(prev), [prev]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [messages?.length, thinking]);
  useEffect(() => {
    if (!online) return;
    const last = messages?.[messages.length - 1];
    if (last?.role === 'user' && !inflight) {
      setThinking(true);
      answerPending().finally(() => setThinking(false));
    }
  }, [online, messages]);

  async function send(text: string) {
    const q = text.trim();
    if (!q) return;
    setInput('');
    await db.chat.add({ role: 'user', text: q, createdAt: new Date().toISOString() });
  }

  const noKey = d && !d.settings.apiKey;
  const pending = messages && messages.length > 0 && messages[messages.length - 1].role === 'user';
  const pm = d ? monthFlows(d, prev) : null;
  const sr = pm ? savingsRate(pm) : null;
  const sq = d ? sadaqaFact(d, prev) : null;
  const st = d ? structureShares(capital(d)) : null;
  const hide = (s: string) => (shown ? s : '••');

  return (
    <div className="screen with-tabs" style={{ paddingBottom: 'calc(150px + var(--safe-bottom))' }}>
      <header className="topbar" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 14 }}>
        <div className="tag lg" style={{ background: 'var(--positive-surface)', color: 'var(--positive)', width: 44, height: 44, borderRadius: 14 }}><IconSpark /></div>
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 800, fontSize: 22 }}>Финансист</div>
          <div className="caption" style={{ fontSize: 13 }}>Считает движок, советует ИИ · без рибы</div>
        </div>
      </header>
      <main className="content">
        {!online && (
          <div className="note warn"><IconCloudOff size={20} style={{ flex: 'none' }} /><span>Нет сети. Вопрос сохранится, Финансист ответит, когда сеть вернётся. Цифры в «Капитале» доступны.</span></div>
        )}
        {noKey && <Link className="note warn" to="/settings">Чтобы Финансист отвечал, добавьте ключ Claude API в Настройках →</Link>}

        {d && pm && pm.income + pm.personalExpenses > 0 && (
          <section className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 800, fontSize: 18 }}>Разбор {monthGen(prev)}</div>
              {!review?.summary && <span className="badge">Новый</span>}
            </div>
            <div className="kv" style={{ minHeight: 34, border: 0 }}><span className="k">Норма сбережений</span><span className="v pos">{sr == null ? '—' : hide(fmtPct(sr, 0))} · цель {fmtPct(d.goal?.savingsRateTarget ?? 0.7, 0)}</span></div>
            <div className="kv" style={{ minHeight: 34, border: 0 }}><span className="k">Садака план / факт</span><span className="v">{sq?.ratio == null ? 'не задана' : `${hide(fmtPct(Math.min(sq.ratio, 9.99), 0))} · ${sq.ratio >= 1 ? 'выполнено' : 'не полностью'}`}</span></div>
            <div className="kv" style={{ minHeight: 34, border: 0 }}><span className="k">Структура капитала</span><span className="v acc">{st ? hide(`${Math.round(st.business * 100)}/${Math.round(st.savings * 100)}/${Math.round(st.investments * 100)}/${Math.round(st.liquidity * 100)}`) : '—'}</span></div>
            <Link className="link" to={`/review/${prev}`}>Открыть разбор целиком</Link>
          </section>
        )}

        {messages?.length === 0 && (
          <div className="bubble ai">Спросите о своих деньгах: хватает ли подушки, потянете ли вложение, как быстрее дойти до цели. Я беру цифры из приложения и советую без рибы.</div>
        )}
        {messages?.map((m: ChatMessage) => (
          <div key={m.id} className={`bubble ${m.role === 'user' ? 'user' : 'ai'} ${m.error ? 'err' : ''}`}>
            {m.text}
            {m.role === 'assistant' && m.engineNumbers && <div className="caption" style={{ marginTop: 8 }}>Цифры: расчёт приложения, не ИИ</div>}
          </div>
        ))}
        {(thinking || (pending && online && !noKey)) && <div className="bubble ai" aria-live="polite"><span className="muted">Финансист считает…</span></div>}
        {pending && !online && <div className="caption" style={{ alignSelf: 'flex-end' }}>Ждёт сети</div>}

        {!pending && (
          <div className="chips">
            {SUGGESTIONS.map((s) => <button key={s} className="chip" style={{ fontWeight: 600, minHeight: 44 }} onClick={() => send(s)}>{s}</button>)}
          </div>
        )}
        <div ref={endRef} />
      </main>
      <form className="composer" style={{ position: 'fixed', left: '50%', transform: 'translateX(-50%)', width: '100%', maxWidth: 430 }}
        onSubmit={(e) => { e.preventDefault(); send(input); }}>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Спросите о деньгах…" aria-label="Вопрос Финансисту" enterKeyHint="send" />
        <button type="submit" aria-label="Отправить" disabled={!input.trim()}><IconSend /></button>
      </form>
      <TabBar />
    </div>
  );
}
