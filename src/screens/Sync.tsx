import { useEffect, useState } from 'react';
import { TopBar, KV } from '../ui/components';
import { syncConfigured } from '../sync/config';
import { explainSyncError, firstSync, firstSyncPlan, sendCode, signOut, syncNow, unlock, useSync, vaultExists, verifyCode } from '../sync';
import { WrongSyncPassword } from '../sync/crypto';
import { fmtDate } from '../lib/dates';

type Step = 'email' | 'code' | 'password' | 'conflict' | 'done';

const STATUS: Record<string, string> = {
  idle: 'Синхронизировано', syncing: 'Синхронизирую…', offline: 'Нет интернета — отправлю позже', error: 'Ошибка', 'needs-password': 'Нужен пароль шифрования', 'signed-out': 'Не подключено', off: 'Не настроено',
};

const time = (iso?: string) => (iso ? `${fmtDate(iso.slice(0, 10))}, ${new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}` : '—');

export default function SyncScreen() {
  const s = useSync();
  const linked = s.status === 'idle' || s.status === 'syncing' || s.status === 'offline' || (s.status === 'error' && !!s.lastAt);
  const [step, setStep] = useState<Step>(s.status === 'needs-password' ? 'password' : 'email');
  const [email, setEmail] = useState(s.email ?? '');
  const [code, setCode] = useState('');
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [hasVault, setHasVault] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => { if (s.status === 'needs-password' && step === 'email') setStep('password'); }, [s.status, step]);
  useEffect(() => {
    if (step !== 'password') return;
    vaultExists().then(setHasVault).catch((e) => setErr(explainSyncError(e)));
  }, [step]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setErr('');
    try { await fn(); } catch (e) { setErr(e instanceof WrongSyncPassword ? e.message : explainSyncError(e)); } finally { setBusy(false); }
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
          <p className="caption">Каждое изменение уходит в Supabase через несколько секунд, а при открытии приложения забираются изменения с других устройств. На сервере данные зашифрованы вашим паролем — их не видит никто, включая Supabase.</p>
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
            <button className="btn" disabled={busy || code.length < 6} onClick={() => run(async () => { await verifyCode(email, code); setStep('password'); })}>{busy ? 'Проверяю…' : 'Войти'}</button>
            <button className="btn ghost small" disabled={busy} onClick={() => run(() => sendCode(email))}>Отправить код ещё раз</button>
            <button className="btn ghost small" onClick={() => { setStep('email'); setCode(''); }}>Другой email</button>
          </>
        )}
        {step === 'password' && hasVault === null && !err && <p className="muted">Проверяю…</p>}
        {step === 'password' && hasVault === false && (
          <>
            <div style={{ fontWeight: 800, fontSize: 20 }}>Пароль шифрования</div>
            <p className="muted" style={{ margin: 0 }}>Данные шифруются этим паролем на телефоне, до отправки. Он понадобится на новом телефоне.</p>
            <p className="caption" style={{ color: 'var(--accent)', margin: 0 }}>Забудете пароль — данные в облаке не открыть никому, восстановить его нельзя. Запишите его.</p>
            <label className="field"><span>Пароль (минимум 8 символов)</span><input className="input" type="password" autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} /></label>
            <label className="field"><span>Повторите пароль</span><input className="input" type="password" autoComplete="new-password" value={pass2} onChange={(e) => setPass2(e.target.value)} /></label>
            <button className="btn" disabled={busy || pass.length < 8 || pass !== pass2} onClick={() => run(async () => { await unlock(pass); await finish(); })}>{busy ? 'Шифрую и отправляю…' : 'Включить облако'}</button>
          </>
        )}
        {step === 'password' && hasVault === true && (
          <>
            <div style={{ fontWeight: 800, fontSize: 20 }}>Введите пароль шифрования</div>
            <p className="muted" style={{ margin: 0 }}>Тот, что вы задали при первом подключении облака.</p>
            <label className="field"><span>Пароль</span><input className="input" type="password" autoComplete="current-password" value={pass} onChange={(e) => setPass(e.target.value)} /></label>
            <button className="btn" disabled={busy || !pass} onClick={() => run(async () => { await unlock(pass); await finish(); })}>{busy ? 'Загружаю…' : 'Открыть данные'}</button>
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
