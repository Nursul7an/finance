import { useEffect, useState } from 'react';
import { APP_VERSION, forceReload, latestVersion, updateApp } from '../lib/update';

const when = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Есть ли на сайте версия новее установленной */
export function useNewVersion() {
  const [latest, setLatest] = useState<{ sha: string; builtAt: string } | null>(null);
  useEffect(() => { latestVersion().then(setLatest); }, []);
  return latest && latest.sha !== APP_VERSION.sha ? latest : null;
}

export function UpdateCard() {
  const fresh = useNewVersion();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true); setMsg('');
    const r = await updateApp();
    setBusy(false);
    if (r === 'latest') setMsg('У вас последняя версия');
    if (r === 'offline') setMsg('Нет интернета — обновите позже');
  };
  return (
    <section className="card">
      <div className="label">Приложение</div>
      <div className="muted" style={{ fontSize: 14 }}>Версия {APP_VERSION.sha} от {when(APP_VERSION.builtAt)}{fresh ? ` · вышла ${fresh.sha} от ${when(fresh.builtAt)}` : ''}</div>
      <button className={`btn small${fresh ? '' : ' ghost'}`} disabled={busy} onClick={run}>{busy ? 'Обновляю…' : fresh ? 'Обновить до новой версии' : 'Проверить обновление'}</button>
      {msg && <div className="caption" role="status">{msg}</div>}
      <button className="btn ghost small" onClick={() => { if (confirm('Загрузить приложение заново? Ваши данные останутся.')) void forceReload(); }}>Загрузить заново, если что-то не работает</button>
      <div className="caption">Обновление не трогает ваши данные.</div>
    </section>
  );
}

/** Полоска на Главной, когда вышла новая версия */
export function UpdateBanner() {
  const fresh = useNewVersion();
  const [busy, setBusy] = useState(false);
  if (!fresh) return null;
  return (
    <button className="card" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', border: '1.5px solid var(--accent)', textAlign: 'left' }}
      disabled={busy} onClick={async () => { setBusy(true); await updateApp(); setBusy(false); }}>
      <span><span style={{ fontWeight: 800 }}>Есть новая версия</span><br /><span className="caption">Данные сохранятся</span></span>
      <span className="badge">{busy ? 'Обновляю…' : 'Обновить'}</span>
    </button>
  );
}
