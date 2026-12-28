import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { KV, Money, Pct, Segmented, Sheet, TopBar } from '../ui/components';
import { IconChevron } from '../ui/icons';
import { useData } from '../ui/useData';
import { ensureZakatCategory } from '../db/db';
import { saveSettings } from '../db/repo';
import { sadaqaFact, type Data } from '../engine';
import { fmtHijri, NISAB_GRAMS, zakat, type ZakatLine } from '../engine/zakat';
import { fmtNum, parseAmountInput } from '../lib/money';
import { daysBetween, fmtDate, isoDate, monthKey } from '../lib/dates';
import type { NisabBase, ZakatSettings } from '../db/types';

const plain = (v?: number) => (v ? fmtNum(v).replace(/\u00a0/g, ' ') : '');

export default function ZakatScreen() {
  const d = useData();
  useEffect(() => { void ensureZakatCategory(); }, []);
  return d ? <Ready d={d} /> : null;
}

function Ready({ d }: { d: Data }) {
  const today = isoDate();
  const z: ZakatSettings = d.settings.zakat ?? { nisab: 'gold' };
  const r = zakat(d, today);
  const sq = sadaqaFact(d, monthKey());
  const [sheet, setSheet] = useState<null | 'nisab' | 'hawl' | 'goods' | 'fix' | 'rules'>(null);
  const [base, setBase] = useState<NisabBase>(z.nisab);
  const [text, setText] = useState('');
  const [date, setDate] = useState('');
  const save = (patch: Partial<ZakatSettings>) => saveSettings({ zakat: { ...z, ...patch } });
  const open = (s: 'nisab' | 'hawl' | 'goods' | 'fix') => {
    setBase(z.nisab);
    setText(s === 'nisab' ? plain(z.nisab === 'gold' ? z.goldPrice : z.silverPrice) : s === 'goods' ? plain(z.goods) : s === 'fix' ? plain(r.amount) : '');
    setDate(z.hawlStart ?? today);
    setSheet(s);
  };
  const num = parseAmountInput(text);
  const isDue = r.daysLeft != null && r.daysLeft <= 0;
  const oldPrice = z.priceDate && daysBetween(z.priceDate, today) > 30;
  const toggle = (l: ZakatLine) => save({ include: { ...z.include, [l.key]: !l.on } });
  const list = (g: ZakatLine['group'][]) => r.lines.filter((l) => g.includes(l.group));

  /** Записать зекет за завершённый лунный год и начать следующий */
  async function fix() {
    if (num == null || num < 0 || !r.hawlEnd) return;
    await save({ hawlStart: r.hawlEnd, history: [...(z.history ?? []), { date: r.hawlEnd, start: z.hawlStart, amount: num, base: r.base, nisab: r.nisab ?? 0 }] });
    setSheet(null);
  }

  return (
    <div className="screen">
      <TopBar title="Садака и зекет" back />
      <main className="content">
        <section className="card" aria-label="Зекет">
          <span className="label">{r.owed > 0 ? 'Осталось выплатить' : isDue ? 'Зекет за прошедший год' : 'Зекет, если бы год закончился сегодня'}</span>
          {r.owed <= 0 && r.nisab == null ? <b style={{ fontSize: 20 }}>Укажите цену золота, чтобы посчитать</b>
            : <b className="num acc" style={{ fontSize: 32 }}><Money v={r.owed > 0 ? r.owed : r.amount} /></b>}
          <span className="caption">
            {r.owed > 0 ? <>Начислено <Money v={r.assessed} />, выплачено <Money v={r.paid} />.</>
              : r.reached === false ? 'Имущество ниже нисаба — зекет не обязателен.'
              : r.reached ? '1/40 (2,5%) от имущества после вычета долгов.' : 'Нисаб — порог, с которого зекет обязателен.'}
            {r.owed < 0 && <> Уплачено вперёд: <Money v={-r.owed} />.</>}
          </span>
          {r.owed > 0 && <Link className="btn" to={`/add?type=expense&cat=zakat&sum=${r.owed}`}>Внести выплату зекета</Link>}
          {r.owed <= 0 && r.nisab == null && <button className="btn" onClick={() => open('nisab')}>Указать цену</button>}
          {r.nisab != null && !z.hawlStart && <button className="btn" onClick={() => open('hawl')}>Указать начало лунного года</button>}
          {isDue && r.nisab != null && (r.reached
            ? <button className={r.owed > 0 ? 'btn ghost' : 'btn'} onClick={() => open('fix')}>Год прошёл — начислить зекет</button>
            : <button className="btn ghost" onClick={() => save({ hawlStart: undefined })}>Год прошёл, нисаба нет — начать заново позже</button>)}
        </section>

        <section className="card" style={{ gap: 0, paddingTop: 4, paddingBottom: 4 }}>
          <KV k={`Нисаб · ${z.nisab === 'gold' ? '85' : '612,36'} г ${z.nisab === 'gold' ? 'золота' : 'серебра'}`} v={r.nisab == null ? 'указать' : <Money v={r.nisab} />} onClick={() => open('nisab')} />
          <KV k="Лунный год начался" v={z.hawlStart ? fmtDate(z.hawlStart) : 'указать'} onClick={() => open('hawl')} />
          {r.hawlEnd && <KV k="Зекет обязателен с" v={<span style={{ textAlign: 'right' }}>{fmtDate(r.hawlEnd)}<span className="caption" style={{ display: 'block' }}>{fmtHijri(r.hawlEnd)}{r.daysLeft! > 0 ? ` · через ${r.daysLeft} дн.` : ''}</span></span>} />}
        </section>
        {oldPrice && <p className="caption" style={{ margin: 0, color: 'var(--accent)' }}>Цена металла от {fmtDate(z.priceDate!)} — обновите её в день зекета.</p>}

        <div className="section-title">Расчёт</div>
        <section className="card" style={{ gap: 0, paddingTop: 4, paddingBottom: 4 }}>
          {list(['money', 'metal', 'goods', 'receivable']).map((l) => <Line key={l.key} l={l} onToggle={toggle} />)}
          <KV k="Товар на продажу" v={z.goods ? 'изменить' : 'добавить'} onClick={() => open('goods')} />
          {list(['debt']).map((l) => <Line key={l.key} l={l} minus onToggle={toggle} />)}
          <KV k={<b>Имущество для зекета</b>} v={<b><Money v={r.base} /></b>} />
          <KV k="Зекет, 1/40" v={r.reached == null ? '—' : <b className="acc"><Money v={r.amount} /></b>} />
        </section>

        {list(['not']).length > 0 && (
          <>
            <div className="section-title">Не облагается</div>
            <section className="card" style={{ gap: 0, paddingTop: 4, paddingBottom: 4 }}>
              {list(['not']).map((l) => <Line key={l.key} l={l} onToggle={toggle} />)}
            </section>
            <p className="caption" style={{ margin: 0 }}>Если имущество куплено, чтобы перепродать, включите его — тогда считается вся рыночная цена.</p>
          </>
        )}

        {(z.history?.length ?? 0) > 0 && (
          <>
            <div className="section-title">Начислено по годам</div>
            <section className="card" style={{ gap: 0, paddingTop: 4, paddingBottom: 4 }}>
              {[...z.history!].reverse().map((h, i) => <KV key={`${h.date}-${i}`} k={fmtDate(h.date)} v={<Money v={h.amount} />} />)}
              <KV k="Последнее начисление" v="отменить" onClick={() => {
                const last = z.history![z.history!.length - 1];
                const prev = last.start;
                if (confirm('Отменить последнее начисление зекета? Выплаты останутся.')) void save({ history: z.history!.slice(0, -1), hawlStart: prev ?? z.hawlStart });
              }} />
            </section>
          </>
        )}

        <div className="section-title">Садака</div>
        <Link className="card" to="/sadaqa">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><span className="label">План на месяц</span><IconChevron className="chev" /></div>
          {sq.ratio == null ? <span className="muted">Не задан</span>
            : <span><Money v={sq.fact} cur={d.settings.sadaqa!.currency} /> из <Money v={sq.plan} cur={d.settings.sadaqa!.currency} /> · <Pct v={sq.ratio} digits={0} /></span>}
          <span className="caption">Садака добровольная и зекет не заменяет.</span>
        </Link>

        <button className="btn ghost small" onClick={() => setSheet('rules')}>По каким правилам считается</button>
      </main>

      <Sheet open={sheet === 'nisab'} onClose={() => setSheet(null)} title="Нисаб">
        <Segmented<NisabBase> value={base} label="По какому металлу" options={[{ value: 'gold', label: 'Золото' }, { value: 'silver', label: 'Серебро' }]}
          onChange={(b) => { setBase(b); setText(plain(b === 'gold' ? z.goldPrice : z.silverPrice)); }} />
        <p className="caption" style={{ margin: 0 }}>{base === 'gold'
          ? 'Так считает муфтият Кыргызстана: 20 мискалей — 85 г золота.'
          : '200 дирхамов — 612,36 г серебра. Порог намного ниже; многие ханафитские учёные берут его для денег, потому что так больше пользы нуждающимся.'}</p>
        <label className="field"><span>Цена 1 грамма {base === 'gold' ? 'золота' : 'серебра'} сегодня, сом</span><input className="input big" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} /></label>
        <p className="caption" style={{ margin: 0 }}>Цену золота смотрите на сайте «Кыргызалтын» или Нацбанка.{num ? <> Нисаб: <Money v={Math.round(num * NISAB_GRAMS[base])} />.</> : null}</p>
        <button className="btn" disabled={!num} onClick={async () => { await save({ nisab: base, [base === 'gold' ? 'goldPrice' : 'silverPrice']: num!, priceDate: today }); setSheet(null); }}>Сохранить</button>
      </Sheet>

      <Sheet open={sheet === 'hawl'} onClose={() => setSheet(null)} title="Начало лунного года">
        <p className="muted" style={{ margin: 0 }}>День, когда у вас впервые набрался нисаб. Если уже платили зекет — день прошлого зекета.</p>
        <label className="field"><span>Дата</span><input className="input" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        {date && <p className="caption" style={{ margin: 0 }}>По лунному календарю: {fmtHijri(date)}. Местный календарь может отличаться на день.</p>}
        <p className="caption" style={{ margin: 0 }}>Деньги, которые пришли в течение года, отдельного срока не имеют: они входят в общий расчёт.</p>
        <button className="btn" disabled={!date || date > today} onClick={async () => { await save({ hawlStart: date, since: z.history?.length ? z.since : date }); setSheet(null); }}>Сохранить</button>
      </Sheet>

      <Sheet open={sheet === 'goods'} onClose={() => setSheet(null)} title="Товар на продажу">
        <p className="muted" style={{ margin: 0 }}>Товар и сырьё бизнеса, серебро — всё, чего нет среди счетов и активов. По цене, за которую это можно продать сегодня.</p>
        <label className="field"><span>Сумма, сом</span><input className="input big" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} placeholder="0" /></label>
        <button className="btn" disabled={text.trim() !== '' && num == null} onClick={async () => { await save({ goods: num || undefined }); setSheet(null); }}>Сохранить</button>
      </Sheet>

      <Sheet open={sheet === 'fix'} onClose={() => setSheet(null)} title="Начислить зекет">
        <p className="muted" style={{ margin: 0 }}>Лунный год закончился {r.hawlEnd && fmtDate(r.hawlEnd)}. Сумма посчитана по имуществу на сегодня. Если с того дня вы много потратили или получили, исправьте её.</p>
        <label className="field"><span>Зекет, сом</span><input className="input big" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} /></label>
        <p className="caption" style={{ margin: 0 }}>Деньги со счёта не спишутся: выплаты вносите отдельно, можно частями.</p>
        <button className="btn" disabled={num == null} onClick={fix}>Начислить и начать новый год</button>
      </Sheet>

      <Sheet open={sheet === 'rules'} onClose={() => setSheet(null)} title="Правила расчёта">
        <ul className="muted" style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 15 }}>
          <li>Мазхаб Абу Ханифы. Ставка — 1/40, то есть 2,5%.</li>
          <li>Облагаются деньги на всех счетах, золото и серебро (украшения тоже), товар и имущество для перепродажи, долги, которые вам вернут.</li>
          <li>Не облагаются жильё, машина, оборудование и недвижимость под сдачу. Накопленная аренда входит в деньги.</li>
          <li>Деньги, отложенные на землю или дом, облагаются, пока покупка не сделана.</li>
          <li>Вычитаются долги, которые нужно вернуть в ближайший лунный год.</li>
          <li>Нисаб нужен в начале и в конце года. Если посередине денег стало меньше, год не прерывается. Если не осталось ничего, начните год заново.</li>
          <li>Скот на вольном выпасе считается по своим нормам, здесь его нет. Скот для продажи включите как товар.</li>
          <li>Доля в чужом бизнесе не включена: уточните у имама, какая её часть облагается.</li>
        </ul>
        <p className="caption" style={{ margin: 0 }}>Это расчёт, а не фетва. Перед первой выплатой покажите его имаму.</p>
      </Sheet>
    </div>
  );
}

function Line({ l, minus, onToggle }: { l: ZakatLine; minus?: boolean; onToggle: (l: ZakatLine) => void }) {
  const v = l.toggle && !l.on ? l.value : l.counted;
  const body = (
    <>
      <span style={{ flex: 1, minWidth: 0 }}>{l.name}<span className="caption" style={{ display: 'block' }}>{l.why}</span></span>
      <span className={`num ${l.on ? '' : 'muted'}`} style={{ whiteSpace: 'nowrap' }}><Money v={minus && l.on ? -v : v} /></span>
    </>
  );
  return l.toggle
    ? <label className="switch" style={{ gap: 12 }}>{body}<input type="checkbox" aria-label={`${l.name}: учитывать`} checked={l.on} onChange={() => onToggle(l)} /></label>
    : <div className="kv" style={{ gap: 12 }}>{body}</div>;
}
