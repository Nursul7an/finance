import { useMemo, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  capital, cushionMonths, avgMonthly, debtLoad, debtStatus, cushionStatus, liquidityRatio, liquidityStatus, monthFlows, monthRange,
  passiveStatus, passiveToTarget, realGrowthValue, sadaqaFact, sadaqaStatus, savingsRate, savingsStatus, structureShares, STRUCTURE, type Data,
} from '../engine';
import { Hidden, Money, Pct, TopBar, useToast } from '../ui/components';
import { IconChevron, IconSpark, IconCheck } from '../ui/icons';
import { useData, useOnline } from '../ui/useData';
import { db } from '../db/db';
import { usePrivacy } from '../ui/privacy';
import { addMonths, daysBetween, isoDate, monthGen, monthKey, monthPrep, addDays } from '../lib/dates';
import { fmtDec, fmtMoney, fmtPct } from '../lib/money';
import type { StructureClass } from '../db/types';

const S_LABEL: Record<StructureClass, string> = { business: 'Бизнес', savings: 'Сбережения', investments: 'Инвестиции', liquidity: 'Ликвидность' };
const S_COLOR: Record<StructureClass, string> = { business: 'var(--accent)', savings: 'var(--positive)', investments: 'var(--chart-4)', liquidity: 'var(--text-muted)' };

export function ReviewLatest() {
  return <Navigate to={`/review/${addMonths(monthKey(), -1)}`} replace />;
}

export default function Review() {
  const d = useData();
  const { month = addMonths(monthKey(), -1) } = useParams();
  if (!d) return null;
  return <ReviewBody d={d} month={month} />;
}

