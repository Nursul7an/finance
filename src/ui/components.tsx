import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { usePrivacy } from './privacy';
import { IconBack, IconBriefcase, IconChevron, IconClose, IconEye, IconEyeOff, IconList, IconMountain, IconPlus, IconSpark } from './icons';
import { fmtMoney, fmtNum, fmtPct } from '../lib/money';
import type { Currency } from '../db/types';
import type { Metric, Tone } from '../engine';

export const DOTS = '•••';

/** Сумма с учётом скрытия: знак сохраняется, цифры заменяются точками */
export function Money({ v, cur = 'KGS', sign, bare, className }: { v: number; cur?: Currency; sign?: boolean; bare?: boolean; className?: string }) {
  const { shown } = usePrivacy();
  if (!shown) {
    const s = v < 0 ? '−' : sign && v > 0 ? '+' : '';
    return <span className={`num ${className ?? ''}`}>{s}{DOTS}{bare ? '' : cur === 'USD' ? ' $' : ' сом'}</span>;
  }
  if (bare) return <span className={`num ${className ?? ''}`}>{v < 0 ? '−' : sign && v > 0 ? '+' : ''}{fmtNum(Math.abs(v))}</span>;
  return <span className={`num ${className ?? ''}`}>{fmtMoney(v, cur, { sign })}</span>;
}

export function Pct({ v, digits, dash = '—' }: { v: number | null | undefined; digits?: number; dash?: string }) {
  const { shown } = usePrivacy();
  if (v == null || !Number.isFinite(v)) return <span className="num">{dash}</span>;
  return <span className="num">{shown ? fmtPct(v, digits) : '••'}</span>;
}

/** Показатель, которому может не хватать данных */
export function MetricView<T>({ m, render }: { m: Metric<T>; render: (v: T) => ReactNode }) {
  if (m.need) return <span className="muted" style={{ fontSize: 13, fontWeight: 600 }}>нужно {m.days} дн.</span>;
  return <>{render(m.value)}</>;
}

export function Hidden({ children, dots = '••' }: { children: ReactNode; dots?: string }) {
  const { shown } = usePrivacy();
  return <>{shown ? children : <span className="num">{dots}</span>}</>;
}

export function EyeButton() {
  const { shown, toggle } = usePrivacy();
  return (
    <button className="icon-btn" onClick={toggle} aria-label={shown ? 'Скрыть суммы' : 'Показать суммы'}>
      {shown ? <IconEye /> : <IconEyeOff />}
    </button>
  );
}

export function TopBar({ title, back, right, eye = true }: { title: ReactNode; back?: boolean | string; right?: ReactNode; eye?: boolean }) {
  const nav = useNavigate();
  return (
    <header className="topbar">
      {back && (
        <button className="icon-btn" aria-label="Назад" onClick={() => (typeof back === 'string' ? nav(back) : nav(-1))}>
          <IconBack />
        </button>
      )}
      <h1>{title}</h1>
      <div className="actions">{right}{eye && <EyeButton />}</div>
    </header>
  );
}

export function CloseBar({ title, onClose }: { title: string; onClose?: () => void }) {
  const nav = useNavigate();
  return (
    <header className="topbar">
      <h1>{title}</h1>
      <button className="icon-btn" aria-label="Закрыть" onClick={onClose ?? (() => nav(-1))}><IconClose /></button>
    </header>
  );
}

export function TabBar() {
  return (
    <nav className="tabbar" aria-label="Разделы">
      <NavLink to="/" end><IconMountain />Капитал</NavLink>
      <NavLink to="/operations"><IconList />Операции</NavLink>
      <Link to="/add" className="plus" aria-label="Добавить операцию" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}><IconPlus /></Link>
      <NavLink to="/business"><IconBriefcase />Бизнес</NavLink>
      <NavLink to="/advisor"><IconSpark />Финансист</NavLink>
    </nav>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="grip" />
        {title && <h2>{title}</h2>}
        {children}
      </div>
    </div>
  );
}

