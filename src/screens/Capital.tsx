import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { capital, capitalParts, type CapitalBreakdown, type CapitalParts } from '../engine';
import { Money, Pct, TopBar } from '../ui/components';
import { IconChevron, IconPlus, IconInfo } from '../ui/icons';
import { usePrivacy } from '../ui/privacy';
import { useData } from '../ui/useData';
import { CAPITAL_KIND_LABEL, CAPITAL_KIND_TAG, PART_COLOR, PART_HINT, PART_LABEL } from '../lib/capitalKinds';

const PARTS = ['working', 'reserve', 'living'] as const;

/** Куда ведёт строка вида капитала */
const kindLink = (k: string) => (k.startsWith('money') ? '/wallets' : k === 'receivables' ? '/debts' : `/assets?kind=${k}`);

export function PartsBar({ parts }: { parts: CapitalParts }) {
  const { shown } = usePrivacy();
  const total = PARTS.reduce((s, k) => s + parts[k], 0);
  if (total <= 0) return <div className="stack" style={{ background: 'var(--line)' }} />;
  return (
    <div className="stack" aria-hidden>
      {PARTS.filter((k) => parts[k] > 0).map((k) => (
        <div key={k} style={{ width: shown ? `${(parts[k] / total) * 100}%` : `${100 / 3}%`, background: shown ? PART_COLOR[k] : 'var(--chart-neutral)' }} />
      ))}
    </div>
  );
}

export function PartRows({ parts, compact }: { parts: CapitalParts; compact?: boolean }) {
  const total = PARTS.reduce((s, k) => s + parts[k], 0);
  return (
    <div>
      {PARTS.map((k) => (
        <div key={k} className="kv" style={{ minHeight: compact ? 40 : 52 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <i style={{ width: 10, height: 10, borderRadius: 3, background: PART_COLOR[k], flex: 'none' }} />
            <span style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: 15 }}>{PART_LABEL[k]}</span>
              {!compact && <span className="caption">{PART_HINT[k]}</span>}
            </span>
          </span>
          <span style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
            <span style={{ fontWeight: 700 }}><Money v={parts[k]} bare /></span>
            <span className="caption" style={{ minWidth: 34, textAlign: 'right' }}><Pct v={total > 0 ? parts[k] / total : null} digits={0} /></span>
          </span>
        </div>
      ))}
    </div>
  );
}

export function sortedKinds(c: CapitalBreakdown) {
  return [...c.byKind.entries()].filter(([, v]) => v.value !== 0).sort((a, b) => b[1].value - a[1].value);
}

export default function CapitalScreen() {
  const d = useData();
  const c = useMemo(() => (d ? capital(d) : null), [d]);
  if (!d || !c) return null;
  const parts = capitalParts(c);
  const kinds = sortedKinds(c);
  return (
    <div className="screen">
      <TopBar title="Из чего капитал" back />
      <main className="content">
        <div>
          <div className="label">Чистый капитал</div>
          <div className="display"><Money v={c.net} bare /> <span className="muted" style={{ fontSize: 18 }}>сом</span></div>
          <div className="caption" style={{ fontSize: 13 }}>Всё имущество <Money v={c.gross} /> минус долги <Money v={c.liabilities} /></div>
        </div>

        <section className="card">
          <PartsBar parts={parts} />
          <PartRows parts={parts} />
        </section>

        <section className="list">
          <div className="section-title">По видам</div>
          {kinds.map(([k, v]) => (
            <Link key={k} className="row" to={kindLink(k)}>
              <div className="tag">{CAPITAL_KIND_TAG[k] ?? '··'}</div>
              <div className="main">
                <span className="name">{CAPITAL_KIND_LABEL[k] ?? k}</span>
                <span className="sub">{v.count} {plural(v.count)} · <Pct v={c.gross > 0 ? v.value / c.gross : null} digits={0} /> имущества</span>
              </div>
              <span className="amt"><Money v={v.value} bare /></span>
              <IconChevron className="chev" />
            </Link>
          ))}
          {c.liabilities > 0 && (
            <Link className="row" to="/debts">
              <div className="tag">ДГ</div>
              <div className="main"><span className="name">Мои долги</span><span className="sub">беспроцентные</span></div>
              <span className="amt"><Money v={-c.liabilities} bare /></span>
              <IconChevron className="chev" />
            </Link>
          )}
          {kinds.length === 0 && <p className="muted">Пока пусто. Добавьте счета и имущество.</p>}
        </section>

        <Link className="dashed" to="/wallets/new"><IconPlus style={{ color: 'var(--accent)' }} />Счёт: наличные, карта, сбережения</Link>
        <div className="btn-row">
          <Link className="dashed" to="/assets/new?kind=home" style={{ minHeight: 52 }}><IconPlus style={{ color: 'var(--accent)' }} />Жильё</Link>
          <Link className="dashed" to="/assets/new?kind=vehicle" style={{ minHeight: 52 }}><IconPlus style={{ color: 'var(--accent)' }} />Машина</Link>
        </div>
        <Link className="dashed" to="/assets/new"><IconPlus style={{ color: 'var(--accent)' }} />Другой актив</Link>

        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }} className="soft">
          <IconInfo size={20} style={{ color: 'var(--positive)', flex: 'none', marginTop: 1 }} />
          <span style={{ fontSize: 14 }}>Жильё и машина для жизни входят в капитал, но не приносят дохода, поэтому в структуру 60/15/15/10 не входят. Машина и техника каждый год дешевеют — приложение снижает их оценку само.</span>
        </div>
      </main>
    </div>
  );
}

function plural(n: number) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return 'позиция';
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'позиции';
  return 'позиций';
}
