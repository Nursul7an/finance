import { useEffect, useRef, type KeyboardEvent as ReactKey, type ReactNode } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useWide } from './Sidebar';

/** Раздел со списком: на компьютере список слева и выбранное справа, на телефоне — по одному экрану */
export function ListLayout({ list }: { list: ReactNode }) {
  const wide = useWide();
  const { pathname } = useLocation();
  if (!wide) return <Outlet />;
  return (
    <div className="split">
      <div className="pane pane-list">{list}</div>
      <div className="pane" key={pathname}><Outlet /></div>
    </div>
  );
}

/** Адрес самого раздела: на телефоне это список, на компьютере — подсказка справа */
export function ListIndex({ list, hint }: { list: ReactNode; hint: string }) {
  return useWide() ? <div className="pane-empty muted">{hint}</div> : <>{list}</>;
}

/** Операция поверх страницы: Enter — сохранить, Esc — закрыть */
export function OperationModal({ children }: { children: ReactNode }) {
  const nav = useNavigate();
  const box = useRef<HTMLDivElement>(null);
  const dirty = useRef(false);

  useEffect(() => {
    // данные грузятся из базы — поле суммы появляется чуть позже
    const focus = () => {
      const el = box.current?.querySelector<HTMLInputElement>('input[aria-label="Сумма"]');
      el?.focus();
      return !!el;
    };
    if (focus()) return;
    const mo = new MutationObserver(() => { if (focus()) mo.disconnect(); });
    mo.observe(box.current!, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.sheet-backdrop')) return; // сначала закрывается список выбора
      if (!dirty.current || confirm('Закрыть без сохранения?')) nav(-1);
    };
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = overflow; window.removeEventListener('keydown', onKey); };
  }, [nav]);

  const onEnter = (e: ReactKey) => {
    const t = e.target as HTMLElement;
    // поле «Или напишите как есть» обрабатывает Enter само
    if (e.key !== 'Enter' || e.nativeEvent.isComposing || t.tagName !== 'INPUT' || t.closest('.sheet') || t.getAttribute('enterkeyhint') === 'go') return;
    e.preventDefault();
    box.current?.querySelector<HTMLButtonElement>('.bottom-actions button.btn:not(:disabled)')?.click();
  };

  return (
    <div className="modal-backdrop">
      <div ref={box} className="modal" role="dialog" aria-modal="true" aria-label="Операция" onInput={() => { dirty.current = true; }} onKeyDown={onEnter}>{children}</div>
    </div>
  );
}
