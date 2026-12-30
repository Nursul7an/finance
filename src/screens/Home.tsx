import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { alerts, capitalParts, cushionStatus, passiveStatus, savingsStatus, summarize, type Alert } from '../engine';
import { EyeButton, Hidden, Money, Mountains, Pct, ProgressBar, Skeleton, TabBar } from '../ui/components';
import { IconChevron, IconGear, IconSpark, IconCheck } from '../ui/icons';
import { usePrivacy } from '../ui/privacy';
import { useData } from '../ui/useData';
import { lookups, txView } from '../lib/txview';
import { fmtDec, fmtMoney } from '../lib/money';
import { fmtDate, isoDate } from '../lib/dates';
import { zakat } from '../engine/zakat';
import { lastTxCreated, saveSettings } from '../db/repo';
import { db } from '../db/db';
import { useLiveQuery } from 'dexie-react-hooks';
import type { Data } from '../engine';
import { useWide } from '../ui/Sidebar';
import { SyncBanner } from '../ui/SyncBanner';
import { UpdateBanner } from '../ui/UpdateCard';
import { PartsBar, PartRows } from './Capital';

export default function Home() {
  const d = useData();
  if (!d) return <HomeLoading />;
  if (!d.settings.onboarded) return <Onboarding d={d} />;
  return <HomeReady d={d} />;
}

function Header() {
  const wide = useWide();
  return (
    <header className="topbar">
      <h1>{wide ? 'Капитал' : 'Finance'}</h1>
      <div className="actions">
        {!wide && <Link className="icon-btn" to="/settings" aria-label="Настройки"><IconGear /></Link>}
        <EyeButton />
      </div>
    </header>
  );
}

