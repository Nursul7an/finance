import { Link } from 'react-router-dom';
import { clearLastError, useLastError } from '../lib/diag';

/** Показывает ошибку вместо тихого «ничего не произошло» */
export function ErrorBar() {
  const e = useLastError();
  if (!e) return null;
  return (
    <div role="alert" style={{ position: 'fixed', left: 12, right: 12, bottom: 'calc(96px + env(safe-area-inset-bottom))', zIndex: 50, background: '#5a1f1f', color: '#fff', borderRadius: 14, padding: '12px 14px', fontSize: 13, display: 'flex', flexDirection: 'column', gap: 6, boxShadow: '0 8px 24px rgba(0,0,0,.4)' }}>
      <strong>Не получилось: {e.where}</strong>
      <span style={{ wordBreak: 'break-word' }}>{e.message}</span>
      <span style={{ display: 'flex', gap: 16 }}>
        <Link to="/settings" onClick={clearLastError} style={{ color: '#fff', textDecoration: 'underline' }}>Отчёт для разработчика</Link>
        <button onClick={clearLastError} style={{ background: 'none', border: 0, color: '#fff', textDecoration: 'underline', padding: 0, font: 'inherit' }}>Закрыть</button>
      </span>
    </div>
  );
}