function ReviewBody({ d, month }: { d: Data; month: string }) {
  const online = useOnline();
  const [toast, showToast] = useToast();
  const [busy, setBusy] = useState(false);
  const review = useLiveQuery(() => db.reviews.get(month), [month]);
  const today = isoDate();
  const [from, to] = monthRange(month);
  const end = to < today ? to : today;

  const m = useMemo(() => {
    const f = monthFlows(d, month);
    // капитал за месяц: снимки в начале и в конце месяца
    const snaps = [...d.snapshots].sort((a, b) => (a.date < b.date ? -1 : 1));
    const start = [...snaps].reverse().find((s) => s.date <= from) ?? snaps.find((s) => s.date >= from && s.date <= end);
    const fin = [...snaps].reverse().find((s) => s.date <= addDays(to, 1) && s.date >= from);
    const c = capital(d);
    const endCap = fin && fin.date !== start?.date ? fin.capital : month === monthKey() ? c.net : null;
    const days = start ? daysBetween(start.date, fin && fin.date !== start.date ? fin.date : end) : 0;
    const delta = start && endCap != null && days >= 1 ? endCap - start.capital : null;
    const growth = start && endCap != null && days >= 20 ? realGrowthValue(start.capital, endCap, days, d.settings.inflation) : null;
    const avg = avgMonthly(d, end);
    return {
      f, delta, growth, c,
      sr: savingsRate(f), liq: liquidityRatio(c), dl: debtLoad(c), cushion: cushionMonths(c, avg),
      passive: passiveToTarget(avg, d.goal, d.settings.rate), sadaqa: sadaqaFact(d, month), structure: structureShares(c),
    };
  }, [d, month, from, to, end]);

  async function generate() {
    setBusy(true);
    try {
      const { generateReview } = await import('../ai/advisor');
      const r = await generateReview(month);
      await db.reviews.put({ month, createdAt: new Date().toISOString(), summary: r.summary, actions: r.actions.map((text) => ({ text, done: false })) });
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const target = d.goal?.savingsRateTarget ?? 0.7;
  const plan = d.goal?.structure ?? { business: 60, savings: 15, investments: 15, liquidity: 10 };
  const kinds = [
    ['Активный', m.f.incomeByKind.active, 'var(--text-muted)'],
    ['Предприним.', Math.max(0, m.f.incomeByKind.business), 'var(--accent)'],
    ['Пассивный', m.f.incomeByKind.passive, 'var(--positive)'],
    ['Портфельный', m.f.incomeByKind.portfolio, 'var(--chart-4)'],
  ] as const;
  const kindTotal = kinds.reduce((s, k) => s + k[1], 0);
  const openDebts = d.debts.filter((x) => !x.closed);
  const rows: { k: string; hint: string; v: React.ReactNode; st: { label: string; tone: string } }[] = [
    { k: 'Норма сбережений', hint: `цель ${fmtPct(target, 0)}`, v: <Pct v={m.sr} digits={0} />, st: savingsStatus(m.sr, target) },
    { k: 'Ликвидность', hint: 'норма ≥ 10%', v: <Pct v={m.liq} digits={0} />, st: liquidityStatus(m.liq) },
    { k: 'Подушка', hint: 'норма 3–6 мес', v: m.cushion.need ? '—' : <Hidden>{fmtDec(m.cushion.value)} мес</Hidden>, st: cushionStatus(m.cushion) },
    { k: 'Долговая нагрузка', hint: 'норма ≤ 30% капитала', v: <Pct v={m.dl} digits={0} />, st: debtStatus(m.dl) },
    { k: 'Пассив покрывает', hint: `цель ${fmtMoney(d.goal?.passiveTargetUsd ?? 200000, 'USD')}/мес`, v: m.passive.need ? '—' : <Pct v={m.passive.value} digits={0} />, st: passiveStatus(m.passive) },
    { k: 'Садака', hint: 'план в месяц', v: <Pct v={m.sadaqa.ratio} digits={0} />, st: sadaqaStatus(m.sadaqa.ratio) },
  ];

  return (
    <div className="screen">
      <TopBar title={`Разбор ${monthGen(month)}`} back />
      <main className="content">
        {review?.summary ? (
          <div className="note"><IconSpark size={20} style={{ color: 'var(--positive)', flex: 'none', marginTop: 1 }} /><span style={{ fontSize: 15 }}>{review.summary}</span></div>
        ) : (
          <div className="card">
            <div className="muted">Цифры ниже посчитаны приложением. {online ? 'Финансист может объяснить их и предложить 3 действия.' : 'Без сети доступны только цифры.'}</div>
            {online && <button className="btn small" disabled={busy || !d.settings.apiKey} onClick={generate}>{busy ? 'Финансист пишет…' : d.settings.apiKey ? 'Сделать разбор' : 'Нужен ключ API в Настройках'}</button>}
          </div>
        )}

        <div>
          <div className="label">Капитал за месяц</div>
          <div className="display" style={{ marginTop: 4 }}>{m.delta == null ? <span className="muted" style={{ fontSize: 17 }}>посчитается, когда наберётся снимок капитала на начало месяца</span> : <><Money v={m.delta} sign bare /> <span className="muted" style={{ fontSize: 18 }}>сом</span></>}</div>
          {m.growth != null && <div className={m.growth >= 0 ? 'pos' : 'neg'} style={{ fontSize: 15, marginTop: 4 }}>реальный рост <Hidden>{(m.growth >= 0 ? '+' : '−') + fmtDec(Math.abs(m.growth * 100))}%</Hidden> за месяц</div>}
        </div>

        <section className="card" style={{ gap: 0 }}>
          <div className="label" style={{ paddingBottom: 6 }}>Показатели</div>
          {rows.map((r) => (
            <div key={r.k} className="kv" style={{ minHeight: 56 }}>
              <span style={{ display: 'flex', flexDirection: 'column' }}><span style={{ fontSize: 16 }}>{r.k}</span><span className="caption">{r.hint}</span></span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span style={{ fontWeight: 800, fontSize: 16 }}>{r.v}</span>
                <span className={`tone-${r.st.tone}`} style={{ fontSize: 12, fontWeight: 700, minWidth: 64, textAlign: 'right' }}>{r.st.label}</span>
              </span>
            </div>
          ))}
        </section>

        <section className="card">
          <div className="label">Структура капитала</div>
          <div className="caption" style={{ fontSize: 13 }}>План {STRUCTURE.map((k) => plan[k]).join('/')}</div>
          <div className="stack">{STRUCTURE.map((k) => <div key={k} style={{ width: `${plan[k]}%`, background: S_COLOR[k] }} />)}</div>
          <div className="caption" style={{ fontSize: 13 }}>Факт <Hidden>{m.structure ? STRUCTURE.map((k) => Math.round(m.structure![k] * 100)).join('/') : '—'}</Hidden>{m.c.personalUse > 0 && <> · без жилья и машины для жизни (<Money v={m.c.personalUse} />)</>}</div>
          <StackBar shares={m.structure} />
          <div className="legend">{STRUCTURE.map((k) => <span key={k}><i style={{ background: S_COLOR[k] }} />{S_LABEL[k]}</span>)}</div>
        </section>

        <section className="card">
          <div className="label">Доход по типам</div>
          {kindTotal > 0 ? (
            <>
              <StackBar shares={Object.fromEntries(kinds.map(([l, v]) => [l, v / kindTotal]))} colors={Object.fromEntries(kinds.map(([l, , c]) => [l, c]))} />
              <div className="legend">{kinds.map(([l, v, c]) => <span key={l}><i style={{ background: c }} />{l} <Pct v={v / kindTotal} digits={0} /></span>)}</div>
            </>
          ) : <div className="muted">Доходов за месяц нет.</div>}
        </section>

        {review?.actions?.length ? (
          <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontWeight: 800, fontSize: 18 }}>Что сделать в {monthPrep(addMonths(month, 1))}</div>
            {review.actions.map((a, i) => (
              <button key={i} className="row" style={{ alignItems: 'flex-start', border: 0, minHeight: 0, gap: 12 }}
                onClick={() => db.reviews.update(month, { actions: review.actions.map((x, j) => (j === i ? { ...x, done: !x.done } : x)) })}>
                <span className="stepnum" style={{ width: 26, height: 26, fontSize: 13, ...(a.done ? { background: 'var(--positive-surface)', borderColor: 'var(--positive)', color: 'var(--positive)' } : { borderColor: 'transparent', background: 'var(--surface)', color: 'var(--accent)' }) }}>{a.done ? <IconCheck size={14} /> : i + 1}</span>
                <span style={{ fontSize: 15, textDecoration: a.done ? 'line-through' : 'none', color: a.done ? 'var(--text-muted)' : 'inherit' }}>{a.text}</span>
              </button>
            ))}
          </section>
        ) : null}

        <Link className="kv" to="/debts" style={{ borderTop: '1px solid var(--line)', minHeight: 56 }}>
          <span style={{ fontWeight: 700 }}>Долги: {openDebts.length} беспроцентных{m.dl != null ? <>, нагрузка <Pct v={m.dl} digits={0} /></> : ''}</span>
          <IconChevron className="chev" />
        </Link>
        <p className="caption">Все цифры считает приложение. Финансист (ИИ) только объясняет и советует.</p>
      </main>
      {toast}
    </div>
  );
}

function StackBar({ shares, colors }: { shares: Record<string, number> | null; colors?: Record<string, string> }) {
  const hidden = !useShown();
  if (!shares) return <div className="stack" style={{ background: 'var(--line)' }} />;
  const entries = Object.entries(shares).filter(([, v]) => v > 0);
  return (
    <div className="stack">
      {entries.map(([k, v]) => <div key={k} style={{ width: hidden ? `${100 / entries.length}%` : `${v * 100}%`, background: hidden ? 'var(--chart-neutral)' : colors?.[k] ?? S_COLOR[k as StructureClass] }} />)}
    </div>
  );
}

function useShown() { return usePrivacy().shown; }
