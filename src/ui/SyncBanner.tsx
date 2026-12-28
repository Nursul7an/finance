import { Link } from 'react-router-dom';
import { useSync } from '../sync';

/** Полоска на Главной, когда это устройство не синхронизируется */
export function SyncBanner({ fresh = false }: { fresh?: boolean }) {
  const s = useSync();
  if (!s.checked) return null;
  const [title, text] = s.status === 'signed-out'
    ? s.expired ? ['Вход в облако истёк', 'Новые записи не синхронизируются. Войдите снова.']
      : fresh ? ['Уже есть данные на другом устройстве?', 'Войдите по email и паролю — всё загрузится сюда.']
      : ['Это устройство не подключено к облаку', 'Записи видны только здесь. Войдите, чтобы видеть одно и то же везде.']
    : s.status === 'needs-link' ? ['Завершите подключение облака', 'Данные ещё не синхронизируются.']
    : s.status === 'error' ? ['Облако не синхронизируется', s.error ?? 'Откройте, чтобы повторить.'] : [];
  if (!title) return null;
  return (
    <Link className="card" to="/sync" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', border: '1.5px solid var(--accent)' }}>
      <span><span style={{ fontWeight: 800 }}>{title}</span><br /><span className="caption">{text}</span></span>
      <span className="badge">{s.status === 'signed-out' ? 'Войти' : 'Открыть'}</span>
    </Link>
  );
}
