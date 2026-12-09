import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { capital, goalProgress, type Data } from '../engine';
import { KV, Hidden, TopBar } from '../ui/components';
import { usePrivacy } from '../ui/privacy';
import { useData } from '../ui/useData';
import { DEFAULT_GOAL } from '../db/db';
import { saveGoal, saveSettings, takeSnapshot } from '../db/repo';
import { fmtDec, fmtMoney, fmtNum, parseAmountInput } from '../lib/money';
import { isoDate } from '../lib/dates';

export default function GoalScreen() {
  const d = useData();
  if (!d) return null;
  return <GoalForm d={d} />;
}

function GoalForm({ d }: { d: Data }) {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const onboarding = params.get('onboarding') === '1';
  const goal = d.goal ?? DEFAULT_GOAL;
  const thisYear = new Date().getFullYear();
  const [target, setTarget] = useState(fmtNum(goal.targetUsd).replace(/ /g, ' '));
  const [year, setYear] = useState(goal.year);
  const years = [...new Set([thisYear + 2, thisYear + 4, thisYear + 6, thisYear + 9, goal.year])].sort();
  const targetUsd = parseAmountInput(target) ?? 0;
  const today = isoDate();
  const c = useMemo(() => capital(d), [d]);
  const g = useMemo(() => goalProgress(c.net - c.personalUse, { ...goal, targetUsd, year }, d.settings, d.snapshots, today, c.personalUse), [c.net, c.personalUse, goal, targetUsd, year, d.settings, d.snapshots, today]);

  async function save() {
    if (targetUsd <= 0) return;
    await saveGoal({ ...goal, targetUsd, year });
    if (!d.settings.steps.goal) await saveSettings({ steps: { ...d.settings.steps, goal: true } });
    await takeSnapshot();
    if (onboarding) nav('/'); else nav(-1);
  }

  return (
    <div className="screen">
      <TopBar title="Цель капитала" back />
      <main className="content">
        <label className="field"><span>Хочу капитал, $</span>
          <input className="input big num" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
        </label>
        <div className="field"><span className="label">К какому году</span>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${years.length}, 1fr)`, gap: 8 }}>
            {years.map((y) => <button key={y} className="chip" style={{ minHeight: 48, borderRadius: 14 }} aria-pressed={y === year} onClick={() => setYear(y)}>{y}</button>)}
          </div>
        </div>
        <PathChart currentUsd={g.currentUsd} targetUsd={targetUsd} months={g.monthsLeft} pace={g.paceUsdPerMonth.need ? null : g.paceUsdPerMonth.value} />
        <section className="card" style={{ gap: 0, paddingTop: 4, paddingBottom: 4 }}>
          <KV k={c.personalUse > 0 ? 'Сейчас, без жилья и машины' : 'Сейчас'} v={<Hidden dots="••• $">{fmtMoney(g.currentUsd, 'USD')}</Hidden>} />
          <KV k="Откладывать в месяц" v={<Hidden dots="••• $">{fmtMoney(g.monthlyNeedUsd, 'USD')}</Hidden>} />
          <KV k="Нужна доходность после инфляции" v={g.requiredReturn == null ? '—' : <Hidden dots="••% в год">{`${fmtDec(g.requiredReturn * 100)}%/год`}</Hidden>} />
          <KV k="При текущем темпе цель будет в" v={g.paceUsdPerMonth.need ? <span className="muted" style={{ fontWeight: 600, fontSize: 13 }}>нужно {g.paceUsdPerMonth.days} дн.</span> : g.etaYear ? <span className="acc">{g.etaYear}</span> : <span className="muted">капитал не растёт</span>} />
        </section>
        <p className="caption">«Нужна доходность» — если не откладывать, а только вкладывать текущий капитал. Капитал считается в долларах по курсу {fmtDec(d.settings.rate / 10_000, 2)}. Инфляция учтена: {fmtDec(d.settings.inflation * 100)}% в год. Своё жильё и машина (имущество с отметкой «для жизни») в цель не входят — они остаются в общем капитале. Расчёт приложения, не ИИ.</p>
      </main>
      <div className="bottom-actions"><button className="btn" disabled={targetUsd <= 0} onClick={save}>Сохранить цель</button></div>
    </div>
  );
}

function PathChart({ currentUsd, targetUsd, months, pace }: { currentUsd: number; targetUsd: number; months: number; pace: number | null }) {
  const { shown } = usePrivacy();
  const W = 320, H = 150, pad = 8;
  const paceEnd = pace == null ? null : currentUsd + pace * months;
  const max = Math.max(targetUsd, paceEnd ?? 0, currentUsd, 1);
  const y = (v: number) => H - pad - (Math.max(0, v) / max) * (H - pad * 2);
  return (
    <section className="card">
      <div className="label">Путь к цели</div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="План и текущий темп">
        {shown ? (
          <>
            <line x1={pad} y1={y(currentUsd)} x2={W - pad} y2={y(targetUsd)} stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
            {paceEnd != null && <line x1={pad} y1={y(currentUsd)} x2={W - pad} y2={y(paceEnd)} stroke="var(--text-muted)" strokeWidth="2.5" strokeDasharray="7 7" />}
            <circle cx={W - pad} cy={y(targetUsd)} r="5" fill="var(--accent)" />
            <circle cx={pad} cy={y(currentUsd)} r="4" fill="var(--text)" />
          </>
        ) : (
          <>
            <line x1={pad} y1={H - 30} x2={W - pad} y2={30} stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
            <line x1={pad} y1={H - 30} x2={W - pad} y2={60} stroke="var(--text-muted)" strokeWidth="2.5" strokeDasharray="7 7" />
          </>
        )}
      </svg>
      <div className="legend">
        <span><i style={{ background: 'var(--accent)', height: 3, width: 16, verticalAlign: 'middle' }} />План</span>
        <span><i style={{ background: 'var(--text-muted)', height: 3, width: 16, verticalAlign: 'middle' }} />Текущий темп{pace == null ? ' — нужно больше данных' : ''}</span>
      </div>
    </section>
  );
}

