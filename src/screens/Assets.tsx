import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { Data } from '../engine';
import { Money, Segmented, TopBar, KV, Sheet } from '../ui/components';
import { IconPlus } from '../ui/icons';
import { useData } from '../ui/useData';
import { db } from '../db/db';
import { buyAsset, revalueAsset, sellAsset, takeSnapshot } from '../db/repo';
import { convert, fmtNum, parseAmountInput, toKgs } from '../lib/money';
import { daysBetween, fmtDate, isoDate } from '../lib/dates';
import { STRUCT_LABEL } from './Wallets';
import type { Asset, AssetKind, Currency, StructureClass } from '../db/types';

export const ASSET_KIND: Record<AssetKind, string> = {
  real_estate: 'Недвижимость', land: 'Земля', gold: 'Золото', currency: 'Валюта наличными', equipment: 'Оборудование', stake: 'Доля в бизнесе', other: 'Другое',
};
const DEFAULTS: Record<AssetKind, { liquid: boolean; structure: StructureClass; income: boolean }> = {
  real_estate: { liquid: false, structure: 'investments', income: false },
  land: { liquid: false, structure: 'investments', income: false },
  gold: { liquid: true, structure: 'savings', income: false },
  currency: { liquid: true, structure: 'liquidity', income: false },
  equipment: { liquid: false, structure: 'business', income: true },
  stake: { liquid: false, structure: 'investments', income: true },
  other: { liquid: false, structure: 'investments', income: false },
};

export default function Assets() {
  const d = useData();
  if (!d) return null;
  const list = d.assets.filter((a) => !a.sold);
  const total = list.reduce((s, a) => s + toKgs(a.value, a.currency, d.settings.rate), 0);
  const today = isoDate();
  return (
    <div className="screen">
      <TopBar title="Активы" back />
      <main className="content">
        <div><div className="label">Всего</div><div className="display"><Money v={total} bare /> <span className="muted" style={{ fontSize: 18 }}>сом</span></div></div>
        <div className="list">
          {list.map((a) => {
            const stale = daysBetween(a.valuedAt, today) > 90;
            return (
              <Link key={a.id} className="row" to={`/assets/${a.id}`}>
                <div className="tag">{ASSET_KIND[a.kind].slice(0, 2).toUpperCase()}</div>
                <div className="main"><span className="name">{a.name}</span>
                  <span className="sub">{ASSET_KIND[a.kind]} · оценка {fmtDate(a.valuedAt)}{a.incomeProducing ? ' · приносит доход' : ''}</span></div>
                <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                  <span className="amt"><Money v={a.value} cur={a.currency} /></span>
                  {stale && <span className="badge stale">переоценить</span>}
                </span>
              </Link>
            );
          })}
          {list.length === 0 && <p className="muted">Недвижимость, золото, оборудование, доли — всё, что входит в капитал, кроме денег на счетах.</p>}
        </div>
        <Link className="dashed" to="/assets/new"><IconPlus style={{ color: 'var(--accent)' }} />Добавить актив</Link>
      </main>
    </div>
  );
}

export function AssetForm() {
  const d = useData();
  const { id } = useParams();
  if (!d) return null;
  const existing = d.assets.find((a) => a.id === Number(id));
  if (id && !existing) return null;
  return existing ? <AssetDetail d={d} a={existing} /> : <AssetEdit d={d} />;
}

