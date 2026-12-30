import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { IconBriefcase, IconCard, IconDebt, IconGear, IconHand, IconList, IconMountain, IconPlus, IconSpark } from './icons';

/** Граница компьютерной версии; то же число — в styles.css. Телефон, даже на боку, у́же. */
export const WIDE = '(min-width: 1000px)';

export function useWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const m = window.matchMedia(WIDE);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

/** Меню слева — только на компьютере, вместо нижней панели */
export function Sidebar() {
  if (!useWide()) return null;
  return (
    <nav className="sidebar" aria-label="Разделы">
      <div className="brand">Finance</div>
      <Link to="/add" className="btn small"><IconPlus size={20} />Новая операция</Link>
      <NavLink to="/" end><IconMountain />Капитал</NavLink>
      <NavLink to="/operations"><IconList />Операции</NavLink>
      <NavLink to="/wallets"><IconCard />Счета</NavLink>
      <NavLink to="/debts"><IconDebt />Долги</NavLink>
      <NavLink to="/business"><IconBriefcase />Бизнес</NavLink>
      <NavLink to="/zakat"><IconHand />Садака и зекет</NavLink>
      <NavLink to="/advisor"><IconSpark />Финансист</NavLink>
      <NavLink to="/settings" className="last"><IconGear />Настройки</NavLink>
    </nav>
  );
}
