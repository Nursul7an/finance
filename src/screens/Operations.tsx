import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { monthFlows, walletBalances } from '../engine';
import { toKgs } from '../lib/money';
import { EyeButton, Money, Skeleton, TabBar } from '../ui/components';
import { IconCloudOff, IconSearch, IconClose, IconChevron } from '../ui/icons';
import { useData, useOnline } from '../ui/useData';
import { lookups, txView } from '../lib/txview';
import { fmtDayHeader, isoDate, monthKey, monthName, monthShort } from '../lib/dates';
import { useWide } from '../ui/Sidebar';
import { OperationsTable } from './OperationsTable';
import { db } from '../db/db';
import type { Transaction } from '../db/types';

type Filter = 'all' | 'personal' | 'business';
const PAGE = 150;

export default function Operations() {
  const d = useData();
  const online = useOnline();
  const queue = useLiveQuery(() => db.queue.orderBy('createdAt').reverse().toArray(), []);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [searching, setSearching] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const wide = useWide();
  // дополнительные фильтры — только на компьютере
  const [fMonth, setFMonth] = useState(''), [fType, setFType] = useState(''), [fWallet, setFWallet] = useState('');
  const pMonth = wide ? fMonth : '', pType = wide ? fType : '', pWallet = wide ? Number(fWallet) : 0;
  const month = pMonth || monthKey();

  const l = useMemo(() => (d ? lookups(d) : null), [d]);
  const list = useMemo(() => {
    if (!d || !l) return [];
    const needle = q.trim().toLowerCase();
    return d.txs
      .filter((t) => filter === 'all' || t.scope === filter || (filter === 'business' && t.type === 'transfer' && isBizTransfer(t, l)))
      .filter((t) => (!pMonth || t.date.startsWith(pMonth)) && (!pWallet || t.walletId === pWallet || t.toWalletId === pWallet)
        && (!pType || (pType === 'debt' ? t.type.startsWith('debt') : pType === 'asset' ? t.type.startsWith('asset') : t.type === pType)))
      .filter((t) => {
        if (!needle) return true;
        const v = txView(t, l);
        return `${v.title} ${v.sub} ${t.note ?? ''}`.toLowerCase().includes(needle) || String(Math.round(t.amount / 100)).includes(needle);
      })
      .sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
  }, [d, l, filter, q, pMonth, pType, pWallet]);

  const totals = useMemo(() => {
    if (!d) return null;
    const subset = filter === 'all' ? d : { ...d, txs: d.txs.filter((t) => t.scope === filter || t.type === 'transfer') };
    const f = monthFlows(subset, month);
    let revenue = 0, bizExp = 0;
    for (const b of f.business.values()) { revenue += b.revenue; bizExp += b.expenses; }
    const personalIncome = f.incomeByKind.active + f.incomeByKind.passive + f.incomeByKind.portfolio + (f.incomeByKind.business - f.businessProfit);
    return {
      income: filter === 'business' ? revenue : filter === 'personal' ? personalIncome : personalIncome + revenue,
      expense: filter === 'business' ? bizExp : filter === 'personal' ? f.personalExpenses : f.personalExpenses + bizExp,
      saved: f.saved,
    };
  }, [d, filter, month]);

  // доступно сейчас: счета с «Можно потратить сразу», по фильтру
  const available = useMemo(() => {
    if (!d) return null;
    const ws = d.wallets.filter((w) => !w.archived && w.liquid && (filter === 'all' || w.scope === filter));
    const bal = walletBalances(ws, d.txs);
    const items = ws.map((w) => ({ w, v: bal.get(w.id!) ?? 0 })).sort((a, b) => toKgs(b.v, b.w.currency, d.settings.rate) - toKgs(a.v, a.w.currency, d.settings.rate));
    return { total: items.reduce((s, x) => s + toKgs(x.v, x.w.currency, d.settings.rate), 0), items };
  }, [d, filter]);

  const openDebts = d ? d.debts.filter((x) => !x.closed).length : 0;

  const groups = useMemo(() => {
    const g: { date: string; items: Transaction[] }[] = [];
    for (const t of list.slice(0, limit)) {
      const last = g[g.length - 1];
      if (last && last.date === t.date) last.items.push(t);
      else g.push({ date: t.date, items: [t] });
    }
    return g;
  }, [list, limit]);

  const months = useMemo(() => [...new Set((d?.txs ?? []).map((t) => t.date.slice(0, 7)))].sort().reverse(), [d]);
  const today = isoDate();
  return (
    <div className="screen with-tabs wide">
      <header className="topbar">
        {searching && !wide ? (
          <input autoFocus className="input" style={{ minHeight: 44 }} placeholder="Поиск операций" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Поиск" />
        ) : <h1>Операции</h1>}
        <div className="actions">
          {!wide && <button className="icon-btn" aria-label={searching ? 'Закрыть поиск' : 'Поиск'} onClick={() => { setSearching(!searching); setQ(''); }}>{searching ? <IconClose /> : <IconSearch />}</button>}
          <EyeButton />
        </div>
      </header>
      <main className="content ops-page">
        <div className="ops-top">
        <div className="chips" role="group" aria-label="Фильтр">
          {([['all', 'Все'], ['personal', 'Личное'], ['business', 'Бизнес']] as const).map(([k, label]) => (
            <button key={k} className="chip" style={{ minHeight: 44, padding: '0 18px' }} aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
          ))}
        </div>

        {!online && (
          <div className="note warn"><IconCloudOff size={20} style={{ flex: 'none' }} /><span>Нет сети. Операции сохраняются на телефоне, фото и текст распознаются, когда сеть вернётся.</span></div>
        )}

        {available && available.items.length > 0 && (
          <Link className="card" to="/wallets" style={{ gap: 6, textDecoration: 'none', color: 'inherit' }} aria-label="Доступно сейчас, открыть счета">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="label">Доступно сейчас{filter === 'personal' ? ' · личное' : filter === 'business' ? ' · бизнес' : ''}</span>
              <IconChevron className="chev" />
            </div>
            <div style={{ fontWeight: 800, fontSize: 28 }} className="num"><Money v={available.total} bare /> <span className="muted" style={{ fontSize: 16 }}>сом</span></div>
            <div className="caption" style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 12px' }}>
              {available.items.map(({ w, v }) => <span key={w.id}>{w.name} <Money v={v} cur={w.currency} /></span>)}
            </div>
          </Link>
        )}

        {d && (
          <div className="btn-row">
            <Link className="btn ghost small" to={d.wallets.filter((w) => !w.archived).length > 1 ? '/add?type=transfer' : '/wallets/new'}>⇄ Перевести</Link>
            <Link className="btn ghost small" to="/debts">Долги{openDebts ? ` · ${openDebts}` : ''}</Link>
          </div>
        )}

        {totals ? (
          <section className="tiles">
            <div className="tile"><span className="k">Доход, {monthShort(month)}</span><span className="v pos"><Money v={totals.income} bare /></span></div>
            <div className="tile"><span className="k">Расход</span><span className="v"><Money v={totals.expense} bare /></span></div>
            <div className="tile"><span className="k">Отложено</span><span className="v acc"><Money v={totals.saved} bare /></span></div>
          </section>
        ) : <div className="tiles">{[0, 1, 2].map((i) => <div className="tile" key={i}><Skeleton w="60%" h={10} /><Skeleton w="70%" h={18} /></div>)}</div>}
        </div>

        {wide && d && (
          <div className="ops-filters">
            <input className="input" type="search" placeholder="Поиск: название, заметка, сумма" aria-label="Поиск" value={q} onChange={(e) => setQ(e.target.value)} />
            <select className="input" aria-label="Период" value={fMonth} onChange={(e) => setFMonth(e.target.value)}>
              <option value="">Всё время</option>
              {months.map((m) => <option key={m} value={m}>{monthName(m)} {m.slice(0, 4)}</option>)}
            </select>
            <select className="input" aria-label="Вид операции" value={fType} onChange={(e) => setFType(e.target.value)}>
              <option value="">Все виды</option><option value="expense">Расходы</option><option value="income">Доходы</option><option value="transfer">Переводы</option><option value="debt">Долги</option><option value="asset">Активы</option>
            </select>
            <select className="input" aria-label="Счёт" value={fWallet} onChange={(e) => setFWallet(e.target.value)}>
              <option value="">Все счета</option>
              {d.wallets.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            {(q || fMonth || fType || fWallet) && <button className="link" onClick={() => { setQ(''); setFMonth(''); setFType(''); setFWallet(''); }}>Сбросить</button>}
          </div>
        )}

        {queue && queue.length > 0 && (
          <section className="list">
            <div className="section-title">В очереди · {queue.length}</div>
            {queue.map((it) => (
              <Link key={it.id} className="row" to={`/add?queue=${it.id}`}>
                <div className="tag">{it.kind === 'photo' ? 'ФТ' : 'ТК'}</div>
                <div className="main">
                  <span className="name">{it.kind === 'photo' ? 'Фото чека' : it.text}</span>
                  <span className="sub">{it.status === 'ready' ? 'Распознано — проверьте' : it.status === 'error' ? (it.error ?? 'Ошибка — заполните вручную') : it.status === 'parsing' ? 'Распознаётся…' : d?.settings.apiKey ? 'Ждёт сети' : 'Ждёт ключа API в Настройках'}</span>
                </div>
                <span className={`badge ${it.status === 'ready' ? '' : 'stale'}`}>{it.status === 'ready' ? 'Готово' : it.status === 'error' ? 'Вручную' : 'Ждёт'}</span>
              </Link>
            ))}
          </section>
        )}

        {d && l && list.length === 0 && (
          <p className="muted">{q || pMonth || pType || pWallet ? 'Ничего не найдено.' : 'Операций пока нет. Нажмите «+», чтобы внести первую.'}</p>
        )}

        {wide && d && l && list.length > 0 && <OperationsTable list={list} l={l} rate={d.settings.rate} limit={limit} />}
        {!wide && l && groups.map((g) => (
          <section key={g.date} className="list">
            <div className="section-title">{fmtDayHeader(g.date, today)}</div>
            {g.items.map((t) => {
              const v = txView(t, l);
              return (
                <Link key={t.id} className="row" to={`/tx/${t.id}`}>
                  <div className="tag">{v.tag}</div>
                  <div className="main"><span className="name">{v.title}</span><span className="sub">{v.sub}</span></div>
                  <span className={`amt ${v.tone === 'pos' ? 'pos' : v.tone === 'acc' ? 'acc' : ''}`}>
                    <Money v={v.sign < 0 ? -t.amount : t.amount} cur={t.currency} sign={v.sign > 0} bare={t.currency === 'KGS'} />
                  </span>
                </Link>
              );
            })}
          </section>
        ))}
        {list.length > limit && <button className="btn ghost small" onClick={() => setLimit(limit + PAGE)}>Показать ещё</button>}
      </main>
      <TabBar />
    </div>
  );
}

function isBizTransfer(t: Transaction, l: ReturnType<typeof lookups>) {
  const a = l.wallets.get(t.walletId), b = t.toWalletId != null ? l.wallets.get(t.toWalletId) : undefined;
  return a?.scope === 'business' || b?.scope === 'business';
}
