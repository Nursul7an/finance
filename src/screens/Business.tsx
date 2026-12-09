import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { businessStats, debtRemaining, flows, monthRange, type Data } from '../engine';
import { Bars, Money, MetricView, Pct, Segmented, TabBar, TopBar, KV, Hidden, useToast } from '../ui/components';
import { IconChevron, IconPlus, IconBriefcase } from '../ui/icons';
import { useData } from '../ui/useData';
import { abbr } from '../lib/txview';
import { addMonths, monthKey, monthName, monthShort } from '../lib/dates';
import { fmtDec, parseAmountInput, toKgs, fmtNum } from '../lib/money';
import { db } from '../db/db';
import { saveSettings } from '../db/repo';
import type { Business, Currency } from '../db/types';

const MONTHS_GEN_FULL = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const since = (b: Business) => `с ${MONTHS_GEN_FULL[Number(b.startedAt.slice(5, 7)) - 1]} ${b.startedAt.slice(0, 4)}`;

export default function BusinessList() {
  const d = useData();
  const month = monthKey();
  const active = d?.businesses.filter((b) => b.status !== 'closed') ?? [];
  const stats = useMemo(() => (d ? active.map((b) => ({ b, s: businessStats(d, b, month) })) : []), [d, month]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = stats.reduce((s, x) => s + x.s.month.profit, 0);
  return (
    <div className="screen with-tabs">
      <TopBar title="Бизнес" />
      <main className="content">
        {d && active.length === 0 ? (
          <>
            <div className="card" style={{ alignItems: 'flex-start', gap: 12 }}>
              <div className="tag lg"><IconBriefcase /></div>
              <div style={{ fontWeight: 800, fontSize: 20 }}>Добавьте свой бизнес</div>
              <div className="muted">Название, вид деятельности и сколько вложено. Операции с пометкой «Бизнес» покажут выручку, маржу, ROI и окупаемость.</div>
              <Link className="btn" to="/business/new">Добавить бизнес</Link>
            </div>
            <p className="caption">Ничего не задано заранее: вы сами создаёте бизнесы, и их можно закрыть или изменить.</p>
          </>
        ) : (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="label">Прибыль всех бизнесов, {monthName(month)}</span>
              <span className="hero" style={{ fontSize: 34 }}><Money v={total} bare /> <span className="cur">сом</span></span>
            </div>
            {stats.map(({ b, s }) => (
              <Link key={b.id} className="card" to={`/business/${b.id}`} style={{ gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div className="tag lg">{abbr(b.name)}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: 18 }}>{b.name}</div>
                    <div className="caption" style={{ fontSize: 13 }}>{b.activity} · с {b.startedAt.slice(0, 4)}</div>
                  </div>
                  <IconChevron className="chev" />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                  <div><div className="label">Прибыль</div><div style={{ fontWeight: 800, fontSize: 17 }}><Money v={s.month.profit} bare /></div></div>
                  <div><div className="label">Маржа</div><div style={{ fontWeight: 800, fontSize: 17 }} className={s.margin != null && s.margin >= 0.15 ? 'pos' : 'acc'}><Pct v={s.margin} digits={0} /></div></div>
                  <div><div className="label">ROI в год</div><div style={{ fontWeight: 800, fontSize: 17 }}><MetricView m={s.roiAnnual} render={(v) => <Pct v={v} digits={0} />} /></div></div>
                </div>
                <Bars values={s.history.map((h) => h.profit)} />
              </Link>
            ))}
            <Link className="dashed" to="/business/new"><IconPlus style={{ color: 'var(--accent)' }} />Добавить бизнес</Link>
          </>
        )}
      </main>
      <TabBar />
    </div>
  );
}

type Period = 'month' | 'quarter' | 'year';

export function BusinessDetail() {
  const d = useData();
  const { id } = useParams();
  const [period, setPeriod] = useState<Period>('month');
  const b = d?.businesses.find((x) => x.id === Number(id));
  if (!d) return null;
  if (!b) return <div className="screen"><TopBar title="Бизнес" back /><main className="content"><p className="muted">Бизнес не найден.</p></main></div>;
  return <Detail d={d} b={b} period={period} setPeriod={setPeriod} />;
}

function Detail({ d, b, period, setPeriod }: { d: Data; b: Business; period: Period; setPeriod: (p: Period) => void }) {
  const nav = useNavigate();
  const month = monthKey();
  const s = useMemo(() => businessStats(d, b, month), [d, b, month]);
  const from = period === 'month' ? monthRange(month)[0] : period === 'quarter' ? monthRange(addMonths(month, -2))[0] : monthRange(addMonths(month, -11))[0];
  const own = { ...d, txs: d.txs.filter((t) => t.businessId === b.id && t.scope === 'business') };
  const f = flows(own, from, monthRange(month)[1]).business.get(b.id!) ?? { revenue: 0, expenses: 0, profit: 0, byCategory: new Map() };
  const cats = [...f.byCategory.entries()].sort((a, c) => c[1] - a[1]);
  const margin = f.revenue > 0 ? f.profit / f.revenue : null;
  const catName = (cid?: number) => d.categories.find((c) => c.id === cid)?.name ?? 'Без категории';
  const payback = s.paybackMonths;
  return (
    <div className="screen">
      <TopBar title={b.name} back="/business" />
      <main className="content">
        <p className="muted" style={{ margin: 0 }}>{b.activity} · {since(b)} · вложено <Money v={toKgs(b.invested, b.currency, d.settings.rate)} /></p>
        <Segmented<Period> value={period} onChange={setPeriod} label="Период"
          options={[{ value: 'month', label: monthName(month)[0].toUpperCase() + monthName(month).slice(1) }, { value: 'quarter', label: 'Квартал' }, { value: 'year', label: 'Год' }]} />
        <section className="tiles">
          <div className="tile"><span className="k">Маржа</span><span className={`v ${margin != null && margin >= 0.15 ? 'pos' : ''}`}><Pct v={margin} digits={0} /></span></div>
          <div className="tile"><span className="k">ROI в год</span><span className="v"><MetricView m={s.roiAnnual} render={(v) => <Pct v={v} digits={0} />} /></span></div>
          <div className="tile"><span className="k">Окупаемость</span><span className="v">{payback == null ? '—' : <Hidden>{payback >= 12 ? `~${fmtDec(payback / 12)} г.` : `~${Math.round(payback)} мес`}</Hidden>}</span></div>
        </section>
        <section className="card" style={{ gap: 0, paddingTop: 4, paddingBottom: 4 }}>
          <KV k="Выручка" v={<Money v={f.revenue} bare />} />
          {cats.map(([cid, v]) => <KV key={String(cid)} k={catName(cid)} v={<Money v={-v} bare />} />)}
          {cats.length === 0 && <KV k="Расходы" v={<Money v={0} bare />} />}
          <KV k="Прибыль" v={<span className={f.profit >= 0 ? 'pos' : 'neg'}><Money v={f.profit} bare /></span>} />
        </section>
        <Bars values={s.history.map((h) => h.profit)} labels={s.history.map((h) => monthShort(h.month))} />
        {(() => {
          const own = d.debts.filter((x) => !x.closed && x.scope === 'business' && x.businessId === b.id);
          if (!own.length) return null;
          const owe = own.filter((x) => x.direction === 'i_owe').reduce((s, x) => s + toKgs(debtRemaining(x, d.txs, d.settings.rate), x.currency, d.settings.rate), 0);
          const owed = own.filter((x) => x.direction === 'owed_to_me').reduce((s, x) => s + toKgs(debtRemaining(x, d.txs, d.settings.rate), x.currency, d.settings.rate), 0);
          return (
            <section className="card" style={{ gap: 0, paddingTop: 4, paddingBottom: 4 }}>
              {owe > 0 && <KV k="Долги бизнеса" v={<Money v={-owe} bare />} to="/debts" />}
              {owed > 0 && <KV k="Бизнесу должны" v={<Money v={owed} bare />} to="/debts" />}
            </section>
          );
        })()}
        {f.revenue === 0 && f.expenses === 0 && <p className="caption">Операций бизнеса за период нет. Добавьте выручку и расходы с пометкой «Бизнес · {b.name}».</p>}
      </main>
      <div className="bottom-actions">
        <div className="btn-row">
          <button className="btn" onClick={() => nav(`/add?type=expense&biz=${b.id}`)}>+ Операция</button>
          <button className="btn ghost" onClick={() => nav(`/business/${b.id}/edit`)}>Изменить</button>
        </div>
      </div>
    </div>
  );
}

export function BusinessForm() {
  const d = useData();
  const { id } = useParams();
  const [params] = useSearchParams();
  const onboarding = params.get('onboarding') === '1';
  const existing = d?.businesses.find((x) => x.id === Number(id));
  if (!d) return null;
  if (id && !existing) return null;
  return <BizForm key={existing?.id ?? 'new'} existing={existing} onboarding={onboarding} d={d} />;
}

function BizForm({ existing, onboarding, d }: { existing?: Business; onboarding: boolean; d: Data }) {
  const nav = useNavigate();
  const [toast, showToast] = useToast();
  const [name, setName] = useState(existing?.name ?? '');
  const [activity, setActivity] = useState(existing?.activity ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [startedAt, setStartedAt] = useState(existing?.startedAt ?? monthKey());
  const [currency, setCurrency] = useState<Currency>(existing?.currency ?? 'KGS');
  const [invested, setInvested] = useState(existing ? fmtNum(existing.invested).replace(/ /g, ' ') : '');
  const [cash, setCash] = useState('');
  const [status, setStatus] = useState<Business['status']>(existing?.status ?? 'active');
  const inv = invested.trim() ? parseAmountInput(invested) : 0;
  const valid = name.trim() && activity.trim() && inv != null && /^\d{4}-\d{2}$/.test(startedAt);

  async function save() {
    if (!valid) return;
    const data = { name: name.trim(), activity: activity.trim(), description: description.trim() || undefined, startedAt, currency, invested: inv ?? 0, status };
    if (existing) await db.businesses.update(existing.id!, data);
    else {
      const bid = (await db.businesses.add({ ...data, createdAt: new Date().toISOString() } as Business)) as number;
      const c = cash.trim() ? parseAmountInput(cash) : null;
      await db.wallets.add({ name: `Касса · ${data.name}`, kind: 'cash', currency, scope: 'business', businessId: bid, structure: 'business', liquid: false, opening: c ?? 0, createdAt: new Date().toISOString() });
    }
    if (onboarding) {
      await saveSettings({ steps: { ...d.settings.steps, business: true } });
      nav('/');
    } else nav(existing ? `/business/${existing.id}` : '/business');
  }

  async function remove() {
    if (!existing) return;
    const used = d.txs.some((t) => t.businessId === existing.id);
    if (used) { showToast('Есть операции — бизнес можно закрыть, но не удалить'); return; }
    if (!confirm(`Удалить «${existing.name}»?`)) return;
    await db.wallets.where('businessId').equals(existing.id!).delete();
    await db.businesses.delete(existing.id!);
    nav('/business');
  }

  return (
    <div className="screen">
      <TopBar title={existing ? 'Изменить бизнес' : 'Новый бизнес'} back eye={false} />
      <main className="content">
        <label className="field"><span>Название</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Кофейня" /></label>
        <label className="field"><span>Вид деятельности</span><input className="input" value={activity} onChange={(e) => setActivity(e.target.value)} placeholder="Общепит" /></label>
        <label className="field"><span>Описание</span><textarea className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="необязательно" /></label>
        <label className="field"><span>Работает с</span><input className="input" type="month" value={startedAt} onChange={(e) => setStartedAt(e.target.value)} style={{ colorScheme: 'dark' }} /></label>
        <Segmented<Currency> value={currency} onChange={setCurrency} label="Валюта" options={[{ value: 'KGS', label: 'Сом' }, { value: 'USD', label: 'Доллар' }]} />
        <label className="field"><span>Всего вложено, {currency === 'KGS' ? 'сом' : '$'}</span><input className="input" inputMode="decimal" value={invested} onChange={(e) => setInvested(e.target.value)} placeholder="0" /></label>
        {!existing && <label className="field"><span>Сейчас в кассе бизнеса, {currency === 'KGS' ? 'сом' : '$'}</span><input className="input" inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} placeholder="0" /></label>}
        {!existing && <p className="caption">Для бизнеса создастся счёт «Касса». Оборудование и помещение добавьте в «Активы» с пометкой бизнеса.</p>}
        {existing && (
          <Segmented<Business['status']> value={status} onChange={setStatus} label="Статус"
            options={[{ value: 'active', label: 'Работает' }, { value: 'paused', label: 'Пауза' }, { value: 'closed', label: 'Закрыт' }]} />
        )}
        {existing && <button className="btn danger small" onClick={remove}>Удалить</button>}
      </main>
      <div className="bottom-actions"><button className="btn" disabled={!valid} onClick={save}>Сохранить</button></div>
      {toast}
    </div>
  );
}