function HomeReady({ d }: { d: Data }) {
  const { toggle } = usePrivacy();
  const wide = useWide();
  const today = isoDate();
  const s = useMemo(() => summarize(d, today), [d, today]);
  const l = useMemo(() => lookups(d), [d]);
  const recent = useMemo(() => [...d.txs].sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt)).slice(0, wide ? 10 : 3), [d.txs, wide]);
  const zk = useMemo(() => zakat(d, today), [d, today]);
  const tip = useDailyAlert(d);
  const review = useLiveQuery(() => db.reviews.orderBy('month').last(), []);
  const target = d.goal?.savingsRateTarget ?? 0.7;
  const sv = savingsStatus(s.savingsRate, target);
  const cu = cushionStatus(s.cushion);
  const pa = passiveStatus(s.passiveToTarget);
  const growth = s.growthYear.need ? s.growthMonth : s.growthYear;
  const growthLabel = !growth.need && growth.value.days >= 360 ? 'за год' : !growth.need ? `за ${growth.value.days} дн.` : '';

  return (
    <div className="screen with-tabs wide" style={{ position: 'relative' }}>
      <Mountains />
      <Header />
      <main className="content dash" style={{ position: 'relative' }}>
        <UpdateBanner />
        <SyncBanner />
        <div className="col">
        <button onClick={toggle} style={{ textAlign: 'left', background: 'none', border: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="label">Чистый капитал</span>
          <span className="hero"><Money v={s.capital.net} bare /> <span className="cur">сом</span></span>
          <span className="num muted" style={{ fontSize: 15 }}>
            ≈ <Money v={s.netUsd} cur="USD" bare /> $ ·{' '}
            {growth.need
              ? <span>рост: нужно {growth.days} дн. данных</span>
              : <><span className={growth.value.value >= 0 ? 'pos' : 'neg'}><Hidden>{(growth.value.value >= 0 ? '+' : '−') + fmtDec(Math.abs(growth.value.value * 100)) + '%'}</Hidden></span> реальный рост {growthLabel}</>}
          </span>
        </button>

        {d.goal && s.goal && (
          <Link className="card" to="/goal" aria-label="Цель капитала, открыть">
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
              <span className="label">Цель капитала</span>
              <span style={{ fontWeight: 700 }}><Money v={d.goal.targetUsd} cur="USD" bare /> $</span>
            </div>
            <ProgressBar ratio={s.goal.progress} />
            <div className="num muted" style={{ fontSize: 13 }}>Пройдено <Pct v={s.goal.progress} digits={0} /> · срок {d.goal.year}{s.capital.personalUse > 0 ? ' · без жилья и машины' : ''}</div>
          </Link>
        )}

        <section className="tiles">
          <Link className="tile" to="/review">
            <span className="k">Сбережения</span>
            <span className="v"><Pct v={s.savingsRate} digits={0} /></span>
            <span className={`s tone-${sv.tone}`}>{sv.label}</span>
          </Link>
          <Link className="tile" to="/review">
            <span className="k">Подушка</span>
            <span className="v">{s.cushion.need ? <span className="muted" style={{ fontSize: 14 }}>—</span> : <Hidden>{fmtDec(s.cushion.value)} мес</Hidden>}</span>
            <span className={`s tone-${cu.tone}`}>{cu.label}</span>
          </Link>
          <Link className="tile" to="/review">
            <span className="k">Пассив</span>
            <span className="v">{s.passiveToTarget.need ? <span className="muted" style={{ fontSize: 14 }}>—</span> : <Pct v={s.passiveToTarget.value} digits={0} />}</span>
            <span className={`s ${s.passiveToTarget.need ? 'tone-neutral' : 'muted'}`}>{s.passiveToTarget.need ? pa.label : `от ${fmtMoney(d.goal?.passiveTargetUsd ?? 200000, 'USD')}`}</span>
          </Link>
        </section>

        <section className="list">
          <div className="section-title" style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Последние операции</span>
            {d.txs.length > recent.length && <Link to="/operations" style={{ fontSize: 13, textDecoration: 'none' }}>Все</Link>}
          </div>
          {recent.length === 0 && <p className="muted" style={{ margin: '8px 0' }}>Пока нет операций. Нажмите «+», чтобы внести первую.</p>}
          {recent.map((t) => {
            const v = txView(t, l);
            return (
              <Link key={t.id} className="row" to={`/tx/${t.id}`}>
                <div className="tag">{v.tag}</div>
                <div className="main"><span className="name">{v.title}</span><span className="sub">{v.sub}</span></div>
                <span className={`amt ${v.tone === 'pos' ? 'pos' : v.tone === 'acc' ? 'acc' : ''}`}><Money v={v.sign * t.amount || t.amount} cur={t.currency} sign={v.sign !== 0} bare={t.currency === 'KGS'} /></span>
              </Link>
            );
          })}
        </section>
        </div>

        <div className="col">
        {tip ? (
          <div className={`note ${tip.kind === 'alert' ? 'warn' : ''}`}>
            <IconSpark size={20} style={{ color: tip.kind === 'alert' ? 'var(--accent)' : 'var(--positive)', flex: 'none', marginTop: 1 }} />
            <Link to={tip.to} style={{ color: 'inherit', textDecoration: 'none', flex: 1 }}>Финансист: {tip.text}</Link>
            {tip.dismiss && <button className="x" aria-label="Скрыть" onClick={tip.dismiss}>✕</button>}
          </div>
        ) : review?.actions?.find((a) => !a.done) ? (
          <Link className="note" to={`/review/${review.month}`}>
            <IconSpark size={20} style={{ color: 'var(--positive)', flex: 'none', marginTop: 1 }} />
            <span>Финансист: {review.actions.find((a) => !a.done)!.text}</span>
          </Link>
        ) : null}

        <Link className="card" to="/debts" aria-label="Долги, открыть">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="label">Долги</span>
            <IconChevron className="chev" />
          </div>
          {s.capital.liabilities > 0 || s.capital.receivables > 0 ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
              <span><span className="caption" style={{ display: 'block' }}>Я должен</span><b className="num acc"><Money v={s.capital.liabilities} bare /> сом</b></span>
              <span style={{ textAlign: 'right' }}><span className="caption" style={{ display: 'block' }}>Мне должны</span><b className="num pos"><Money v={s.capital.receivables} bare /> сом</b></span>
            </div>
          ) : <span className="muted" style={{ fontSize: 14 }}>Открытых долгов нет</span>}
        </Link>

        <Link className="card" to="/zakat" aria-label="Садака и зекет, открыть">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="label">Садака и зекет</span>
            <IconChevron className="chev" />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
            <span><span className="caption" style={{ display: 'block' }}>Садака, месяц</span><b className="num"><Pct v={s.sadaqa.ratio} digits={0} /></b></span>
            <span style={{ textAlign: 'right' }}><span className="caption" style={{ display: 'block' }}>{zk.owed > 0 ? 'Зекет, осталось' : zk.hawlEnd ? `Зекет к ${fmtDate(zk.hawlEnd)}` : 'Зекет'}</span>
              <b className="num acc">{zk.owed > 0 ? <><Money v={zk.owed} bare /> сом</> : zk.nisab == null ? 'рассчитать' : <><Money v={zk.amount} bare /> сом</>}</b></span>
          </div>
        </Link>

        <Link className="card" to="/capital" aria-label="Из чего капитал, открыть">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="label">Из чего капитал</span>
            <IconChevron className="chev" />
          </div>
          <PartsBar parts={capitalParts(s.capital)} />
          <PartRows parts={capitalParts(s.capital)} compact />
          {s.capital.liabilities > 0 && <div className="kv" style={{ minHeight: 40 }}><span className="k" style={{ paddingLeft: 20 }}>Долги</span><span className="v"><Money v={-s.capital.liabilities} bare /><span className="caption" style={{ minWidth: 34 }} /></span></div>}
        </Link>
        </div>
      </main>
      <TabBar />
    </div>
  );
}

type Tip = { kind: 'alert'; text: string; to: string; dismiss?: () => void };

