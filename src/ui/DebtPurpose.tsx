import type { Business } from '../db/types';

/** 'personal' | 'b<id>' | 'b0' — бизнес, которого нет в списке; null — ещё не выбрано */
export const ownerFields = (v: string) => ({
  scope: v === 'personal' ? 'personal' as const : 'business' as const,
  businessId: v === 'personal' ? undefined : Number(v.slice(1)) || undefined,
});
export const ownerOf = (x: { scope?: string; businessId?: number }) => (x.scope === 'business' ? `b${x.businessId ?? 0}` : 'personal');
export const ownerLabel = (x: { scope?: string; businessId?: number }, businesses: Business[]) => {
  if (x.scope !== 'business') return 'Личное';
  const name = businesses.find((b) => b.id === x.businessId)?.name;
  return name ? `Бизнес · ${name}` : 'Бизнес';
};

/** На что взяты деньги: личное или бизнес. Выбор обязателен — по умолчанию ничего не отмечено */
export function DebtPurpose({ title, value, onChange, businesses, detail, onDetail }: {
  title: string; value: string | null; onChange: (v: string) => void; businesses: Business[]; detail: string; onDetail: (v: string) => void;
}) {
  const list = businesses.filter((b) => b.status !== 'closed' || `b${b.id}` === value);
  const isBiz = value != null && value !== 'personal';
  return (
    <section className="card" aria-label={title} style={{ gap: 12 }}>
      <span className="label">{title}</span>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <button type="button" className="chip" style={{ minHeight: 44 }} aria-pressed={value === 'personal'} onClick={() => onChange('personal')}>Личное</button>
        <button type="button" className="chip" style={{ minHeight: 44 }} aria-pressed={isBiz} onClick={() => { if (!isBiz) onChange(list.length ? `b${list[0].id}` : 'b0'); }}>Бизнес</button>
      </div>
      {isBiz && list.length > 0 && (
        <label className="field"><span>Какой бизнес</span>
          <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
            {list.map((b) => <option key={b.id} value={`b${b.id}`}>{b.name}</option>)}
            <option value="b0">Другой, его нет в списке</option>
          </select>
        </label>
      )}
      {value && (
        <label className="field"><span>На что именно (необязательно)</span>
          <input className="input" value={detail} onChange={(e) => onDetail(e.target.value)} placeholder={isBiz ? 'например, закупка товара' : 'например, ремонт дома'} /></label>
      )}
    </section>
  );
}
