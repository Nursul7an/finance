import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { assetValue, type Data } from '../engine';
import { ASSET_DEFAULTS, ASSET_KIND, CAPITAL_KIND_LABEL, CAPITAL_KIND_TAG } from '../lib/capitalKinds';
import { Money, Missing, Segmented, TopBar, KV, Sheet } from '../ui/components';
import { IconPlus } from '../ui/icons';
import { useData } from '../ui/useData';
import { db } from '../db/db';
import { buyAsset, revalueAsset, sellAsset, takeSnapshot } from '../db/repo';
import { convert, fmtDec, fmtNum, parseAmountInput, toKgs } from '../lib/money';
import { daysBetween, fmtDate, isoDate } from '../lib/dates';
import { logError } from '../lib/diag';
import { STRUCT_LABEL } from './Wallets';
import type { Asset, AssetKind, Currency, StructureClass } from '../db/types';

export { ASSET_KIND };

export default function Assets() {
  const d = useData();
  const [params] = useSearchParams();
  const kindFilter = params.get('kind') as AssetKind | null;
  if (!d) return null;
  const today = isoDate();
  const list = d.assets.filter((a) => !a.sold && (!kindFilter || a.kind === kindFilter));
  const total = list.reduce((s, a) => s + toKgs(assetValue(a, today), a.currency, d.settings.rate), 0);
  const kinds = (Object.keys(ASSET_KIND) as AssetKind[]).filter((k) => list.some((a) => a.kind === k));
  return (
    <div className="screen">
      <TopBar title={kindFilter ? CAPITAL_KIND_LABEL[kindFilter] : 'Активы'} back />
      <main className="content">
        <div><div className="label">Всего</div><div className="display"><Money v={total} bare /> <span className="muted" style={{ fontSize: 18 }}>сом</span></div></div>
        {kinds.map((k) => (
          <section key={k} className="list">
            {!kindFilter && <div className="section-title">{CAPITAL_KIND_LABEL[k]}</div>}
            {list.filter((a) => a.kind === k).map((a) => {
              const stale = daysBetween(a.valuedAt, today) > 90;
              const sub = [a.personalUse ? 'для жизни' : null, a.incomeProducing ? 'приносит доход' : null, a.depreciation ? `−${fmtDec(a.depreciation * 100)}% в год` : null, `оценка ${fmtDate(a.valuedAt)}`].filter(Boolean).join(' · ');
              return (
                <Link key={a.id} className="row" to={`/assets/${a.id}`}>
                  <div className="tag">{CAPITAL_KIND_TAG[a.kind]}</div>
                  <div className="main"><span className="name">{a.name}</span><span className="sub">{sub}</span></div>
                  <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                    <span className="amt"><Money v={assetValue(a, today)} cur={a.currency} /></span>
                    {stale && !a.depreciation && <span className="badge stale">переоценить</span>}
                  </span>
                </Link>
              );
            })}
          </section>
        ))}
        {list.length === 0 && <p className="muted">Жильё, машина, земля, недвижимость под сдачу, скот, золото, доли — всё, что входит в капитал, кроме денег на счетах.</p>}
        <Link className="dashed" to={`/assets/new${kindFilter ? `?kind=${kindFilter}` : ''}`}><IconPlus style={{ color: 'var(--accent)' }} />Добавить актив</Link>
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
  const [params] = useSearchParams();
  const startKind = existing?.kind ?? (params.get('kind') as AssetKind | null) ?? 'home';
  const def = ASSET_DEFAULTS[startKind] ?? ASSET_DEFAULTS.other;
  const [name, setName] = useState(existing?.name ?? '');
  const [kind, setKind] = useState<AssetKind>(startKind);
  const [value, setValue] = useState(existing ? fmtNum(existing.value).replace(/ /g, ' ') : '');
  const [currency, setCurrency] = useState<Currency>(existing?.currency ?? 'USD');
  const [liquid, setLiquid] = useState(existing?.liquid ?? def.liquid);
  const [income, setIncome] = useState(existing?.incomeProducing ?? def.income);
  const [structure, setStructure] = useState<StructureClass>(existing?.structure ?? def.structure);
  const [personalUse, setPersonalUse] = useState(existing?.personalUse ?? def.personalUse);
  const [dep, setDep] = useState(fmtDec((existing ? existing.depreciation ?? 0 : def.depreciation) * 100));
  const [owner, setOwner] = useState(existing?.scope === 'business' ? `b${existing.businessId}` : 'personal');
  const [payFrom, setPayFrom] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [saveErr, setSaveErr] = useState('');
  const v = parseAmountInput(value);
  const valid = name.trim() && v != null && v > 0;
  const missing = !name.trim() ? 'Введите название' : !value.trim() ? 'Введите стоимость' : v == null ? 'Сумма не распознана — пишите цифрами, например 15000' : v <= 0 ? 'Стоимость должна быть больше нуля' : null;

  const pickKind = (k: AssetKind) => {
    setKind(k);
    if (existing) return;
    const x = ASSET_DEFAULTS[k];
    setLiquid(x.liquid); setStructure(x.structure); setIncome(x.income); setPersonalUse(x.personalUse); setDep(fmtDec(x.depreciation * 100));
  };
  const depNum = Number(dep.replace(',', '.')) || 0;

  async function save() {
    if (!valid || busy) return;
    setBusy(true); setSaveErr('');
    try { await doSave(); } catch (e) {
      setSaveErr(logError('сохранение актива', e).message);
    } finally { setBusy(false); }
  }

  async function doSave() {
    const scope = owner === 'personal' ? 'personal' as const : 'business' as const;
    const data = {
      name: name.trim(), kind, currency, liquid, incomeProducing: income, structure: scope === 'business' ? 'business' as const : structure,
      personalUse: scope === 'personal' && personalUse, depreciation: Math.min(90, Math.max(0, depNum)) / 100,
      scope, businessId: scope === 'business' ? Number(owner.slice(1)) : undefined,
    };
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
        <label className="field"><span>Название</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'vehicle' ? 'Toyota Camry' : kind === 'home' ? 'Квартира в Бишкеке' : 'Название'} /></label>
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
          <label className="switch"><span>Для жизни — своё жильё, своя машина<span className="caption" style={{ display: 'block' }}>Входит в капитал, но не считается инвестицией</span></span><input type="checkbox" checked={personalUse} onChange={(e) => setPersonalUse(e.target.checked)} /></label>
        )}
        {owner === 'personal' && !personalUse && (
          <label className="field"><span>Роль в структуре капитала</span>
            <select className="input" value={structure} onChange={(e) => setStructure(e.target.value as StructureClass)}>
              {(['investments', 'savings', 'liquidity', 'business'] as StructureClass[]).map((k) => <option key={k} value={k}>{STRUCT_LABEL[k]}</option>)}
            </select>
          </label>
        )}
        <label className="switch"><span>Ликвидный (золото, валюта)</span><input type="checkbox" checked={liquid} onChange={(e) => setLiquid(e.target.checked)} /></label>
        <label className="switch"><span>Приносит доход</span><input type="checkbox" checked={income} onChange={(e) => setIncome(e.target.checked)} /></label>
        <label className="field"><span>Дешевеет в год, % (машина ~15%, техника ~10%, 0 — не дешевеет)</span><input className="input" inputMode="decimal" value={dep} onChange={(e) => setDep(e.target.value)} /></label>
        {!existing && (
          <label className="field"><span>Куплен сейчас?</span>
            <select className="input" value={payFrom} onChange={(e) => setPayFrom(e.target.value)}>
              <option value="">Нет, уже был — просто учесть</option>
              {d.wallets.filter((w) => !w.archived).map((w) => <option key={w.id} value={w.id}>Да, оплачен со счёта «{w.name}»</option>)}
            </select>
          </label>
        )}
      </main>
      <div className="bottom-actions">
        <Missing text={saveErr ? `Не сохранилось: ${saveErr}` : missing} />
        <button className="btn" disabled={!valid || busy} onClick={save}>{busy ? 'Сохраняю…' : 'Сохранить'}</button>
      </div>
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
          <KV k="Стоит сейчас" v={<Money v={assetValue(a)} cur={a.currency} />} />
          {a.depreciation ? <KV k="Оценка на дату" v={<Money v={a.value} cur={a.currency} />} /> : null}
          <KV k="Дата оценки" v={<>{fmtDate(a.valuedAt)}{stale && !a.depreciation && <span className="badge stale">старше 90 дн.</span>}</>} />
          <KV k="Вид" v={ASSET_KIND[a.kind] ?? a.kind} />
          <KV k="В капитале" v={a.personalUse ? 'для жизни' : STRUCT_LABEL[a.structure].split(' ')[0]} />
          {a.depreciation ? <KV k="Дешевеет" v={`${fmtDec(a.depreciation * 100)}% в год`} /> : null}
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
        <Link className="caption" to="/wallets/new">+ Новый счёт для этих денег</Link>
        <label className="field"><span>Сумма продажи, {sellWallet?.currency === 'USD' ? '$' : 'сом'}</span><input className="input big" inputMode="decimal" value={val} onChange={(e) => setVal(e.target.value)} /></label>
        <button className="btn" disabled={!nv || !sellWallet} onClick={sell}>Продал</button>
      </Sheet>
    </div>
  );
}
