import { useMemo, useState } from 'react';
import { Link, NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { capital, debtLoad, debtRemaining, type Data } from '../engine';
import { Money, Pct, ProgressBar, Segmented, TopBar, KV, Missing } from '../ui/components';
import { IconInfo } from '../ui/icons';
import { DebtPurpose, ownerFields, ownerLabel, ownerOf } from '../ui/DebtPurpose';
import { useWide } from '../ui/Sidebar';
import { useData } from '../ui/useData';
import { db } from '../db/db';
import { debtLeft, deleteDebt, settleDebt, takeSnapshot } from '../db/repo';
import { lookups, txView } from '../lib/txview';
import { daysBetween, fmtDate, isoDate } from '../lib/dates';
import { parseAmountInput, toKgs, fmtNum } from '../lib/money';
import type { Currency, Debt } from '../db/types';

type Dir = 'i_owe' | 'owed_to_me';

/** Срок словами: просрочен, сегодня, через N дней */
function due(v: Debt): { text: string; late: boolean; soon: boolean } | null {
  if (!v.dueDate) return null;
  const left = daysBetween(isoDate(), v.dueDate);
  if (v.closed) return { text: `срок ${fmtDate(v.dueDate)}`, late: false, soon: false };
  if (left < 0) return { text: `просрочен на ${-left} дн.`, late: true, soon: false };
  return { text: `до ${fmtDate(v.dueDate)}${left === 0 ? ' · сегодня' : ` · ${left} дн.`}`, late: false, soon: left <= 7 };
}

export default function Debts() {
  const d = useData();
  const [dir, setDir] = useState<Dir>('i_owe');
  const [showClosed, setShowClosed] = useState(false);
  const [use, setUse] = useState<'all' | 'personal' | 'business'>('all');
  if (!d) return null;
  const rate = d.settings.rate;
  const open = (x: Dir) => d.debts.filter((v) => !v.closed && v.direction === x);
  const list = d.debts.filter((v) => v.direction === dir && (showClosed ? v.closed : !v.closed) && (use === 'all' || (v.scope === 'business') === (use === 'business')))
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || b.createdAt.localeCompare(a.createdAt));
  const sum = (x: Dir) => open(x).reduce((s, v) => s + toKgs(debtRemaining(v, d.txs, rate), v.currency, rate), 0);
  const total = sum(dir);
  const load = debtLoad(capital(d));
  const bizTotal = open(dir).filter((v) => v.scope === 'business').reduce((s, v) => s + toKgs(debtRemaining(v, d.txs, rate), v.currency, rate), 0);
  return (
    <div className="screen">
      <TopBar title="Долги" back />
      <main className="content">
        <section className="tiles" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
          <button className="tile" onClick={() => setDir('i_owe')}><span className="k">Я должен</span><span className="v acc"><Money v={sum('i_owe')} bare /> сом</span></button>
          <button className="tile" onClick={() => setDir('owed_to_me')}><span className="k">Мне должны</span><span className="v pos"><Money v={sum('owed_to_me')} bare /> сом</span></button>
        </section>
        <Segmented<Dir> value={dir} onChange={setDir} label="Направление"
          options={[{ value: 'i_owe', label: `Я должен · ${open('i_owe').length}` }, { value: 'owed_to_me', label: `Мне должны · ${open('owed_to_me').length}` }]} />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <div style={{ fontSize: 14 }}>
            <div><span className="muted">Личное</span> <b><Money v={total - bizTotal} /></b></div>
            <div><span className="muted">Бизнес</span> <b><Money v={bizTotal} /></b></div>
          </div>
          {dir === 'i_owe' && <div style={{ textAlign: 'right' }}><div className="caption" style={{ fontSize: 13 }}>Нагрузка</div><div className={load != null && load > 0.3 ? 'acc' : 'pos'} style={{ fontWeight: 800, fontSize: 20 }}><Pct v={load} digits={0} /> капитала</div></div>}
        </div>
        <div className="chips" role="group" aria-label={dir === 'i_owe' ? 'На что взят долг' : 'Чьи деньги'}>
          {([['all', 'Все'], ['personal', 'Личное'], ['business', 'Бизнес']] as const).map(([k, t]) => <button key={k} className="chip" aria-pressed={use === k} onClick={() => setUse(k)}>{t}</button>)}
        </div>
        {list.map((v) => {
          const rem = debtRemaining(v, d.txs, rate);
          const ratio = v.amount > 0 ? 1 - rem / v.amount : 0;
          const when = due(v);
          return (
            <NavLink key={v.id} className="card" to={`/debts/${v.id}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontWeight: 800, fontSize: 18 }}>{v.counterparty}</div>
                {when?.late ? <span className="badge">просрочен</span> : when?.soon ? <span className="badge stale">скоро срок</span> : v.closed ? <span className="badge outline">закрыт</span> : null}
              </div>
              <div className="caption" style={{ fontSize: 13 }}>{[ownerLabel(v, d.businesses), v.purpose, v.monthly ? 'платёж каждый месяц' : null].filter(Boolean).join(' · ')}</div>
              <div className={when?.late ? 'acc' : 'caption'} style={{ fontSize: 13, fontWeight: when?.late ? 700 : undefined }}>{dir === 'i_owe' ? 'Взял' : 'Дал'} <Money v={v.amount} cur={v.currency} /> · {fmtDate(v.createdAt.slice(0, 10))} · {when?.text ?? 'без срока'}</div>
              <ProgressBar ratio={ratio} />
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="muted">Возвращено <Pct v={ratio} digits={0} /></span>
                <span style={{ fontWeight: 700 }}>Осталось <Money v={rem} cur={v.currency} /></span>
              </div>
            </NavLink>
          );
        })}
        {list.length === 0 && <p className="muted">{use !== 'all' ? 'В этой группе долгов нет.' : showClosed ? 'Закрытых долгов нет.' : dir === 'i_owe' ? 'Вы никому не должны.' : 'Вам никто не должен.'}</p>}
        <Link className="link" style={{ fontSize: 14 }} to={`/debts/new?dir=${dir}`}>Записать старый долг — счета не изменятся</Link>
        <button className="link" style={{ fontSize: 14 }} onClick={() => setShowClosed(!showClosed)}>{showClosed ? 'Показать открытые' : 'Показать закрытые'}</button>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }} className="soft">
          <IconInfo size={20} style={{ color: 'var(--positive)', flex: 'none', marginTop: 1 }} />
          <span style={{ fontSize: 14 }}>Только беспроцентные долги (кард хасан). Банковские кредиты с процентами не ведутся.</span>
        </div>
      </main>
      <div className="bottom-actions"><Link className="btn" to={`/add?type=${dir === 'i_owe' ? 'debt_take' : 'debt_give'}`}>{dir === 'i_owe' ? 'Взял в долг' : 'Дал в долг'}</Link></div>
    </div>
  );
}

export function DebtDetail() {
  const d = useData();
  const { id } = useParams();
  const nav = useNavigate();
  const debt = d?.debts.find((x) => x.id === Number(id));
  const wide = useWide();
  const l = useMemo(() => (d ? lookups(d) : null), [d]);
  if (!d || !l) return null;
  if (!debt) return <div className="screen"><TopBar title="Долг" back /><main className="content"><p className="muted">Долг не найден.</p></main></div>;
  const rem = debtRemaining(debt, d.txs, d.settings.rate);
  const history = d.txs.filter((t) => t.debtId === debt.id).sort((a, b) => b.date.localeCompare(a.date));
  const repayType = debt.direction === 'i_owe' ? 'debt_repay' : 'debt_collect';
  return (
    <div className="screen">
      <TopBar title={debt.counterparty} back={!wide} />
      <main className="content">
        <section className="card" style={{ gap: 0, paddingTop: 4, paddingBottom: 4 }}>
          <KV k="Направление" v={debt.direction === 'i_owe' ? 'Я должен' : 'Мне должны'} />
          <KV k="Сумма" v={<Money v={debt.amount} cur={debt.currency} />} />
          <KV k="Осталось" v={<Money v={rem} cur={debt.currency} />} />
          <KV k="Возвращено" v={<Money v={debt.amount - rem} cur={debt.currency} />} />
          <KV k={debt.direction === 'i_owe' ? 'Когда взял' : 'Когда дал'} v={fmtDate(debt.createdAt.slice(0, 10))} />
          <KV k="Срок" v={<span className={due(debt)?.late ? 'acc' : ''}>{due(debt)?.text ?? 'без срока'}</span>} />
          <KV k={debt.direction === 'i_owe' ? 'Кто дал' : 'Кому дал'} v={debt.counterparty} />
          <KV k={debt.direction === 'i_owe' ? 'На что' : 'Чьи деньги'} v={ownerLabel(debt, d.businesses)} />
          {debt.purpose && <KV k={debt.direction === 'i_owe' ? 'На что именно' : 'Заметка'} v={debt.purpose} />}
          <KV k="Проценты" v={<span className="pos">нет</span>} />
        </section>
        <ProgressBar ratio={debt.amount > 0 ? 1 - rem / debt.amount : 0} />
        <div className="section-title">История</div>
        <div className="list">
          {history.map((t) => { const v = txView(t, l); return (
            <Link key={t.id} className="row" to={`/tx/${t.id}`}>
              <div className="main"><span className="name">{v.title}</span><span className="sub">{fmtDate(t.date)}</span></div>
              <span className="amt"><Money v={t.amount} cur={t.currency} /></span>
            </Link>); })}
          {history.length === 0 && <p className="muted">Движений денег по этому долгу ещё не было.</p>}
        </div>
        <div className="btn-row">
          <Link className="btn ghost small" to={`/debts/${debt.id}/edit`}>Изменить</Link>
          <button className="btn ghost small" onClick={async () => {
            if (!debt.closed && rem > 0 && !confirm(debt.direction === 'i_owe' ? 'Долг ещё не возвращён полностью. Закрыть — если вам простили остаток. Закрыть?' : 'Вам вернули не всё. Закрыть — если вы прощаете остаток. Закрыть?')) return;
            await db.debts.update(debt.id!, { closed: !debt.closed });
            await takeSnapshot();
          }}>{debt.closed ? 'Открыть снова' : 'Закрыть долг'}</button>
        </div>
      </main>
      {!debt.closed && <div className="bottom-actions"><button className="btn" onClick={() => nav(`/add?type=${repayType}&debt=${debt.id}`)}>{debt.direction === 'i_owe' ? 'Внести возврат' : 'Мне вернули часть'}</button></div>}
    </div>
  );
}

export function DebtForm() {
  const d = useData();
  const { id } = useParams();
  if (!d) return null;
  const existing = d.debts.find((x) => x.id === Number(id));
  if (id && !existing) return null;
  return <DebtFormBody d={d} existing={existing} />;
}

function DebtFormBody({ d, existing }: { d: Data; existing?: Debt }) {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [direction, setDirection] = useState<Dir>(existing?.direction ?? (params.get('dir') as Dir) ?? 'i_owe');
  const [counterparty, setCounterparty] = useState(existing?.counterparty ?? '');
  const [purpose, setPurpose] = useState(existing?.purpose ?? '');
  const [amount, setAmount] = useState(existing ? fmtNum(existing.amount).replace(/ /g, ' ') : '');
  const [currency, setCurrency] = useState<Currency>(existing?.currency ?? 'KGS');
  const [dueDate, setDueDate] = useState(existing?.dueDate ?? '');
  const [monthly, setMonthly] = useState(existing?.monthly ?? false);
  const [owner, setOwner] = useState<string | null>(existing ? ownerOf(existing) : params.get('biz') ? `b${params.get('biz')}` : null);
  const ownerValue = owner ?? (direction === 'owed_to_me' ? 'personal' : null);
  const ops = existing ? d.txs.filter((t) => t.debtId === existing.id) : [];
  const opening = ops.find((t) => t.type === 'debt_take' || t.type === 'debt_give');
  const a = parseAmountInput(amount);
  const valid = counterparty.trim() && a && a > 0 && ownerValue != null;
  const missing = !counterparty.trim() ? 'Укажите, кто дал или кому дали' : !amount.trim() ? 'Введите сумму' : !a ? 'Сумма не распознана — пишите цифрами, например 15000' : ownerValue == null ? 'Выберите, на что долг: личное или бизнес' : null;

  async function save() {
    if (!valid || ownerValue == null) return;
    const data = {
      direction, counterparty: counterparty.trim(), purpose: purpose.trim() || undefined, amount: a!, currency, dueDate: dueDate || undefined, monthly,
      ...ownerFields(ownerValue),
    };
    if (existing) {
      const before = await debtLeft(existing.id!);
      await db.debts.update(existing.id!, data);
      await settleDebt(existing.id!, before);
    } else await db.debts.add({ ...data, createdAt: isoDate() } as Debt);
    await takeSnapshot();
    nav(-1);
  }
  async function remove() {
    if (!existing || !confirm(ops.length ? `Удалить долг и его операции (${ops.length})? Остатки счетов станут такими, как будто долга не было. Если долг просто возвращён — его надо закрыть, а не удалять.` : 'Удалить долг?')) return;
    await deleteDebt(existing.id!);
    await takeSnapshot();
    nav('/debts');
  }

  return (
    <div className="screen">
      <TopBar title={existing ? 'Изменить долг' : 'Новый долг'} back eye={false} />
      <main className="content">
        {ops.length === 0 && <Segmented<Dir> value={direction} onChange={setDirection} label="Направление" options={[{ value: 'i_owe', label: 'Я должен' }, { value: 'owed_to_me', label: 'Мне должны' }]} />}
        <label className="field"><span>{direction === 'i_owe' ? 'Кто дал в долг' : 'Кому я дал'}</span><input className="input" value={counterparty} onChange={(e) => setCounterparty(e.target.value)} placeholder="Имя" /></label>
        <DebtPurpose title={direction === 'i_owe' ? 'На что взяли деньги' : 'Чьи деньги дали'} value={ownerValue} onChange={setOwner} businesses={d.businesses} detail={purpose} onDetail={setPurpose} />
        {ops.length === 0 && <Segmented<Currency> value={currency} onChange={setCurrency} label="Валюта" options={[{ value: 'KGS', label: 'Сом' }, { value: 'USD', label: 'Доллар' }]} />}
        {opening ? <p className="caption">Сумма: <Money v={existing!.amount} cur={existing!.currency} />. Деньги прошли по счёту, поэтому сумма меняется в <Link to={`/tx/${opening.id}`}>самой операции</Link> — вместе с остатком счёта.</p>
          : <label className="field"><span>Сумма долга</span><input className="input big" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" /></label>}
        <label className="field"><span>Вернуть до</span><input className="input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} style={{ colorScheme: 'dark' }} /></label>
        <label className="switch"><span>Платёж каждый месяц</span><input type="checkbox" checked={monthly} onChange={(e) => setMonthly(e.target.checked)} /></label>
        {!existing && <p className="caption">Долг без движения денег — например, взятый раньше. Если деньги приходят или уходят сейчас, внесите через «+ → Долг»: так изменится и счёт.</p>}
        <p className="caption">Поля «ставка» нет: ведутся только беспроцентные долги.</p>
        {existing && <button className="btn danger small" onClick={remove}>Удалить</button>}
      </main>
      <div className="bottom-actions"><Missing text={missing} /><button className="btn" disabled={!valid} onClick={save}>Сохранить</button></div>
    </div>
  );
}