function AssetEdit({ d, existing }: { d: Data; existing?: Asset }) {
  const nav = useNavigate();
  const [name, setName] = useState(existing?.name ?? '');
  const [kind, setKind] = useState<AssetKind>(existing?.kind ?? 'real_estate');
  const [value, setValue] = useState(existing ? fmtNum(existing.value).replace(/ /g, ' ') : '');
  const [currency, setCurrency] = useState<Currency>(existing?.currency ?? 'USD');
  const [liquid, setLiquid] = useState(existing?.liquid ?? DEFAULTS.real_estate.liquid);
  const [income, setIncome] = useState(existing?.incomeProducing ?? false);
  const [structure, setStructure] = useState<StructureClass>(existing?.structure ?? 'investments');
  const [owner, setOwner] = useState(existing?.scope === 'business' ? `b${existing.businessId}` : 'personal');
  const [payFrom, setPayFrom] = useState<string>('');
  const v = parseAmountInput(value);
  const valid = name.trim() && v != null && v > 0;

  const pickKind = (k: AssetKind) => { setKind(k); if (!existing) { setLiquid(DEFAULTS[k].liquid); setStructure(DEFAULTS[k].structure); setIncome(DEFAULTS[k].income); } };

  async function save() {
    if (!valid) return;
    const scope = owner === 'personal' ? 'personal' as const : 'business' as const;
    const data = { name: name.trim(), kind, currency, liquid, incomeProducing: income, structure: scope === 'business' ? 'business' as const : structure, scope, businessId: scope === 'business' ? Number(owner.slice(1)) : undefined };
    if (existing) {
      await db.assets.update(existing.id!, data);
      if (v !== existing.value) await revalueAsset(existing, v!);
    } else if (payFrom) {
      // купил сейчас: деньги уходят со счёта
      const w = d.wallets.find((x) => x.id === Number(payFrom))!;
      const aid = (await db.assets.add({ ...data, value: 0, valuedAt: isoDate(), createdAt: new Date().toISOString() } as Asset)) as number;
      const asset = (await db.assets.get(aid))!;
      await buyAsset(asset, {
        type: 'asset_buy', amount: convert(v!, currency, w.currency, d.settings.rate), currency: w.currency, rate: d.settings.rate,
        walletId: w.id!, date: isoDate(), scope: w.scope, businessId: w.businessId, note: `Покупка: ${data.name}`, source: 'manual',
      }, v!);
    } else {
      const aid = (await db.assets.add({ ...data, value: v!, valuedAt: isoDate(), createdAt: new Date().toISOString() } as Asset)) as number;
      await db.valuations.add({ assetId: aid, value: v!, date: isoDate() });
    }
    await takeSnapshot();
    nav(-1);
  }

  return (
    <div className="screen">
      <TopBar title={existing ? 'Изменить актив' : 'Новый актив'} back eye={false} />
      <main className="content">
        <label className="field"><span>Название</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Квартира в Бишкеке" /></label>
        <label className="field"><span>Вид</span>
          <select className="input" value={kind} onChange={(e) => pickKind(e.target.value as AssetKind)}>
            {(Object.keys(ASSET_KIND) as AssetKind[]).map((k) => <option key={k} value={k}>{ASSET_KIND[k]}</option>)}
          </select>
        </label>
        <Segmented<Currency> value={currency} onChange={setCurrency} label="Валюта оценки" options={[{ value: 'USD', label: 'Доллар' }, { value: 'KGS', label: 'Сом' }]} />
        <label className="field"><span>{existing ? 'Оценка' : 'Стоимость сейчас'}, {currency === 'KGS' ? 'сом' : '$'}</span><input className="input big" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0" /></label>
        <label className="field"><span>Чей</span>
          <select className="input" value={owner} onChange={(e) => setOwner(e.target.value)}>
            <option value="personal">Личный</option>
            {d.businesses.map((b) => <option key={b.id} value={`b${b.id}`}>Бизнес · {b.name}</option>)}
          </select>
        </label>
        {owner === 'personal' && (
          <label className="field"><span>Роль в структуре капитала</span>
            <select className="input" value={structure} onChange={(e) => setStructure(e.target.value as StructureClass)}>
              {(['investments', 'savings', 'liquidity', 'business'] as StructureClass[]).map((k) => <option key={k} value={k}>{STRUCT_LABEL[k]}</option>)}
            </select>
          </label>
        )}
        <label className="switch"><span>Ликвидный (золото, валюта)</span><input type="checkbox" checked={liquid} onChange={(e) => setLiquid(e.target.checked)} /></label>
        <label className="switch"><span>Приносит доход</span><input type="checkbox" checked={income} onChange={(e) => setIncome(e.target.checked)} /></label>
        {!existing && (
          <label className="field"><span>Куплен сейчас?</span>
            <select className="input" value={payFrom} onChange={(e) => setPayFrom(e.target.value)}>
              <option value="">Нет, уже был — просто учесть</option>
              {d.wallets.filter((w) => !w.archived).map((w) => <option key={w.id} value={w.id}>Да, оплачен со счёта «{w.name}»</option>)}
            </select>
          </label>
        )}
      </main>
      <div className="bottom-actions"><button className="btn" disabled={!valid} onClick={save}>Сохранить</button></div>
    </div>
  );
}