export function Picker<T extends string | number>({ open, onClose, title, value, options, onPick, footer }: {
  open: boolean; onClose: () => void; title: string; value: T | undefined; options: { value: T; label: string; sub?: ReactNode }[]; onPick: (v: T) => void; footer?: ReactNode;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div role="listbox" aria-label={title}>
        {options.map((o) => (
          <button key={String(o.value)} className="opt" role="option" aria-selected={o.value === value} onClick={() => { onPick(o.value); onClose(); }}>
            <span>{o.label}{o.sub && <span className="caption" style={{ display: 'block', fontWeight: 500 }}>{o.sub}</span>}</span>
            {o.value === value && <span aria-hidden>✓</span>}
          </button>
        ))}
        {options.length === 0 && <p className="muted">Пусто</p>}
      </div>
      {footer}
    </Sheet>
  );
}

export function KV({ k, v, onClick, to, tone }: { k: ReactNode; v: ReactNode; onClick?: () => void; to?: string; tone?: Tone }) {
  const inner = (<><span className="k">{k}</span><span className={`v ${tone ? `tone-${tone}` : ''}`}>{v}{(onClick || to) && <IconChevron className="chev" />}</span></>);
  if (to) return <Link className="kv" to={to}>{inner}</Link>;
  if (onClick) return <button type="button" className="kv" onClick={onClick}>{inner}</button>;
  return <div className="kv">{inner}</div>;
}

export function Skeleton({ w = '100%', h = 16, r = 8 }: { w?: number | string; h?: number; r?: number }) {
  return <div className="skel" style={{ width: w, height: h, borderRadius: r }} aria-hidden />;
}

let toastTimer: number | undefined;
export function useToast(): [ReactNode, (msg: string) => void] {
  const [msg, setMsg] = useState<string | null>(null);
  const show = (m: string) => {
    setMsg(m);
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => setMsg(null), 2600);
  };
  return [msg ? <div className="toast" role="status">{msg}</div> : null, show];
}

export function Bars({ values, labels, currentIndex }: { values: number[]; labels?: string[]; currentIndex?: number }) {
  const { shown } = usePrivacy();
  const max = Math.max(1, ...values.map((v) => Math.abs(v)));
  const cur = currentIndex ?? values.length - 1;
  return (
    <div className="bars" aria-hidden={!shown}>
      {values.map((v, i) => (
        <div key={i}>
          <div className={`b ${i === cur ? 'cur' : v < 0 ? 'negb' : ''}`} style={{ height: shown ? `${Math.max(12, (Math.abs(v) / max) * 100)}%` : '40%' }} />
          {labels && <span>{labels[i]}</span>}
        </div>
      ))}
    </div>
  );
}

export function ProgressBar({ ratio }: { ratio: number }) {
  const { shown } = usePrivacy();
  const w = shown ? Math.max(0, Math.min(1, ratio)) * 100 : 0;
  return <div className="bar" role="progressbar" aria-valuenow={shown ? Math.round(w) : undefined}><div style={{ width: `${w}%` }} /></div>;
}

/** Почему кнопка «Сохранить» неактивна — чтобы не было ощущения, что ничего не сохраняется */
export function Missing({ text }: { text: string | null }) {
  if (!text) return null;
  return <p className="caption" role="status" style={{ textAlign: 'center', margin: 0, color: 'var(--accent)' }}>{text}</p>;
}

export function Empty({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="card" style={{ alignItems: 'flex-start' }}>
      <div style={{ fontWeight: 800, fontSize: 18 }}>{title}</div>
      <div className="muted">{text}</div>
      {action}
    </div>
  );
}

export function Mountains() {
  return (
    <svg className="mountains" viewBox="0 0 390 180" preserveAspectRatio="none" aria-hidden>
      <path d="M0 150 L60 95 L95 120 L150 55 L190 100 L235 40 L290 105 L330 80 L390 120" fill="none" stroke="#2B4148" strokeWidth="1.5" />
      <path d="M150 55 L165 70 L175 64 L190 100 M235 40 L250 58 L262 52" stroke="#2B4148" fill="none" strokeWidth="1.5" />
    </svg>
  );
}

export function initials(s: string): string {
  const words = s.replace(/[—–-]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return (words[0] ?? '?').slice(0, 2).toUpperCase();
}