/** Не больше одного предупреждения в день, показывается при открытии */
function useDailyAlert(d: Data): Tip | null {
  const [tip, setTip] = useState<Tip | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const today = isoDate();
      const meta = (await db.meta.get('alert'))?.value as { date: string; id: string; dismissed?: boolean } | undefined;
      const list: Alert[] = alerts(d, today, await lastTxCreated());
      let a: Alert | undefined;
      if (meta?.date === today) {
        if (meta.dismissed) return;
        a = list.find((x) => x.id === meta.id);
      } else {
        const seen = ((await db.meta.get('alerts-seen'))?.value as string[] | undefined) ?? [];
        a = list.find((x) => !seen.includes(x.id));
        if (a) {
          await db.meta.put({ key: 'alert', value: { date: today, id: a.id } });
          await db.meta.put({ key: 'alerts-seen', value: [...seen.slice(-200), a.id] });
          await saveSettings({ lastAlertDate: today });
        }
      }
      if (!cancelled && a) {
        const id = a.id;
        setTip({
          kind: 'alert', text: a.text, to: a.to,
          dismiss: () => { setTip(null); db.meta.put({ key: 'alert', value: { date: today, id, dismissed: true } }); },
        });
      }
    })();
    return () => { cancelled = true; };
    // пересчитываем при открытии экрана, а не на каждое изменение
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return tip;
}

function HomeLoading() {
  return (
    <div className="screen with-tabs" aria-busy="true">
      <Header />
      <main className="content">
        <Skeleton w={120} h={14} />
        <Skeleton w={240} h={40} />
        <Skeleton w={200} h={14} />
        <div className="card"><Skeleton w="60%" h={14} /><Skeleton h={8} /><Skeleton w="40%" h={12} /></div>
        <div className="tiles">{[0, 1, 2].map((i) => <div key={i} className="tile"><Skeleton w="70%" h={10} /><Skeleton w="50%" h={18} /></div>)}</div>
        {[0, 1, 2].map((i) => <div key={i} style={{ display: 'flex', gap: 12, alignItems: 'center' }}><Skeleton w={36} h={36} r={12} /><div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}><Skeleton w="60%" h={14} /><Skeleton w="40%" h={10} /></div></div>)}
      </main>
      <TabBar />
    </div>
  );
}

const STEPS = [
  { key: 'goal', title: 'Цель капитала', sub: 'Сумма и срок, в $', to: '/goal?onboarding=1', cta: 'Указать цель капитала' },
  { key: 'wallets', title: 'Счета и имущество', sub: 'Деньги, жильё, машина, земля', to: '/wallets?onboarding=1', cta: 'Добавить счета и имущество' },
  { key: 'sadaqa', title: 'Садака в месяц', sub: 'Фиксированная сумма', to: '/sadaqa?onboarding=1', cta: 'Указать садаку' },
  { key: 'business', title: 'Ваш бизнес', sub: 'Необязательно — можно позже', to: '/business/new?onboarding=1', cta: 'Добавить бизнес' },
] as const;

function Onboarding({ d }: { d: Data }) {
  const nav = useNavigate();
  const steps = d.settings.steps;
  const next = STEPS.find((s) => !steps[s.key]);
  const finish = async () => saveSettings({ onboarded: true, steps: { ...steps, business: true } });
  return (
    <div className="screen with-tabs">
      <Header />
      <main className="content">
        <UpdateBanner />
        <SyncBanner fresh />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="label">Чистый капитал</span>
          <span className="hero" style={{ color: 'var(--border)' }}>— <span style={{ color: 'var(--border)' }}>сом</span></span>
        </div>
        <div className="card">
          <div style={{ fontWeight: 800, fontSize: 20 }}>Начнём с четырёх шагов</div>
          <div className="muted">Около 3 минут. После этого Финансист посчитает капитал, подушку и путь к цели.</div>
        </div>
        <div className="list">
          {STEPS.map((s, i) => {
            const done = steps[s.key];
            return (
              <Link key={s.key} className="row" to={s.to} style={{ minHeight: 60 }}>
                <div className={`stepnum ${done ? 'done' : next?.key === s.key ? 'next' : ''}`}>{done ? <IconCheck /> : i + 1}</div>
                <div className="main"><span className="name" style={{ fontSize: 17 }}>{s.title}</span><span className="sub" style={{ fontSize: 13 }}>{s.sub}</span></div>
                <IconChevron className="chev" />
              </Link>
            );
          })}
        </div>
      </main>
      <div className="bottom-actions" style={{ bottom: 'calc(76px + var(--safe-bottom))' }}>
        {next ? (
          <>
            <button className="btn" onClick={() => nav(next.to)}>{next.cta}</button>
            {next.key === 'business' && <button className="btn ghost small" onClick={finish}>Пропустить и начать</button>}
          </>
        ) : (
          <button className="btn" onClick={finish}>Начать</button>
        )}
      </div>
      <TabBar />
    </div>
  );
}
