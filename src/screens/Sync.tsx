import { useEffect, useState } from 'react';
import { TopBar, KV } from '../ui/components';
import { syncConfigured } from '../sync/config';
import { explainSyncError, firstSync, firstSyncPlan, sendCode, signOut, syncNow, useSync, verifyCode } from '../sync';
import { fmtDate } from '../lib/dates';

type Step = 'email' | 'code' | 'link' | 'conflict' | 'done';

const STATUS: Record<string, string> = {
  idle: 'Синхронизировано', syncing: 'Синхронизирую…', offline: 'Нет интернета — отправлю позже', error: 'Ошибка', 'needs-link': 'Подключение не завершено', 'signed-out': 'Не подключено', off: 'Не настроено',
};

const time = (iso?: string) => (iso ? `${fmtDate(iso.slice(0, 10))}, ${new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}` : '—');

export default function SyncScreen() {
  const s = useSync();
  const linked = s.status === 'idle' || s.status === 'syncing' || s.status === 'offline' || (s.status === 'error' && !!s.lastAt);
  const [step, setStep] = useState<Step>(s.status === 'needs-link' ? 'link' : 'email');
  const [email, setEmail] = useState(s.email ?? '');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => { if (s.status === 'needs-link' && step === 'email') setStep('link'); }, [s.status, step]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr('');
    try { await fn(); } catch (e) { setErr(explainSyncError(e)); } finally { setBusy(false); }
  };

  const finish = async () => {
    const plan = await firstSyncPlan();
    if (plan === 'conflict') { setStep('conflict'); return; }
    await firstSync(plan === 'download');
    setStep('done');
  };

  if (!syncConfigured()) {
    return (
      <div className="screen"><TopBar title="Облако" back />
        <main className="content"><p className="muted">Синхронизация ещё не настроена: в приложении нет адреса проекта Supabase. После настройки здесь появится вход.</p></main>
      </div>
    );
  }

  if (linked && step !== 'conflict') {
    return (
      <div className="screen">
        <TopBar title="Облако" back />
        <main className="content">
          <section className="card" style={{ gap: 0, paddingTop: 4, paddingBottom: 4 }}>
            <KV k="Статус" v={<span className={s.status === 'error' ? 'neg' : s.status === 'idle' ? 'pos' : ''}>{STATUS[s.status]}</span>} />
            <KV k="Аккаунт" v={s.email ?? '—'} />
            <KV k="Последняя синхронизация" v={time(s.lastAt)} />
          </section>
          {s.error && <p className="caption" style={{ color: 'var(--accent)' }}>{s.error}</p>}
          <p className="caption">Каждое изменение уходит в Supabase через несколько секунд, а при открытии приложения забираются изменения с других устройств. Данные в Supabase видны только после входа в ваш аккаунт; ключ Claude API остаётся на телефоне.</p>
          <button className="btn" disabled={s.status === 'syncing'} onClick={() => syncNow()}>{s.status === 'syncing' ? 'Синхронизирую…' : 'Синхронизировать сейчас'}</button>
          <button className="btn ghost small" onClick={async () => { if (confirm('Отключить облако на этом телефоне? Данные останутся и здесь, и в облаке.')) { await signOut(); setStep('email'); } }}>Выйти на этом устройстве</button>
        </main>
      </div>
    );
  }

  return (
    <div className="screen">
      <TopBar title="Облако" back />
      <main className="content">
        {step === 'email' && (
          <>
            <p className="muted" style={{ margin: 0 }}>Данные сохраняются на телефоне и копируются в облако Supabase. Новый телефон — войдите, и всё загрузится.</p>
            <label className="field"><span>Email</span><input className="input" type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value.trim())} placeholder="you@example.com" /></label>
            <button className="btn" disabled={busy || !/^\S+@\S+\.\S+$/.test(email)} onClick={() => run(async () => { await sendCode(email); setStep('code'); })}>{busy ? 'Отправляю…' : 'Получить код на почту'}</button>
          </>
        )}
        {step === 'code' && (
          <>
            <p className="muted" style={{ margin: 0 }}>Код отправлен на {email}. Письмо может прийти через минуту, проверьте «Спам».</p>
            <label className="field"><span>Код из письма</span><input className="input big num" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="123456" /></label>
            <button className="btn" disabled={busy || code.length < 6} onClick={() => run(async () => { await verifyCode(email, code); await finish(); })}>{busy ? 'Проверяю…' : 'Войти'}</button>
            <button className="btn ghost small" disabled={busy} onClick={() => run(() => sendCode(email))}>Отправить код ещё раз</button>
            <button className="btn ghost small" onClick={() => { setStep('email'); setCode(''); }}>Другой email</button>
          </>
        )}
        {step === 'link' && (
          <>
            <p className="muted" style={{ margin: 0 }}>Вы вошли{s.email ? ` как ${s.email}` : ''}. Осталось связать этот телефон с облаком.</p>
            <button className="btn" disabled={busy} onClick={() => run(finish)}>{busy ? 'Подключаю…' : 'Подключить облако'}</button>
          </>
        )}
        {step === 'conflict' && (
          <>
            <div style={{ fontWeight: 800, fontSize: 20 }}>В облаке уже есть данные</div>
            <p className="muted" style={{ margin: 0 }}>На этом телефоне тоже есть счета или операции. Объединить их нельзя: данные телефона будут заменены данными из облака.</p>
            <p className="caption" style={{ margin: 0 }}>Если на телефоне есть что-то важное, сначала сохраните резервную копию в Настройках.</p>
            <button className="btn" disabled={busy} onClick={() => run(async () => { await firstSync(true); setStep('done'); })}>{busy ? 'Загружаю…' : 'Заменить данными из облака'}</button>
            <button className="btn ghost small" disabled={busy} onClick={async () => { await signOut(); setStep('email'); }}>Отмена</button>
          </>
        )}
        {step === 'done' && <p className="pos" style={{ fontWeight: 700 }}>Облако подключено.</p>}
        {err && <p className="caption" role="alert" style={{ color: 'var(--accent)' }}>{err}</p>}
      </main>
    </div>
  );
}
