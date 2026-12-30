import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Money } from '../ui/components';
import { TX_TYPE, txView, type Lookups } from '../lib/txview';
import { toKgs } from '../lib/money';
import { fmtDate } from '../lib/dates';
import type { Transaction } from '../db/types';

type SortKey = 'date' | 'amount';

/** Операции таблицей — для компьютера */
export function OperationsTable({ list, l, rate, limit }: { list: Transaction[]; l: Lookups; rate: number; limit: number }) {
  const nav = useNavigate();
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'date', desc: true });
  const kgs = (t: Transaction) => toKgs(t.amount, t.currency, t.rate || rate);
  // список уже отсортирован по дате, новые сверху
  const rows = sort.key === 'date' ? (sort.desc ? list : [...list].reverse()) : [...list].sort((a, b) => (sort.desc ? kgs(b) - kgs(a) : kgs(a) - kgs(b)));
  let plus = 0, minus = 0;
  for (const t of list) {
    const s = txView(t, l).sign;
    if (s > 0) plus += kgs(t); else if (s < 0) minus += kgs(t);
  }
  const head = (key: SortKey, text: string, cls?: string) => (
    <th className={cls} aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
      <button type="button" onClick={() => setSort({ key, desc: sort.key === key ? !sort.desc : true })}>{text}{sort.key === key ? (sort.desc ? ' ↓' : ' ↑') : ''}</button>
    </th>
  );
  return (
    <div className="card" style={{ padding: 0, gap: 0 }}>
      <table className="ops">
        <thead><tr>{head('date', 'Дата')}<th>Операция</th><th>Категория</th><th>Чьё</th><th>Счёт</th>{head('amount', 'Сумма', 'r')}</tr></thead>
        <tbody>
          {rows.slice(0, limit).map((t) => {
            const v = txView(t, l);
            const from = l.wallets.get(t.walletId)?.name ?? '—';
            const biz = t.businessId != null ? l.businesses.get(t.businessId)?.name : undefined;
            return (
              <tr key={t.id} onClick={() => nav(`/tx/${t.id}`)}>
                <td className="num muted">{fmtDate(t.date)}</td>
                <td className="name"><Link to={`/tx/${t.id}`} onClick={(e) => e.stopPropagation()}>{v.title}</Link></td>
                <td>{(t.categoryId != null && l.categories.get(t.categoryId)?.name) || TX_TYPE[t.type]}</td>
                <td>{biz ?? (t.scope === 'business' ? 'Бизнес' : 'Личное')}</td>
                <td>{t.type === 'transfer' && t.toWalletId != null ? `${from} → ${l.wallets.get(t.toWalletId)?.name ?? '—'}` : from}</td>
                <td className={`r amt ${v.tone === 'pos' ? 'pos' : v.tone === 'acc' ? 'acc' : ''}`}><Money v={v.sign < 0 ? -t.amount : t.amount} cur={t.currency} sign={v.sign > 0} /></td>
              </tr>
            );
          })}
        </tbody>
        <tfoot><tr><td colSpan={5}>Операций: {list.length}. Переводы между своими счетами в суммы не входят.</td>
          <td className="r"><span className="pos"><Money v={plus} sign /></span><br /><Money v={-minus} /></td></tr></tfoot>
      </table>
    </div>
  );
}