function AssetDetail({ d, a }: { d: Data; a: Asset }) {
  const nav = useNavigate();
  const [edit, setEdit] = useState(false);
  const [sheet, setSheet] = useState<null | 'reval' | 'sell'>(null);
  const [val, setVal] = useState('');
  const [walletId, setWalletId] = useState<string>(String(d.wallets.find((w) => !w.archived)?.id ?? ''));
  if (edit) return <AssetEdit d={d} existing={a} />;
  const stale = daysBetween(a.valuedAt, isoDate()) > 90;
  const nv = parseAmountInput(val);

  async function reval() {
    if (!nv) return;
    await revalueAsset(a, nv);
    await takeSnapshot();
    setSheet(null); setVal('');
  }
  async function sell() {
    const w = d.wallets.find((x) => x.id === Number(walletId));
    if (!nv || !w) return;
    await sellAsset(a, {
      type: 'asset_sell', amount: nv, currency: w.currency, rate: d.settings.rate, walletId: w.id!, date: isoDate(),
      scope: w.scope, businessId: w.businessId, note: `Продажа: ${a.name}`, source: 'manual',
    });
    await takeSnapshot();
    nav('/assets');
  }
  async function remove() {
    if (!confirm('Удалить актив из учёта? Операции покупки останутся.')) return;
    await db.valuations.where('assetId').equals(a.id!).delete();
    await db.assets.delete(a.id!);
    await takeSnapshot();
    nav('/assets');
  }
  const sellWallet = d.wallets.find((x) => x.id === Number(walletId));

  return (
    <div className="screen">
      <TopBar title={a.name} back />
      <main className="content">
        <section className="card" style={{ gap: 0, paddingTop: 4, paddingBottom: 4 }}>
          <KV k="Оценка" v={<Money v={a.value} cur={a.currency} />} />
          <KV k="Дата оценки" v={<>{fmtDate(a.valuedAt)}{stale && <span className="badge stale">старше 90 дн.</span>}</>} />
          <KV k="Вид" v={ASSET_KIND[a.kind]} />
          <KV k="В структуре" v={STRUCT_LABEL[a.structure].split(' ')[0]} />
          <KV k="Ликвидный" v={a.liquid ? 'да' : 'нет'} />
          <KV k="Приносит доход" v={a.incomeProducing ? 'да' : 'нет'} />
        </section>
        <div className="btn-row">
          <button className="btn ghost small" onClick={() => setEdit(true)}>Изменить</button>
          <button className="btn ghost small" onClick={() => setSheet('sell')}>Продал</button>
        </div>
        <button className="btn danger small" onClick={remove}>Удалить</button>
      </main>
      <div className="bottom-actions"><button className="btn" onClick={() => setSheet('reval')}>Переоценить</button></div>
      <Sheet open={sheet === 'reval'} onClose={() => setSheet(null)} title="Новая оценка">
        <label className="field"><span>Стоимость сегодня, {a.currency === 'KGS' ? 'сом' : '$'}</span><input autoFocus className="input big" inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} /></label>
        <button className="btn" disabled={!nv} onClick={reval}>Сохранить</button>
      </Sheet>
      <Sheet open={sheet === 'sell'} onClose={() => setSheet(null)} title="Продажа">
        <label className="field"><span>Деньги пришли на счёт</span>
          <select className="input" value={walletId} onChange={(e) => setWalletId(e.target.value)}>
            {d.wallets.filter((w) => !w.archived).map((w) => <option key={w.id} value={w.id}>{w.name} · {w.currency === 'USD' ? '$' : 'сом'}</option>)}
          </select>
        </label>
        <label className="field"><span>Сумма продажи, {sellWallet?.currency === 'USD' ? '$' : 'сом'}</span><input className="input big" inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} /></label>
        <button className="btn" disabled={!nv || !sellWallet} onClick={sell}>Продал</button>
      </Sheet>
    </div>
  );
}
