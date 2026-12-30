import { useState } from 'react';
import { Link, NavLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { walletBalances, type Data } from '../engine';
import { Money, Segmented, TopBar, Missing, useToast } from '../ui/components';
import { IconPlus, IconChevron } from '../ui/icons';
import { useWide } from '../ui/Sidebar';
import { lookups, txView } from '../lib/txview';
import { fmtDate } from '../lib/dates';
import { useData } from '../ui/useData';
import { db } from '../db/db';
import { saveSettings, takeSnapshot } from '../db/repo';
import { fmtMoney, fmtNum, parseAmountInput } from '../lib/money';
import type { Currency, Scope, StructureClass, Wallet } from '../db/types';

const KIND = { cash: 'Наличные', card: 'Карта', account: 'Счёт' } as const;
const ROLE_HINT: Record<StructureClass, string> = {
  liquidity: 'На каждый день: кошелёк, зарплатная карта.',
  savings: 'Отложенные деньги: подушка, накопления в $. Перевод сюда — «отложено», не расход.',
  investments: 'Деньги, которые ждут вложения: на покупку доли, недвижимости, сукук.',
  business: 'Деньги бизнеса.',
};

export const STRUCT_LABEL: Record<StructureClass, string> = { business: 'Бизнес', savings: 'Сбережения', investments: 'Инвестиции', liquidity: 'Ликвидность (повседневные деньги)' };

export default function Wallets() {
  const d = useData();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const onboarding = params.get('onboarding') === '1';
  if (!d) return null;
  const bal = walletBalances(d.wallets, d.txs);
  const groups: [string, Wallet[]][] = [
    ['Личное', d.wallets.filter((w) => w.scope === 'personal' && !w.archived)],
    ...d.businesses.map((b) => [`Бизнес · ${b.name}`, d.wallets.filter((w) => w.businessId === b.id && !w.archived)] as [string, Wallet[]]),
    ['Скрытые', d.wallets.filter((w) => w.archived)],
  ];
  async function done() {
    await saveSettings({ steps: { ...d!.settings.steps, wallets: true } });
    await takeSnapshot();
    nav('/');
  }
  return (
    <div className="screen">
      <TopBar title="Счета" back />
      <main className="content">
        {onboarding && <p className="muted" style={{ margin: 0 }}>Добавьте все места, где лежат деньги: наличные, карты, сбережения в $. Укажите сегодняшний остаток.</p>}
        {groups.filter(([, ws]) => ws.length).map(([title, ws]) => (
          <section key={title} className="list">
            <div className="section-title">{title}</div>
            {ws.map((w) => (
              <NavLink key={w.id} className="row" to={`/wallets/${w.id}`}>
                <div className="tag">{w.currency === 'USD' ? '$' : KIND[w.kind].slice(0, 2).toUpperCase()}</div>
                <div className="main"><span className="name">{w.name}</span><span className="sub">{KIND[w.kind]} · {STRUCT_LABEL[w.structure].split(' ')[0].toLowerCase()}{w.liquid ? ' · ликвидный' : ''}</span></div>
                <span className="amt"><Money v={bal.get(w.id!) ?? 0} cur={w.currency} /></span>
                <IconChevron className="chev" />
              </NavLink>
            ))}
          </section>
        ))}
        {!onboarding && d.wallets.filter((w) => !w.archived).length > 1 && <Link className="btn ghost small" to="/add?type=transfer">⇄ Перевести между счетами</Link>}
        <Link className="dashed" to={`/wallets/new${onboarding ? '?onboarding=1' : ''}`}><IconPlus style={{ color: 'var(--accent)' }} />Добавить счёт</Link>
        {onboarding && (
          <section className="card">
            <div style={{ fontWeight: 800 }}>Имущество</div>
            <div className="muted" style={{ fontSize: 14 }}>Жильё, машина, земля, скот, золото тоже входят в капитал.{d.assets.length ? ` Добавлено: ${d.assets.filter((a) => !a.sold).length}.` : ''}</div>
            <div className="btn-row">
              <Link className="btn ghost small" to="/assets/new?kind=home">+ Жильё</Link>
              <Link className="btn ghost small" to="/assets/new?kind=vehicle">+ Машина</Link>
            </div>
            <Link className="btn ghost small" to="/assets/new">+ Другое</Link>
          </section>
        )}
      </main>
      {onboarding && <div className="bottom-actions"><button className="btn" disabled={d.wallets.length === 0} onClick={done}>Готово</button></div>}
    </div>
  );
}

export function WalletForm() {
  const d = useData();
  const { id } = useParams();
  if (!d) return null;
  const existing = d.wallets.find((w) => w.id === Number(id));
  if (id && !existing) return null;
  return <WalletFormBody d={d} existing={existing} />;
}

function WalletFormBody({ d, existing }: { d: Data; existing?: Wallet }) {
  const nav = useNavigate();
  const [toast, showToast] = useToast();
  // на компьютере счёт открыт рядом со списком: сверху остаток и операции, после сохранения остаёмся здесь
  const desk = useWide() && !!existing;
  const [name, setName] = useState(existing?.name ?? '');
  const [kind, setKind] = useState<Wallet['kind']>(existing?.kind ?? 'cash');
  const [currency, setCurrency] = useState<Currency>(existing?.currency ?? 'KGS');
  const [owner, setOwner] = useState<string>(existing?.scope === 'business' ? `b${existing.businessId}` : 'personal');
  const [structure, setStructure] = useState<StructureClass>(existing?.structure ?? 'liquidity');
  const [liquid, setLiquid] = useState(existing?.liquid ?? true);
  const [opening, setOpening] = useState(existing ? fmtNum(existing.opening).replace(/ /g, ' ') : '');
  const used = existing ? d.txs.some((t) => t.walletId === existing.id || t.toWalletId === existing.id) : false;
  const balance = existing ? walletBalances([existing], d.txs).get(existing.id!) ?? 0 : 0;
  const [actualStr, setActualStr] = useState('');
  const actual = actualStr.trim() ? parseAmountInput(actualStr.replace('-', '')) : null;
  const diff = actual != null ? actual - balance : null;
  const lastOps = existing ? d.txs.filter((t) => t.walletId === existing.id || t.toWalletId === existing.id).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).slice(0, desk ? 10 : 1) : [];
  async function reconcile() {
    if (!existing || diff == null || diff === 0) return;
    await db.wallets.update(existing.id!, { opening: existing.opening + diff });
    await takeSnapshot();
    setOpening(fmtNum(existing.opening + diff).replace(/ /g, ' '));
    setActualStr('');
  }
  const l = lookups(d);
  const o = opening.trim() ? parseAmountInput(opening.replace('-', '')) : 0;
  const valid = name.trim() && o != null;
  const missing = !name.trim() ? 'Введите название счёта' : o == null ? 'Сумма не распознана — пишите цифрами, например 15000' : null;

  async function save() {
    if (!valid) return;
    const scope: Scope = owner === 'personal' ? 'personal' : 'business';
    const data = { name: name.trim(), kind, currency, scope, businessId: scope === 'business' ? Number(owner.slice(1)) : undefined, structure: scope === 'business' ? 'business' as const : structure, liquid, opening: o! };
    if (existing) await db.wallets.update(existing.id!, data);
    else await db.wallets.add({ ...data, createdAt: new Date().toISOString() } as Wallet);
    await takeSnapshot();
    if (desk) showToast('Сохранено'); else nav(-1);
  }
  async function remove() {
    if (!existing) return;
    if (used) { await db.wallets.update(existing.id!, { archived: !existing.archived }); if (!desk) nav(-1); return; }
    if (!confirm('Удалить счёт?')) return;
    await db.wallets.delete(existing.id!);
    if (desk) nav('/wallets'); else nav(-1);
  }

  return (
    <div className="screen">
      <TopBar title={desk ? existing!.name : existing ? 'Счёт' : 'Новый счёт'} back={!desk} eye={false} />
      <main className="content">
        {desk && (
          <>
            <div><span className="label">Остаток</span><div className="display"><Money v={balance} cur={existing!.currency} /></div></div>
            <section className="list">
              <div className="section-title">Последние операции</div>
              {lastOps.map((t) => {
                const v = txView(t, l);
                // деньги пришли на этот счёт переводом с другого
                const inc = t.type === 'transfer' && t.toWalletId === existing!.id;
                const amt = inc ? t.toAmount ?? t.amount : t.amount;
                const plus = inc || v.sign > 0;
                return (
                  <Link key={t.id} className="row" to={`/tx/${t.id}`}>
                    <div className="tag">{v.tag}</div>
                    <div className="main"><span className="name">{v.title}</span><span className="sub">{fmtDate(t.date)}</span></div>
                    <span className={`amt ${plus ? 'pos' : ''}`}><Money v={plus ? amt : -amt} cur={existing!.currency} sign={plus} /></span>
                  </Link>
                );
              })}
              {lastOps.length === 0 && <p className="muted">Операций по счёту ещё нет.</p>}
            </section>
            <div className="title" style={{ fontSize: 18 }}>Настройки счёта</div>
          </>
        )}
        <label className="field"><span>Название</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Наличные" /></label>
        <Segmented<Wallet['kind']> value={kind} onChange={setKind} label="Вид" options={[{ value: 'cash', label: 'Наличные' }, { value: 'card', label: 'Карта' }, { value: 'account', label: 'Счёт' }]} />
        {used ? <p className="caption" style={{ margin: 0 }}>Валюта: {currency === 'KGS' ? 'сом' : 'доллар'}. По счёту уже есть операции, поэтому валюту не поменять — для другой валюты создайте отдельный счёт.</p>
          : <Segmented<Currency> value={currency} onChange={setCurrency} label="Валюта" options={[{ value: 'KGS', label: 'Сом' }, { value: 'USD', label: 'Доллар' }]} />}
        <p className="caption" style={{ margin: '-4px 0 0' }}>«Вид» — только подпись, на суммы не влияет.</p>
        <label className="field"><span>Чей счёт</span>
          <select className="input" value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="personal">Личный</option>
            {d.businesses.filter((b) => b.role !== 'passive' || `b${b.id}` === owner).map((b) => <option key={b.id} value={`b${b.id}`}>Бизнес · {b.name}</option>)}
          </select>
          <span className="caption">{owner === 'personal' ? 'Ваши деньги: траты отсюда — личные расходы.' : 'Касса или счёт бизнеса: выручка и расходы отсюда идут в прибыль бизнеса.'}</span>
        </label>
        {owner === 'personal' && (
          <label className="field"><span>Для чего эти деньги</span>
            <select className="input" value={structure} onChange={(e) => setStructure(e.target.value as StructureClass)}>
              {(['liquidity', 'savings', 'investments'] as StructureClass[]).map((k) => <option key={k} value={k}>{STRUCT_LABEL[k]}</option>)}
            </select>
            <span className="caption">{ROLE_HINT[structure]}</span>
          </label>
        )}
        <label className="switch"><span>Можно потратить сразу<span className="caption" style={{ display: 'block' }}>Входит в подушку безопасности. Снимите для вклада, который нельзя забрать быстро.</span></span><input type="checkbox" checked={liquid} onChange={(e) => setLiquid(e.target.checked)} /></label>
        <label className="field"><span>{existing ? 'Начальный остаток' : 'Остаток сейчас'}, {currency === 'KGS' ? 'сом' : '$'}</span><input className="input big" inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="0" /></label>
        {existing && (
          <>
          {!existing.archived && d.wallets.filter((w) => !w.archived).length > 1 && <Link className="btn ghost small" to={`/add?type=transfer&from=${existing.id}`}>⇄ Перевести с этого счёта</Link>}
          <section className="card">
            <div style={{ fontWeight: 800 }}>Сверить с банком</div>
            <div className="muted" style={{ fontSize: 14 }}>В приложении сейчас: <b>{fmtMoney(balance, existing.currency)}</b> = начальный остаток + {used ? 'все операции по счёту' : 'операций пока нет'}{lastOps[0] ? `, последняя — ${lastOps[0].date.split('-').reverse().join('.')}` : ''}.</div>
            <label className="field"><span>Сколько на самом деле (в банке / в кошельке), {existing.currency === 'KGS' ? 'сом' : '$'}</span>
              <input className="input" inputMode="decimal" value={actualStr} onChange={(e) => setActualStr(e.target.value)} placeholder={fmtNum(balance)} /></label>
            {diff != null && diff !== 0 && (
              <>
                <p className="caption" style={{ margin: 0, color: 'var(--accent)' }}>Разница {diff > 0 ? '+' : '−'}{fmtMoney(Math.abs(diff), existing.currency)}: в банке {diff > 0 ? 'больше' : 'меньше'}, чем в приложении. Обычно это {diff > 0 ? 'незаписанный доход или перевод сюда' : 'незаписанная трата, комиссия или перевод отсюда'}. Лучше сначала добавить пропущенные операции.</p>
                <button className="btn ghost small" onClick={reconcile}>Всё равно выровнять: остаток = {fmtMoney(actual!, existing.currency)}</button>
                <p className="caption" style={{ margin: 0 }}>Разница уйдёт в начальный остаток, доходы и расходы не изменятся.</p>
              </>
            )}
            {diff === 0 && <p className="caption pos" style={{ margin: 0 }}>Совпадает ✓</p>}
          </section>
          </>
        )}
        {existing && <p className="caption">Текущий остаток = начальный + все операции по счёту. Если «Начальный остаток» поменять на сумму с карты, а операции уже есть — они посчитаются второй раз. Для этого есть «Сверить с банком».</p>}
        {existing && <button className="btn danger small" onClick={remove}>{used ? (existing.archived ? 'Вернуть из скрытых' : 'Скрыть счёт') : 'Удалить счёт'}</button>}
      </main>
      <div className="bottom-actions"><Missing text={missing} /><button className="btn" disabled={!valid} onClick={save}>Сохранить</button></div>
      {toast}
    </div>
  );
}
